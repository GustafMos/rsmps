/**
 * Match Cut's timing and alignment (pure): which picture each cut shows (the Match curve), and where a picture goes so that its
 * pattern lands in one place.
 */
import type { CurveValue } from '../types';
import { evalCurve } from './util-curve';
import type { Match } from './match-find';

export type CurvePreset = 'strong-weak' | 'weak-strong' | 'peak' | 'zigzag' | 'custom';

/** How strong a match the cut at position `x` (0..1 of the project) wants: 1 = the strongest. */
export function wantedStrength(preset: CurvePreset, x: number, cycles: number, custom: CurveValue): number {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  if (preset === 'weak-strong') return clamp(x);
  if (preset === 'peak') return clamp(1 - Math.abs(2 * x - 1));
  if (preset === 'zigzag') {
    // starts strong, goes weak and back once per cycle
    const u = x * Math.max(1, cycles);
    return clamp(Math.abs(2 * (u - Math.floor(u)) - 1));
  }
  if (preset === 'custom') return clamp(evalCurve(custom, x));
  return clamp(1 - x);
}

/** How many cuts fill the project. The slack covers a length stored to six decimals (7 frames at 24 fps is 0.291667 s). */
export const cutCount = (duration: number, hold: number): number => Math.max(1, Math.ceil(duration / Math.max(0.001, hold) - 1e-3));

/** Each score's place among all of them, 0..1 (weakest 0, strongest 1; equal scores keep list order). */
export function rankStrength(scores: readonly number[]): number[] {
  const order = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b] || b - a);
  const out = new Array<number>(scores.length).fill(1);
  if (scores.length > 1) order.forEach((i, rank) => (out[i] = rank / (scores.length - 1)));
  return out;
}

/**
 * The candidate of each cut. With enough pictures: the unused one whose strength is closest to what the curve wants there. With more
 * cuts than pictures they come round again, all used before any repeats: in each full round the cuts that want the most get the
 * strongest, so every round follows the curve's shape. The same picture never shows in two cuts running (when there is a choice).
 */
export function orderCuts(scores: readonly number[], cuts: number, want: (x: number) => number): number[] {
  const n = scores.length;
  if (!n) return [];
  const rank = rankStrength(scores);
  const wants = Array.from({ length: cuts }, (_, c) => want(cuts > 1 ? c / (cuts - 1) : 0));
  const byStrength = rank.map((_, i) => i).sort((a, b) => rank[b] - rank[a]);
  const out: number[] = [];
  while (out.length < cuts) {
    const from = out.length;
    const prev = out[from - 1];
    if (cuts > n && cuts - from >= n) {
      const slots = Array.from({ length: n }, (_, k) => k).sort((a, b) => wants[from + b] - wants[from + a] || a - b);
      const round = new Array<number>(n);
      slots.forEach((slot, k) => (round[slot] = byStrength[k]));
      if (n > 1 && round[0] === prev) [round[0], round[1]] = [round[1], round[0]];
      out.push(...round);
      continue;
    }
    // the last (or only) round, not all of them needed: the closest unused one, cut by cut
    const used = new Uint8Array(n);
    for (let c = from; c < cuts; c++) {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (used[i] || (i === out[c - 1] && c === from && n > 1)) continue;
        const d = Math.abs(rank[i] - wants[c]);
        if (d < bestD - 1e-9) {
          bestD = d;
          best = i;
        }
      }
      used[best] = 1;
      out.push(best);
    }
  }
  return out;
}

export interface Placement {
  /** Frame pixels per source pixel. */
  scale: number;
  /** Radians, clockwise on screen. */
  turn: number;
  /** The pattern's centre in the frame and in the source picture, pixels. */
  spot: [number, number];
  mid: [number, number];
}

export interface AlignOptions {
  /** Where the pattern goes, fractions of the frame. */
  x: number;
  y: number;
  /** Pattern size as a fraction of the frame height. */
  size: number;
  level: boolean;
  /** Extra turn, radians. */
  spin: number;
}

/** Most a picture is ever enlarged (a speck of a pattern must not become the whole frame's blur). */
export const MAX_ENLARGE = 40;

export function placement(m: Match, srcW: number, srcH: number, frameW: number, frameH: number, o: AlignOptions): Placement {
  const scale = Math.min(MAX_ENLARGE, (o.size * frameH) / Math.max(1e-6, m.size * srcH));
  return { scale, turn: (o.level ? -m.angle : 0) + o.spin, spot: [o.x * frameW, o.y * frameH], mid: [m.cx * srcW, m.cy * srcH] };
}

/** The source pixel seen at frame pixel `(x, y)` (what the shader does; here for tests). */
export function sourcePoint(p: Placement, x: number, y: number): [number, number] {
  const dx = x - p.spot[0];
  const dy = y - p.spot[1];
  const c = Math.cos(p.turn);
  const s = Math.sin(p.turn);
  return [(c * dx + s * dy) / p.scale + p.mid[0], (-s * dx + c * dy) / p.scale + p.mid[1]];
}

/** Cells a side of the small color picture that says how a match looks. */
const LOOK = 4;

/** The colors around a match as a small grid (values 0..1), for telling how alike two pictures are. */
export function lookOf(rgba: Uint8ClampedArray, width: number, height: number, m: Match): number[] {
  const side = Math.max(2, m.size * height * 1.5);
  const out: number[] = [];
  for (let gy = 0; gy < LOOK; gy++)
    for (let gx = 0; gx < LOOK; gx++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const x = Math.min(width - 1, Math.max(0, Math.floor(m.cx * width + ((gx + (sx + 0.5) / 4) / LOOK - 0.5) * side)));
          const y = Math.min(height - 1, Math.max(0, Math.floor(m.cy * height + ((gy + (sy + 0.5) / 4) / LOOK - 0.5) * side)));
          const o = (y * width + x) * 4;
          for (let c = 0; c < 3; c++) sum[c] += rgba[o + c];
        }
      for (let c = 0; c < 3; c++) out.push(Math.round((sum[c] / (16 * 255)) * 1000) / 1000);
    }
  return out;
}

export interface Alike {
  look?: number[];
  size: number;
  angle: number;
}

/** How different two matches look: 0 = the same. Colors count most, then how big the pattern is and how it is tilted. */
export function unlikeness(a: Alike, b: Alike): number {
  let color = 0;
  const n = Math.min(a.look?.length ?? 0, b.look?.length ?? 0);
  for (let i = 0; i < n; i++) color += Math.abs(a.look![i] - b.look![i]) / n;
  const turn = Math.abs(Math.atan2(Math.sin(a.angle - b.angle), Math.cos(a.angle - b.angle)));
  return color + 0.15 * Math.abs(Math.log(Math.max(1e-3, a.size) / Math.max(1e-3, b.size))) + (0.1 * turn) / Math.PI;
}

/**
 * The cuts from a first picture to a target picture, each step looking a bit less like the first and more like the target. With
 * only one of the two (the other is -1) the run starts there, or ends there. More pictures than cuts: evenly picked ones, both ends
 * kept. Fewer: each is held for more than one cut.
 */
export function gradientOrder(shots: readonly Alike[], first: number, target: number, cuts: number): number[] {
  const place = (i: number): number => {
    const a = first >= 0 ? unlikeness(shots[i], shots[first]) : 0;
    const b = target >= 0 ? unlikeness(shots[i], shots[target]) : 0;
    if (first < 0) return -b;
    if (target < 0) return a;
    return a + b > 0 ? a / (a + b) : 0.5;
  };
  const between = shots
    .map((_, i) => i)
    .filter((i) => i !== first && i !== target)
    .map((i) => ({ i, at: place(i) }))
    .sort((x, y) => x.at - y.at || x.i - y.i)
    .map((x) => x.i);
  const path = [...(first >= 0 ? [first] : []), ...between, ...(target >= 0 && target !== first ? [target] : [])];
  if (cuts <= 1) return path.slice(0, 1);
  return Array.from({ length: cuts }, (_, c) => path[Math.round((c * (path.length - 1)) / (cuts - 1))]);
}
