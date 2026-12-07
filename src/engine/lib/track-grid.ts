/**
 * The small picture the finders (Body Pose, Face Capture) look at, and its read-back, shared between nodes that get the same picture.
 *
 * `readGrid` shrinks `src` so its long side is at most `long`, and starts the read-back. When a second finder asks for the same
 * picture (same texture, same size, same frame time) a moment later, it gets the first one's read-back instead of its own: one shrink
 * and one GPU->CPU copy for both. An entry is only handed to ANOTHER node (a node that asks again is a new frame) and only for a very
 * short time, because the engine reuses textures from frame to frame.
 *
 * The copy is queued on the GPU before `readGrid` returns, so the caller may let the frame finish and use the promise later.
 */
import type { ImageValue, NodeGpu } from '../types';

export interface Grid {
  width: number;
  height: number;
  /** Straight sRGB RGBA, `width x height`. Shared: do not change it. */
  rgba: Promise<Uint8ClampedArray>;
}

const SHARE_MS = 150;

interface Entry {
  texture: GPUTexture;
  w: number;
  h: number;
  time: number;
  at: number;
  users: Set<string>;
  grid: Grid;
}
let entry: Entry | null = null;

/** Area-average the picture down so its long side is `long` (never enlarged). */
export function shrinkForModel(gpu: NodeGpu, src: ImageValue, long: number, label: string): ImageValue {
  const k = Math.min(1, long / Math.max(src.width, src.height));
  if (k >= 1) return src;
  const size = { width: Math.max(8, Math.round(src.width * k)), height: Math.max(8, Math.round(src.height * k)) };
  const foot = Math.max(src.width / size.width, src.height / size.height);
  return gpu.pass({
    label,
    size: { ...size, unit: 1 },
    textures: { src },
    uniforms: { taps: Math.min(8, Math.max(1, Math.ceil(foot))) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let foot = dims / u.size;
  let n = i32(u.taps);
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / u.taps - 0.5;
      acc += textureSampleLevel(src, smp, uv + o * foot / dims, 0.0);
    }
  }
  return acc / (u.taps * u.taps);
}`,
  });
}

export interface GridRequest {
  gpu: NodeGpu;
  src: ImageValue;
  long: number;
  label: string;
  /** The asking node (`ctx.path`). */
  user: string;
  /** Frame time in seconds. */
  seconds: number;
  now?: number;
}

export function readGrid(r: GridRequest): Grid {
  const now = r.now ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const k = Math.min(1, r.long / Math.max(r.src.width, r.src.height));
  const w = k >= 1 ? r.src.width : Math.max(8, Math.round(r.src.width * k));
  const h = k >= 1 ? r.src.height : Math.max(8, Math.round(r.src.height * k));
  const e = entry;
  if (e && e.texture === r.src.texture && e.w === w && e.h === h && e.time === r.seconds && now - e.at <= SHARE_MS && !e.users.has(r.user)) {
    e.users.add(r.user);
    return e.grid;
  }
  const small = shrinkForModel(r.gpu, r.src, r.long, r.label);
  const grid: Grid = { width: small.width, height: small.height, rgba: r.gpu.read(small, true) };
  grid.rgba.catch(() => undefined); // the asking node reports it; an unused share must not become an unhandled rejection
  entry = { texture: r.src.texture, w, h, time: r.seconds, at: now, users: new Set([r.user]), grid };
  return grid;
}

/** Forget the shared read-back (tests). */
export function clearGridShare(): void {
  entry = null;
}

/** Long side of the picture for a live frame. The model only needs this much; the exact (export) path keeps the model's full size. */
export const LIVE_GRID_LONG = 384;
export const gridLong = (modelLong: number, live: boolean): number => (live ? Math.min(modelLong, LIVE_GRID_LONG) : modelLong);
