/**
 * Tear Apart: what gets torn. `builtInSheet` is the printed card (or the slime lump) shown when nothing is wired; `sheetFromPoints` makes a
 * sheet of whatever points arrive (a picture's points become a regular grid, points with faces keep them, a loose cloud is joined up).
 * Everything stands upright facing the front camera, 4 units wide for a picture, z = 0 (the camera sits at -z).
 */
import type { PointsValue } from '../../types';
import { delaunayTriangles, flattestPlane } from '../hull3d';
import { hash01, noise2 } from './common';
import { PICTURE_WIDTH, pointSpacing } from '../points';
import type { TearMaterial, TearSheet } from './types';

/** Most particles a sheet may have (a phone copes with this). */
export const MAX_TEAR_PARTICLES = 40_000;
/** Detail (particles across) limits. */
export const DETAIL_MIN = 16;
export const DETAIL_MAX = 160;

type Rgba = [number, number, number, number];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A printed card: warm paper, a coral frame, big sun, soft stripes and dots. u, v in 0..1 (v = 0 at the top). Bold shapes so a tear reads. */
export function cardColor(u: number, v: number, aspect: number): Rgba {
  const x = (u - 0.5) * aspect, y = v - 0.5;
  // background: peach to sky gradient
  let r = mix(1.0, 0.72, v * 0.8), g = mix(0.86, 0.86, v), b = mix(0.72, 0.98, v);
  // diagonal soft stripes
  if (Math.sin((u * aspect + v) * 38) > 0.55) { r *= 0.94; g *= 0.94; b *= 0.96; }
  // big sun
  const d = Math.hypot(x, y + 0.04);
  if (d < 0.27) { r = 1.0; g = 0.78; b = 0.2; }
  if (d < 0.27 && d > 0.215) { r = 0.95; g = 0.4; b = 0.3; }
  // dots along the bottom
  const dx = ((u * aspect * 14) % 1) - 0.5, dy = ((v * 14) % 1) - 0.5;
  if (v > 0.78 && v < 0.93 && Math.hypot(dx, dy) < 0.28) { r = 0.3; g = 0.45; b = 0.8; }
  // thick frame
  const edge = Math.min(u * aspect, (1 - u) * aspect, v, 1 - v);
  if (edge < 0.045) { r = 0.9; g = 0.32; b = 0.3; }
  else if (edge < 0.062) { r = 1; g = 0.96; b = 0.9; }
  return [r, g, b, 1];
}

/**
 * A slab of raw meat: deep pink-red with pale streaks of gristle lying ALONG the pull (long in x, thin in y), a little marbling and a darker
 * rim. Matte. u, v in 0..1 (v = 0 at the top).
 */
export function meatColor(u: number, v: number, aspect: number): Rgba {
  const x = u * aspect, y = v;
  // streaks: long in x, thin in y
  const streak = noise2(x * 1.3, y * 46, 11) * 0.65 + noise2(x * 3.1, y * 90, 12) * 0.35;
  const pale = Math.max(0, Math.min(1, (streak - 0.52) * 4.2));
  const marble = noise2(x * 3, y * 7, 13);
  let r = 0.62 - 0.09 * marble, g = 0.13 + 0.03 * marble, b = 0.15 + 0.02 * marble;
  // pale pink streaks along the pull
  r = mix(r, 0.93, pale * 0.55); g = mix(g, 0.62, pale * 0.55); b = mix(b, 0.6, pale * 0.55);
  // a slightly darker, drier rim
  const edge = Math.min(u * aspect, (1 - u) * aspect, v, 1 - v);
  if (edge < 0.05) { const k = 1 - edge / 0.05; r *= 1 - 0.25 * k; g *= 1 - 0.3 * k; b *= 1 - 0.3 * k; }
  return [r, g, b, 1];
}

/** Slime: green with soft variation. */
export function slimeColor(u: number, v: number, base: [number, number, number] = [0.4, 0.85, 0.22]): Rgba {
  const n = 0.5 + 0.5 * Math.sin(u * 9 + Math.sin(v * 7) * 2) * Math.sin(v * 8 + 1.3);
  const k = 0.82 + 0.3 * n;
  return [Math.min(1, base[0] * k), Math.min(1, base[1] * k), Math.min(1, base[2] * k), 1];
}

interface GridOptions {
  cols: number;
  rows: number;
  width: number;
  height: number;
  colorAt: (u: number, v: number) => Rgba;
  /** Particles with `keep(u, v)` false do not exist (a blob outline, a picture's clear pixels). */
  keep?: (u: number, v: number, c: number, r: number) => boolean;
  /** z of a particle (a curl for paper, a dome for slime). */
  height3d?: (u: number, v: number) => number;
  /** 0..0.4: how far each particle is moved off the regular grid (in grid steps), and the diagonals are chosen at random, so cracks are not straight. */
  jitter?: number;
  seed?: number;
}

/** A regular grid of particles (row 0 at the top) joined into triangles that face the camera (-z), diagonals alternating. */
export function gridSheet(o: GridOptions): TearSheet {
  const { cols, rows } = o;
  const n = cols * rows;
  const P = new Float32Array(n * 3);
  const color = new Float32Array(n * 4);
  const present = new Uint8Array(n);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const u = cols > 1 ? c / (cols - 1) : 0.5, v = rows > 1 ? r / (rows - 1) : 0.5;
      const j = o.jitter ?? 0, sd = o.seed ?? 1;
      const gx = o.width / Math.max(1, cols - 1), gy = o.height / Math.max(1, rows - 1);
      // the border stays a straight line (it is the edge of the picture), the inside is shaken
      const jx = j && c > 0 && c < cols - 1 ? (hash01(i, sd * 2 + 1) - 0.5) * 2 * j * gx : 0;
      const jy = j && r > 0 && r < rows - 1 ? (hash01(i, sd * 2 + 2) - 0.5) * 2 * j * gy : 0;
      P[i * 3] = (u - 0.5) * o.width + jx;
      P[i * 3 + 1] = (0.5 - v) * o.height + jy;
      P[i * 3 + 2] = o.height3d ? o.height3d(u, v) : 0;
      const col = o.colorAt(u, v);
      color.set(col, i * 4);
      present[i] = !o.keep || o.keep(u, v, c, r) ? 1 : 0;
    }
  }
  const tris: number[] = [];
  const ok = (i: number) => present[i] === 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      const diag = o.jitter ? hash01(r * 7919 + c, (o.seed ?? 1) + 77) < 0.5 : (r + c) % 2 === 0;
      if (diag) {
        if (ok(a) && ok(b) && ok(d)) tris.push(a, b, d);
        if (ok(b) && ok(e) && ok(d)) tris.push(b, e, d);
      } else {
        if (ok(a) && ok(b) && ok(e)) tris.push(a, b, e);
        if (ok(a) && ok(e) && ok(d)) tris.push(a, e, d);
      }
    }
  }
  return finish(P, Uint32Array.from(tris), color, present, o.width / Math.max(1, cols - 1), { cols, rows });
}

function finish(P: Float32Array, tris: Uint32Array, color: Float32Array, present: Uint8Array, spacing: number, grid?: { cols: number; rows: number }, volume = false): TearSheet {
  const box: TearSheet['box'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < present.length; i++) {
    if (!present[i]) continue;
    for (let k = 0; k < 3; k++) {
      const v = P[i * 3 + k];
      if (v < box[k]) box[k] = v;
      if (v > box[k + 3]) box[k + 3] = v;
    }
  }
  if (!isFinite(box[0])) box.fill(0);
  return { count: present.length, P, tris, color, present, box, spacing, grid, volume: volume || undefined };
}

const sizeFor = (detail: number, aspect: number) => {
  const cols = Math.max(DETAIL_MIN, Math.min(DETAIL_MAX, Math.round(detail)));
  const rows = Math.max(8, Math.round(cols / aspect));
  return { cols, rows };
};

/** Particles of a lump of slime: a shaken lattice, `keep(x, y, z)` says what is inside. Row-major from the top, front (z < 0) first. */
function lumpOf(box: [number, number, number, number, number, number], spacing: number, keep: (x: number, y: number, z: number) => boolean, colorAt: (x: number, y: number, z: number) => Rgba, seed: number): TearSheet {
  const P: number[] = [], C: number[] = [];
  const [x0, y0, z0, x1, y1, z1] = box;
  const nx = Math.max(1, Math.round((x1 - x0) / spacing)), ny = Math.max(1, Math.round((y1 - y0) / spacing)), nz = Math.max(1, Math.round((z1 - z0) / spacing));
  let k = 0;
  for (let c = 0; c <= nx; c++) for (let r = 0; r <= ny; r++) for (let q = 0; q <= nz; q++, k++) {
    const jit = (a: number) => (hash01(k, seed * 5 + a) - 0.5) * 0.5 * spacing;
    const x = x0 + (c / nx) * (x1 - x0), y = y1 - (r / ny) * (y1 - y0), z = z0 + (q / Math.max(1, nz)) * (z1 - z0);
    if (!keep(x, y, z)) continue;
    P.push(x + jit(1), y + jit(2), z + jit(3));
    C.push(...colorAt(x, y, z));
  }
  const n = P.length / 3;
  return finish(Float32Array.from(P), new Uint32Array(0), Float32Array.from(C), new Uint8Array(n).fill(1), spacing, undefined, true);
}

/** Most particles a lump of slime has. */
export const MAX_GOO_PARTICLES = 2400;

const gooCount = (detail: number) => Math.max(500, Math.min(MAX_GOO_PARTICLES, Math.round(1400 * (detail / 80) ** 1.5)));

/** What shows when nothing is wired: a printed card for Paper, a green lump for Goo. */
export function builtInSheet(material: TearMaterial, detail: number, gooColor: [number, number, number] = [0.4, 0.85, 0.22], seed = 1): TearSheet {
  if (material === 'goo') {
    // an egg of slime, wider than tall, as thick as it is tall; the particles fill it evenly
    const a = 1.6, b = 1.0, c = 0.55;
    const volume = (4 / 3) * Math.PI * a * b * c;
    const spacing = Math.cbrt(volume / gooCount(detail));
    return lumpOf([-a, -b, -c, a, b, c], spacing, (x, y, z) => (x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2 <= 1, (x, y) => slimeColor((x / a + 1) / 2, (1 - y / b) / 2, gooColor), seed);
  }
  const aspect = 4 / 3;
  const { cols, rows } = sizeFor(detail, aspect);
  const w = PICTURE_WIDTH;
  return gridSheet({
    cols, rows, width: w, height: w / aspect,
    colorAt: (u, v) => (material === 'stringy' ? meatColor(u, v, aspect) : cardColor(u, v, aspect)),
    jitter: 0.3, seed,
    // a slight curl: the corners lift toward the viewer, so it is not a flat plane
    height3d: (u, v) => -0.12 * (((u - 0.5) * 2) ** 2 * 0.5 + ((v - 0.5) * 2) ** 2 * 0.25),
  });
}

/** Colours of a picture's points laid back on their grid: cells without a point are clear. */
function pictureGrid(pv: PointsValue, info: { width: number; height: number; step: number }): { cols: number; rows: number; rgba: Float32Array; has: Uint8Array } {
  const cols = Math.max(1, Math.ceil(info.width / info.step));
  const rows = Math.max(1, Math.ceil(info.height / info.step));
  const rgba = new Float32Array(cols * rows * 4);
  const has = new Uint8Array(cols * rows);
  const unit = PICTURE_WIDTH / info.width;
  const Cd = pv.attrs.Cd;
  for (let i = 0; i < pv.count; i++) {
    const px = pv.P[i * 3] / unit + info.width / 2;
    const py = info.height / 2 - pv.P[i * 3 + 1] / unit;
    const c = Math.max(0, Math.min(cols - 1, Math.floor(px / info.step)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor(py / info.step)));
    const k = r * cols + c;
    has[k] = 1;
    if (Cd && Cd.size >= 3) {
      for (let q = 0; q < 3; q++) rgba[k * 4 + q] = Cd.data[i * Cd.size + q];
      rgba[k * 4 + 3] = Cd.size >= 4 ? Cd.data[i * Cd.size + 3] : 1;
    } else rgba.set([1, 1, 1, 1], k * 4);
  }
  return { cols, rows, rgba, has };
}

/** The sheet a wired picture makes: a regular grid of the picture's shape, its colours resampled to `detail` across. */
function sheetFromPicture(pv: PointsValue, info: { width: number; height: number; step: number }, detail: number, material: TearMaterial, seed: number): TearSheet {
  const src = pictureGrid(pv, info);
  const aspect = info.width / info.height;
  const w = PICTURE_WIDTH;
  const sample = (u: number, v: number): { c: Rgba; ok: boolean } => {
    const c = Math.max(0, Math.min(src.cols - 1, Math.floor(u * src.cols)));
    const r = Math.max(0, Math.min(src.rows - 1, Math.floor(v * src.rows)));
    const k = r * src.cols + c;
    return { c: [src.rgba[k * 4], src.rgba[k * 4 + 1], src.rgba[k * 4 + 2], src.rgba[k * 4 + 3]], ok: src.has[k] === 1 && src.rgba[k * 4 + 3] > 0.5 };
  };
  if (material === 'goo') {
    // a thick slab: a few layers of the picture, the front one is what is seen
    const layers = 3;
    const across = Math.max(14, Math.round(Math.sqrt((gooCount(detail) * aspect) / layers)));
    const spacing = w / (across - 1);
    const h = w / aspect;
    return lumpOf([-w / 2, -h / 2, -spacing * (layers - 1) / 2, w / 2, h / 2, spacing * (layers - 1) / 2], spacing, (x, y) => sample(x / w + 0.5, 0.5 - y / h).ok, (x, y) => sample(x / w + 0.5, 0.5 - y / h).c, seed);
  }
  const { cols, rows } = sizeFor(detail, aspect);
  return gridSheet({
    cols, rows, width: w, height: w / aspect,
    colorAt: (u, v) => sample(u, v).c,
    keep: (u, v) => sample(u, v).ok,
    jitter: 0.3, seed,
  });
}

function colorsOf(pv: PointsValue, pick: ArrayLike<number> | null, m: number, fallback: Rgba): Float32Array {
  const out = new Float32Array(m * 4);
  const Cd = pv.attrs.Cd;
  for (let k = 0; k < m; k++) {
    const i = pick ? pick[k] : k;
    if (Cd && Cd.size >= 3) {
      for (let q = 0; q < 3; q++) out[k * 4 + q] = clamp01(Cd.data[i * Cd.size + q]);
      out[k * 4 + 3] = Cd.size >= 4 ? clamp01(Cd.data[i * Cd.size + 3]) : 1;
    } else out.set(fallback, k * 4);
  }
  return out;
}

/** Turn the flattest plane of a cloud to face the front camera: the matrix M (rows) with p' = M p, a signed swap of axes so nothing is stretched. */
function frameMatrix(plane: 'front' | 'above' | 'side'): number[] {
  if (plane === 'above') return [1, 0, 0, 0, 0, 1, 0, -1, 0];
  if (plane === 'side') return [0, 0, 1, 0, 1, 0, -1, 0, 0];
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

/** Join points at the same place into one (a model's corners are often listed once per face), and say where each went. */
function weld(P: ArrayLike<number>, n: number): { map: Int32Array; count: number; keep: number[] } {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const diag = Math.max(1e-9, Math.sqrt((hi[0] - lo[0]) ** 2 + (hi[1] - lo[1]) ** 2 + (hi[2] - lo[2]) ** 2));
  const tol = diag * 1e-5;
  const seen = new Map<string, number>();
  const map = new Int32Array(n);
  const keep: number[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(P[i * 3] / tol)},${Math.round(P[i * 3 + 1] / tol)},${Math.round(P[i * 3 + 2] / tol)}`;
    let id = seen.get(key);
    if (id === undefined) { id = keep.length; seen.set(key, id); keep.push(i); }
    map[i] = id;
  }
  return { map, count: keep.length, keep };
}

/**
 * Triangles that make a clean sheet: no flat ones, no repeats, and no edge shared by three or more (those stay with the first two; the
 * rest are dropped, since a sheet that is torn along an edge needs two sides to part).
 */
function cleanTris(tris: ArrayLike<number>, n: number): Uint32Array {
  const out: number[] = [];
  const seenTri = new Set<string>();
  const uses = new Map<number, number>();
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((p, q) => p - q).join(',');
    if (seenTri.has(key)) continue;
    const es = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.min(p, q) * n + Math.max(p, q));
    if (es.some((e) => (uses.get(e) ?? 0) >= 2)) continue;
    seenTri.add(key);
    for (const e of es) uses.set(e, (uses.get(e) ?? 0) + 1);
    out.push(a, b, c);
  }
  return Uint32Array.from(out);
}

/** Make a picture-like sheet out of a cloud that is flat but has too many points: the points are laid on a grid of `detail` across, each cell takes their mean colour and height. */
function gridFromCloud(P: Float32Array, color: Float32Array, n: number, detail: number, seed: number): TearSheet {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, P[i * 3]); x1 = Math.max(x1, P[i * 3]); y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); }
  const w = Math.max(1e-9, x1 - x0), h = Math.max(1e-9, y1 - y0);
  const { cols, rows } = sizeFor(detail, w / h);
  const cnt = new Float32Array(cols * rows), zs = new Float32Array(cols * rows), cs = new Float32Array(cols * rows * 4);
  const cell = (i: number) => Math.min(rows - 1, Math.floor(((y1 - P[i * 3 + 1]) / h) * rows)) * cols + Math.min(cols - 1, Math.floor(((P[i * 3] - x0) / w) * cols));
  for (let i = 0; i < n; i++) {
    const k = cell(i);
    cnt[k]++; zs[k] += P[i * 3 + 2];
    for (let q = 0; q < 4; q++) cs[k * 4 + q] += color[i * 4 + q];
  }
  const filled = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && cnt[r * cols + c] > 0;
  const keepCell = (c: number, r: number) => {
    if (filled(c, r)) return true;
    let nb = 0;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (filled(c + dc, r + dr)) nb++;
    return nb >= 3;
  };
  const scale = PICTURE_WIDTH / w;
  const sheet = gridSheet({
    cols, rows, width: PICTURE_WIDTH, height: h * scale,
    colorAt: (u, v) => {
      const c = Math.round(u * (cols - 1)), r = Math.round(v * (rows - 1));
      const k = r * cols + c;
      return cnt[k] > 0 ? [cs[k * 4] / cnt[k], cs[k * 4 + 1] / cnt[k], cs[k * 4 + 2] / cnt[k], 1] : [0.85, 0.85, 0.85, 1];
    },
    keep: (_u, _v, c, r) => keepCell(c, r),
    height3d: (u, v) => {
      const c = Math.round(u * (cols - 1)), r = Math.round(v * (rows - 1));
      const k = r * cols + c;
      return cnt[k] > 0 ? (zs[k] / cnt[k]) * scale : 0;
    },
    jitter: 0.3, seed,
  });
  // the cells' mean heights are in the sheet's units; the frame below turns the whole thing back
  sheet.frame = { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], c: [(x0 + x1) / 2, (y0 + y1) / 2, 0], scale };
  return sheet;
}

/** The sheet of any points. `fallback` is the colour of points that have none. */
export function sheetFromPoints(pv: PointsValue, detail: number, fallback: Rgba = [1, 1, 1, 1], material: TearMaterial = 'paper', seed = 1): TearSheet {
  if (pv.from?.kind === 'picture' && pv.count > 0) return sheetFromPicture(pv, pv.from, detail, material, seed);
  const goo = material === 'goo';
  const limit = goo ? MAX_GOO_PARTICLES : MAX_TEAR_PARTICLES;
  let n = pv.count;
  let pick: Int32Array | null = null;
  let tris: Uint32Array | undefined = pv.tris && pv.tris.length >= 3 ? pv.tris : undefined;
  let src: Float32Array = pv.P;
  let srcColor = colorsOf(pv, null, n, fallback);
  if (!goo && n > 0) {
    // a model lists a corner once per face: join the points that are at the same place first
    const w = weld(pv.P, n);
    if (w.count < n) {
      const P2 = new Float32Array(w.count * 3), C2 = new Float32Array(w.count * 4);
      w.keep.forEach((i, k) => { P2.set(pv.P.subarray(i * 3, i * 3 + 3), k * 3); C2.set(srcColor.subarray(i * 4, i * 4 + 4), k * 4); });
      if (tris) tris = Uint32Array.from(tris, (v) => w.map[v]);
      src = P2; srcColor = C2; n = w.count;
    }
    if (tris) tris = cleanTris(tris, n);
  }
  if (n > limit) {
    if (!goo) {
      // too many for a phone: a flat cloud becomes a picture-like grid (its colours and heights), never a planar net over a closed shape
      const plane = flattestPlane(src, n);
      const M = frameMatrix(plane);
      const P2 = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) P2[i * 3 + r] = M[r * 3] * src[i * 3] + M[r * 3 + 1] * src[i * 3 + 1] + M[r * 3 + 2] * src[i * 3 + 2];
      const g = gridFromCloud(P2, srcColor, n, detail, seed);
      // the frame: sheet = scale * (rotated - centre); turned back with M^T
      const c2 = g.frame!.c;
      g.frame = { M, c: [0, 1, 2].map((j) => M[j] * c2[0] + M[3 + j] * c2[1] + M[6 + j] * c2[2]) as [number, number, number], scale: g.frame!.scale };
      return g;
    }
    pick = new Int32Array(limit);
    for (let k = 0; k < limit; k++) pick[k] = Math.floor((k * n) / limit);
    n = limit;
    tris = undefined;
  }
  // (Paper) turn the flattest plane to face the camera, so hands, camera and the net are planned in the sheet's own frame
  const plane = goo ? 'front' : flattestPlane(src, n);
  const M = frameMatrix(plane);
  let cx = 0, cy = 0, cz = 0;
  for (let k = 0; k < n; k++) { const i = pick ? pick[k] : k; cx += src[i * 3]; cy += src[i * 3 + 1]; cz += src[i * 3 + 2]; }
  cx /= Math.max(1, n); cy /= Math.max(1, n); cz /= Math.max(1, n);
  const P = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const i = pick ? pick[k] : k;
    const ox = src[i * 3] - cx, oy = src[i * 3 + 1] - cy, oz = src[i * 3 + 2] - cz;
    for (let r = 0; r < 3; r++) P[k * 3 + r] = M[r * 3] * ox + M[r * 3 + 1] * oy + M[r * 3 + 2] * oz;
  }
  const color = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) { const i = pick ? pick[k] : k; color.set(srcColor.subarray(i * 4, i * 4 + 4), k * 4); }
  const present = new Uint8Array(n).fill(1);
  const spacing = pointSpacing({ ...pv, count: n, P });
  const frame = goo ? undefined : { M, c: [cx, cy, cz] as [number, number, number], scale: 1 };
  if (goo) { const g = finish(P, new Uint32Array(0), color, present, spacing, undefined, true); return g; }
  if (!tris) {
    tris = delaunayTriangles(P, n, 'front');
    // long thin triangles across gaps are not part of the thing: keep the ones with neighbour-sized edges
    const keep: number[] = [];
    const lim = (spacing * 3) ** 2;
    for (let t = 0; t < tris.length; t += 3) {
      let ok = true;
      for (let e = 0; e < 3 && ok; e++) {
        const a = tris[t + e], b = tris[t + ((e + 1) % 3)];
        const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2];
        if (dx * dx + dy * dy + dz * dz > lim) ok = false;
      }
      if (ok) keep.push(tris[t], tris[t + 1], tris[t + 2]);
    }
    tris = Uint32Array.from(keep);
  } else {
    // wired triangles face the camera when their direction (right-hand rule) points toward -z; turn them all around if most do not
    let facing = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      facing += (P[b * 3] - P[a * 3]) * (P[c * 3 + 1] - P[a * 3 + 1]) - (P[b * 3 + 1] - P[a * 3 + 1]) * (P[c * 3] - P[a * 3]);
    }
    if (facing > 0) { const f = Uint32Array.from(tris); for (let t = 0; t < f.length; t += 3) { f[t + 1] = tris[t + 2]; f[t + 2] = tris[t + 1]; } tris = f; }
  }
  const sheet = finish(P, tris, color, present, spacing);
  sheet.frame = frame;
  return sheet;
}
