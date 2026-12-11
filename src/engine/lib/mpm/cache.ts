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
import { MPM_BYTES_PER_PARTICLE, MpmSolver, type MpmParticles, type MpmThings } from './solver';
import { DeviceReplacedError } from '../../gpu/gpu';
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

/** Frames between two saves of the unfinished cache (the frames since the last save, and the whole state of the simulation there). */
export const resumeEvery = { frames: 30 };
/** Times one cache job rebuilds the simulation on a new card before it gives up. */
const MAX_DEVICE_RESTARTS = 5;
const RESUME_MAGIC = 0x4d50_5231;
const SNAP_HEADER = 16;
const SEG_HEADER_WORDS = 3;
const segName = (from: number) => `seg${String(from).padStart(8, '0')}`;
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** What the saved unfinished cache must match to be used again (everything the layout of the stored frames depends on). */
interface ResumeMeta {
  sig: string;
  frames: number;
  count: number;
  cap: number;
  perChunk: number;
}

/**
 * The frames of a cache as they are filled in: whole pieces go to the store as soon as they are full (`c<n>` pictures, `m<n>` materials).
 * The same layout whether the frames come from a run or from the saved frames of an earlier run.
 */
class FrameSink {
  private chunk: Uint32Array;
  private mchunk: Uint32Array;
  private inChunk = 0;
  private ci = 0;
  constructor(
    private readonly job: ProcessCtx,
    private readonly cap: number,
    private readonly mw: number,
    private readonly perChunk: number,
    private readonly frames: number,
  ) {
    this.chunk = new Uint32Array(Math.min(perChunk, frames) * cap * 3);
    this.mchunk = new Uint32Array(Math.min(perChunk, frames) * mw);
  }
  push(frame: number, pic: Uint32Array, mats: Uint32Array): void {
    this.chunk.set(pic, this.inChunk * this.cap * 3);
    this.mchunk.set(mats, this.inChunk * this.mw);
    this.inChunk++;
    if (this.inChunk === this.perChunk || frame === this.frames - 1) {
      this.job.store.array(`m${this.ci}`, this.mchunk.slice(0, this.inChunk * this.mw));
      this.job.store.array(`c${this.ci++}`, this.chunk.slice(0, this.inChunk * this.cap * 3));
      this.chunk = new Uint32Array(Math.min(this.perChunk, this.frames) * this.cap * 3);
      this.mchunk = new Uint32Array(Math.min(this.perChunk, this.frames) * this.mw);
      this.inChunk = 0;
    }
  }
}

/** The state of the simulation at the saved frame, and the frame after it that the run goes on from. */
interface Resumed {
  frame: number;
  step: number;
  state: Uint8Array;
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
  // a long cache on a phone would run the card flat out for minutes: keep a share of idle time (it only spreads the work, the bytes are the same)
  const pacer = new DutyPacer(0.85, 400);
  const partial = job.partial;
  let saving = !!partial;
  const cap = slotLayout(count).cap;
  const mw = matWords(cap);
  const resumeMeta: ResumeMeta = { sig, frames, count: setup.particles.count, cap, perChunk: l.perChunk };

  /** Take the saved frames of an earlier run into `sink` and return where its simulation stood; null (and the saved data dropped) when there is nothing to go on from. */
  const loadSaved = async (sink: FrameSink, perFrame: number): Promise<Resumed | null> => {
    if (!partial) return null;
    try {
      const names = partial.names();
      const metaBytes = names.includes('meta') ? await partial.read('meta') : null;
      if (!metaBytes || JSON.stringify(JSON.parse(new TextDecoder().decode(metaBytes))) !== JSON.stringify(resumeMeta)) throw new Error('not the same cache');
      const state = (await Promise.all(['snapA', 'snapB'].map((n) => (names.includes(n) ? partial.read(n) : null))))
        .map((b) => {
          if (!b || b.byteLength < SNAP_HEADER) return null;
          const h = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + SNAP_HEADER));
          const ok = h[0] === RESUME_MAGIC && h[3] === resumeMeta.count && b.byteLength === SNAP_HEADER + Math.max(1, h[3]) * MPM_BYTES_PER_PARTICLE && h[1] < frames;
          return ok ? { frame: h[1], step: h[2], state: b.subarray(SNAP_HEADER) } : null;
        })
        .filter((x): x is Resumed => !!x)
        .sort((a, b) => b.frame - a.frame)[0];
      if (!state || state.step !== state.frame * perFrame) throw new Error('no saved state');
      // the saved frames, in order, up to the frame the state belongs to
      let next = 0;
      for (const name of names.filter((n) => n.startsWith('seg')).sort()) {
        if (next > state.frame) break;
        const b = await partial.read(name);
        if (!b || b.byteLength < SEG_HEADER_WORDS * 4) throw new Error('piece missing');
        const w = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
        const n = w[2];
        if (w[0] !== RESUME_MAGIC || w[1] !== next || w.length !== SEG_HEADER_WORDS + n * (cap * 3 + mw)) throw new Error('piece does not fit');
        for (let k = 0; k < n && next <= state.frame; k++, next++) {
          const pic = w.subarray(SEG_HEADER_WORDS + k * cap * 3, SEG_HEADER_WORDS + (k + 1) * cap * 3);
          const mat = w.subarray(SEG_HEADER_WORDS + n * cap * 3 + k * mw, SEG_HEADER_WORDS + n * cap * 3 + (k + 1) * mw);
          sink.push(next, pic, mat);
        }
      }
      if (next <= state.frame) throw new Error('frames missing');
      return state;
    } catch {
      await partial.clear().catch(() => undefined);
      return null;
    }
  };

  /** One go at the whole cache on the card of the moment. Throws when that card is lost. */
  const attempt = async (solver: MpmSolver, gone: () => boolean): Promise<void> => {
    if (solver.cap !== cap) throw new Error(`mpm: cache layout ${cap} does not match the solver ${solver.cap}`);
    const sink = new FrameSink(job, cap, mw, l.perChunk, frames);
    const resumed = saving ? await loadSaved(sink, solver.substepsPerFrame) : null;
    let f = 0;
    if (resumed) {
      solver.writeState(resumed.state, resumed.step);
      f = resumed.frame + 1;
      if (setup.things?.prepare) await setup.things.prepare(resumed.frame); // the frame before: a step reaches back to it
      job.progress(f / frames, `Continuing at frame ${f} of ${frames}`, { frame: f, frames, bytes: f * (l.frameBytes + mw * 4) });
    } else if (saving) {
      try {
        await partial!.write('meta', new TextEncoder().encode(JSON.stringify(resumeMeta)));
      } catch {
        saving = false; // this host cannot keep it: the job runs as before
      }
    }
    let seg: { from: number; pics: Uint32Array[]; mats: Uint32Array[] } = { from: f, pics: [], mats: [] };
    let saves = 0;
    for (; f < frames; f++) {
      await job.yield();
      if (setup.things?.prepare) await setup.things.prepare(f);
      if (f > 0) {
        const w = pacer.wait();
        if (w > 0) await pacer.sleep(w);
        const t0 = pacer.now();
        await solver.advance(solver.substepsPerFrame);
        pacer.spent(pacer.now() - t0);
      }
      const pic = await solver.readPacked();
      const mat = await solver.readMaterials();
      // a card that was lost mid-frame must not leave its (empty) answer in the cache
      if (gone() || job.gpu.device !== solver.device) throw new DeviceReplacedError();
      sink.push(f, pic, mat);
      if (saving) {
        seg.pics.push(pic);
        seg.mats.push(mat);
        if (seg.pics.length >= resumeEvery.frames && f < frames - 1) {
          // Keep what is done: the frames since the last save, then the whole state (read after, so a state is never kept without its frames).
          const n = seg.pics.length;
          const words = new Uint32Array(SEG_HEADER_WORDS + n * (cap * 3 + mw));
          words.set([RESUME_MAGIC, seg.from, n], 0);
          seg.pics.forEach((p, k) => words.set(p, SEG_HEADER_WORDS + k * cap * 3));
          seg.mats.forEach((m, k) => words.set(m, SEG_HEADER_WORDS + n * cap * 3 + k * mw));
          const state = await solver.readState();
          const snap = new Uint8Array(SNAP_HEADER + state.length);
          new Uint32Array(snap.buffer, 0, 4).set([RESUME_MAGIC, f, solver.step, resumeMeta.count]);
          snap.set(state, SNAP_HEADER);
          try {
            await partial!.write(segName(seg.from), words);
            await partial!.write(saves++ % 2 === 0 ? 'snapA' : 'snapB', snap);
          } catch {
            saving = false;
            await partial!.clear().catch(() => undefined);
          }
          seg = { from: f + 1, pics: [], mats: [] };
        }
      }
      job.progress((f + 1) / frames, `Frame ${f + 1} of ${frames}`, { frame: f + 1, frames, bytes: (f + 1) * (l.frameBytes + mw * 4) });
    }
  };

  for (let restarts = 0; ; restarts++) {
    const device = job.gpu.device;
    let lost = false;
    void device.lost.then(() => (lost = true));
    const solver = new MpmSolver(device, setup.spec, setup.particles, alloc, setup.things ?? null);
    try {
      await attempt(solver, () => lost);
      break;
    } catch (err) {
      // (a card that is lost makes its own reads fail with an AbortError too: only the job's own signal means the user stopped it)
      if (job.signal?.aborted || restarts >= MAX_DEVICE_RESTARTS) throw err;
      // Was it the card? A phone takes the card away when the app is in the background; the app then makes a new one a moment later.
      await Promise.race([device.lost, sleepMs(100)]).catch(() => undefined);
      if (!lost && !(err instanceof DeviceReplacedError) && job.gpu.device === device) throw err;
      let waited = 0;
      while (job.gpu.device === device && waited < 20_000 && !job.signal?.aborted) {
        await sleepMs(100);
        waited += 100;
      }
      if (job.gpu.device === device) throw err;
      // now go on from the last save on the new card (or from the start when nothing was saved)
    } finally {
      try {
        solver.dispose();
      } catch {
        /* the card is gone with everything on it */
      }
    }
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
