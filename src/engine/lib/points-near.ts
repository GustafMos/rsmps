/**
 * A fast "who is near me" finder for points (the shared tool of Attribute Transfer, Smooth Points, Merge Close Points, Count Nearby and
 * Join Nearby Points). A uniform grid: every point sits in one box of a regular 3D lattice, and a question only looks at the boxes
 * around the spot. Built in two passes over the points (count, then fill), no per-point allocation, so a million points take about a second.
 * Pure CPU maths on Float32Arrays. Points that are not finite numbers are left out (they are never found).
 */
import type { PointsValue } from '../types';
import { pointSpacing } from './points';

/** Most grid boxes ever made (a very small cell on a wide cloud grows to fit). */
export const MAX_GRID_CELLS = 4_000_000;

export interface NearGrid {
  P: Float32Array;
  count: number;
  /** Corner of the grid, and the edge length of one box. */
  min: [number, number, number];
  cell: number;
  /** Boxes along x, y, z. */
  dims: [number, number, number];
  /** Box b holds the points items[start[b] .. start[b + 1]). */
  start: Int32Array;
  items: Int32Array;
}

/** A radius from the points themselves, for when the user leaves a distance at 0: `times` the usual gap between neighbours. */
export function autoRadius(points: PointsValue, times = 1.5): number {
  return Math.max(1e-6, pointSpacing(points) * times);
}

/** The distance to use: the user's number, or the automatic one when it is 0 (or not a number). */
export function distanceOrAuto(points: PointsValue, asked: number, times = 1.5): number {
  return asked > 0 && isFinite(asked) ? asked : autoRadius(points, times);
}

/**
 * Put the points in a grid of boxes `cell` wide (the edge grows if that would make more than MAX_GRID_CELLS boxes).
 * A question about a distance of up to `cell` looks at 27 boxes, so use the distance you will ask about as `cell`.
 */
export function buildNearGrid(P: Float32Array, count: number, cell: number): NearGrid {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (x0 > x1) { x0 = y0 = z0 = 0; x1 = y1 = z1 = 0; }
  const ex = x1 - x0, ey = y1 - y0, ez = z1 - z0;
  let c = cell > 0 && isFinite(cell) ? cell : Math.max(ex, ey, ez, 1e-6);
  c = Math.max(c, Math.max(ex, ey, ez) * 1e-7, 1e-12);
  const cap = Math.max(1024, Math.min(MAX_GRID_CELLS, count * 4));
  const size = (): [number, number, number] => [Math.floor(ex / c) + 1, Math.floor(ey / c) + 1, Math.floor(ez / c) + 1];
  let dims = size();
  while (dims[0] * dims[1] * dims[2] > cap) { c *= 1.25; dims = size(); }
  const cells = dims[0] * dims[1] * dims[2];
  const start = new Int32Array(cells + 1);
  const where = new Int32Array(count);
  const inv = 1 / c;
  const [nx, ny] = dims;
  for (let i = 0; i < count; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { where[i] = -1; continue; }
    const b = cellIndex(Math.floor((x - x0) * inv), dims[0]) + nx * (cellIndex(Math.floor((y - y0) * inv), dims[1]) + ny * cellIndex(Math.floor((z - z0) * inv), dims[2]));
    where[i] = b;
    start[b + 1]++;
  }
  for (let b = 0; b < cells; b++) start[b + 1] += start[b];
  const items = new Int32Array(start[cells]);
  const fill = start.slice(0, cells);
  for (let i = 0; i < count; i++) if (where[i] >= 0) items[fill[where[i]]++] = i;
  return { P, count, min: [x0, y0, z0], cell: c, dims, start, items };
}

const cellIndex = (v: number, n: number): number => (v < 0 ? 0 : v >= n ? n - 1 : v);

/** Calls `fn(j, distanceSquared)` for every point j within `r` of (x, y, z) (j may be the point itself when it sits there). */
export function forEachWithin(g: NearGrid, x: number, y: number, z: number, r: number, fn: (j: number, d2: number) => void): void {
  if (!(r >= 0) || !g.items.length) return;
  const { P, start, items, dims, min, cell } = g;
  const inv = 1 / cell, r2 = r * r;
  const ax = Math.floor((x - r - min[0]) * inv), bx = Math.floor((x + r - min[0]) * inv);
  const ay = Math.floor((y - r - min[1]) * inv), by = Math.floor((y + r - min[1]) * inv);
  const az = Math.floor((z - r - min[2]) * inv), bz = Math.floor((z + r - min[2]) * inv);
  if (bx < 0 || by < 0 || bz < 0 || ax >= dims[0] || ay >= dims[1] || az >= dims[2]) return;
  const x0 = Math.max(0, ax), x1 = Math.min(dims[0] - 1, bx);
  const y0 = Math.max(0, ay), y1 = Math.min(dims[1] - 1, by);
  const z0 = Math.max(0, az), z1 = Math.min(dims[2] - 1, bz);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cy = y0; cy <= y1; cy++) {
      const row = dims[0] * (cy + dims[1] * cz);
      // the boxes of one row along x are next to each other in `start`, so they are one run of items
      for (let k = start[row + x0]; k < start[row + x1 + 1]; k++) {
        const j = items[k];
        const dx = P[j * 3] - x, dy = P[j * 3 + 1] - y, dz = P[j * 3 + 2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= r2) fn(j, d2);
      }
    }
  }
}

/** How many points are within `r` of (x, y, z); `skip` (a point number, or -1) is not counted. */
export function countWithin(g: NearGrid, x: number, y: number, z: number, r: number, skip = -1): number {
  let n = 0;
  forEachWithin(g, x, y, z, r, (j) => { if (j !== skip) n++; });
  return n;
}

/**
 * The `k` points nearest to (x, y, z) that are no farther than `maxDist` (Infinity = no limit), nearest first, written into `outIdx` /
 * `outD2` (squared distances; both at least k long). `skip` is a point number to leave out (the asking point itself), or -1.
 * Returns how many were found (0..k).
 */
export function nearestK(g: NearGrid, x: number, y: number, z: number, k: number, maxDist: number, outIdx: Int32Array | number[], outD2: Float64Array | number[], skip = -1): number {
  if (k <= 0 || !g.items.length) return 0;
  const { P, start, items, dims, min, cell } = g;
  const inv = 1 / cell, max2 = maxDist * maxDist;
  const cx = Math.floor((x - min[0]) * inv), cy = Math.floor((y - min[1]) * inv), cz = Math.floor((z - min[2]) * inv);
  // the farthest ring of boxes that can hold anything
  const far = Math.max(Math.abs(cx), Math.abs(cx - dims[0] + 1), Math.abs(cy), Math.abs(cy - dims[1] + 1), Math.abs(cz), Math.abs(cz - dims[2] + 1));
  const lastRing = isFinite(maxDist) ? Math.min(far, Math.ceil(maxDist * inv) + 1) : far;
  let found = 0;
  const visit = (bx: number, by: number, bz: number): void => {
    if (bx < 0 || by < 0 || bz < 0 || bx >= dims[0] || by >= dims[1] || bz >= dims[2]) return;
    const b = bx + dims[0] * (by + dims[1] * bz);
    for (let q = start[b]; q < start[b + 1]; q++) {
      const j = items[q];
      if (j === skip) continue;
      const dx = P[j * 3] - x, dy = P[j * 3 + 1] - y, dz = P[j * 3 + 2] - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > max2) continue;
      if (found === k && d2 >= outD2[k - 1]) continue;
      // insert, keeping the list sorted (ties: the lower point number first, so the answer is always the same)
      let at = found < k ? found : k - 1;
      while (at > 0 && (outD2[at - 1] > d2 || (outD2[at - 1] === d2 && outIdx[at - 1] > j))) { outD2[at] = outD2[at - 1]; outIdx[at] = outIdx[at - 1]; at--; }
      outD2[at] = d2;
      outIdx[at] = j;
      if (found < k) found++;
    }
  };
  for (let ring = 0; ring <= lastRing; ring++) {
    if (ring === 0) visit(cx, cy, cz);
    else {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dy = -ring; dy <= ring; dy++) {
          const edge = Math.abs(dz) === ring || Math.abs(dy) === ring;
          if (edge) for (let dx = -ring; dx <= ring; dx++) visit(cx + dx, cy + dy, cz + dz);
          else { visit(cx - ring, cy + dy, cz + dz); visit(cx + ring, cy + dy, cz + dz); }
        }
      }
    }
    // everything not yet seen is at least `ring` boxes' width away
    if (found === k) {
      const reach = ring * cell;
      if (outD2[k - 1] <= reach * reach) break;
    }
  }
  return found;
}
