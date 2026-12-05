import { computeBounds, type ParsedModel } from '../gen-model';
import { hash01, windClock, type WindClock } from './tree-gen';

/**
 * Procedural grass (the Grass node): a clump of curved, tapered blades (or fern fronds) standing on y = 0, centred on the origin, in metres.
 * Everything is a pure function of the numbers in a GrassShape + GrassLook: same numbers = same clump (seeded random numbers, no Math.random).
 * Every vertex also stores how far up its blade it is (`frac`, 0 root .. 1 tip) and a sway phase, so Wind only needs to move vertices
 * (`swayPositions`); counts and triangles never change. Wind turns whole cycles per loop (the shared windClock), so it loops.
 *
 * The small mesh builder, colour helpers and the sway function here are shared with the Flowers node (flowers-gen.ts).
 */

export { windClock };
export type { WindClock };

export type Rgb = [number, number, number];
export type V3 = [number, number, number];

export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Seeded random numbers (mulberry32). */
export function seeded(seed: number): () => number {
  let a = (Math.imul(Math.floor(seed) | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const sameColor = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

export function rgbToHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}
export function hslToRgb([h, s, l]: Rgb): Rgb {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
/** Shift a colour's hue (turns), saturation and lightness (factors). */
export function shiftColor(c: readonly number[], hue: number, sat: number, light: number): Rgb {
  const [h, s, l] = rgbToHsl([c[0], c[1], c[2]]);
  return hslToRgb([(h + hue + 1) % 1, clamp01(s * sat), clamp01(l * light)]);
}
export const mixRgb = (a: readonly number[], b: readonly number[], t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// ---------------------------------------------------------------- mesh builder

export interface BuiltMesh {
  mesh: ParsedModel;
  /** Per vertex: how far up its plant it is (0..1), for the wind. */
  frac: Float32Array;
  /** Per vertex: sway phase (radians), so neighbouring plants do not move in step. */
  phase: Float32Array;
}

export class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  frac: number[] = [];
  phase: number[] = [];
  idx: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }
  get triangles(): number {
    return this.idx.length / 3;
  }
  vert(p: V3, n: V3, uv: [number, number], rgb: readonly number[], frac: number, phase: number): number {
    const i = this.count;
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.uv.push(uv[0], uv[1]);
    this.col.push(Math.round(clamp01(rgb[0]) * 255), Math.round(clamp01(rgb[1]) * 255), Math.round(clamp01(rgb[2]) * 255), 255);
    this.frac.push(frac);
    this.phase.push(phase);
    return i;
  }
  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }
  build(alphaMode: 'opaque' | 'mask'): BuiltMesh {
    const positions = new Float32Array(this.pos);
    const indices = new Uint32Array(this.idx);
    const mesh: ParsedModel = {
      positions,
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      colors: new Uint8Array(this.col),
      indices,
      groups: [{ start: 0, count: indices.length, material: 0 }],
      materials: [{ baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode, alphaCutoff: 0.5, texture: null }],
      bounds: positions.length ? computeBounds(positions) : { min: [0, 0, 0], max: [0, 0, 0] },
      vertexCount: positions.length / 3,
      triangleCount: indices.length / 3,
      hasUVs: true,
      hasColors: true,
      notes: [],
    };
    return { mesh, frac: new Float32Array(this.frac), phase: new Float32Array(this.phase) };
  }
}

/** Remember the last `max` results of `make` by key (least recently used goes first). */
export function remember<T>(map: Map<string, T>, key: string, max: number, make: () => T): T {
  const hit = map.get(key);
  if (hit !== undefined) {
    map.delete(key);
    map.set(key, hit);
    return hit;
  }
  const v = make();
  map.set(key, v);
  while (map.size > max) map.delete(map.keys().next().value as string);
  return v;
}

// ---------------------------------------------------------------- wind

/**
 * The swaying positions at one moment: every vertex leans in the wind by its frac squared (the root stays put), each plant on its own phase.
 * `wind` is 0..10 (0 returns the still positions); `height` is the plant's height in metres.
 */
export function swayPositions(still: Float32Array, frac: Float32Array, phase: Float32Array, height: number, wind: number, clock: WindClock): Float32Array {
  if (wind <= 0) return still;
  const amp = (wind / 10) * 0.3 * height;
  const a1 = clock.angle(0.35), a2 = clock.angle(0.8) + 1.3, a3 = clock.angle(1.6), a4 = clock.angle(0.5) + 0.7;
  const out = new Float32Array(still.length);
  for (let i = 0, n = still.length / 3; i < n; i++) {
    const f = frac[i] * frac[i];
    const ph = phase[i];
    // a steady push in the wind's direction, a gust travelling over the patch, and a quick small flutter
    const along = 0.45 + 0.4 * Math.sin(a1 + ph * 0.6) + 0.18 * Math.sin(a2 + ph * 1.7);
    const across = 0.22 * Math.sin(a4 + ph * 0.9) + 0.06 * Math.sin(a3 + ph * 2.3);
    const dx = amp * f * along;
    const dz = amp * f * across;
    out[i * 3] = still[i * 3] + dx;
    out[i * 3 + 1] = still[i * 3 + 1] - 0.5 * (dx * dx + dz * dz) / Math.max(0.05, height);
    out[i * 3 + 2] = still[i * 3 + 2] + dz;
  }
  return out;
}

/** A mesh with new positions (same everything else); `bounds` stays the still plant's so a scene's camera does not shake. */
export function withPositions(mesh: ParsedModel, positions: Float32Array, liveKey: string): ParsedModel {
  return { ...mesh, positions, liveKey };
}

// ---------------------------------------------------------------- grass

export type GrassKind = 'lawn' | 'meadow' | 'dry' | 'reeds' | 'fern';
export const GRASS_KINDS: readonly GrassKind[] = ['lawn', 'meadow', 'dry', 'reeds', 'fern'];
export type GrassDetail = 'low' | 'normal' | 'high';

interface KindDef {
  /** Height in metres when Height is left at 0. */
  height: number;
  /** Blades (fronds) at Thickness 0.5. */
  count: number;
  /** Blade width in metres at the root. */
  width: number;
  /** How much the blades lean over (1 = this much). */
  bend: number;
  /** Extra segments along each blade. */
  segs: number;
  /** Root, tip colours when the user left the colours at their defaults. */
  root: readonly number[];
  tip: readonly number[];
}

export const DEFAULT_GRASS_COLOR: readonly number[] = [0.2, 0.45, 0.12, 1];
export const DEFAULT_TIP_COLOR: readonly number[] = [0.58, 0.78, 0.28, 1];

export const KIND_DEFS: Record<GrassKind, KindDef> = {
  lawn: { height: 0.09, count: 420, width: 0.006, bend: 0.4, segs: 0, root: [0.12, 0.36, 0.08, 1], tip: [0.42, 0.7, 0.2, 1] },
  meadow: { height: 0.6, count: 130, width: 0.014, bend: 0.95, segs: 0, root: DEFAULT_GRASS_COLOR, tip: DEFAULT_TIP_COLOR },
  dry: { height: 0.5, count: 110, width: 0.011, bend: 1.35, segs: 0, root: [0.5, 0.38, 0.15, 1], tip: [0.88, 0.76, 0.42, 1] },
  reeds: { height: 1.8, count: 40, width: 0.032, bend: 0.4, segs: 1, root: [0.22, 0.36, 0.12, 1], tip: [0.62, 0.62, 0.3, 1] },
  fern: { height: 0.7, count: 9, width: 1, bend: 1, segs: 0, root: [0.08, 0.3, 0.1, 1], tip: [0.36, 0.64, 0.22, 1] },
};

export const grassKindOf = (v: unknown): GrassKind => (GRASS_KINDS.includes(v as GrassKind) ? (v as GrassKind) : 'meadow');

/** The colours to grow with: the user's own if they changed them, otherwise the kind's own. */
export function grassColors(kind: GrassKind, root: readonly number[], tip: readonly number[]): { root: readonly number[]; tip: readonly number[] } {
  const k = KIND_DEFS[kind];
  return { root: sameColor(root, DEFAULT_GRASS_COLOR) ? k.root : root, tip: sameColor(tip, DEFAULT_TIP_COLOR) ? k.tip : tip };
}

/** Everything that decides the SHAPE of one clump (a cache key). */
export interface GrassShape {
  kind: GrassKind;
  seed: number;
  /** Metres; 0 = the kind's own. */
  height: number;
  /** Footprint diameter in metres. */
  patch: number;
  /** 0..1 how many blades. */
  thickness: number;
  /** Multiplier of the kind's own blade width. */
  width: number;
  /** Multiplier of the kind's own lean. */
  bend: number;
  detail: GrassDetail;
}

export interface GrassLook {
  root: readonly number[];
  tip: readonly number[];
  /** A picture colours the blades: only brightness is jittered. */
  picture: boolean;
  /** 0..1 */
  variety: number;
  variant: number;
}

const MAX_TRIS: Record<GrassDetail, number> = { low: 1800, normal: 4000, high: 8000 };
const SEGS: Record<GrassDetail, number> = { low: 2, normal: 3, high: 4 };
const COUNT_FACTOR: Record<GrassDetail, number> = { low: 0.6, normal: 1, high: 1.4 };

export const effectiveHeight = (s: Pick<GrassShape, 'kind' | 'height'>): number => (s.height > 0 ? s.height : KIND_DEFS[s.kind].height);

export function grassKey(s: GrassShape, l: GrassLook): string {
  return [s.kind, s.seed, s.height, s.patch, s.thickness, s.width, s.bend, s.detail, l.root.join(','), l.tip.join(','), l.picture ? 1 : 0, l.variety, l.variant].join('|');
}

export function buildGrass(s: GrassShape, look: GrassLook): BuiltMesh {
  const def = KIND_DEFS[s.kind];
  const rnd = seeded(s.seed * 7919 + 13);
  const H = effectiveHeight(s);
  const R = Math.max(0.01, s.patch / 2);
  const b = new MeshBuilder();
  // a colour shift per blade: lightness and a touch of hue, scaled by Color variety
  const bladeColor = (t: number, j: number): Rgb => {
    if (look.picture) {
      const k = clamp01(0.9 + (j - 0.5) * 0.3 * look.variety * 2);
      return [k, k, k];
    }
    const base = mixRgb(look.root, look.tip, Math.pow(t, 0.9));
    return shiftColor(base, (j - 0.5) * 0.04 * look.variety, 1, 1 + (j - 0.5) * 0.5 * look.variety);
  };
  const place = (): [number, number] => {
    const a = rnd() * Math.PI * 2;
    const r = R * Math.sqrt(rnd());
    return [Math.cos(a) * r, Math.sin(a) * r];
  };

  if (s.kind === 'fern') {
    const S = { low: 6, normal: 11, high: 15 }[s.detail];
    const n = Math.max(3, Math.round(def.count * (0.35 + 1.3 * s.thickness) * COUNT_FACTOR[s.detail]));
    for (let f = 0; f < n; f++) {
      const az = ((f + rnd() * 0.6) / n) * Math.PI * 2;
      const dir: V3 = [Math.cos(az), 0, Math.sin(az)];
      const side: V3 = [-dir[1] * 0 - dir[2], 0, dir[0]];
      const len = H * (0.75 + rnd() * 0.4);
      const j = rnd();
      const phase = az * 0.5 + j * 2;
      let p: V3 = [dir[0] * R * 0.12 * rnd(), 0, dir[2] * R * 0.12 * rnd()];
      const th0 = 0.25 + rnd() * 0.35;
      const th1 = (0.9 + rnd() * 0.5) * s.bend;
      const leafLen = H * 0.14 * s.width * (0.85 + rnd() * 0.3);
      const pts: V3[] = [p];
      for (let i = 0; i < S; i++) {
        const th = th0 + th1 * ((i + 0.5) / S);
        p = add3(p, add3(mul3(dir, (Math.sin(th) * len) / S), [0, (Math.cos(th) * len) / S, 0]));
        pts.push(p);
      }
      const ymax = Math.max(1e-4, ...pts.map((q) => q[1]));
      const up: V3 = [0, 1, 0];
      const vx = (q: V3, t: number, u: number): number => {
        const c = bladeColor(t, j);
        return b.vert(q, norm3(add3(up, mul3(dir, 0.3))), [0.5 + q[0] / (2 * R) * 0.5 + u * 0.02, 1 - clamp01(q[1] / ymax)], c, clamp01(q[1] / Math.max(ymax, 1e-4)), phase);
      };
      const ribIdx = pts.map((q, i) => vx(q, i / S, 0));
      for (let i = 0; i < S; i++) {
        const t = (i + 0.5) / S;
        const ll = leafLen * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) ** 0.8;
        const mid = mul3(add3(pts[i], pts[i + 1]), 0.5);
        for (const sg of [-1, 1]) {
          const tip = add3(add3(mid, mul3(side, sg * ll)), [0, -ll * 0.35, 0]);
          tip[1] = Math.max(0, tip[1]);
          const ti = vx(tip, (i + 0.5) / S, sg);
          if (sg > 0) b.tri(ribIdx[i], ribIdx[i + 1], ti);
          else b.tri(ribIdx[i], ti, ribIdx[i + 1]);
        }
      }
    }
    return b.build('opaque');
  }

  const segs = SEGS[s.detail] + def.segs;
  const trisPer = 2 * segs - 1;
  const want = Math.round(def.count * (0.25 + 1.5 * s.thickness) * COUNT_FACTOR[s.detail]);
  const n = Math.max(3, Math.min(want, Math.floor(MAX_TRIS[s.detail] / trisPer)));
  for (let k = 0; k < n; k++) {
    const [rx, rz] = place();
    const hb = H * (0.6 + 0.4 * rnd()) * (s.kind === 'lawn' ? 0.8 + 0.2 * rnd() : 1);
    const az = rnd() * Math.PI * 2;
    const dir: V3 = [Math.cos(az), 0, Math.sin(az)];
    const lean = Math.min(1.7, s.bend * def.bend * (0.35 + 0.65 * rnd()));
    const face = az + Math.PI / 2 + (rnd() - 0.5) * 1.0;
    const side: V3 = [Math.cos(face), 0, Math.sin(face)];
    const w0 = (def.width * s.width * (0.75 + 0.5 * rnd())) / 2;
    const j = rnd();
    const phase = rx * 6 + rz * 4.5 + j * 1.2;
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const off = hb * lean * 0.6 * t * t;
      const y = hb * (t - 0.25 * lean * t * t);
      const c: V3 = [rx + dir[0] * off, y, rz + dir[2] * off];
      const tangent = norm3([dir[0] * hb * lean * 1.2 * t, hb * (1 - 0.5 * lean * t), dir[2] * hb * lean * 1.2 * t]);
      const nn = norm3(add3(norm3(cross3(side, tangent)), [0, 0.7, 0]));
      const col = bladeColor(t, j);
      const u = 0.5 + rx / (2 * R);
      if (i < segs) {
        const w = w0 * Math.pow(1 - t, 0.7);
        idx.push(b.vert(add3(c, mul3(side, -w)), nn, [u - 0.01, 1 - t], col, t, phase), b.vert(add3(c, mul3(side, w)), nn, [u + 0.01, 1 - t], col, t, phase));
      } else {
        idx.push(b.vert(c, nn, [u, 0], col, 1, phase));
      }
    }
    for (let i = 0; i < segs - 1; i++) {
      const a = idx[i * 2], bb = idx[i * 2 + 1], c = idx[i * 2 + 2], d = idx[i * 2 + 3];
      b.tri(a, bb, d);
      b.tri(a, d, c);
    }
    const last = (segs - 1) * 2;
    b.tri(idx[last], idx[last + 1], idx[last + 2]);
  }
  return b.build('opaque');
}

const grassCache = new Map<string, BuiltMesh>();
/** Build a clump, or take the one built before with the same numbers. */
export function getGrass(s: GrassShape, look: GrassLook): BuiltMesh {
  return remember(grassCache, grassKey(s, look), 40, () => buildGrass(s, look));
}
export const clearGrassCache = (): void => grassCache.clear();

/** Slightly different colours for each Variant (variant 0 keeps the colours as chosen). */
export function variantLook(root: readonly number[], tip: readonly number[], variant: number, variety: number): { root: Rgb; tip: Rgb } {
  if (variant <= 0 || variety <= 0) return { root: [root[0], root[1], root[2]], tip: [tip[0], tip[1], tip[2]] };
  const hue = (hash01(variant * 101 + 3) - 0.5) * 0.08 * variety;
  const light = 1 + (hash01(variant * 29 + 7) - 0.5) * 0.5 * variety;
  return { root: shiftColor(root, hue, 1, light), tip: shiftColor(tip, hue, 1, light) };
}
