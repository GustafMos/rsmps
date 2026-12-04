/**
 * Pure arithmetic of the AI Mask node: how a picture is laid out for the model, how the model's answer is cut back to the picture,
 * how the user's taps become model points, and how the cutout of one frame becomes the hints for the next. No GPU, no model.
 */
import type { PromptPoint } from './ai-mask-bridge';

export interface UserPoint extends PromptPoint {
  /** The frame the point was placed on (absent = 0). */
  frame?: number;
}

export const MAX_POINTS = 64;

/** The `points` param, cleaned: finite numbers, clamped to the picture, at most `MAX_POINTS`. Anything else is dropped. */
export function parsePoints(raw: unknown): UserPoint[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { points?: unknown }).points) ? (raw as { points: unknown[] }).points : [];
  const out: UserPoint[] = [];
  for (const q of list) {
    if (!q || typeof q !== 'object') continue;
    const o = q as { x?: unknown; y?: unknown; keep?: unknown; frame?: unknown };
    if (typeof o.x !== 'number' || typeof o.y !== 'number' || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    const p: UserPoint = { x: Math.min(1, Math.max(0, o.x)), y: Math.min(1, Math.max(0, o.y)), keep: o.keep !== false };
    if (typeof o.frame === 'number' && Number.isFinite(o.frame) && o.frame >= 0) p.frame = Math.floor(o.frame);
    out.push(p);
    if (out.length >= MAX_POINTS) break;
  }
  return out;
}

export const frameOf = (p: UserPoint): number => p.frame ?? 0;

/** Plain count line: "2 keep, 1 remove". */
export function countText(points: readonly UserPoint[]): string {
  const keep = points.filter((p) => p.keep).length;
  return `${keep} keep, ${points.length - keep} remove`;
}

// ---- model layout ----------------------------------------------------------------------------------------------------------------------

/** The picture scaled so its long side is `long` (the model's 1024), aspect kept. */
export function samResize(width: number, height: number, long = 1024): { w: number; h: number } {
  const k = long / Math.max(1, Math.max(width, height));
  return { w: Math.max(1, Math.round(width * k)), h: Math.max(1, Math.round(height * k)) };
}

/** The work size of a mask: the long side at most `long`, aspect kept (never enlarged). */
export function workSize(width: number, height: number, long = 512): { w: number; h: number } {
  const k = Math.min(1, long / Math.max(1, Math.max(width, height)));
  return { w: Math.max(1, Math.round(width * k)), h: Math.max(1, Math.round(height * k)) };
}

export const SAM_MEAN: readonly [number, number, number] = [0.485, 0.456, 0.406];
export const SAM_STD: readonly [number, number, number] = [0.229, 0.224, 0.225];

/**
 * Picture to model input: scale to `rW x rH` (bilinear), 0..255 to 0..1, subtract the mean and divide by the spread, lay out as planes
 * (R, then G, then B: NCHW), and fill the rest of the `size x size` square with 0 at the right and bottom.
 */
export function preprocessSam(rgba: Uint8ClampedArray, width: number, height: number, rW: number, rH: number, size = 1024, mean = SAM_MEAN, std = SAM_STD): Float32Array {
  const out = new Float32Array(3 * size * size);
  const plane = size * size;
  const kx = width / rW;
  const ky = height / rH;
  for (let y = 0; y < rH; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * ky - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < rW; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * kx - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = sx - x0;
      const a = (y0 * width + x0) * 4;
      const b = (y0 * width + x1) * 4;
      const c = (y1 * width + x0) * 4;
      const d = (y1 * width + x1) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = rgba[a + ch] * (1 - fx) + rgba[b + ch] * fx;
        const bot = rgba[c + ch] * (1 - fx) + rgba[d + ch] * fx;
        out[ch * plane + y * size + x] = ((top * (1 - fy) + bot * fy) / 255 - mean[ch]) / std[ch];
      }
    }
  }
  return out;
}

/** The user's points as the decoder takes them: pixel positions inside the SCALED picture (not the padded square), labels 1 = keep, 0 = remove. */
export function toModelPoints(points: readonly PromptPoint[], rW: number, rH: number): { coords: Float32Array; labels: number[] } {
  const coords = new Float32Array(points.length * 2);
  const labels: number[] = [];
  points.forEach((p, i) => {
    coords[i * 2] = p.x * rW;
    coords[i * 2 + 1] = p.y * rH;
    labels.push(p.keep ? 1 : 0);
  });
  return { coords, labels };
}

/** Index of the best of the decoder's candidate masks (by its own score; the first on a tie). */
export function pickBest(scores: ArrayLike<number>, count = 3): number {
  let best = 0;
  for (let i = 1; i < Math.min(count, scores.length); i++) if (scores[i] > scores[best]) best = i;
  return best;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The decoder's 256 x 256 logits (they cover the padded 1024 square, so the picture is the top-left `rW/4 x rH/4` part) to a mask of
 * `outW x outH`: bilinear on the logits, then sigmoid and a smoothstep around 0.5 so the edge is slightly soft. 0..255.
 */
export function logitsToMask(logits: ArrayLike<number>, rW: number, rH: number, outW: number, outH: number, grid = 256, size = 1024): Uint8Array {
  const k = grid / size;
  const cw = rW * k;
  const ch = rH * k;
  const out = new Uint8Array(outW * outH);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(Math.max(0, Math.ceil(ch) - 1), Math.max(0, ((y + 0.5) / outH) * ch - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(grid - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(Math.max(0, Math.ceil(cw) - 1), Math.max(0, ((x + 0.5) / outW) * cw - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(grid - 1, x0 + 1);
      const fx = sx - x0;
      const l = (logits[y0 * grid + x0] * (1 - fx) + logits[y0 * grid + x1] * fx) * (1 - fy) + (logits[y1 * grid + x0] * (1 - fx) + logits[y1 * grid + x1] * fx) * fy;
      const p = 1 / (1 + Math.exp(-l));
      out[y * outW + x] = Math.round(255 * smoothstep(0.3, 0.7, p));
    }
  }
  return out;
}

// ---- hints for the next frame ---------------------------------------------------------------------------------------------------------

export interface MaskStats {
  /** Pixels at or above the threshold. */
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function maskStats(mask: Uint8Array, w: number, h: number, thresh = 128): MaskStats {
  const s: MaskStats = { area: 0, minX: w, minY: h, maxX: -1, maxY: -1 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x] >= thresh) {
        s.area++;
        if (x < s.minX) s.minX = x;
        if (x > s.maxX) s.maxX = x;
        if (y < s.minY) s.minY = y;
        if (y > s.maxY) s.maxY = y;
      }
  return s;
}

/** Has the subject gone? The mask covers (almost) nothing. */
export function isGone(area: number, w: number, h: number): boolean {
  return area < Math.max(12, 0.0004 * w * h);
}

/** Distance (in pixels, 3-4 chamfer) of every mask pixel to the nearest pixel that is not in the mask; the picture's edge counts as outside. 0 outside. */
export function distanceInside(mask: Uint8Array, w: number, h: number, thresh = 128): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] >= thresh ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4142, at(x + 1, y - 1) + 1.4142);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4142, at(x - 1, y + 1) + 1.4142);
    }
  return d;
}

/**
 * Up to `count` well-inside points of a mask, spread out: the deepest pixel first, then the deepest ones that are far enough from those
 * already chosen (and deep enough to be inside the thick of the subject, not on a thin arm). Normalised 0..1. Deterministic.
 */
export function pickInsidePoints(mask: Uint8Array, w: number, h: number, count = 4, thresh = 128): { x: number; y: number }[] {
  const d = distanceInside(mask, w, h, thresh);
  let top = 0;
  for (let i = 0; i < d.length; i++) if (d[i] > top) top = d[i];
  if (top <= 0) return [];
  const chosen: { px: number; py: number }[] = [];
  const minSep = Math.max(top * 0.45, 0.04 * Math.max(w, h));
  const minDepth = Math.max(1, top * 0.3);
  while (chosen.length < count) {
    let best = -1;
    let bestD = 0;
    for (let i = 0; i < d.length; i++) {
      if (d[i] < minDepth || d[i] <= bestD) continue;
      const px = i % w;
      const py = Math.floor(i / w);
      if (chosen.some((c) => Math.hypot(c.px - px, c.py - py) < minSep)) continue;
      best = i;
      bestD = d[i];
    }
    if (best < 0) break;
    chosen.push({ px: best % w, py: Math.floor(best / w) });
  }
  return chosen.map((c) => ({ x: (c.px + 0.5) / w, y: (c.py + 0.5) / h }));
}

/**
 * The hints for the next frame, from this frame's cutout: a few well-inside points of it (keep), the user's own keep points that still
 * fall in its grown bounding box (the user knows best where the subject is), and the user's remove points that lie outside the cutout.
 * Null when the cutout is gone.
 */
export function buildPrompts(prev: Uint8Array, w: number, h: number, user: readonly PromptPoint[], insideCount = 4): PromptPoint[] | null {
  const s = maskStats(prev, w, h);
  if (isGone(s.area, w, h)) return null;
  const growX = (s.maxX - s.minX + 1) * 0.25 + 0.02 * w;
  const growY = (s.maxY - s.minY + 1) * 0.25 + 0.02 * h;
  const box = { x0: s.minX - growX, x1: s.maxX + 1 + growX, y0: s.minY - growY, y1: s.maxY + 1 + growY };
  const out: PromptPoint[] = pickInsidePoints(prev, w, h, insideCount).map((p) => ({ ...p, keep: true }));
  for (const p of user) {
    const px = p.x * w;
    const py = p.y * h;
    if (p.keep) {
      if (px >= box.x0 && px <= box.x1 && py >= box.y0 && py <= box.y1) out.push({ x: p.x, y: p.y, keep: true });
    } else {
      const ix = Math.min(w - 1, Math.max(0, Math.floor(px)));
      const iy = Math.min(h - 1, Math.max(0, Math.floor(py)));
      if (prev[iy * w + ix] < 128) out.push({ x: p.x, y: p.y, keep: false });
    }
  }
  return out;
}

// ---- tracking plan ---------------------------------------------------------------------------------------------------------------------

export interface TrackLeg {
  /** The frame the hints belong to (decoded straight from the user's points). */
  seed: number;
  dir: 1 | -1;
  /** Frames to walk, in the order they are walked (nearest the seed first). */
  frames: number[];
}

/**
 * Which frames are walked from which seed. Every seed frame is decoded from its own points; from it the walk goes forwards and backwards.
 * Two seeds share the frames between them at the middle (the nearer seed wins), so a frame is never made twice.
 */
export function planTracking(seedFrames: readonly number[], total: number): { seeds: number[]; legs: TrackLeg[] } {
  const seeds = [...new Set(seedFrames.map((f) => Math.min(total - 1, Math.max(0, Math.floor(f)))))].sort((a, b) => a - b);
  const legs: TrackLeg[] = [];
  const range = (a: number, b: number, step: 1 | -1) => {
    const r: number[] = [];
    for (let f = a; step > 0 ? f <= b : f >= b; f += step) r.push(f);
    return r;
  };
  seeds.forEach((s, i) => {
    const next = seeds[i + 1];
    const prev = seeds[i - 1];
    const fwdEnd = next === undefined ? total - 1 : Math.floor((s + next) / 2);
    const backEnd = prev === undefined ? 0 : Math.floor((prev + s) / 2) + 1;
    const fwd = range(s + 1, fwdEnd, 1);
    const back = range(s - 1, backEnd, -1);
    if (fwd.length) legs.push({ seed: s, dir: 1, frames: fwd });
    if (back.length) legs.push({ seed: s, dir: -1, frames: back });
  });
  return { seeds, legs };
}

/** [3, 4, 5, 9] to [[3, 5], [9, 9]]. */
export function toRanges(frames: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const f of [...frames].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && f === last[1] + 1) last[1] = f;
    else out.push([f, f]);
  }
  return out;
}
