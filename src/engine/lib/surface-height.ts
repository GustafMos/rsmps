/**
 * "What is under this spot": the highest point of a surface straight below (x, z), with its slope. The triangles go to scene space and into a
 * flat grid seen from above, so thousands of copies can be dropped quickly. Pure CPU; remembered by mesh object and placement.
 */
import type { ParsedModel } from './gen-model';
import type { ModelPart, Vec3 } from '../types';
import { applyPoint } from './place-parts';

interface Grid {
  /** 9 numbers per triangle, scene space. */
  tri: Float32Array;
  cells: number[][];
  res: number;
  x0: number;
  z0: number;
  dx: number;
  dz: number;
}

const grids = new WeakMap<ParsedModel, { key: string; grid: Grid }>();

function buildGrid(mesh: ParsedModel, m: readonly number[]): Grid {
  const n = mesh.triangleCount;
  const tri = new Float32Array(n * 9);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < 3; c++) {
      const v = mesh.indices[t * 3 + c] * 3;
      const p = applyPoint(m, [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]]);
      tri.set(p, t * 9 + c * 3);
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
    }
  }
  const res = Math.min(256, Math.max(1, Math.ceil(Math.sqrt(n / 2))));
  const dx = Math.max(1e-9, (x1 - x0) / res), dz = Math.max(1e-9, (z1 - z0) / res);
  const cells: number[][] = Array.from({ length: res * res }, () => []);
  const cell = (v: number, o: number, d: number) => Math.min(res - 1, Math.max(0, Math.floor((v - o) / d)));
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = cell(Math.min(tri[o], tri[o + 3], tri[o + 6]), x0, dx), bx = cell(Math.max(tri[o], tri[o + 3], tri[o + 6]), x0, dx);
    const az = cell(Math.min(tri[o + 2], tri[o + 5], tri[o + 8]), z0, dz), bz = cell(Math.max(tri[o + 2], tri[o + 5], tri[o + 8]), z0, dz);
    for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) cells[z * res + x].push(t);
  }
  return { tri, cells, res, x0, z0, dx, dz };
}

function gridOf(part: ModelPart): Grid {
  const key = part.matrix.join(',');
  let hit = grids.get(part.mesh);
  if (hit?.key !== key) grids.set(part.mesh, (hit = { key, grid: buildGrid(part.mesh, part.matrix) }));
  return hit.grid;
}

export interface Ground {
  y: number;
  /** Unit normal of the triangle there, pointing up. */
  normal: Vec3;
}

/** A function that answers the highest point under (x, z), or null when nothing is there. Liquids, gases and lamps are not ground. */
export function surfaceHeight(parts: readonly ModelPart[]): (x: number, z: number) => Ground | null {
  const all = parts.filter((q) => q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.liquid && !q.volume).map(gridOf);
  return (x, z) => {
    let y = -Infinity;
    let best: Float32Array | null = null;
    let at = 0;
    for (const g of all) {
      const cx = Math.floor((x - g.x0) / g.dx), cz = Math.floor((z - g.z0) / g.dz);
      // the far edge of the box belongs to the last cell
      if (cx < 0 || cz < 0 || cx > g.res || cz > g.res) continue;
      for (const t of g.cells[Math.min(cz, g.res - 1) * g.res + Math.min(cx, g.res - 1)]) {
        const p = g.tri, o = t * 9;
        const ux = p[o + 3] - p[o], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vz = p[o + 8] - p[o + 2];
        const det = ux * vz - uz * vx;
        if (Math.abs(det) < 1e-12) continue; // seen edge on from above
        const wx = x - p[o], wz = z - p[o + 2];
        const u = (wx * vz - wz * vx) / det, v = (ux * wz - uz * wx) / det;
        if (u < -1e-5 || v < -1e-5 || u + v > 1 + 1e-5) continue;
        const h = p[o + 1] + u * (p[o + 4] - p[o + 1]) + v * (p[o + 7] - p[o + 1]);
        if (h > y) { y = h; best = p; at = o; }
      }
    }
    if (!best) return null;
    const a = [best[at + 3] - best[at], best[at + 4] - best[at + 1], best[at + 5] - best[at + 2]];
    const b = [best[at + 6] - best[at], best[at + 7] - best[at + 1], best[at + 8] - best[at + 2]];
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = (Math.hypot(n[0], n[1], n[2]) || 1) * (n[1] < 0 ? -1 : 1);
    return { y, normal: [n[0] / l, n[1] / l, n[2] / l] };
  };
}
