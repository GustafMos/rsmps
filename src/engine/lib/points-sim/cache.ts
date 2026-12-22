/**
 * Simulate Points: "Cache simulation". The job simulates every frame of the project once and stores each frame in 12 bytes per slot
 * (position and size as half floats, colour as 8 bit), in pieces of about 24 MB. Playing from it needs no simulation and the
 * camera stays free. Half floats keep about 3 digits: fine for dots, but a cached frame is not bit for bit the live one.
 */
import type { NodeGpu, ProcessCtx, ProcessView } from '../../types';
import { colliderFrom, type ColliderData } from './collider';
import { emitterFrom } from './emitter';
import { slowFrom, type SlowData } from './slow';
import { PackedPlayer, PointsSolver, slotLayout, type PointsGpuTextures, type PointsSnapshot, type SimAlloc } from './solver';
import { dissolveAt, specSignature, warmSteps, type PointsSimSpec } from './spec';

export const POINTS_CACHE_MAX_BYTES = 640 * 1024 * 1024;
const CHUNK_BYTES = 24 * 1024 * 1024;

export interface PointsCacheMeta {
  sig: string;
  frames: number;
  perChunk: number;
  chunks: number;
  cap: number;
  /** Material Solver: a byte per point per frame (what it is made of) is stored in the `m` chunks. Caches made before that lack it. */
  mats?: boolean;
}

export const cacheLayout = (cap: number, frames: number) => {
  const frameBytes = cap * 12;
  const perChunk = Math.max(1, Math.floor(CHUNK_BYTES / frameBytes));
  return { frameBytes, perChunk, chunks: Math.ceil(frames / perChunk), total: frameBytes * frames };
};

export function cacheEstimate(spec: PointsSimSpec, frames: number): { frames: number; bytes: number; note: string } {
  const l = cacheLayout(slotLayout(spec.maxPoints).cap, frames);
  return { frames, bytes: l.total, note: `${spec.maxPoints.toLocaleString('en-US')} points, 12 bytes each per frame` };
}

const countedAlloc = (gpu: NodeGpu): SimAlloc => ({ create: (d) => gpu.createBuffer(d, 'points-sim'), destroy: (b) => gpu.destroyBuffer(b), createTexture: (d) => gpu.createTexture(d, 'points-sim'), destroyTexture: (t) => gpu.destroyTexture(t) });

/** `loopFrames` > 0: the loop seam is blended, as the live node does it (`spec` then already carries `loopSteps` for a flowing fountain). */
export async function runPointsCache(job: ProcessCtx, spec0: PointsSimSpec, sig: string, loopFrames = 0): Promise<{ meta: Record<string, unknown> }> {
  let spec = spec0;
  const frames = Math.max(1, job.frames);
  const cap = slotLayout(spec.maxPoints).cap;
  const l = cacheLayout(cap, frames);
  if (l.total > POINTS_CACHE_MAX_BYTES) {
    throw new Error(
      `This cache would take about ${Math.round(l.total / 1048576)} MB (${frames} frames of ${spec.maxPoints.toLocaleString('en-US')} points), more than the ${Math.round(POINTS_CACHE_MAX_BYTES / 1048576)} MB limit. Use fewer Max points or a shorter project.`,
    );
  }
  let emitter = null;
  const pulled = await job.pull('points', { frame: 0, quality: 'final' });
  try {
    emitter = await emitterFrom(job.gpu as unknown as NodeGpu, (pulled.value as never) ?? null);
  } finally {
    pulled.release();
  }
  let collider: ColliderData | null = null;
  {
    const pic = await job.pull('collide', { frame: 0, quality: 'final' });
    try {
      if (pic.value && (pic.value as { kind?: string }).kind === 'image') collider = await colliderFrom(job.gpu, pic.value as never);
    } finally {
      pic.release();
    }
  }
  let slow: SlowData | null = null;
  {
    const pic = await job.pull('slow', { frame: 0, quality: 'final' });
    try {
      if (pic.value && (pic.value as { kind?: string }).kind === 'image') slow = await slowFrom(job.gpu, pic.value as never);
    } finally {
      pic.release();
    }
  }
  if (collider) spec = { ...spec, collide: true };
  spec = { ...spec, slow: !!slow };
  const solver = new PointsSolver(job.gpu.device, spec, emitter, slow || collider ? countedAlloc(job.gpu as unknown as NodeGpu) : undefined, collider, null, slow);
  // a set-up that is not periodic dissolves into frame 0 at the end of the loop: keep a copy of it
  const dissolves = loopFrames > 0 && !spec.loopSteps;
  let zero: PointsSnapshot | null = null;
  try {
    await solver.advance(warmSteps(spec));
    let chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
    let inChunk = 0;
    let ci = 0;
    for (let f = 0; f < frames; f++) {
      await job.yield();
      if (f > 0) await solver.advance(Math.max(1, spec.substeps));
      if (f === 0 && dissolves) zero = solver.snapshot(true);
      const u = zero ? dissolveAt(spec, loopFrames, f) : 0;
      if (u > 0) solver.dissolve(zero!, u);
      chunk.set(await solver.readPacked(u > 0), inChunk * cap * 3);
      inChunk++;
      if (inChunk === l.perChunk || f === frames - 1) {
        job.store.array(`c${ci++}`, chunk.slice(0, inChunk * cap * 3));
        chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
        inChunk = 0;
      }
      job.progress((f + 1) / frames, `Frame ${f + 1} of ${frames}`, { frame: f + 1, frames, bytes: (f + 1) * l.frameBytes });
    }
  } finally {
    if (zero) solver.freeSnapshot(zero);
    solver.dispose();
  }
  const meta: PointsCacheMeta = { sig, frames, perChunk: l.perChunk, chunks: l.chunks, cap };
  return { meta: meta as unknown as Record<string, unknown> };
}

const chunkMemo = new Map<string, Promise<Uint32Array | null>>();
const players = new WeakMap<GPUDevice, { cap: number; player: PackedPlayer }>();

/** Free the player of this device (with the runs). */
export function disposePackedPlayer(device: GPUDevice): void {
  players.get(device)?.player.dispose();
  players.delete(device);
}

/** Show stored frame `frame` in the textures. False when the cache is missing, outdated (unless `allowStale`) or does not fit. */
export async function showCachedFrame(gpu: NodeGpu, ps: ProcessView, spec: Pick<PointsSimSpec, 'maxPoints'>, sig: string, frame: number, tex: PointsGpuTextures, allowStale = false, after?: (player: PackedPlayer, frame: number, meta: PointsCacheMeta) => Promise<void> | void): Promise<boolean> {
  const res = ps.result;
  if (!res || (!ps.servable && !allowStale)) return false;
  const meta = res.meta as unknown as PointsCacheMeta;
  const cap = slotLayout(spec.maxPoints).cap;
  if ((!allowStale && meta.sig !== sig) || meta.cap !== cap) return false;
  const f = Math.min(meta.frames - 1, Math.max(0, frame));
  const ci = Math.floor(f / meta.perChunk);
  const name = `c${ci}`;
  const key = `${res.createdAt}|${res.items[name]?.id ?? name}`;
  let p = chunkMemo.get(key);
  if (!p) {
    while (chunkMemo.size >= 2) chunkMemo.delete(chunkMemo.keys().next().value as string);
    p = ps.array(name).then((a) => (a instanceof Uint32Array ? a : null));
    chunkMemo.set(key, p);
  }
  const data = await p;
  if (!data) {
    chunkMemo.delete(key);
    return false;
  }
  const offset = (f - ci * meta.perChunk) * cap * 3;
  if (offset + cap * 3 > data.length) return false;
  let h = players.get(gpu.device);
  if (!h || h.cap !== cap) {
    h?.player.dispose();
    h = { cap, player: new PackedPlayer(gpu.device, spec.maxPoints, { create: (d) => gpu.createBuffer(d, 'points-sim'), destroy: (b) => gpu.destroyBuffer(b) }) };
    players.set(gpu.device, h);
  }
  h.player.show(data, offset, tex);
  if (after) await after(h.player, f, meta);
  return true;
}

export { specSignature };
