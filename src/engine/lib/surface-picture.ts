import { computeBounds, type ModelMaterial, type ParsedModel } from './gen-model';
import { mulberry32, scatterPoints, surfaceSize, type SurfaceTris, type V3 } from './scatter-surface';
import type { ImageValue } from '../types';

/**
 * Picture on Surface: pure CPU maths. Two ways to put a flat picture on a 3D model's surface:
 *  - `decalMesh`: ONE sticker. The model's own triangles inside a box around the chosen spot are cut to the box and flattened onto the
 *    picture (projected along the surface normal there), so the sticker follows the curve and is lifted a hair off the surface.
 *  - `scatterCards`: many small flat picture cards at area-weighted random points, lying on the surface with a random turn.
 * Output is a NEW ParsedModel in the surface's world space, with UVs 0..1 (v = 0 is the picture's top row).
 */

export const MAX_CARDS = 5000;

export interface DecalParams {
  /** 0..1 around the model, turning once (0 = the side facing a default camera). */
  around: number;
  /** 0..1 from the bottom to the top of the model. */
  height: number;
  /** Width of the sticker as a fraction of the model's longest side. */
  size: number;
  /** Degrees, turns the sticker around its centre. */
  turn: number;
  /** Width / height of the picture. */
  aspect: number;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

/** The surface point nearest the spot named by Around / Height, preferring the outward-facing side. null when the surface is empty. */
export function aimPoint(s: SurfaceTris, around: number, height: number): { p: V3; n: V3 } | null {
  if (!s.count) return null;
  const cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[2] + s.max[2]) / 2;
  const sz = surfaceSize(s) || 1;
  const rRef = Math.max(s.max[0] - s.min[0], s.max[2] - s.min[2]) / 2 || 1;
  const ty = s.min[1] + Math.min(1, Math.max(0, height)) * (s.max[1] - s.min[1]);
  const a = around * Math.PI * 2;
  const dir: V3 = [Math.sin(a), 0, -Math.cos(a)];
  let best = Infinity, bi = -1;
  for (let t = 0; t < s.count; t++) {
    const b = t * 9;
    const x = (s.pos[b] + s.pos[b + 3] + s.pos[b + 6]) / 3, y = (s.pos[b + 1] + s.pos[b + 4] + s.pos[b + 7]) / 3, z = (s.pos[b + 2] + s.pos[b + 5] + s.pos[b + 8]) / 3;
    const rx = x - cx, rz = z - cz;
    const rl = Math.hypot(rx, rz);
    // sideways distance to the aimed direction (angle times radius, so near the pole it does not matter), and height difference
    const cosA = rl > 1e-9 ? (rx * dir[0] + rz * dir[2]) / rl : 1;
    const ang = Math.acos(Math.min(1, Math.max(-1, cosA)));
    const side = ang * Math.min(rl, rRef);
    const dy = y - ty;
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < 3; k++) { nx += s.nrm[b + k * 3]; ny += s.nrm[b + k * 3 + 1]; nz += s.nrm[b + k * 3 + 2]; }
    const outward = rl > 1e-9 ? (nx * rx + nz * rz) / rl : ny;
    let score = side * side + dy * dy;
    if (outward < 0 && Math.abs(ny) < 2.4) score += sz * sz; // turned away from the outside (e.g. the inside of a ring)
    if (score < best) { best = score; bi = t; }
  }
  const b = bi * 9;
  const p: V3 = [(s.pos[b] + s.pos[b + 3] + s.pos[b + 6]) / 3, (s.pos[b + 1] + s.pos[b + 4] + s.pos[b + 7]) / 3, (s.pos[b + 2] + s.pos[b + 5] + s.pos[b + 8]) / 3];
  const n = norm([s.nrm[b] + s.nrm[b + 3] + s.nrm[b + 6], s.nrm[b + 1] + s.nrm[b + 4] + s.nrm[b + 7], s.nrm[b + 2] + s.nrm[b + 5] + s.nrm[b + 8]]);
  return { p, n };
}

/** Right / up directions of a picture lying on a surface with normal n, turned `turn` degrees. Seen from outside the picture reads upright. */
export function pictureFrame(n: V3, turn: number): { right: V3; up: V3 } {
  const ref: V3 = Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [0, 0, -1];
  const right0 = norm(cross(n, ref));
  const up0 = cross(right0, n);
  const c = Math.cos((turn * Math.PI) / 180), sn = Math.sin((turn * Math.PI) / 180);
  return {
    right: [right0[0] * c + up0[0] * sn, right0[1] * c + up0[1] * sn, right0[2] * c + up0[2] * sn],
    up: [up0[0] * c - right0[0] * sn, up0[1] * c - right0[1] * sn, up0[2] * c - right0[2] * sn],
  };
}

export function pictureMaterial(image: ImageValue | null): ModelMaterial {
  return { baseColor: [1, 1, 1, 1], doubleSided: false, alphaMode: 'mask', alphaCutoff: 0.5, texture: image ? { data: new ArrayBuffer(0), mime: 'image/png', image } : null };
}

/** Growing buffers for the output mesh. */
class Out {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  vert(p: V3, n: V3, u: number, v: number): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  model(image: ImageValue | null): ParsedModel | null {
    if (!this.idx.length) return null;
    const positions = new Float32Array(this.pos);
    const n = positions.length / 3;
    return {
      positions,
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      colors: new Uint8Array(n * 4).fill(255),
      indices: new Uint32Array(this.idx),
      groups: [{ start: 0, count: this.idx.length, material: 0 }],
      materials: [pictureMaterial(image)],
      bounds: computeBounds(positions),
      vertexCount: n,
      triangleCount: this.idx.length / 3,
      hasUVs: true,
      hasColors: false,
      notes: [],
    };
  }
}

interface CV { p: V3; n: V3; u: number; v: number }
const lerpCV = (a: CV, b: CV, t: number): CV => ({
  p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t],
  n: [a.n[0] + (b.n[0] - a.n[0]) * t, a.n[1] + (b.n[1] - a.n[1]) * t, a.n[2] + (b.n[2] - a.n[2]) * t],
  u: a.u + (b.u - a.u) * t,
  v: a.v + (b.v - a.v) * t,
});

/** Sutherland-Hodgman against one side of the picture rectangle: keep where f(c) >= 0. */
function clip(poly: CV[], f: (c: CV) => number): CV[] {
  const out: CV[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) out.push(lerpCV(a, b, fa / (fa - fb)));
  }
  return out;
}

export interface DecalResult { mesh: ParsedModel | null; centre: V3 | null; normal: V3 | null }

/** One sticker at (Around, Height). `lift` is how far it floats above the surface (scene units). */
export function decalMesh(s: SurfaceTris, p: DecalParams, image: ImageValue | null): DecalResult {
  const aim = aimPoint(s, p.around, p.height);
  if (!aim) return { mesh: null, centre: null, normal: null };
  const S = surfaceSize(s) || 1;
  const w = Math.max(1e-4, p.size * S);
  const h = w / Math.max(0.01, p.aspect);
  const { right, up } = pictureFrame(aim.n, p.turn);
  const depth = Math.max(w, h) * 0.6; // how far from the spot (along the normal) a triangle may be and still get printed
  const lift = S * 0.002;
  const out = new Out();
  for (let t = 0; t < s.count; t++) {
    const b = t * 9;
    const poly: CV[] = [];
    let facing = 0, near = false;
    for (let k = 0; k < 3; k++) {
      const P: V3 = [s.pos[b + k * 3], s.pos[b + k * 3 + 1], s.pos[b + k * 3 + 2]];
      const N: V3 = [s.nrm[b + k * 3], s.nrm[b + k * 3 + 1], s.nrm[b + k * 3 + 2]];
      const d = sub(P, aim.p);
      if (Math.abs(dot(d, aim.n)) <= depth) near = true;
      facing += dot(N, aim.n);
      poly.push({ p: P, n: N, u: 0.5 + dot(d, right) / w, v: 0.5 - dot(d, up) / h });
    }
    if (!near || facing / 3 < 0.15) continue; // too far from the spot, or turned away from the sticker
    // drop the triangle itself when it points away (keeps the winding as the model has it)
    let q = clip(poly, (c) => c.u);
    q = clip(q, (c) => 1 - c.u);
    q = clip(q, (c) => c.v);
    q = clip(q, (c) => 1 - c.v);
    if (q.length < 3) continue;
    const ids = q.map((c) => {
      const n = norm(c.n);
      return out.vert([c.p[0] + n[0] * lift, c.p[1] + n[1] * lift, c.p[2] + n[2] * lift], n, Math.min(1, Math.max(0, c.u)), Math.min(1, Math.max(0, c.v)));
    });
    for (let k = 1; k + 1 < ids.length; k++) out.idx.push(ids[0], ids[k], ids[k + 1]);
  }
  return { mesh: out.model(image), centre: aim.p, normal: aim.n };
}

export interface CardParams { count: number; size: number; sizeVariety: number; onlyOnTop: number; seed: number; aspect: number }

/** Many small flat picture cards lying on the surface. Card width = size x a 20th of the model's longest side. */
export function scatterCards(s: SurfaceTris, p: CardParams, image: ImageValue | null): ParsedModel | null {
  const count = Math.max(0, Math.min(MAX_CARDS, Math.round(p.count)));
  const pts = scatterPoints(s, count, { seed: p.seed, onlyOnTop: p.onlyOnTop, minDist: 0 });
  if (!pts.length) return null;
  const S = surfaceSize(s) || 1;
  const rnd = mulberry32(p.seed * 31337 + 5);
  const out = new Out();
  const lift = S * 0.002;
  const aspect = Math.max(0.01, p.aspect);
  for (const { p: P, n } of pts) {
    const rScale = rnd(), rTurn = rnd();
    const w = (S / 20) * p.size * Math.max(0.05, 1 + (rScale * 2 - 1) * p.sizeVariety);
    const h = w / aspect;
    const { right, up } = pictureFrame(n, rTurn * 360);
    const c: V3 = [P[0] + n[0] * lift, P[1] + n[1] * lift, P[2] + n[2] * lift];
    const corner = (sx: number, sy: number): V3 => [c[0] + right[0] * sx * w * 0.5 + up[0] * sy * h * 0.5, c[1] + right[1] * sx * w * 0.5 + up[1] * sy * h * 0.5, c[2] + right[2] * sx * w * 0.5 + up[2] * sy * h * 0.5];
    const a = out.vert(corner(-1, 1), n, 0, 0), b = out.vert(corner(1, 1), n, 1, 0), d = out.vert(corner(1, -1), n, 1, 1), e = out.vert(corner(-1, -1), n, 0, 1);
    out.idx.push(a, d, b, a, e, d);
  }
  return out.model(image);
}
