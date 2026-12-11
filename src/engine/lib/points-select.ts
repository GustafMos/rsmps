/**
 * Picking some of the points. A pick is a per-point number 0..1 stored on the points under a name (default `selected`):
 * 1 = picked, 0 = not picked, in between = a soft edge. Select Points writes it; the nodes that change points can be told to touch
 * only the picked ones ("Only selected points") and scale their effect by the number. Pure functions, no GPU.
 */
import type { PointAttr, PointsValue } from '../types';
import { hash01, withAttr } from './points-ops';
import { defaultPointSize, pointsBounds } from './points';

export const SELECTED = 'selected';

export type PickRule = 'ball' | 'box' | 'random' | 'value' | 'mask' | 'facing' | 'nth' | 'height';
export type PickHow = 'replace' | 'add' | 'subtract' | 'overlap';

export interface PickOptions {
  rule: PickRule;
  how: PickHow;
  flip: boolean;
  /** 0 = hard edge, up to 1 = the edge fades over about the whole size of the rule. */
  soft: number;
  /** Centre of the ball or box, from the middle of the points, 1 = as far as the points reach. */
  centre: [number, number, number];
  /** Ball radius, in units of how far the points reach. */
  radius: number;
  /** Box half sizes, in the same units. */
  box: [number, number, number];
  share: number;
  seed: number;
  attr: string;
  above: boolean;
  number: number;
  direction: [number, number, number];
  spread: number;
  every: number;
  top: boolean;
  /** The mask, as straight bytes (value in red) with its size; only for rule 'mask'. */
  mask?: { data: ArrayLike<number>; width: number; height: number } | null;
  /** Name of the value written and (for add / take away / overlap) read. */
  name: string;
}

export const DEFAULT_PICK: PickOptions = {
  rule: 'ball', how: 'replace', flip: false, soft: 0, centre: [0.35, 0.35, 0.35], radius: 0.5, box: [0.5, 0.5, 0.5], share: 0.3, seed: 1, attr: 'size', above: true,
  number: 0.1, direction: [0, 1, 0], spread: 60, every: 4, top: true, mask: null, name: SELECTED,
};

const smooth = (t: number): number => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c); };

/** 0..1 from a signed measure `m` (positive = inside) and the width `w` over which the edge fades (0 = hard). */
const edge = (m: number, w: number): number => (w > 1e-9 ? smooth(m / w * 0.5 + 0.5) : m >= 0 ? 1 : 0);

/** What a rule picks, before the combine / flip step. */
export function rulePick(pv: PointsValue, o: PickOptions): Float32Array {
  const n = pv.count, P = pv.P, out = new Float32Array(n);
  const soft = Math.max(0, Math.min(1, o.soft));
  const bb = pointsBounds(pv);
  const R = Math.max(bb.radius, 1e-6);
  switch (o.rule) {
    case 'ball': {
      const cx = bb.center[0] + o.centre[0] * R, cy = bb.center[1] + o.centre[1] * R, cz = bb.center[2] + o.centre[2] * R;
      const r = Math.max(0, o.radius) * R;
      for (let i = 0; i < n; i++) out[i] = edge(r - Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy, P[i * 3 + 2] - cz), soft * r);
      break;
    }
    case 'box': {
      const cx = bb.center[0] + o.centre[0] * R, cy = bb.center[1] + o.centre[1] * R, cz = bb.center[2] + o.centre[2] * R;
      const hx = Math.max(0, o.box[0]) * R, hy = Math.max(0, o.box[1]) * R, hz = Math.max(0, o.box[2]) * R;
      const w = soft * Math.min(hx, hy, hz);
      for (let i = 0; i < n; i++) {
        const m = Math.min(hx - Math.abs(P[i * 3] - cx), hy - Math.abs(P[i * 3 + 1] - cy), hz - Math.abs(P[i * 3 + 2] - cz));
        out[i] = edge(m, w);
      }
      break;
    }
    case 'random':
      for (let i = 0; i < n; i++) out[i] = hash01(i, o.seed | 0) < o.share ? 1 : 0;
      break;
    case 'value': {
      const a = pv.attrs[o.attr];
      if (!a) break;
      const s = a.size;
      let lo = Infinity, hi = -Infinity;
      if (soft > 0) for (let i = 0; i < n; i++) { const v = a.data[i * s]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const w = soft * Math.max(hi - lo, 0);
      for (let i = 0; i < n; i++) { const v = a.data[i * s]; out[i] = edge(o.above ? v - o.number : o.number - v, w); }
      break;
    }
    case 'mask': {
      const m = o.mask;
      if (!m || m.width < 1 || m.height < 1) break;
      const unit = 4 / m.width;
      for (let i = 0; i < n; i++) {
        const px = Math.floor(P[i * 3] / unit + m.width / 2), py = Math.floor(m.height / 2 - P[i * 3 + 1] / unit);
        if (px < 0 || py < 0 || px >= m.width || py >= m.height) continue;
        const v = m.data[(py * m.width + px) * 4] / 255;
        out[i] = soft > 0 ? smooth((v - 0.5) / soft * 0.5 + 0.5) : v >= 0.5 ? 1 : 0;
      }
      break;
    }
    case 'facing': {
      const N = pv.attrs.N;
      if (!N || N.size < 3) break;
      const l = Math.hypot(...o.direction) || 1;
      const dx = o.direction[0] / l, dy = o.direction[1] / l, dz = o.direction[2] / l;
      const cut = Math.cos((Math.min(180, Math.max(0, o.spread)) * Math.PI) / 180);
      const s = N.size;
      for (let i = 0; i < n; i++) {
        const nx = N.data[i * s], ny = N.data[i * s + 1], nz = N.data[i * s + 2];
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-9) continue;
        out[i] = edge((nx * dx + ny * dy + nz * dz) / nl - cut, soft);
      }
      break;
    }
    case 'nth': {
      const k = Math.max(1, Math.round(o.every));
      for (let i = 0; i < n; i++) out[i] = i % k === 0 ? 1 : 0;
      break;
    }
    case 'height': {
      const range = bb.max[1] - bb.min[1];
      const share = Math.min(1, Math.max(0, o.share));
      const cut = o.top ? bb.max[1] - share * range : bb.min[1] + share * range;
      for (let i = 0; i < n; i++) out[i] = edge(o.top ? P[i * 3 + 1] - cut : cut - P[i * 3 + 1], soft * range);
      break;
    }
  }
  return out;
}

/** Read the first number of a named value per point, or null when the points have no such value. */
export function pickValues(pv: PointsValue, name: string): Float32Array | null {
  const a = pv.attrs[name || SELECTED];
  if (!a || a.size < 1) return null;
  if (a.size === 1) return a.data;
  const out = new Float32Array(pv.count);
  for (let i = 0; i < pv.count; i++) out[i] = a.data[i * a.size];
  return out;
}

/** Combine the rule's pick with what was picked before, then flip. Returns the new numbers. */
export function combinePick(rule: Float32Array, before: Float32Array | null, how: PickHow, flip: boolean): Float32Array {
  const n = rule.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rule[i], b = before ? before[i] : 0;
    let v: number;
    switch (how) {
      case 'add': v = Math.max(b, r); break;
      case 'subtract': v = b * (1 - r); break;
      case 'overlap': v = Math.min(b, r); break;
      default: v = r;
    }
    out[i] = flip ? 1 - v : v;
  }
  return out;
}

/** Select Points: the points with the pick written under `o.name`. */
export function selectPoints(pv: PointsValue, o: PickOptions): { points: PointsValue; picked: number } {
  const before = o.how === 'replace' ? null : pickValues(pv, o.name);
  const sel = combinePick(rulePick(pv, o), before, o.how, o.flip);
  let picked = 0;
  for (let i = 0; i < sel.length; i++) if (sel[i] >= 0.5) picked++;
  return { points: withAttr(pv, o.name || SELECTED, { size: 1, data: sel }), picked };
}

/**
 * The picture of a pick: points the user picked bright (accent blue), the rest dim grey, picked ones a little bigger.
 * Returns a copy; the points that go on down the wire are untouched.
 */
export function previewOfPick(pv: PointsValue, sel: Float32Array): PointsValue {
  const n = pv.count;
  const Cd = new Float32Array(n * 4), size = new Float32Array(n);
  const base = pv.attrs.size && pv.attrs.size.size === 1 ? pv.attrs.size.data : null;
  const d = base ? 0 : defaultPointSize(pv);
  for (let i = 0; i < n; i++) {
    const w = Math.min(1, Math.max(0, sel[i]));
    // dim grey -> accent #4f66f2 -> a lighter blue at full pick so it stands out on a dark and a light picture
    Cd[i * 4] = 0.42 + (0.31 - 0.42) * w;
    Cd[i * 4 + 1] = 0.42 + (0.4 - 0.42) * w;
    Cd[i * 4 + 2] = 0.44 + (0.95 - 0.44) * w;
    Cd[i * 4 + 3] = 0.45 + 0.55 * w;
    size[i] = (base ? base[i] : d) * (0.8 + 0.5 * w);
  }
  const { key: _k, gpu: _g, ...rest } = pv;
  return { ...rest, attrs: { ...pv.attrs, Cd: { size: 4, data: Cd }, size: { size: 1, data: size } } };
}

/* ------------------------------------------------------------------------------------------ */
/* "Only selected points" for the nodes that change points                                       */
/* ------------------------------------------------------------------------------------------ */

/**
 * Keeps the effect of a node on picked points only. `before` is what came in, `after` what the node made from it (same points).
 * Positions and every value the node changed are mixed by the pick: 0 = as before (exactly, bit for bit), 1 = as after, between = part way.
 * With no pick on the points (no value of that name) the node is not limited: `after` comes back.
 */
export function limitToPicked(before: PointsValue, after: PointsValue, name: string): PointsValue {
  const w = pickValues(before, name);
  if (!w || before.count !== after.count) return after;
  const n = before.count;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = w[i];
    for (let c = 0; c < 3; c++) {
      const a = before.P[i * 3 + c], b = after.P[i * 3 + c];
      P[i * 3 + c] = t <= 0 ? a : t >= 1 ? b : a + (b - a) * t;
    }
  }
  const attrs: Record<string, PointAttr> = { ...after.attrs };
  for (const k of Object.keys(after.attrs)) {
    const a = after.attrs[k], b = before.attrs[k];
    if (a === b || k === name) continue;
    const s = a.size, data = new Float32Array(n * s);
    const fill = b && b.size === s ? null : k === 'Cd' && s === 4 ? 1 : k === 'size' && s === 1 ? defaultPointSize(before) : 0;
    for (let i = 0; i < n; i++) {
      const t = w[i];
      for (let c = 0; c < s; c++) {
        const x = fill === null ? b!.data[i * s + c] : fill, y = a.data[i * s + c];
        data[i * s + c] = t <= 0 ? x : t >= 1 ? y : x + (y - x) * t;
      }
    }
    attrs[k] = { size: s, data };
  }
  // the pick itself and the other values the node did not touch come from `before`, so unpicked points are identical
  const out: PointsValue = { kind: 'points', count: n, P, attrs };
  if (after.tris) out.tris = after.tris;
  if (after.from) out.from = after.from;
  return out;
}

/** Plain-words parameters shared by every node that can be limited to picked points. */
export const onlySelectedParams = {
  onlySelected: { type: 'bool' as const, default: false, label: 'Only selected', advanced: true, hint: 'On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are.' },
  selectName: { type: 'string' as const, default: SELECTED, label: 'Selection name', advanced: true, hint: 'Which pick to use, when you made more than one with Select Points. Normally leave it as it is.', visibleIf: (p: Record<string, unknown>) => !!p.onlySelected },
};

/** Summary tail for a node with the checkbox ticked. */
export const onlySelectedNote = (p: Record<string, unknown>): string => (p.onlySelected ? ' · only selected points' : '');
