/**
 * Stick to Surface: every point moves to the surface of a 3D model, the closest spot, straight down onto it, or along the way the point
 * faces. The point can take the surface's direction (and colour and texture spot) there. Pure CPU maths; the surface is turned into a
 * bounding-box tree once per model (lib/triangle-bvh.ts), so 100,000 points on a 20,000-triangle model take a fraction of a second.
 */
import type { ModelValue, PointAttr, PointsValue } from '../types';
import { pointsFromModel } from './points';
import { buildTriangleBvh, closestOnSurface, rayOnSurface, type SurfaceHit, type TriangleBvh } from './triangle-bvh';

export type StickHow = 'closest' | 'down' | 'facing';

export interface StickOptions {
  how: StickHow;
  /** 0 = nothing moves, 1 = all the way onto the surface. */
  amount: number;
  /** Distance to stay above the surface (along its direction), scene units. */
  lift: number;
  /** Points farther than this from the surface stay where they are. 0 = no limit. */
  reach: number;
  /** Take the surface direction as the point's N. */
  normal: boolean;
  /** Take the surface colour as the point's Cd. */
  color: boolean;
  /** Take the surface texture spot as the point's uv. */
  uv: boolean;
}

export const DEFAULT_STICK: StickOptions = { how: 'closest', amount: 1, lift: 0, reach: 0, normal: true, color: false, uv: false };

export interface Surface {
  surf: PointsValue;
  bvh: TriangleBvh;
}

const surfaces = new WeakMap<ModelValue, Surface>();

/** The corners, triangles and values of a model in scene space, with its tree (made once per model value). */
export function surfaceOfModel(model: ModelValue): Surface {
  let hit = surfaces.get(model);
  if (!hit) {
    const surf = pointsFromModel(model);
    hit = { surf, bvh: buildTriangleBvh(surf.P, surf.tris ?? new Uint32Array(0)) };
    surfaces.set(model, hit);
  }
  return hit;
}

export interface StickResult {
  points: PointsValue;
  /** How many points found a spot on the surface (the others stayed where they were). */
  stuck: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Moves the points onto the surface. The input is not changed; points that find no surface stay exactly where they are. */
export function stickToSurface(pv: PointsValue, surface: Surface, o: StickOptions): StickResult {
  const n = pv.count;
  const amount = Math.max(0, Math.min(1, o.amount));
  const { surf, bvh } = surface;
  if (n === 0 || amount <= 0 || !bvh.order.length) return { points: pv, stuck: 0 };
  const P = new Float32Array(pv.P.length);
  P.set(pv.P);
  const hasN = !!surf.attrs.N && surf.attrs.N.size === 3;
  const SN = hasN ? surf.attrs.N.data : null;
  const SCd = surf.attrs.Cd && surf.attrs.Cd.size === 4 ? surf.attrs.Cd.data : null;
  const SUv = surf.attrs.uv && surf.attrs.uv.size === 2 ? surf.attrs.uv.data : null;
  const oldN = pv.attrs.N && pv.attrs.N.size === 3 ? pv.attrs.N.data : null;
  const oldCd = pv.attrs.Cd && pv.attrs.Cd.size === 4 ? pv.attrs.Cd.data : null;
  const oldUv = pv.attrs.uv && pv.attrs.uv.size === 2 ? pv.attrs.uv.data : null;
  const wantN = o.normal, wantCd = o.color && !!SCd, wantUv = o.uv && !!SUv;
  const N = wantN ? new Float32Array(n * 3) : null;
  const Cd = wantCd ? new Float32Array(n * 4) : null;
  const UV = wantUv ? new Float32Array(n * 2) : null;
  if (N) { if (oldN) N.set(oldN.subarray(0, n * 3)); else for (let i = 0; i < n; i++) N[i * 3 + 1] = 1; }
  if (Cd) { if (oldCd) Cd.set(oldCd.subarray(0, n * 4)); else Cd.fill(1); }
  if (UV && oldUv) UV.set(oldUv.subarray(0, n * 2));
  const reach = o.reach > 0 && isFinite(o.reach) ? o.reach : Infinity;
  const tris = bvh.tris;
  const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
  let stuck = 0;
  for (let i = 0; i < n; i++) {
    const x = pv.P[i * 3], y = pv.P[i * 3 + 1], z = pv.P[i * 3 + 2];
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
    let ok: boolean;
    if (o.how === 'closest') ok = closestOnSurface(bvh, x, y, z, reach, hit);
    else {
      let dx = 0, dy = -1, dz = 0;
      if (o.how === 'facing' && oldN) {
        const l = Math.hypot(oldN[i * 3], oldN[i * 3 + 1], oldN[i * 3 + 2]);
        if (l > 1e-9) { dx = oldN[i * 3] / l; dy = oldN[i * 3 + 1] / l; dz = oldN[i * 3 + 2] / l; }
      }
      ok = rayOnSurface(bvh, x, y, z, dx, dy, dz, reach, hit);
    }
    if (!ok) continue;
    stuck++;
    const t = hit.tri;
    const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
    const w0 = 1 - hit.u - hit.v, w1 = hit.u, w2 = hit.v;
    // the surface direction here: the corners' directions blended, or the flat face direction when they cancel out
    let nx = 0, ny = 1, nz = 0;
    let have = false;
    if (SN) {
      nx = SN[a * 3] * w0 + SN[b * 3] * w1 + SN[c * 3] * w2;
      ny = SN[a * 3 + 1] * w0 + SN[b * 3 + 1] * w1 + SN[c * 3 + 1] * w2;
      nz = SN[a * 3 + 2] * w0 + SN[b * 3 + 2] * w1 + SN[c * 3 + 2] * w2;
      have = Math.hypot(nx, ny, nz) > 1e-6;
    }
    if (!have) {
      const sp = surf.P;
      const ux = sp[b * 3] - sp[a * 3], uy = sp[b * 3 + 1] - sp[a * 3 + 1], uz = sp[b * 3 + 2] - sp[a * 3 + 2];
      const vx = sp[c * 3] - sp[a * 3], vy = sp[c * 3 + 1] - sp[a * 3 + 1], vz = sp[c * 3 + 2] - sp[a * 3 + 2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
    }
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    P[i * 3] = lerp(x, hit.x + nx * o.lift, amount);
    P[i * 3 + 1] = lerp(y, hit.y + ny * o.lift, amount);
    P[i * 3 + 2] = lerp(z, hit.z + nz * o.lift, amount);
    if (N) {
      const ox = N[i * 3], oy = N[i * 3 + 1], oz = N[i * 3 + 2];
      let mx = lerp(ox, nx, amount), my = lerp(oy, ny, amount), mz = lerp(oz, nz, amount);
      const ml = Math.hypot(mx, my, mz);
      if (ml > 1e-6) { mx /= ml; my /= ml; mz /= ml; } else { mx = nx; my = ny; mz = nz; }
      N[i * 3] = mx; N[i * 3 + 1] = my; N[i * 3 + 2] = mz;
    }
    if (Cd && SCd) for (let k = 0; k < 4; k++) Cd[i * 4 + k] = lerp(Cd[i * 4 + k], SCd[a * 4 + k] * w0 + SCd[b * 4 + k] * w1 + SCd[c * 4 + k] * w2, amount);
    if (UV && SUv) for (let k = 0; k < 2; k++) UV[i * 2 + k] = lerp(UV[i * 2 + k], SUv[a * 2 + k] * w0 + SUv[b * 2 + k] * w1 + SUv[c * 2 + k] * w2, amount);
  }
  const attrs: Record<string, PointAttr> = { ...pv.attrs };
  if (N) attrs.N = { size: 3, data: N };
  if (Cd) attrs.Cd = { size: 4, data: Cd };
  if (UV) attrs.uv = { size: 2, data: UV };
  const out: PointsValue = { kind: 'points', count: n, P, attrs };
  if (pv.tris) out.tris = pv.tris;
  if (pv.from) out.from = pv.from;
  return { points: out, stuck };
}
