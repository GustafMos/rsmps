/** Where the ground is under a place: the highest triangle of some 3D Models there, and which way it faces. */
import type { ModelPart, Vec3 } from '../types';

export interface GroundHit {
  y: number;
  /** Unit normal, pointing up. */
  normal: Vec3;
}
export type Ground = (x: number, z: number) => GroundHit | null;

const CELLS = 96;

export function groundOf(parts: readonly ModelPart[]): Ground {
  const tris: number[][] = [];
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const q of parts) {
    const { positions: p, indices } = q.mesh;
    const m = q.matrix;
    const at = (i: number) => [0, 1, 2].map((r) => m[r] * p[i * 3] + m[4 + r] * p[i * 3 + 1] + m[8 + r] * p[i * 3 + 2] + m[12 + r]);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const t = [...at(indices[i]), ...at(indices[i + 1]), ...at(indices[i + 2])];
      tris.push(t);
      lo = [Math.min(lo[0], t[0], t[3], t[6]), Math.min(lo[1], t[2], t[5], t[8])];
      hi = [Math.max(hi[0], t[0], t[3], t[6]), Math.max(hi[1], t[2], t[5], t[8])];
    }
  }
  const cell = [(hi[0] - lo[0]) / CELLS || 1, (hi[1] - lo[1]) / CELLS || 1];
  const clamp = (v: number) => Math.min(CELLS - 1, Math.max(0, Math.floor(v)));
  const bins = new Map<number, number[][]>();
  for (const t of tris) {
    const xs = [t[0], t[3], t[6]], zs = [t[2], t[5], t[8]];
    for (let i = clamp((Math.min(...xs) - lo[0]) / cell[0]); i <= clamp((Math.max(...xs) - lo[0]) / cell[0]); i++)
      for (let j = clamp((Math.min(...zs) - lo[1]) / cell[1]); j <= clamp((Math.max(...zs) - lo[1]) / cell[1]); j++) {
        const k = i * CELLS + j;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k)!.push(t);
      }
  }
  return (x, z) => {
    let best: number | null = null;
    let on: number[] | null = null;
    for (const t of bins.get(clamp((x - lo[0]) / cell[0]) * CELLS + clamp((z - lo[1]) / cell[1])) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * ay + v * by + (1 - u - v) * cy;
      if (best === null || y > best) {
        best = y;
        on = t;
      }
    }
    if (best === null || !on) return null;
    const e = [on[3] - on[0], on[4] - on[1], on[5] - on[2]], f = [on[6] - on[0], on[7] - on[1], on[8] - on[2]];
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const len = Math.hypot(n[0], n[1], n[2]) * (n[1] < 0 ? -1 : 1) || 1;
    return { y: best, normal: [n[0] / len, n[1] / len, n[2] / len] };
  };
}
