/**
 * What the two Gas nodes share at run time: the field of a frame (live from the kept solver, or from the stored cache) and the cache job.
 *
 * LIVE: `getGasRun` keeps the solver between frames. Playing forward = one step per frame; scrubbing back builds again from the copy of
 * frame 0 (when there is one, see `GasRun`) or from empty. With Loop seam = Blend the end of the loop is mixed back into its start.
 * CACHE (Process mode, "Cache simulation"): the job simulates every frame of the project range once and stores the 8-bit density + heat grid
 * of each frame (`cacheLayout`: 2 bytes per cell, stored in pieces of about 24 MB; the project / asset library keeps them like bakes).
 * The CAMERA stays free because the volume is cached, not a picture: render reads the frame's grid and ray-marches it as usual.
 */
import type { NodeGpu, ProcessCtx, ProcessView } from '../../types';
import { seamAt, smooth01 } from '../loop-seam';
import { GasSolver, gasSeam, getGasRun, gasSignature, type GasAlloc, type GasSpec } from './sim';
import { GAS_CACHE_MAX_BYTES, cacheLayout, dequantize, type GasCacheMeta } from './looks';

export interface FieldHandle {
  buffer: GPUBuffer;
  /** The air's velocity per cell (live simulation only; a stored grid has none). */
  velocity?: GPUBuffer;
  release(): void;
  /** Where the numbers came from. */
  source: 'live' | 'cache';
}

/** The frame the clock asks for: with Loop on the frames repeat every loop (the seam between them is Loop seam's business). */
export function gasFrame(time: { frame: number; fps: number; duration: number; loopSeconds?: number; loop: boolean }): number {
  const total = Math.max(1, Math.round((time.loopSeconds ?? time.duration) * time.fps));
  return time.loop ? ((time.frame % total) + total) % total : Math.max(0, time.frame);
}

/** The loop seam of a render: the loop length in frames when it is to be blended (0 = no) and whether the air's velocity is used too. */
export interface SeamWish {
  loopFrames: number;
  velocity: boolean;
}
const NO_SEAM: SeamWish = { loopFrames: 0, velocity: false };

export async function liveField(gpu: NodeGpu, spec: GasSpec, frame: number, emission?: Float32Array | null, solid?: Float32Array | null, seam: SeamWish = NO_SEAM): Promise<FieldHandle> {
  const alloc: GasAlloc = { create: (d) => gpu.createBuffer(d, 'gas-sim'), destroy: (b) => gpu.destroyBuffer(b) };
  const run = getGasRun(gpu.device, spec, alloc);
  await run.ensure(frame, emission, solid, gasSeam(spec, seam.loopFrames, seam.velocity));
  const out = run.output(frame, seam.velocity);
  return { buffer: out.field, velocity: out.velocity, release() {}, source: 'live' };
}

/** What a stored cache must carry: the spec, and the loop length when its frames were blended over the seam. */
const storedSig = (spec: GasSpec, loopFrames: number): string => `${gasSignature(spec)}${loopFrames > 0 ? `|loop:${loopFrames}` : ''}`;

/**
 * The grid a render draws. With a background job running, never the live simulation: the stored one (even an old one) or null, and the node
 * then shows `ctx.process.standIn()` (the "caching" card). Otherwise the stored one when Simulation says so and it is up to date, else live.
 */
export async function pickField(gpu: NodeGpu, ps: ProcessView | undefined, spec: GasSpec, frame: number, simulation: unknown, emission?: Float32Array | null, solid?: Float32Array | null, seam: SeamWish = NO_SEAM): Promise<FieldHandle | null> {
  const background = ps?.background === true;
  const stored = ps && (simulation === 'cache' || background) ? await cachedField(gpu, ps, spec, frame, background, seam.loopFrames) : null;
  if (stored || background) return stored;
  return liveField(gpu, spec, frame, emission, solid, seam);
}

const chunkMemo = new Map<string, Promise<ArrayLike<number> | null>>();

/** The stored grid of one frame, expanded to floats in a pooled buffer; null when the cache is missing, outdated for this spec, or shorter than asked. */
export async function cachedField(gpu: NodeGpu, ps: ProcessView, spec: GasSpec, frame: number, allowStale = false, loopFrames = 0): Promise<FieldHandle | null> {
  const res = ps.result;
  if (!res || (!ps.servable && !allowStale)) return null;
  const meta = res.meta as unknown as GasCacheMeta;
  // `allowStale`: while a new cache is being made in the background, the old one (a different fire) is better than nothing, as long as its grid fits.
  if ((!allowStale && meta.sig !== storedSig(spec, loopFrames)) || meta.nx !== spec.nx || meta.ny !== spec.ny || meta.nz !== spec.nz) return null;
  const f = Math.min(meta.frames - 1, Math.max(0, frame));
  const ci = Math.floor(f / meta.perChunk);
  const name = `c${ci}`;
  const key = `${res.createdAt}|${res.items[name]?.id ?? name}`;
  let p = chunkMemo.get(key);
  if (!p) {
    while (chunkMemo.size >= 2) chunkMemo.delete(chunkMemo.keys().next().value as string);
    p = ps.array(name).then((a) => (a instanceof Uint8Array ? a : null));
    chunkMemo.set(key, p);
  }
  const data = (await p) as Uint8Array | null;
  if (!data) {
    chunkMemo.delete(key);
    return null;
  }
  const cells = meta.nx * meta.ny * meta.nz;
  const offset = (f - ci * meta.perChunk) * cells * 2;
  if (offset + cells * 2 > data.length) return null;
  const buf = gpu.scratch(cells * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, 'gas cache frame');
  const floats = dequantize(data, offset, cells, new Float32Array(cells * 4));
  gpu.device.queue.writeBuffer(buf, 0, floats as BufferSource);
  return { buffer: buf, release: () => gpu.releaseScratch(buf), source: 'cache' };
}

/** Rough size of a cache for the panel. */
export function cacheEstimate(spec: GasSpec, frames: number): { frames: number; bytes: number; note: string } {
  const l = cacheLayout(spec.nx * spec.ny * spec.nz, frames);
  return { frames, bytes: l.total, note: `${spec.nx} x ${spec.ny} x ${spec.nz} cells, 2 bytes each per frame` };
}

/** The Cache simulation job: simulate frames 0..frames-1 and store them. */
export async function runGasCache(job: ProcessCtx, spec: GasSpec, emissionAt?: (frame: number) => Promise<Float32Array | null>, solidAt?: (frame: number) => Promise<Float32Array | null>, loopFrames = 0): Promise<{ meta: Record<string, unknown> }> {
  const cells = spec.nx * spec.ny * spec.nz;
  const frames = Math.max(1, job.frames);
  const l = cacheLayout(cells, frames);
  if (l.total > GAS_CACHE_MAX_BYTES) {
    throw new Error(
      `This cache would take about ${Math.round(l.total / 1048576)} MB (${frames} frames of ${spec.nx} x ${spec.ny} x ${spec.nz} cells), more than the ${Math.round(GAS_CACHE_MAX_BYTES / 1048576)} MB limit. Use a lower Quality or a shorter project.`,
    );
  }
  const solver = new GasSolver(job.gpu.device, spec);
  try {
    // points as the source: each frame's points are pulled and splatted just before that frame's step (warm-up uses frame 0)
    if (emissionAt) solver.setEmission(await emissionAt(0));
    if (solidAt) solver.setSolid(await solidAt(0));
    // the loop seam: keep the warm-up states the end of the loop is mixed with, as the live run does
    const seam = gasSeam(spec, loopFrames);
    if (seam) {
      for (let n = seam.first; n < spec.warmup; n++) {
        solver.step(n - solver.steps);
        solver.keepState(false);
      }
    }
    solver.step(spec.warmup - solver.steps);
    let chunk = new Uint8Array(Math.min(l.perChunk, frames) * l.frameBytes);
    let inChunk = 0;
    let ci = 0;
    for (let f = 0; f < frames; f++) {
      await job.yield();
      if (f > 0) {
        if (emissionAt) solver.setEmission(await emissionAt(f));
        if (solidAt) solver.setSolid(await solidAt(f));
        solver.step(1);
      }
      const u = seam ? seamAt(seam.loop, f, seam.frames) : 0;
      const packed = await solver.readPacked(u > 0 ? solver.mix(spec.warmup + f - seam!.loop, smooth01(u), false).field : solver.field);
      chunk.set(packed, inChunk * l.frameBytes);
      inChunk++;
      if (inChunk === l.perChunk || f === frames - 1) {
        job.store.array(`c${ci++}`, chunk.slice(0, inChunk * l.frameBytes));
        chunk = new Uint8Array(Math.min(l.perChunk, frames) * l.frameBytes);
        inChunk = 0;
      }
      job.progress((f + 1) / frames, `Frame ${f + 1} of ${frames}`, { frame: f + 1, frames, bytes: (f + 1) * l.frameBytes });
    }
  } finally {
    solver.dispose();
  }
  const meta: GasCacheMeta = { sig: storedSig(spec, loopFrames), nx: spec.nx, ny: spec.ny, nz: spec.nz, frames, perChunk: l.perChunk, chunks: l.chunks };
  return { meta: meta as unknown as Record<string, unknown> };
}
