/**
 * Copy to Points: a copy of a 3D model on every point. Pure maths, no GPU.
 *
 * The 3D Scene already draws parts that share ONE mesh object (and Material and shading) as a single instanced draw, with each part's
 * own matrix and tint riding in a buffer (see "GPU instancing" in model-render.ts). So a copy here is NOT new geometry: it is one
 * ModelPart per part of the shape, pointing at the very same `mesh` object, with its own matrix and tint. 100,000 copies cost 100,000
 * small part records, not 100,000 meshes.
 *
 * A shape is measured once: its longest side is scaled to 1 and its middle (or bottom) put at the origin. A copy then needs only
 * position, a turn that points the shape's up (+y) along the point's direction, and a size.
 */
import type { ModelPart, ModelValue, PointsValue } from '../types';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { defaultPointSize, pointsBounds } from './points';
import { hash01 } from './points-ops';
import { pickValues } from './points-select';

/** Most copies one node puts out (each is one part per part of the shape). */
export const MAX_COPIES = 100_000;
/** Most part records in all (copies x parts of the shape), so a many-part shape cannot run away. */
export const MAX_COPY_PARTS = 300_000;

export type Aim = 'direction' | 'upright' | 'random';
export type Which = 'random' | 'turn';
export type Sit = 'middle' | 'bottom';

export interface CopyOptions {
  /** Multiplier on every copy's size (1 = the point's size). */
  size: number;
  aim: Aim;
  which: Which;
  sit: Sit;
  /** Use the points' own colours (Cd) when they have them. */
  useColours: boolean;
  /** 0..1: how much the size varies per copy (0.3 = up to 30% bigger or smaller). */
  sizeSpread: number;
  /** Degrees: each copy turns a random amount up to this about its direction. */
  turnSpread: number;
  seed: number;
  /** Name of the pick (Group Points) to limit copies to, or null for every point. */
  onlyPicked: string | null;
  max?: number;
}

export const COPY_DEFAULTS: CopyOptions = { size: 1, aim: 'direction', which: 'random', sit: 'middle', useColours: true, sizeSpread: 0, turnSpread: 0, seed: 1, onlyPicked: null };

/** One thing to copy: its parts and, per part, the matrix that makes the whole 1 unit long and centred (folded with the part's own). */
export interface Shape {
  parts: ModelPart[];
  base: number[][];
}

const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const matOf = (p: ModelPart): number[] => (p.matrix.length === 16 ? p.matrix : I4);

/** Column-major a * b. */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const o = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

/** Corner box of a part after its own matrix. */
function partBox(p: ModelPart, lo: number[], hi: number[]): void {
  const m = matOf(p);
  const { min, max } = p.mesh.bounds;
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? max[0] : min[0], y = k & 2 ? max[1] : min[1], z = k & 4 ? max[2] : min[2];
    for (let a = 0; a < 3; a++) {
      const v = m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a];
      if (v < lo[a]) lo[a] = v;
      if (v > hi[a]) hi[a] = v;
    }
  }
}

/** Measure parts into a Shape (null when there is nothing solid to copy). */
export function shapeFromParts(all: readonly ModelPart[], sit: Sit): Shape | null {
  const parts = all.filter((p) => p.mesh.triangleCount > 0 && !p.liquid && !p.volume);
  if (!parts.length) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) partBox(p, lo, hi);
  const len = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const k = len > 1e-9 && isFinite(len) ? 1 / len : 1;
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  const cy = sit === 'bottom' ? lo[1] : (lo[1] + hi[1]) / 2;
  const norm = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -cx * k, -cy * k, -cz * k, 1];
  return { parts, base: parts.map((p) => mul(norm, matOf(p))) };
}

/**
 * The shapes one wired model offers: one per variant number (parts without a number go into every one), or a single shape when no
 * part carries a number (a Tree with Variants gives one shape per tree).
 */
export function shapesFromModel(model: ModelValue, sit: Sit): Shape[] {
  const solid = model.parts.filter((p) => p.mesh.triangleCount > 0 && !p.liquid && !p.volume);
  const numbered = [...new Set(solid.map((p) => p.variant).filter((v): v is number => typeof v === 'number'))].sort((a, b) => a - b);
  if (!numbered.length) {
    const s = shapeFromParts(solid, sit);
    return s ? [s] : [];
  }
  const out: Shape[] = [];
  for (const k of numbered) {
    const s = shapeFromParts(solid.filter((p) => p.variant === undefined || p.variant === null || p.variant === k), sit);
    if (s) out.push(s);
  }
  return out;
}

let cubeMesh: ParsedModel | null = null;
/** The stand-in shape: a plain white cube, 1 unit on a side. One object, so every copy shares it. */
export function defaultCubeMesh(): ParsedModel {
  if (cubeMesh) return cubeMesh;
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  faces.forEach(([n, u, v], f) => {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let c = 0; c < 3; c++) positions.push(n[c] * 0.5 + u[c] * a * 0.5 + v[c] * b * 0.5);
      normals.push(...n);
    }
    const o = f * 4;
    indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const pos = new Float32Array(positions), idx = Uint32Array.from(indices);
  cubeMesh = {
    positions: pos, normals: new Float32Array(normals), uvs: new Float32Array(48), colors: new Uint8Array(96).fill(255), indices: idx,
    groups: [{ start: 0, count: idx.length, material: 0 }], materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: false }],
    bounds: computeBounds(pos), vertexCount: 24, triangleCount: 12, hasUVs: false, hasColors: false, notes: [],
  };
  return cubeMesh;
}

const cubeShapes = new Map<Sit, Shape>();
/** The stand-in cube as a shape. */
export function defaultCubeShape(sit: Sit): Shape {
  let s = cubeShapes.get(sit);
  if (!s) {
    const part: ModelPart = { mesh: defaultCubeMesh(), matrix: I4.slice(), shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } };
    cubeShapes.set(sit, (s = shapeFromParts([part], sit)!));
  }
  return s;
}

type V3 = [number, number, number];
const norm3 = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z);
  return l > 1e-12 ? [x / l, y / l, z / l] : [0, 1, 0];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The turn that carries the shape's up (+y) to `dir`. `up` (optional) says which way the shape's back (+z) leans, so a copy can be
 * rolled; without it the roll is fixed so that straight up gives no turn at all. Returns the three axes as columns x, y, z.
 */
export function frameFor(dir: V3, up: V3 | null): [V3, V3, V3] {
  const y = norm3(dir[0], dir[1], dir[2]);
  let ref: V3 = up && Math.hypot(up[0], up[1], up[2]) > 1e-9 ? norm3(up[0], up[1], up[2]) : [0, 0, 1];
  if (Math.abs(y[0] * ref[0] + y[1] * ref[1] + y[2] * ref[2]) > 0.999) ref = Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const x = norm3(...cross(y, ref));
  const z = cross(x, y);
  return [x, y, z];
}

export interface CopyResult {
  parts: ModelPart[];
  /** Copies placed. */
  placed: number;
  /** Asked for more than the caps allow (or there were more points). */
  capped: boolean;
  /** How the shapes were chosen: a `variant` value on the points. */
  usedVariantValue: boolean;
}

const attrOf = (pv: PointsValue, name: string, size: number) => {
  const a = pv.attrs[name];
  return a && a.size === size && a.data.length >= pv.count * size ? a.data : null;
};

/** Put a copy of one of `shapes` on every (picked) point of `pv` (on the processor). */
export function copiesOnPoints(pv: PointsValue, shapes: readonly Shape[], o: CopyOptions): CopyResult {
  const n = pv.count;
  const out: ModelPart[] = [];
  if (!n || !shapes.length) return { parts: out, placed: 0, capped: false, usedVariantValue: false };
  const maxCopies = Math.min(MAX_COPIES, o.max ?? MAX_COPIES);
  const P = pv.P;
  const sizeA = attrOf(pv, 'size', 1);
  const dflt = sizeA ? 0 : defaultPointSize(pv, pointsBounds(pv));
  const Na = o.aim === 'direction' && pv.attrs.N && pv.attrs.N.size >= 3 ? pv.attrs.N : null;
  const N = Na ? Na.data : null;
  const Ns = Na ? Na.size : 3;
  const upA = pv.attrs.up && pv.attrs.up.size >= 3 ? pv.attrs.up : null;
  const turnA = attrOf(pv, 'turn', 1);
  const sc3 = pv.attrs.scale3 && pv.attrs.scale3.size >= 3 ? pv.attrs.scale3 : null;
  const cd = o.useColours && pv.attrs.Cd && pv.attrs.Cd.size === 4 ? pv.attrs.Cd.data : null;
  const variantA = attrOf(pv, 'variant', 1);
  const pick = o.onlyPicked !== null ? pickValues(pv, o.onlyPicked) : null;
  const seed = o.seed | 0;
  const turnSpread = (o.turnSpread * Math.PI) / 180;
  const perCopy = Math.max(...shapes.map((s) => s.parts.length));
  const cap = Math.max(1, Math.min(maxCopies, Math.floor(MAX_COPY_PARTS / Math.max(1, perCopy))));
  let placed = 0, capped = false;

  for (let i = 0; i < n; i++) {
    if (pick && !(pick[i] >= 0.5)) continue;
    if (placed >= cap) { capped = true; break; }
    // which shape
    let si = 0;
    if (shapes.length > 1) {
      if (variantA) si = ((Math.round(variantA[i]) % shapes.length) + shapes.length) % shapes.length;
      else if (o.which === 'turn') si = placed % shapes.length;
      else si = Math.min(shapes.length - 1, Math.floor(hash01(i, seed * 31 + 5) * shapes.length));
    }
    const shape = shapes[si];
    // size
    let s = (sizeA ? sizeA[i] : dflt) * o.size;
    if (o.sizeSpread > 0) s *= Math.max(0.05, 1 + (hash01(i, seed * 31 + 11) * 2 - 1) * o.sizeSpread);
    // direction and turn
    let dir: V3 = [0, 1, 0];
    let up: V3 | null = null;
    let roll = 0;
    if (o.aim === 'random') {
      dir = norm3(hash01(i, seed * 31 + 21) * 2 - 1, hash01(i, seed * 31 + 22) * 2 - 1, hash01(i, seed * 31 + 23) * 2 - 1);
      roll = hash01(i, seed * 31 + 24) * Math.PI * 2;
    } else if (N) {
      dir = [N[i * Ns], N[i * Ns + 1], N[i * Ns + 2]];
      if (!(Math.hypot(dir[0], dir[1], dir[2]) > 1e-9)) dir = [0, 1, 0];
      if (upA) up = [upA.data[i * upA.size], upA.data[i * upA.size + 1], upA.data[i * upA.size + 2]];
    }
    if (turnA) roll += (turnA[i] * Math.PI) / 180;
    if (turnSpread > 0) roll += (hash01(i, seed * 31 + 31) * 2 - 1) * turnSpread;
    const [fx, fy, fz] = frameFor(dir, up);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    // turn about the direction: x' = x cos + z sin, z' = -x sin + z cos
    const ax: V3 = [fx[0] * cr - fz[0] * sr, fx[1] * cr - fz[1] * sr, fx[2] * cr - fz[2] * sr];
    const az: V3 = [fx[0] * sr + fz[0] * cr, fx[1] * sr + fz[1] * cr, fx[2] * sr + fz[2] * cr];
    const sx = s * (sc3 ? sc3.data[i * sc3.size] : 1), sy = s * (sc3 ? sc3.data[i * sc3.size + 1] : 1), sz = s * (sc3 ? sc3.data[i * sc3.size + 2] : 1);
    const copy = [ax[0] * sx, ax[1] * sx, ax[2] * sx, 0, fy[0] * sy, fy[1] * sy, fy[2] * sy, 0, az[0] * sz, az[1] * sz, az[2] * sz, 0, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 1];
    const c0 = cd ? cd[i * 4] : 1, c1 = cd ? cd[i * 4 + 1] : 1, c2 = cd ? cd[i * 4 + 2] : 1, c3 = cd ? cd[i * 4 + 3] : 1;
    for (let k = 0; k < shape.parts.length; k++) {
      const src = shape.parts[k];
      let tint = src.tint;
      if (cd) {
        const t = src.tint;
        tint = t?.mode === 'override' ? { mode: 'override', color: [c0, c1, c2, c3 * t.color[3]] } : t?.mode === 'tint' ? { mode: 'tint', color: [t.color[0] * c0, t.color[1] * c1, t.color[2] * c2, t.color[3] * c3] } : { mode: 'tint', color: [c0, c1, c2, c3] };
      }
      out.push({ name: `${src.name?.trim() || 'Copy'} ${placed + 1}`, mesh: src.mesh, matrix: mul(copy, shape.base[k]), material: src.material, shading: src.shading, tint });
    }
    placed++;
  }
  return { parts: out, placed, capped, usedVariantValue: !!variantA && shapes.length > 1 };
}
