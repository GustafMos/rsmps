/**
 * Finding the floor, walls and ceiling of a room from sparse 3D points (pure; no browser).
 *
 * Where the points come from: the phone's depth picture (sampled a few times a second while the room is scanned), the places the phone's
 * own surface finder hit, or, when the phone has plane detection, its own planes (see `surfaceFromPlane`). World +Y is up (a WebXR
 * reference space is gravity aligned), so the work is two simple problems:
 *   - floor and ceiling: a height with a spike of points at it (a histogram of heights). The floor is the lowest such spike clearly
 *     below where the phone has been, the ceiling the highest clearly above.
 *   - walls: between them, points seen from above lie along straight lines. A seeded RANSAC finds the line with most points, checks it is
 *     long and tall enough to be a wall, removes its points and looks again. Any number of walls (an L-shaped room finds six).
 * Every fit is thrown away and redone from the whole cloud, so `SurfaceTracker` holds them steady: a surface shows after two matching
 * fits in a row and is dropped after three misses.
 */
import { rotate, type Quat, type Vec3 } from './motion-math';
import type { DepthMap, ScanSurface, SurfaceKind } from './scan-data';
import type { Lens, XrPose } from './xr-math';

/** Points are thinned to one per voxel of this size (metres). */
export const VOXEL = 0.1;
export const MAX_VOXELS = 32000;
/** The grid the coverage uses on floors and ceilings and along walls. */
export const SURFACE_CELL = 0.45;
/** Fewest voxels before anything is looked for. */
export const MIN_POINTS = 120;
const Y_BIN = 0.05;
const MIN_LEVEL = 40;
const LEVEL_RATIO = 2.5;
const FLOOR_BELOW_PHONE = 0.7;
const CEILING_ABOVE_PHONE = 0.5;
const WALL_DIST = 0.09;
const WALL_MIN_VOXELS = 60;
const WALL_MIN_LENGTH = 0.9;
const WALL_MIN_HEIGHT = 0.6;
const WALL_GAP = 1.0;
const WALL_ATTEMPTS = 14;
const WALL_MAX = 10;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A tiny seeded random generator (the same cloud always gives the same surfaces). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points thinned to one per voxel, plus where the phone has been. */
export class SurfacePoints {
  /** x y z per voxel. */
  readonly xyz = new Float32Array(MAX_VOXELS * 3);
  n = 0;
  /** Voxels added since `takeAdded` was last called. */
  private added = 0;
  private map = new Map<number, number>();
  viewer = { n: 0, minY: Infinity, maxY: -Infinity, sx: 0, sz: 0 };

  add(x: number, y: number, z: number): boolean {
    if (!(Math.abs(x) < 40 && Math.abs(y) < 40 && Math.abs(z) < 40)) return false;
    const ix = Math.floor(x / VOXEL);
    const iy = Math.floor(y / VOXEL);
    const iz = Math.floor(z / VOXEL);
    const key = (((ix + 512) & 1023) << 20) | (((iy + 512) & 1023) << 10) | ((iz + 512) & 1023);
    if (this.map.has(key) || this.n >= MAX_VOXELS) return false;
    this.map.set(key, this.n);
    const i = this.n++ * 3;
    this.xyz[i] = x;
    this.xyz[i + 1] = y;
    this.xyz[i + 2] = z;
    this.added++;
    return true;
  }

  /** The phone was here (heights decide what can be a floor or a ceiling; the middle of the places decides which way a wall faces). */
  noteViewer(p: Vec3): void {
    const v = this.viewer;
    v.n++;
    v.minY = Math.min(v.minY, p[1]);
    v.maxY = Math.max(v.maxY, p[1]);
    v.sx += p[0];
    v.sz += p[2];
  }

  /** How many voxels are new since the last call. */
  takeAdded(): number {
    const a = this.added;
    this.added = 0;
    return a;
  }
}

/** Call `out(x, y, z)` for every depth measurement of one view (every `stride`-th cell), in the room's world. */
export function depthToWorld(depth: DepthMap, pose: XrPose, lens: Lens, stride: number, out: (x: number, y: number, z: number) => void): void {
  const m = depth.normDepthBufferFromNormView;
  const det = m[0] * m[5] - m[4] * m[1];
  if (Math.abs(det) < 1e-12 || !(lens[0] > 1e-6) || !(lens[1] > 1e-6)) return;
  const st = Math.max(1, Math.round(stride));
  const q = pose.q;
  // the rotation matrix of the pose, once
  const [x, y, z, w] = q;
  const n = Math.hypot(x, y, z, w) || 1;
  const qx = x / n, qy = y / n, qz = z / n, qw = w / n;
  const r0 = 1 - 2 * (qy * qy + qz * qz), r1 = 2 * (qx * qy - qz * qw), r2 = 2 * (qx * qz + qy * qw);
  const r3 = 2 * (qx * qy + qz * qw), r4 = 1 - 2 * (qx * qx + qz * qz), r5 = 2 * (qy * qz - qx * qw);
  const r6 = 2 * (qx * qz - qy * qw), r7 = 2 * (qy * qz + qx * qw), r8 = 1 - 2 * (qx * qx + qy * qy);
  for (let row = 0; row < depth.height; row += st) {
    for (let col = 0; col < depth.width; col += st) {
      const raw = depth.data[row * depth.width + col];
      if (!raw) continue;
      const d = raw * depth.rawValueToMeters;
      if (!(d > 0.3 && d < 8)) continue;
      const dx = (col + 0.5) / depth.width - m[12];
      const dy = (row + 0.5) / depth.height - m[13];
      const vx = (m[5] * dx - m[4] * dy) / det;
      const vy = (-m[1] * dx + m[0] * dy) / det;
      if (vx < 0 || vx > 1 || vy < 0 || vy > 1) continue;
      const cx = ((2 * vx - 1 + lens[2]) * d) / lens[0];
      const cy = ((1 - 2 * vy + lens[3]) * d) / lens[1];
      const cz = -d;
      out(pose.p[0] + r0 * cx + r1 * cy + r2 * cz, pose.p[1] + r3 * cx + r4 * cy + r5 * cz, pose.p[2] + r6 * cx + r7 * cy + r8 * cz);
    }
  }
}

const cellKey = (ix: number, iz: number): number => ((ix + 2048) << 12) | (iz + 2048);

interface Peak {
  y: number;
  count: number;
}

/** Heights with a spike of points, lowest first. */
function levelPeaks(pts: SurfacePoints): Peak[] {
  const { xyz, n } = pts;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = xyz[i * 3 + 1];
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  const nb = Math.min(600, Math.ceil((hi - lo) / Y_BIN) + 3);
  const c = new Float64Array(nb);
  for (let i = 0; i < n; i++) c[Math.min(nb - 2, Math.floor((xyz[i * 3 + 1] - lo) / Y_BIN) + 1)]++;
  const s = new Float64Array(nb);
  for (let b = 1; b < nb - 1; b++) s[b] = c[b - 1] + c[b] + c[b + 1];
  const nz = Array.from(s).filter((v) => v > 0).sort((a, b) => a - b);
  const median = nz.length ? nz[Math.floor(nz.length / 2)] : 0;
  const need = Math.max(MIN_LEVEL, LEVEL_RATIO * Math.max(median, 8));
  const peaks: Peak[] = [];
  for (let b = 1; b < nb - 1; b++) {
    if (s[b] < need || s[b] < s[b - 1] || s[b] <= s[b + 1]) continue;
    const centre = lo + (b - 1 + 0.5) * Y_BIN;
    // the mean height of the points close to the spike
    let sum = 0;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const y = xyz[i * 3 + 1];
      if (Math.abs(y - centre) <= 0.085) {
        sum += y;
        k++;
      }
    }
    if (k) peaks.push({ y: sum / k, count: k });
  }
  // two spikes closer than 12 cm are one level: keep the stronger
  const merged: Peak[] = [];
  for (const p of peaks) {
    const last = merged[merged.length - 1];
    if (last && p.y - last.y < 0.12) {
      if (p.count > last.count) merged[merged.length - 1] = p;
    } else merged.push(p);
  }
  return merged;
}

/** The grid cells (x, z) of a floor or ceiling level: where points lie at that height, filled in between (so unseen holes count). */
function levelCells(pts: SurfacePoints, y: number): { cells: number[]; bbox: [number, number, number, number]; voxels: number } {
  const { xyz, n } = pts;
  const have = new Set<number>();
  let voxels = 0;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    if (Math.abs(xyz[i * 3 + 1] - y) > 0.09) continue;
    voxels++;
    const x = xyz[i * 3];
    const z = xyz[i * 3 + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
    have.add(cellKey(Math.floor(x / SURFACE_CELL), Math.floor(z / SURFACE_CELL)));
  }
  // fill each row and each column between its first and last cell, keep what both fill (an L stays an L)
  const rows = new Map<number, [number, number]>();
  const cols = new Map<number, [number, number]>();
  for (const k of have) {
    const ix = (k >> 12) - 2048;
    const iz = (k & 4095) - 2048;
    const r = rows.get(iz);
    if (!r) rows.set(iz, [ix, ix]);
    else {
      r[0] = Math.min(r[0], ix);
      r[1] = Math.max(r[1], ix);
    }
    const c = cols.get(ix);
    if (!c) cols.set(ix, [iz, iz]);
    else {
      c[0] = Math.min(c[0], iz);
      c[1] = Math.max(c[1], iz);
    }
  }
  const cells: number[] = [];
  for (const [iz, [a, b]] of rows) {
    for (let ix = a; ix <= b; ix++) {
      const c = cols.get(ix);
      if (c && iz >= c[0] && iz <= c[1]) cells.push(ix, iz);
    }
  }
  return { cells, bbox: [x0, x1, z0, z1], voxels };
}

function levelSurface(kind: 'floor' | 'ceiling', y: number, pts: SurfacePoints): ScanSurface | null {
  const lc = levelCells(pts, y);
  if (lc.cells.length < 6 || lc.voxels < MIN_LEVEL) return null; // three cells (a pair of numbers each)
  if (lc.cells.length > 2000) lc.cells.length = 2000;
  const [x0, x1, z0, z1] = lc.bbox;
  const up = kind === 'floor';
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return { kind, n: [0, up ? 1 : -1, 0], d: up ? y : -y, c: [cx, y, cz], u: [1, 0, 0], v: [0, 0, 1], ext: [x0 - cx, x1 - cx, z0 - cz, z1 - cz], source: 'depth', support: lc.voxels, cells: lc.cells };
}

/** One RANSAC wall: the line with most points among the candidates (indices into `pts`), or null. */
function bestLine(pts: SurfacePoints, cand: number[], rnd: () => number): { a: [number, number]; dir: [number, number] } | null {
  const sampleN = Math.min(cand.length, 1200);
  const sample: number[] = [];
  if (cand.length <= sampleN) sample.push(...cand);
  else for (let i = 0; i < sampleN; i++) sample.push(cand[Math.floor(rnd() * cand.length)]);
  let best = 0;
  let bestLineV: { a: [number, number]; dir: [number, number] } | null = null;
  const xyz = pts.xyz;
  for (let it = 0; it < 160; it++) {
    const i = sample[Math.floor(rnd() * sample.length)];
    const j = sample[Math.floor(rnd() * sample.length)];
    const ax = xyz[i * 3], az = xyz[i * 3 + 2];
    const dx = xyz[j * 3] - ax, dz = xyz[j * 3 + 2] - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.6) continue;
    const nx = -dz / len, nz = dx / len;
    let score = 0;
    for (let k = 0; k < sample.length; k++) {
      const q = sample[k] * 3;
      if (Math.abs(nx * (xyz[q] - ax) + nz * (xyz[q + 2] - az)) <= WALL_DIST) score++;
    }
    if (score > best) {
      best = score;
      bestLineV = { a: [ax, az], dir: [dx / len, dz / len] };
    }
  }
  return best >= Math.min(25, sample.length / 4) ? bestLineV : null;
}

function wallsFrom(pts: SurfacePoints, floorY: number | null, ceilY: number | null, seed: number): ScanSurface[] {
  const { xyz, n, viewer } = pts;
  const lo = floorY !== null ? floorY + 0.2 : viewer.minY - 0.9;
  const hi = ceilY !== null ? ceilY - 0.2 : viewer.maxY + 0.5;
  let cand: number[] = [];
  for (let i = 0; i < n; i++) {
    const y = xyz[i * 3 + 1];
    if (y >= lo && y <= hi) cand.push(i);
  }
  const rnd = mulberry32(seed);
  const walls: ScanSurface[] = [];
  const cxView = viewer.n ? viewer.sx / viewer.n : 0;
  const czView = viewer.n ? viewer.sz / viewer.n : 0;
  for (let attempt = 0; attempt < WALL_ATTEMPTS && walls.length < WALL_MAX && cand.length >= WALL_MIN_VOXELS; attempt++) {
    const line = bestLine(pts, cand, rnd);
    if (!line) break;
    let { a, dir } = line;
    // refine: the points near the line, a straight line through them by principal axes, twice
    let inl: number[] = [];
    for (let pass = 0; pass < 2; pass++) {
      const nx = -dir[1], nz = dir[0];
      inl = [];
      let mx = 0, mz = 0;
      const tol = pass === 0 ? 0.11 : WALL_DIST;
      for (const i of cand) {
        if (Math.abs(nx * (xyz[i * 3] - a[0]) + nz * (xyz[i * 3 + 2] - a[1])) <= tol) {
          inl.push(i);
          mx += xyz[i * 3];
          mz += xyz[i * 3 + 2];
        }
      }
      if (inl.length < 10) break;
      mx /= inl.length;
      mz /= inl.length;
      let sxx = 0, sxz = 0, szz = 0;
      for (const i of inl) {
        const ex = xyz[i * 3] - mx, ez = xyz[i * 3 + 2] - mz;
        sxx += ex * ex;
        sxz += ex * ez;
        szz += ez * ez;
      }
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
      dir = [Math.cos(ang), Math.sin(ang)];
      a = [mx, mz];
    }
    if (inl.length < WALL_MIN_VOXELS) {
      // too thin to be a wall: those points are not worth looking at again
      const drop = new Set(inl);
      cand = cand.filter((i) => !drop.has(i));
      continue;
    }
    // along the line, the longest stretch without a gap
    const t = inl.map((i) => ({ i, t: dir[0] * (xyz[i * 3] - a[0]) + dir[1] * (xyz[i * 3 + 2] - a[1]) })).sort((p, q) => p.t - q.t);
    let bestRun: [number, number] = [0, 0];
    let start = 0;
    for (let k = 1; k <= t.length; k++) {
      if (k === t.length || t[k].t - t[k - 1].t > WALL_GAP) {
        if (k - start > bestRun[1] - bestRun[0]) bestRun = [start, k];
        start = k;
      }
    }
    const run = t.slice(bestRun[0], bestRun[1]);
    const drop = new Set(inl);
    let ok = run.length >= WALL_MIN_VOXELS && run[run.length - 1].t - run[0].t >= WALL_MIN_LENGTH;
    let yLo = Infinity, yHi = -Infinity;
    if (ok) {
      const ys = run.map((r) => xyz[r.i * 3 + 1]).sort((p, q) => p - q);
      yLo = ys[Math.floor(ys.length * 0.03)];
      yHi = ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.97))];
      ok = yHi - yLo >= WALL_MIN_HEIGHT;
    }
    cand = cand.filter((i) => !drop.has(i));
    if (!ok) continue;
    const t0 = run[0].t;
    const t1 = run[run.length - 1].t;
    const tm = (t0 + t1) / 2;
    const mid: [number, number] = [a[0] + dir[0] * tm, a[1] + dir[1] * tm];
    let nrm: [number, number] = [-dir[1], dir[0]];
    if (nrm[0] * (cxView - mid[0]) + nrm[1] * (czView - mid[1]) < 0) nrm = [-nrm[0], -nrm[1]];
    const base = floorY ?? yLo;
    const top = Math.max(ceilY ?? yHi, base + 0.5);
    walls.push({
      kind: 'wall',
      n: [nrm[0], 0, nrm[1]],
      d: nrm[0] * mid[0] + nrm[1] * mid[1],
      c: [mid[0], base, mid[1]],
      u: [dir[0], 0, dir[1]],
      v: [0, 1, 0],
      ext: [t0 - tm - 0.05, t1 - tm + 0.05, 0, top - base],
      source: 'depth',
      support: run.length,
    });
  }
  return walls;
}

/** Fit floor, ceiling and walls to the cloud (nothing is remembered between calls: see `SurfaceTracker`). */
export function findSurfaces(pts: SurfacePoints, seed = 7): ScanSurface[] {
  if (pts.n < MIN_POINTS) return [];
  const v = pts.viewer;
  const yMin = v.n ? v.minY : 1.4;
  const yMax = v.n ? v.maxY : 1.4;
  const peaks = levelPeaks(pts);
  let floor: ScanSurface | null = null;
  let ceiling: ScanSurface | null = null;
  for (const p of peaks) {
    if (p.y <= yMin - FLOOR_BELOW_PHONE) {
      floor = levelSurface('floor', p.y, pts);
      if (floor) break;
    }
  }
  for (const p of [...peaks].reverse()) {
    if (p.y >= yMax + CEILING_ABOVE_PHONE && (!floor || p.y - floor.c[1] >= 1.8)) {
      ceiling = levelSurface('ceiling', p.y, pts);
      if (ceiling) break;
    }
  }
  const walls = wallsFrom(pts, floor ? floor.c[1] : null, ceiling ? ceiling.c[1] : null, seed);
  return [...(floor ? [floor] : []), ...walls, ...(ceiling ? [ceiling] : [])];
}

/* ------------------------------------------------------------------ the phone's own planes */

/** One plane as the phone's surface finder reports it, already read out of the XR objects. `polygon` is (x, z) in the plane's own space. */
export interface DevicePlane {
  orientation: 'horizontal' | 'vertical';
  label?: string;
  p: Vec3;
  q: Quat;
  polygon: [number, number][];
}

const pointInPoly = (x: number, z: number, poly: readonly [number, number][]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

/** What the phone's own plane is in the room, or null (a table, a chair seat, a slope). `ref` = where the phone has been. */
export function surfaceFromPlane(pl: DevicePlane, ref: { minY: number; maxY: number; cx: number; cz: number }): ScanSurface | null {
  if (pl.polygon.length < 3) return null;
  const world = pl.polygon.map(([x, z]) => rotate(pl.q, [x, 0, z]).map((v, i) => v + pl.p[i]) as Vec3);
  if (pl.orientation === 'horizontal') {
    const label = (pl.label ?? '').toLowerCase();
    const y = world.reduce((s, p) => s + p[1], 0) / world.length;
    const kind: SurfaceKind | null = label === 'floor' ? 'floor' : label === 'ceiling' ? 'ceiling' : label === 'table' || label === 'seat' || label === 'desk' ? null : y <= ref.minY - FLOOR_BELOW_PHONE ? 'floor' : y >= ref.maxY + CEILING_ABOVE_PHONE ? 'ceiling' : null;
    if (!kind) return null;
    const poly: [number, number][] = world.map((p) => [p[0], p[2]]);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const cells: number[] = [];
    const corner = new Set(poly.map(([x, z]) => cellKey(Math.floor(x / SURFACE_CELL), Math.floor(z / SURFACE_CELL))));
    for (let ix = Math.floor(x0 / SURFACE_CELL); ix <= Math.floor(x1 / SURFACE_CELL) && cells.length < 2000; ix++)
      for (let iz = Math.floor(z0 / SURFACE_CELL); iz <= Math.floor(z1 / SURFACE_CELL) && cells.length < 2000; iz++)
        if (corner.has(cellKey(ix, iz)) || pointInPoly((ix + 0.5) * SURFACE_CELL, (iz + 0.5) * SURFACE_CELL, poly)) cells.push(ix, iz);
    if (cells.length < 2) return null;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const up = kind === 'floor';
    return { kind, n: [0, up ? 1 : -1, 0], d: up ? y : -y, c: [cx, y, cz], u: [1, 0, 0], v: [0, 0, 1], ext: [x0 - cx, x1 - cx, z0 - cz, z1 - cz], source: 'device', support: pl.polygon.length, cells };
  }
  // a wall: its along-direction is the plane's own x axis flattened, its normal is horizontal
  const ax = rotate(pl.q, [1, 0, 0]);
  let u: Vec3 = [ax[0], 0, ax[2]];
  let ul = Math.hypot(u[0], u[2]);
  if (ul < 0.2) {
    const az = rotate(pl.q, [0, 0, 1]);
    u = [az[0], 0, az[2]];
    ul = Math.hypot(u[0], u[2]);
  }
  if (ul < 1e-6) return null;
  u = [u[0] / ul, 0, u[2] / ul];
  let t0 = Infinity, t1 = -Infinity, y0 = Infinity, y1 = -Infinity, mx = 0, mz = 0;
  for (const p of world) {
    const t = u[0] * p[0] + u[2] * p[2];
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
    mx += p[0];
    mz += p[2];
  }
  mx /= world.length;
  mz /= world.length;
  if (y1 - y0 < 0.4 || t1 - t0 < 0.5) return null;
  let nrm: Vec3 = [-u[2], 0, u[0]];
  if (nrm[0] * (ref.cx - mx) + nrm[2] * (ref.cz - mz) < 0) nrm = [-nrm[0], 0, -nrm[2]];
  const tm = (t0 + t1) / 2;
  const base: Vec3 = [u[0] * (tm - (u[0] * mx + u[2] * mz)) + mx, y0, u[2] * (tm - (u[0] * mx + u[2] * mz)) + mz];
  return { kind: 'wall', n: nrm, d: nrm[0] * mx + nrm[2] * mz, c: base, u, v: [0, 1, 0], ext: [t0 - tm, t1 - tm, 0, y1 - y0], source: 'device', support: pl.polygon.length };
}

/** The phone's planes first; a depth-found surface only where the phone found none of the same kind there. */
export function mergeSurfaces(device: readonly ScanSurface[], fitted: readonly ScanSurface[]): ScanSurface[] {
  const out = [...device];
  for (const s of fitted) {
    const dup = device.some((o) => {
      if (o.kind !== s.kind) return false;
      if (s.kind === 'wall') return dot(o.n, s.n) > 0.95 && Math.abs(o.d - s.d) < 0.3;
      return Math.abs(o.d - s.d) < 0.3;
    });
    if (!dup) out.push(s);
  }
  return out;
}

/* ------------------------------------------------------------------ holding the fits steady */

interface Tracked {
  s: ScanSurface;
  seen: number;
  missed: number;
}

export const CONFIRM_AFTER = 2;
export const DROP_AFTER = 3;

export class SurfaceTracker {
  private items: Tracked[] = [];
  version = 0;

  private same(a: ScanSurface, b: ScanSurface): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'wall') return dot(a.n, b.n) >= Math.cos((10 * Math.PI) / 180) && Math.abs(a.d - b.d) < 0.2 && alongOverlap(a, b);
    return Math.abs(a.d - b.d) < 0.2;
  }

  update(found: readonly ScanSurface[]): void {
    const before = this.signature();
    const matched = new Set<Tracked>();
    const fresh: Tracked[] = [];
    for (const f of found) {
      const hit = this.items.find((t) => !matched.has(t) && this.same(t.s, f));
      if (hit) {
        matched.add(hit);
        hit.seen++;
        hit.missed = 0;
        hit.s = f.kind === 'wall' ? unionAlong(hit.s, f) : f;
      } else fresh.push({ s: f, seen: 1, missed: 0 });
    }
    for (const t of this.items) {
      if (matched.has(t)) continue;
      t.missed++;
      // a floor or ceiling found at another height replaces the old one at once
      if (fresh.some((f) => f.s.kind === t.s.kind && t.s.kind !== 'wall')) t.missed = DROP_AFTER;
    }
    this.items = [...this.items.filter((t) => t.missed < DROP_AFTER && !(t.seen < CONFIRM_AFTER && t.missed > 0)), ...fresh];
    const after = this.signature();
    if (before !== after) this.version++;
  }

  /** What would make the drawing different: which surfaces are confirmed, and their places to about 10 cm (extents to 25 cm). */
  private signature(): string {
    return this.confirmed()
      .map((s) => `${s.kind}${s.d.toFixed(1)}${s.ext.map((e) => Math.round(e * 4)).join(',')}${s.cells ? s.cells.length : ''}`)
      .join('|');
  }

  /** The surfaces that were found in two fits running (and not lost since). */
  confirmed(): ScanSurface[] {
    return this.items.filter((t) => t.seen >= CONFIRM_AFTER).map((t) => t.s);
  }

  /** Forget everything. */
  clear(): void {
    this.items = [];
    this.version++;
  }
}

const alongOverlap = (a: ScanSurface, b: ScanSurface): boolean => {
  // positions of both along a's u axis
  const ta = (p: Vec3) => dot(a.u, p);
  const a0 = ta(a.c) + a.ext[0];
  const a1 = ta(a.c) + a.ext[1];
  const b0 = ta(b.c) + (dot(a.u, b.u) >= 0 ? b.ext[0] : -b.ext[1]);
  const b1 = ta(b.c) + (dot(a.u, b.u) >= 0 ? b.ext[1] : -b.ext[0]);
  return Math.min(a1, b1) - Math.max(a0, b0) > -1.0;
};

/** The same wall seen again: the longer of the two stretches along it, the newer line. */
function unionAlong(old: ScanSurface, nw: ScanSurface): ScanSurface {
  const tc = dot(nw.u, nw.c);
  const sign = dot(nw.u, old.u) >= 0 ? 1 : -1;
  const o0 = dot(nw.u, old.c) + (sign > 0 ? old.ext[0] : -old.ext[1]) - tc;
  const o1 = dot(nw.u, old.c) + (sign > 0 ? old.ext[1] : -old.ext[0]) - tc;
  const e0 = Math.min(nw.ext[0], o0);
  const e1 = Math.max(nw.ext[1], o1);
  const e3 = Math.max(nw.ext[3], old.ext[3] + (old.c[1] - nw.c[1]));
  return { ...nw, ext: [e0, e1, 0, Math.max(e3, nw.ext[3])], support: Math.max(old.support, nw.support) };
}
