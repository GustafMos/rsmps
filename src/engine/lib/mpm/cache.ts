/**
 * Simulate Materials: "Cache simulation". Same storage as Simulate Points (12 bytes a particle a frame, pieces of about 24 MB, played by
 * showCachedFrame), so a long fall plays smoothly with no simulation. The node passes a function that builds the particles and settings
 * (the same one its live path uses), so the cache and the live run can never disagree about what is simulated.
 *
 * Each frame also stores what every point is made of at that moment (one byte a point, in the `m` chunks next to the `c` ones), because
 * points can change material during a run and the Liquid only / Everything else outputs need it. Caches made before this have no `m`
 * chunks (meta.mats is missing): they still play, only the two split outputs stay empty until cached again.
 */
import type { NodeGpu, ProcessCtx, ProcessView } from '../../types';
import { POINTS_CACHE_MAX_BYTES, cacheLayout, type PointsCacheMeta } from '../points-sim/cache';
import { dispatchSize, slotLayout, type PackedPlayer, type PointsGpuTextures } from '../points-sim/solver';
import { SPLIT } from './wgsl';
import { MpmSolver, type MpmParticles, type MpmThings } from './solver';
import type { SimAlloc } from '../points-sim/solver';
import type { MpmSpec } from './spec';
import { DutyPacer } from './pace';

export interface MpmSetup {
  particles: MpmParticles;
  spec: MpmSpec;
  /** Things in the way; `prepare(frame)` records where they are at that frame before it is stepped. */
  things?: (MpmThings & { prepare?: (frame: number) => Promise<void> }) | undefined;
}

/** Words (4 bytes) of material bytes stored per frame: one byte a point. */
const matWords = (cap: number) => Math.ceil(cap / 4);

/** Bytes of one frame: 12 a point for the picture plus 1 a point for what it is made of. */
const frameTotal = (cap: number, frames: number) => cacheLayout(cap, frames).total + matWords(cap) * 4 * frames;

export function mpmCacheEstimate(count: number, frames: number): { frames: number; bytes: number; note: string } {
  const cap = slotLayout(Math.max(1, count)).cap;
  return { frames, bytes: frameTotal(cap, frames), note: `${count.toLocaleString('en-US')} points, 13 bytes each per frame` };
}

export async function runMpmCache(job: ProcessCtx, setup: MpmSetup, sig: string, alloc?: SimAlloc): Promise<{ meta: Record<string, unknown> }> {
  const frames = Math.max(1, job.frames);
  const count = Math.max(1, setup.particles.count);
  const l = cacheLayout(slotLayout(count).cap, frames);
  const total = frameTotal(l.frameBytes / 12, frames);
  if (total > POINTS_CACHE_MAX_BYTES) {
    throw new Error(
      `This cache would take about ${Math.round(total / 1048576)} MB (${frames} frames of ${count.toLocaleString('en-US')} points), more than the ${Math.round(POINTS_CACHE_MAX_BYTES / 1048576)} MB limit. Use fewer points or a shorter project.`,
    );
  }
  const solver = new MpmSolver(job.gpu.device, setup.spec, setup.particles, alloc, setup.things ?? null);
  const cap = solver.cap;
  // a long cache on a phone would run the card flat out for minutes: keep a share of idle time (it only spreads the work, the bytes are the same)
  const pacer = new DutyPacer(0.85, 400);
  try {
    let chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
    const mw = matWords(cap);
    let mchunk = new Uint32Array(Math.min(l.perChunk, frames) * mw);
    let inChunk = 0;
    let ci = 0;
    for (let f = 0; f < frames; f++) {
      await job.yield();
      if (setup.things?.prepare) await setup.things.prepare(f);
      if (f > 0) {
        const w = pacer.wait();
        if (w > 0) await pacer.sleep(w);
        const t0 = pacer.now();
        await solver.advance(solver.substepsPerFrame);
        pacer.spent(pacer.now() - t0);
      }
      chunk.set(await solver.readPacked(), inChunk * cap * 3);
      mchunk.set(await solver.readMaterials(), inChunk * mw);
      inChunk++;
      if (inChunk === l.perChunk || f === frames - 1) {
        job.store.array(`m${ci}`, mchunk.slice(0, inChunk * mw));
        job.store.array(`c${ci++}`, chunk.slice(0, inChunk * cap * 3));
        chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
        mchunk = new Uint32Array(Math.min(l.perChunk, frames) * mw);
        inChunk = 0;
      }
      job.progress((f + 1) / frames, `Frame ${f + 1} of ${frames}`, { frame: f + 1, frames, bytes: (f + 1) * (l.frameBytes + mw * 4) });
    }
  } finally {
    solver.dispose();
  }
  const meta: PointsCacheMeta = { sig, frames, perChunk: l.perChunk, chunks: l.chunks, cap, mats: true };
  return { meta: meta as unknown as Record<string, unknown> };
}

const matMemo = new Map<string, Promise<Uint32Array | null>>();

/** What the split passes need for one cap: buffers and a bind group per mode. Freed with the player. */
interface SplitKit {
  cap: number;
  mats: GPUBuffer;
  outPos: GPUBuffer;
  outCol: GPUBuffer;
  uni: GPUBuffer[];
}
const kits = new WeakMap<PackedPlayer, SplitKit>();
const splitPipes = new WeakMap<GPUDevice, GPUComputePipeline>();

/**
 * Right after a cached frame is unpacked: make the Liquid only / Everything else sets from the stored material bytes of that frame, on
 * the card (same result as the live export; nothing is read back). False when this cache has no material bytes (made before they
 * were stored) or they are missing: the caller then shows the split outputs empty.
 */
export async function showCachedSplit(
  gpu: NodeGpu,
  ps: ProcessView,
  player: PackedPlayer,
  frame: number,
  meta: PointsCacheMeta,
  sets: { liquid?: PointsGpuTextures | null; solids?: PointsGpuTextures | null },
): Promise<boolean> {
  if (!meta.mats || (!sets.liquid && !sets.solids)) return false;
  const res = ps.result;
  if (!res) return false;
  const cap = meta.cap;
  const ci = Math.floor(frame / meta.perChunk);
  const name = `m${ci}`;
  if (!res.items[name]) return false;
  const key = `${res.createdAt}|${res.items[name]?.id ?? name}`;
  let p = matMemo.get(key);
  if (!p) {
    while (matMemo.size >= 2) matMemo.delete(matMemo.keys().next().value as string);
    p = ps.array(name).then((a) => (a instanceof Uint32Array ? a : null));
    matMemo.set(key, p);
  }
  const data = await p;
  const mw = matWords(cap);
  const offset = (frame - ci * meta.perChunk) * mw;
  if (!data || offset + mw > data.length) {
    matMemo.delete(key);
    return false;
  }
  const device = gpu.device;
  let kit = kits.get(player);
  if (!kit || kit.cap !== cap) {
    const mk = (label: string, size: number, usage: number) => gpu.createBuffer({ label: `mpm cache ${label}`, size: Math.max(16, size), usage }, 'mpm');
    kit = {
      cap,
      mats: mk('materials', mw * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      outPos: mk('split pos', cap * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
      outCol: mk('split colour', cap * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
      uni: [1, 2].map((m) => mk(`split mode ${m}`, 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)),
    };
    kit.uni.forEach((u, i) => device.queue.writeBuffer(u, 0, new Uint32Array([cap, i + 1, 0, 0])));
    const made = kit;
    kits.set(player, made);
    player.onDispose.push(() => {
      for (const b of [made.mats, made.outPos, made.outCol, ...made.uni]) gpu.destroyBuffer(b);
      kits.delete(player);
    });
  }
  device.queue.writeBuffer(kit.mats, 0, data as unknown as BufferSource, offset, mw);
  let pipe = splitPipes.get(device);
  if (!pipe) {
    pipe = device.createComputePipeline({ label: 'mpm-split', layout: 'auto', compute: { module: device.createShaderModule({ label: 'mpm-split', code: SPLIT }), entryPoint: 'main' } });
    splitPipes.set(device, pipe);
  }
  const enc = device.createCommandEncoder({ label: 'mpm cached split' });
  const [x, y] = dispatchSize(cap);
  const bytesPerRow = player.rows > 1 ? player.width * 16 : undefined;
  const size = [player.width, player.rows, 1];
  const one = (mode: number, tex: PointsGpuTextures) => {
    const group = device.createBindGroup({ layout: pipe!.getBindGroupLayout(0), entries: [kit!.uni[mode - 1], player.pos, player.col, kit!.mats, kit!.outPos, kit!.outCol].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const pass = enc.beginComputePass({ label: 'mpm cached split' });
    pass.setPipeline(pipe!);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y);
    pass.end();
    enc.copyBufferToTexture({ buffer: kit!.outPos, bytesPerRow, rowsPerImage: player.rows }, { texture: tex.pos }, size);
    enc.copyBufferToTexture({ buffer: kit!.outCol, bytesPerRow, rowsPerImage: player.rows }, { texture: tex.col }, size);
  };
  if (sets.liquid) one(1, sets.liquid);
  if (sets.solids) one(2, sets.solids);
  device.queue.submit([enc.finish()]);
  return true;
}
