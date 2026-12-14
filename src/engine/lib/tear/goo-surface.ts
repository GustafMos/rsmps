/**
 * Tear Apart, Goo: the slime as ONE smooth surface. A field on a small 3D grid is the sum of soft balls (one per particle, reaching about
 * two particle gaps, so neighbours melt together and the lumpiness of single particles disappears) plus thin tubes along the links that
 * have been drawn out (thinner the longer they are: r = r0 * sqrt(rest0 / length), so a thread keeps its volume). The surface sits where
 * the field is about half of what it is deep inside the slime, and is turned into a mesh by surface nets (see surface.ts), with normals
 * from the field's gradient. A stretched neck becomes a thread that sags, and a snapped end is a rounded tip.
 * The grid cell is fixed for a sheet and the grid sits on whole multiples of the cell in the world, so the surface does not shimmer.
 */
import { surfaceNets } from './surface';
import { buildNearGrid, forEachWithin } from '../points-near';
import { len3 } from './common';
import type { GooSolver } from './goo';
import type { TearSheet } from './types';

/** The grid cell, as a share of a particle gap (fixed for a sheet, so the surface does not shimmer as the slime stretches). */
const CELL = 0.5;
const CELL_PHONE = 0.62;
/** Most grid cells (a cell count over this makes the cell bigger in steps of 25%). */
const MAX_CELLS = 220_000;
const MAX_CELLS_PHONE = 90_000;
/** The reach of a particle's soft ball, in particle gaps. */
const KERNEL = 2.4;
/** The surface sits where the field is this share of what it is deep inside the slime. */
const ISO = 0.42;
/** A thread is never thinner than this many cells (it would fall between the grid points and break into beads). */
const MIN_STRAND = 0.8;
/** Links this much longer than at the start get a thread of their own (shorter ones are covered by the balls). */
const STRAND_FROM = 1.35;

/** A small screen or a weak device gets a coarser grid (feature-detected; it changes only how finely the slime is drawn, never the simulation). */
export function phoneBudget(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 4) return true;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 820;
}

/** What the soft balls of the starting lump add up to deep inside it (the field there), worked out once per sheet. */
const bulkCache = new WeakMap<TearSheet, number>();
function bulkOf(sh: TearSheet): number {
  const have = bulkCache.get(sh);
  if (have !== undefined) return have;
  const R = KERNEL * sh.spacing;
  const g = buildNearGrid(sh.P, sh.count, R);
  const sums: number[] = [];
  const step = Math.max(1, Math.floor(sh.count / 300));
  for (let i = 0; i < sh.count; i += step) {
    let t = 0;
    forEachWithin(g, sh.P[i * 3], sh.P[i * 3 + 1], sh.P[i * 3 + 2], R, (j) => {
      const d2 = (sh.P[i * 3] - sh.P[j * 3]) ** 2 + (sh.P[i * 3 + 1] - sh.P[j * 3 + 1]) ** 2 + (sh.P[i * 3 + 2] - sh.P[j * 3 + 2]) ** 2;
      const q = 1 - d2 / (R * R);
      t += q * q * q;
    });
    sums.push(t);
  }
  sums.sort((a, b) => a - b);
  // the upper part: particles deep inside (the loosest ones are on the skin)
  const v = sums.length ? sums[Math.floor(sums.length * 0.8)] : 1;
  bulkCache.set(sh, v);
  return v;
}

/**
 * The part of the world the slime is drawn in: the starting lump with room to be pulled out sideways and to hang down. Anything that
 * falls or flies beyond is out of the picture anyway, and drawing it would make the grid coarse for everything else.
 */
export function gooViewBox(box: ArrayLike<number>): [number, number, number, number, number, number] {
  const W = box[3] - box[0], H = box[4] - box[1], D = box[5] - box[2];
  return [box[0] - 2.2 * W, box[1] - 2.8 * H, box[2] - 2.2 * Math.max(W, D), box[3] + 2.2 * W, box[4] + 1.1 * H, box[5] + 2.2 * Math.max(W, D)];
}

export interface GooSurface {
  positions: Float32Array;
  normals: Float32Array;
  /** Straight rgb per vertex, 0..1. */
  colors: Float32Array;
  /** Triangles wound counter-clockwise seen from outside. */
  indices: Uint32Array;
}

export interface GooSurfaceInfo {
  cells: number;
  balls: number;
  strands: number;
}

export function gooSurface(sv: GooSolver, base: [number, number, number], info?: GooSurfaceInfo): GooSurface | null {
  const { sheet: sh, n, x } = sv;
  const sp = sh.spacing;
  const phone = phoneBudget();
  // bounds of the slime now
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  let any = false;
  const vb = gooViewBox(sh.box);
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!sh.present[i]) continue;
    const px = x[i * 3], py = x[i * 3 + 1], pz = x[i * 3 + 2];
    if (px < vb[0] || px > vb[3] || py < vb[1] || py > vb[4] || pz < vb[2] || pz > vb[5]) continue;
    seen[i] = 1;
    any = true;
    if (px < x0) x0 = px; if (px > x1) x1 = px;
    if (py < y0) y0 = py; if (py > y1) y1 = py;
    if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
  }
  if (!any) return null;
  const R = KERNEL * sp;
  const R0 = sp * 0.9;
  const bulk = bulkOf(sh);
  const iso = ISO * bulk;
  // a fixed cell; only if the slime has spread so far that the grid would be too big does it grow, in steps
  let cell = sp * (phone ? CELL_PHONE : CELL);
  const cap = phone ? MAX_CELLS_PHONE : MAX_CELLS;
  const dimsFor = (c: number) => {
    const ia = Math.floor((x0 - R) / c) - 1, ja = Math.floor((y0 - R) / c) - 1, ka = Math.floor((z0 - R) / c) - 1;
    return [ia, ja, ka, Math.ceil((x1 + R) / c) + 2 - ia, Math.ceil((y1 + R) / c) + 2 - ja, Math.ceil((z1 + R) / c) + 2 - ka];
  };
  let d = dimsFor(cell);
  while (d[3] * d[4] * d[5] > cap) { cell *= 1.25; d = dimsFor(cell); }
  const [ci, cj, ck, nx, ny, nz] = d;
  // the grid sits on whole multiples of the cell in the world
  const ox = ci * cell, oy = cj * cell, oz = ck * cell;
  const total = nx * ny * nz;
  const inv = 1 / cell;
  const acc = new Float32Array(total);
  const col = new Float32Array(total * 3);
  const cap3 = new Float32Array(total);
  const ccol = new Float32Array(total * 3);
  const cr = sh.color;
  const minR = MIN_STRAND * cell;
  const rc = R * inv;
  const rc2 = rc * rc;
  let balls = 0;

  for (let i = 0; i < n; i++) {
    if (!seen[i]) continue;
    balls++;
    const px = (x[i * 3] - ox) * inv, py = (x[i * 3 + 1] - oy) * inv, pz = (x[i * 3 + 2] - oz) * inv;
    const ia = Math.max(0, Math.floor(px - rc)), ib = Math.min(nx - 1, Math.ceil(px + rc));
    const ja = Math.max(0, Math.floor(py - rc)), jb = Math.min(ny - 1, Math.ceil(py + rc));
    const ka = Math.max(0, Math.floor(pz - rc)), kb = Math.min(nz - 1, Math.ceil(pz + rc));
    const c0 = cr[i * 4], c1 = cr[i * 4 + 1], c2 = cr[i * 4 + 2];
    for (let k = ka; k <= kb; k++) {
      const dz = k - pz;
      for (let j = ja; j <= jb; j++) {
        const dy = j - py;
        const dyz = dy * dy + dz * dz;
        if (dyz >= rc2) continue;
        const span = Math.sqrt(rc2 - dyz);
        const i0 = Math.max(ia, Math.ceil(px - span)), i1 = Math.min(ib, Math.floor(px + span));
        let idx = i0 + nx * (j + ny * k);
        for (let ii = i0; ii <= i1; ii++, idx++) {
          const dx = ii - px;
          const q = 1 - (dx * dx + dyz) / rc2;
          const w = q * q * q;
          acc[idx] += w;
          col[idx * 3] += w * c0; col[idx * 3 + 1] += w * c1; col[idx * 3 + 2] += w * c2;
        }
      }
    }
  }

  // threads: a tube for each link drawn out well past its first length, as thin as the slime in it (volume kept); sampled along the link,
  // the highest value wins so tubes side by side do not add up to something fatter
  let strands = 0;
  for (let l = 0; l < sv.L; l++) {
    if (sv.broken[l]) continue;
    const a = sv.la[l], b = sv.lb[l];
    if (!seen[a] || !seen[b]) continue;
    const len = len3(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    if (len < STRAND_FROM * sv.rest0[l]) continue;
    const r = Math.max(minR, Math.min(R0, R0 * Math.sqrt(sv.rest0[l] / len)));
    const rcc = r * inv;
    const lim = rcc + 1;
    const lim2 = lim * lim;
    const ax = (x[a * 3] - ox) * inv, ay = (x[a * 3 + 1] - oy) * inv, az = (x[a * 3 + 2] - oz) * inv;
    const ex = (x[b * 3] - ox) * inv - ax, ey = (x[b * 3 + 1] - oy) * inv - ay, ez = (x[b * 3 + 2] - oz) * inv - az;
    const lenC = len * inv;
    const ca0 = cr[a * 4], ca1 = cr[a * 4 + 1], ca2 = cr[a * 4 + 2], cb0 = cr[b * 4], cb1 = cr[b * 4 + 1], cb2 = cr[b * 4 + 2];
    strands++;
    const steps = Math.max(1, Math.ceil(lenC / 0.7));
    for (let q = 0; q <= steps; q++) {
      const t = q / steps, u = 1 - t;
      const px = ax + ex * t, py = ay + ey * t, pz = az + ez * t;
      const ia = Math.max(0, Math.floor(px - lim)), ib = Math.min(nx - 1, Math.ceil(px + lim));
      const ja = Math.max(0, Math.floor(py - lim)), jb = Math.min(ny - 1, Math.ceil(py + lim));
      const ka = Math.max(0, Math.floor(pz - lim)), kb = Math.min(nz - 1, Math.ceil(pz + lim));
      const c0 = ca0 * u + cb0 * t, c1 = ca1 * u + cb1 * t, c2 = ca2 * u + cb2 * t;
      for (let k = ka; k <= kb; k++) {
        const dz = k - pz;
        for (let j = ja; j <= jb; j++) {
          const dy = j - py;
          const dyz = dy * dy + dz * dz;
          if (dyz > lim2) continue;
          const span = Math.sqrt(lim2 - dyz);
          const i0 = Math.max(ia, Math.ceil(px - span)), i1 = Math.min(ib, Math.floor(px + span));
          let idx = i0 + nx * (j + ny * k);
          for (let ii = i0; ii <= i1; ii++, idx++) {
            const dx = ii - px;
            // 0 outside, 1 inside, a half at the tube's own radius (so the surface lands there)
            let f = rcc - Math.sqrt(dx * dx + dyz) + 0.5;
            if (f <= 0) continue;
            if (f > 1) f = 1;
            const v = bulk * f * f * (3 - 2 * f);
            if (v > cap3[idx]) { cap3[idx] = v; ccol[idx * 3] = c0; ccol[idx * 3 + 1] = c1; ccol[idx * 3 + 2] = c2; }
          }
        }
      }
    }
  }
  let field = new Float32Array(total);
  for (let i = 0; i < total; i++) field[i] = acc[i] > cap3[i] ? acc[i] : cap3[i];
  // one soft pass along each axis: the ridges that rows of particles leave (pleats where the slime is held in a line) melt away
  field = blur121(field, nx, ny, nz);
  if (info) { info.cells = total; info.balls = balls; info.strands = strands; }
  const mesh = surfaceNets(field, nx, ny, nz, iso, true);
  if (!mesh) return null;
  // colours are read at the grid positions
  const m = mesh.positions.length / 3;
  const positions = new Float32Array(m * 3), colors = new Float32Array(m * 3);
  for (let q = 0; q < m; q++) {
    const gx = mesh.positions[q * 3], gy = mesh.positions[q * 3 + 1], gz = mesh.positions[q * 3 + 2];
    positions[q * 3] = ox + gx * cell; positions[q * 3 + 1] = oy + gy * cell; positions[q * 3 + 2] = oz + gz * cell;
    const i0 = Math.floor(gx), j0 = Math.floor(gy), k0 = Math.floor(gz);
    let w = 0, r = 0, g = 0, b = 0;
    for (let c = 0; c < 8; c++) {
      const idx = i0 + (c & 1) + nx * (j0 + ((c >> 1) & 1) + ny * (k0 + ((c >> 2) & 1)));
      const a = acc[idx];
      if (a > 0) { w += a; r += col[idx * 3]; g += col[idx * 3 + 1]; b += col[idx * 3 + 2]; }
      const sw = cap3[idx];
      if (sw > 0) { w += sw; r += sw * ccol[idx * 3]; g += sw * ccol[idx * 3 + 1]; b += sw * ccol[idx * 3 + 2]; }
    }
    if (w > 0) { colors[q * 3] = r / w; colors[q * 3 + 1] = g / w; colors[q * 3 + 2] = b / w; }
    else { colors[q * 3] = base[0]; colors[q * 3 + 1] = base[1]; colors[q * 3 + 2] = base[2]; }
  }
  return { positions, normals: mesh.normals, colors, indices: mesh.indices };
}

/** A [1 2 1] / 4 blur along x, then y, then z (edges are left as they are). */
function blur121(f: Float32Array<ArrayBuffer>, nx: number, ny: number, nz: number): Float32Array<ArrayBuffer> {
  const g = new Float32Array(f.length);
  const sx = 1, sy = nx, sz = nx * ny;
  const pass = (src: Float32Array, dst: Float32Array, st: number, n: number, n1: number, s1: number, n2: number, s2: number) => {
    for (let b = 0; b < n2; b++) for (let a = 0; a < n1; a++) {
      const base = a * s1 + b * s2;
      dst[base] = src[base];
      for (let i = 1; i < n - 1; i++) { const k = base + i * st; dst[k] = 0.25 * src[k - st] + 0.5 * src[k] + 0.25 * src[k + st]; }
      dst[base + (n - 1) * st] = src[base + (n - 1) * st];
    }
  };
  pass(f, g, sx, nx, ny, sy, nz, sz);
  pass(g, f, sy, ny, nx, sx, nz, sz);
  pass(f, g, sz, nz, nx, sx, ny, sy);
  return g;
}
