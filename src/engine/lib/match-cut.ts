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

export const cutCount = (duration: number, hold: number): number => Math.max(1, Math.ceil(duration / Math.max(0.01, hold) - 1e-6));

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
