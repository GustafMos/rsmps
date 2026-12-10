import type { PointAttr, PointsValue } from '../types';
import { makePoints, pointsFromModel } from './points';
import type { ModelValue } from '../types';

/**
 * Fill the inside of a closed model with evenly spaced points ("Fill the inside" in To Points).
 *
 * The rows of a grid run along x. Every triangle is projected onto the y/z plane and added to the rows it covers (a per-row slab, so
 * no tree is needed): each row then holds the x of every surface crossing, and sorted pairs of crossings are the stretches inside
 * (ray parity). Points sit along each stretch at the spacing, with a small seeded jitter, so roughly `count` come out.
 * Cost is about triangles x rows they cover plus the points made.
 */

function rng(seed: number): () => number {
  let a = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_ROWS = 3_000_000;

export function fillModelWithPoints(model: ModelValue, count: number, seed: number): PointsValue {
  const base = pointsFromModel(model);
  const tris = base.tris;
  const n = Math.max(0, Math.floor(count));
  if (!tris || tris.length < 3 || n === 0) return makePoints(new Float32Array(0));
  const P = base.P;
  const triN = tris.length / 3;

  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    if (P[i] < x0) x0 = P[i];
    if (P[i] > x1) x1 = P[i];
    if (P[i + 1] < y0) y0 = P[i + 1];
    if (P[i + 1] > y1) y1 = P[i + 1];
    if (P[i + 2] < z0) z0 = P[i + 2];
    if (P[i + 2] > z1) z1 = P[i + 2];
  }
  const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
  if (!(sx > 0 && sy > 0 && sz > 0)) return makePoints(new Float32Array(0));

  // volume from the signed volume of the closed surface; a leaky or flipped mesh falls back to a share of its box
  let vol = 0;
  for (let t = 0; t < triN; t++) {
    const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
    vol += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  vol = Math.abs(vol);
  const box = sx * sy * sz;
  if (!(vol > box * 1e-4)) vol = box * 0.5;

  // rows: the box is cut evenly in y and z; the spacing along a row is then chosen so the expected total is `count`
  const h = Math.cbrt(vol / n);
  let ny = Math.max(1, Math.round(sy / h));
  let nz = Math.max(1, Math.round(sz / h));
  while (ny * nz > MAX_ROWS) {
    ny = Math.max(1, Math.floor(ny / 1.5));
    nz = Math.max(1, Math.floor(nz / 1.5));
  }
  const dy = sy / ny, dz = sz / nz;
  const dx = vol / (n * dy * dz);
  const rand = rng(seed);
  const rows = ny * nz;
  // one jittered y/z per row (a quarter of a cell), so no row sits exactly on an edge of a regular mesh
  const ry = new Float32Array(rows), rz = new Float32Array(rows);
  for (let j = 0; j < ny; j++) {
    for (let k = 0; k < nz; k++) {
      ry[j * nz + k] = y0 + (j + 0.5 + (rand() - 0.5) * 0.5) * dy;
      rz[j * nz + k] = z0 + (k + 0.5 + (rand() - 0.5) * 0.5) * dz;
    }
  }

  // pass 1 counts crossings per row, pass 2 stores them (CSR layout)
  const start = new Uint32Array(rows + 1);
  const rowsOf = (t: number, visit: (row: number, x: number) => void): void => {
    const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
    const ay = P[a + 1], az = P[a + 2], by = P[b + 1], bz = P[b + 2], cy = P[c + 1], cz = P[c + 2];
    const det = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    if (det === 0) return;
    const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy);
    const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
    const j0 = Math.max(0, Math.floor((minY - y0) / dy - 0.5 - 0.25)), j1 = Math.min(ny - 1, Math.ceil((maxY - y0) / dy - 0.5 + 0.25));
    const k0 = Math.max(0, Math.floor((minZ - z0) / dz - 0.5 - 0.25)), k1 = Math.min(nz - 1, Math.ceil((maxZ - z0) / dz - 0.5 + 0.25));
    const inv = 1 / det;
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        const row = j * nz + k;
        const py = ry[row] - ay, pz = rz[row] - az;
        const u = (py * (cz - az) - pz * (cy - ay)) * inv;
        const v = ((by - ay) * pz - (bz - az) * py) * inv;
        // half-open on u and v so a crossing exactly on a shared edge is counted once
        if (u < 0 || v < 0 || u + v >= 1) continue;
        visit(row, P[a] + (P[b] - P[a]) * u + (P[c] - P[a]) * v);
      }
    }
  };
  for (let t = 0; t < triN; t++) rowsOf(t, (row) => start[row + 1]++);
  for (let r = 0; r < rows; r++) start[r + 1] += start[r];
  const xs = new Float32Array(start[rows]);
  const fill = start.slice(0, rows);
  for (let t = 0; t < triN; t++) rowsOf(t, (row, x) => (xs[fill[row]++] = x));

  const outX: number[] = [], outY: number[] = [], outZ: number[] = [];
  for (let row = 0; row < rows; row++) {
    const s = start[row], e = start[row + 1];
    if (e - s < 2) continue;
    const cross = xs.subarray(s, e).sort();
    const phase = rand();
    for (let i = 0; i + 1 < cross.length; i += 2) {
      const a = cross[i], b = cross[i + 1];
      // sample positions at (m + phase) * dx, jittered by a quarter of the spacing along the row
      for (let m = Math.ceil(a / dx - phase); (m + phase) * dx < b; m++) {
        const x = (m + phase + (rand() - 0.5) * 0.5) * dx;
        if (x <= a || x >= b) continue;
        outX.push(x);
        outY.push(ry[row]);
        outZ.push(rz[row]);
      }
    }
  }
  const cnt = outX.length;
  const out = new Float32Array(cnt * 3);
  for (let i = 0; i < cnt; i++) {
    out[i * 3] = outX[i];
    out[i * 3 + 1] = outY[i];
    out[i * 3 + 2] = outZ[i];
  }
  const attrs: Record<string, PointAttr> = {};
  const cd = base.attrs.Cd;
  if (cd) attrs.Cd = { size: 4, data: colourFromSurface(P, cd.data, out, cnt, h) };
  return makePoints(out, attrs);
}

/** Each point takes the colour of the nearest surface vertex. A model of one flat colour skips the search. */
function colourFromSurface(P: Float32Array, cd: Float32Array, pts: Float32Array, cnt: number, h: number): Float32Array {
  const out = new Float32Array(cnt * 4);
  const nv = cd.length / 4;
  if (nv === 0) return out;
  let flat = true;
  for (let i = 4; i < cd.length && flat; i++) if (cd[i] !== cd[i & 3]) flat = false;
  if (flat) {
    for (let i = 0; i < cnt; i++) out.set(cd.subarray(0, 4), i * 4);
    return out;
  }
  // uniform grid of the surface vertices
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < nv; i++) {
    x0 = Math.min(x0, P[i * 3]); x1 = Math.max(x1, P[i * 3]);
    y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]);
    z0 = Math.min(z0, P[i * 3 + 2]); z1 = Math.max(z1, P[i * 3 + 2]);
  }
  const res = Math.max(1, Math.min(64, Math.round(Math.cbrt(nv / 2))));
  const cs = Math.max(Math.max(x1 - x0, y1 - y0, z1 - z0) / res, h * 0.5, 1e-9);
  const gx = Math.floor((x1 - x0) / cs) + 1, gy = Math.floor((y1 - y0) / cs) + 1, gz = Math.floor((z1 - z0) / cs) + 1;
  const cells = gx * gy * gz;
  const cstart = new Uint32Array(cells + 1);
  const cellOf = (i: number): number => (Math.floor((P[i * 3 + 2] - z0) / cs) * gy + Math.floor((P[i * 3 + 1] - y0) / cs)) * gx + Math.floor((P[i * 3] - x0) / cs);
  for (let i = 0; i < nv; i++) cstart[cellOf(i) + 1]++;
  for (let c = 0; c < cells; c++) cstart[c + 1] += cstart[c];
  const list = new Uint32Array(nv);
  const at = cstart.slice(0, cells);
  for (let i = 0; i < nv; i++) list[at[cellOf(i)]++] = i;
  const maxRing = Math.max(gx, gy, gz);
  for (let i = 0; i < cnt; i++) {
    const px = pts[i * 3], py = pts[i * 3 + 1], pz = pts[i * 3 + 2];
    const cx = Math.min(gx - 1, Math.max(0, Math.floor((px - x0) / cs)));
    const cy = Math.min(gy - 1, Math.max(0, Math.floor((py - y0) / cs)));
    const cz = Math.min(gz - 1, Math.max(0, Math.floor((pz - z0) / cs)));
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxRing; r++) {
      // anything in a ring r away is at least (r - 1) cells off; stop once a closer vertex is known
      if (best >= 0 && (r - 1) * cs > Math.sqrt(bd)) break;
      for (let z = Math.max(0, cz - r); z <= Math.min(gz - 1, cz + r); z++) {
        for (let y = Math.max(0, cy - r); y <= Math.min(gy - 1, cy + r); y++) {
          const edge = Math.abs(z - cz) === r || Math.abs(y - cy) === r;
          for (let x = Math.max(0, cx - r); x <= Math.min(gx - 1, cx + r); x++) {
            if (!edge && Math.abs(x - cx) !== r) continue;
            const c = (z * gy + y) * gx + x;
            for (let q = cstart[c]; q < cstart[c + 1]; q++) {
              const v = list[q];
              const d = (P[v * 3] - px) ** 2 + (P[v * 3 + 1] - py) ** 2 + (P[v * 3 + 2] - pz) ** 2;
              if (d < bd) {
                bd = d;
                best = v;
              }
            }
          }
        }
      }
    }
    if (best >= 0) out.set(cd.subarray(best * 4, best * 4 + 4), i * 4);
  }
  return out;
}
