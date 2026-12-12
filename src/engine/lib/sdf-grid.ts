/**
 * The baked distance grid of the `cloud` SDF shape ("Blobs from Points"): how it is built from points, read on the CPU, and packed
 * into the one picture of tiles the scene shader reads (`cld`, see SD_FUNCS.cloud in lib/sdf-prims.ts).
 *
 * Pure (no GPU). A grid is a cube of n x n x n cells centred on the shape's own position. Its distance is the smooth minimum of
 * "distance to each ball" (a ball per point), so neighbouring balls melt into one blobby surface; cells too far from any point are filled
 * by a distance sweep so a sphere-tracing ray can still take big safe steps through empty space.
 */
import type { SdfGrid, Vec3 } from '../types';

/** Width of the picture of tiles (texels). Tiles of one grid are laid out in rows inside it. */
export const GRID_ATLAS_W = 2048;
/** The tallest the picture of tiles may be (a card's limit is at least this). */
export const GRID_ATLAS_MAX_H = 8192;
/** Most points a grid is built from (more are thinned evenly). */
export const MAX_BLOB_POINTS = 20_000;
/** Cells per side the grid may have. */
export const GRID_SIZES = [32, 48, 64, 96] as const;

/** Tiles of one grid: `cols` slices per row, `rows` rows, each slice `n` x `n` texels. */
export function gridLayout(n: number): { cols: number; rows: number; height: number } {
  const cols = Math.max(1, Math.floor(GRID_ATLAS_W / n));
  const rows = Math.ceil(n / cols);
  return { cols, rows, height: rows * n };
}

/** Total height of the picture of tiles for these grids. */
export const atlasHeight = (grids: readonly SdfGrid[]): number => grids.reduce((h, g) => h + gridLayout(g.n).height, 0);

const packed = new WeakMap<SdfGrid, Float32Array>();
/** One grid as rgba floats (distance, r, g, b) of its own tiles; made once per grid. */
function gridTexels(g: SdfGrid): Float32Array {
  let hit = packed.get(g);
  if (hit) return hit;
  const { cols, height } = gridLayout(g.n);
  const n = g.n;
  hit = new Float32Array(GRID_ATLAS_W * height * 4);
  for (let z = 0; z < n; z++) {
    const ox = (z % cols) * n;
    const oy = Math.floor(z / cols) * n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = x + n * (y + n * z);
        const o = ((oy + y) * GRID_ATLAS_W + ox + x) * 4;
        hit[o] = g.d[i];
        hit[o + 1] = g.rgb[i * 3];
        hit[o + 2] = g.rgb[i * 3 + 1];
        hit[o + 3] = g.rgb[i * 3 + 2];
      }
    }
  }
  packed.set(g, hit);
  return hit;
}

/** All grids of a scene stacked in one picture (rgba float, GRID_ATLAS_W wide). Throws a plain message when it would not fit. */
export function packGrids(grids: readonly SdfGrid[]): { data: Float32Array; width: number; height: number } {
  const height = atlasHeight(grids);
  if (height > GRID_ATLAS_MAX_H) throw new Error(`This scene has too many blob shapes (${grids.length}); remove some or lower their Detail.`);
  if (grids.length === 1) return { data: gridTexels(grids[0]), width: GRID_ATLAS_W, height };
  const data = new Float32Array(GRID_ATLAS_W * height * 4);
  let row = 0;
  for (const g of grids) {
    const t = gridTexels(g);
    data.set(t, row * GRID_ATLAS_W * 4);
    row += gridLayout(g.n).height;
  }
  return { data, width: GRID_ATLAS_W, height };
}

/** Distance and colour at a point of the grid's own frame (trilinear; outside the cube the distance grows like a box's). */
export function sampleGrid(g: SdfGrid, q: Vec3, rgb?: Vec3): number {
  const n = g.n;
  const half = (n - 1) / 2;
  const gx = q[0] / g.cell + half, gy = q[1] / g.cell + half, gz = q[2] / g.cell + half;
  const cx = Math.min(Math.max(gx, 0), n - 1), cy = Math.min(Math.max(gy, 0), n - 1), cz = Math.min(Math.max(gz, 0), n - 1);
  const x0 = Math.min(Math.floor(cx), n - 2), y0 = Math.min(Math.floor(cy), n - 2), z0 = Math.min(Math.floor(cz), n - 2);
  const fx = cx - x0, fy = cy - y0, fz = cz - z0;
  const at = (x: number, y: number, z: number) => x + n * (y + n * z);
  let d = 0;
  let r = 0, gg = 0, b = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    const w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
    const i = at(x0 + dx, y0 + dy, z0 + dz);
    d += w * g.d[i];
    if (rgb) {
      r += w * g.rgb[i * 3];
      gg += w * g.rgb[i * 3 + 1];
      b += w * g.rgb[i * 3 + 2];
    }
  }
  if (rgb) {
    rgb[0] = r;
    rgb[1] = gg;
    rgb[2] = b;
  }
  return d + Math.hypot(gx - cx, gy - cy, gz - cz) * g.cell;
}

export interface BlobInput {
  /** x y z interleaved. */
  P: Float32Array;
  count: number;
  /** One radius per point, scene units. */
  radius: Float32Array;
  /** r g b per point, 0..1 (or null = all white). */
  rgb: Float32Array | null;
}

export interface BlobOptions {
  /** Cells per side (see GRID_SIZES). */
  n: number;
  /** How far balls reach to melt into each other, scene units (0 = they only touch). */
  smooth: number;
}

export interface BlobGrid {
  grid: SdfGrid;
  /** Where the grid's centre is, scene units. */
  center: Vec3;
  /** Points used (after thinning). */
  used: number;
}

/** Work the building loop may do (cell visits); points are thinned to fit. */
const WORK_BUDGET = 150_000_000;

/**
 * Build the grid. The smooth minimum is `-k ln(sum exp(-d_i / k))` over the balls reaching a cell, kept as a running (min, sum) per cell so
 * nothing overflows. Colour is the same weighted average. Balls reach `r + 4k` (past that they add less than 2%).
 */
export function buildBlobGrid(input: BlobInput, opts: BlobOptions): BlobGrid | null {
  let { count } = input;
  if (count <= 0) return null;
  const n = Math.max(8, Math.round(opts.n));
  const { P, radius } = input;
  const stride0 = Math.max(1, Math.ceil(count / MAX_BLOB_POINTS));
  const pick = (stride: number) => {
    const ids: number[] = [];
    for (let i = 0; i < count; i += stride) ids.push(i);
    return ids;
  };
  let ids = pick(stride0);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  let rmax = 0;
  for (const i of ids) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!(isFinite(x) && isFinite(y) && isFinite(z))) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
    if (radius[i] > rmax) rmax = radius[i];
  }
  if (!isFinite(x0) || !(rmax > 0)) return null;
  const k0 = Math.max(0, opts.smooth);
  const side = Math.max(x1 - x0, y1 - y0, z1 - z0, 1e-6);
  const reach = rmax + 4 * k0;
  // cube with one spare cell each side: n - 3 intervals cover the points plus their reach
  const cell = (side + 2 * reach) / (n - 3);
  const k = Math.max(k0, cell * 0.35);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  const half = (n - 1) / 2;

  // thin the points further when their balls would touch too many cells
  const reachOf = (i: number) => radius[i] + 4 * k + cell;
  const work = (list: number[]) => {
    let w = 0;
    for (const i of list) w += Math.pow(Math.min(n, (2 * reachOf(i)) / cell + 1), 3);
    return w;
  };
  let w = work(ids);
  if (w > WORK_BUDGET) {
    const extra = Math.ceil(w / WORK_BUDGET);
    const kept = ids.filter((_, j) => j % extra === 0);
    ids = kept;
    w = work(ids);
  }

  const total = n * n * n;
  const dmin = new Float32Array(total).fill(Infinity);
  const sum = new Float32Array(total);
  const col = new Float32Array(total * 3);
  const rgbIn = input.rgb;
  for (const i of ids) {
    const px = (P[i * 3] - cx) / cell + half, py = (P[i * 3 + 1] - cy) / cell + half, pz = (P[i * 3 + 2] - cz) / cell + half;
    if (!(isFinite(px) && isFinite(py) && isFinite(pz))) continue;
    const r = radius[i];
    const R = reachOf(i) / cell;
    const lx = Math.max(0, Math.floor(px - R)), hx = Math.min(n - 1, Math.ceil(px + R));
    const ly = Math.max(0, Math.floor(py - R)), hy = Math.min(n - 1, Math.ceil(py + R));
    const lz = Math.max(0, Math.floor(pz - R)), hz = Math.min(n - 1, Math.ceil(pz + R));
    const cr = rgbIn ? rgbIn[i * 3] : 1, cg = rgbIn ? rgbIn[i * 3 + 1] : 1, cb = rgbIn ? rgbIn[i * 3 + 2] : 1;
    for (let z = lz; z <= hz; z++) {
      for (let y = ly; y <= hy; y++) {
        let o = lx + n * (y + n * z);
        for (let x = lx; x <= hx; x++, o++) {
          const d = Math.hypot(x - px, y - py, z - pz) * cell - r;
          const m = dmin[o];
          if (d < m) {
            // a new nearest ball: earlier terms shrink by exp(-(m - d) / k)
            const sc = m === Infinity ? 0 : Math.exp(-(m - d) / k);
            sum[o] = sum[o] * sc + 1;
            col[o * 3] = col[o * 3] * sc + cr;
            col[o * 3 + 1] = col[o * 3 + 1] * sc + cg;
            col[o * 3 + 2] = col[o * 3 + 2] * sc + cb;
            dmin[o] = d;
          } else if (d - m < 8 * k) {
            const e = Math.exp(-(d - m) / k);
            sum[o] += e;
            col[o * 3] += e * cr;
            col[o * 3 + 1] += e * cg;
            col[o * 3 + 2] += e * cb;
          }
        }
      }
    }
  }

  // finish touched cells; untouched ones start "far" and are filled by a two-sweep distance transform
  const d = new Float32Array(total);
  const rgb = new Float32Array(total * 3);
  let avg = [0, 0, 0];
  let known = 0;
  for (let o = 0; o < total; o++) {
    if (dmin[o] === Infinity) {
      d[o] = Infinity;
      continue;
    }
    const s = sum[o];
    d[o] = dmin[o] - k * Math.log(s);
    rgb[o * 3] = col[o * 3] / s;
    rgb[o * 3 + 1] = col[o * 3 + 1] / s;
    rgb[o * 3 + 2] = col[o * 3 + 2] / s;
    avg[0] += rgb[o * 3];
    avg[1] += rgb[o * 3 + 1];
    avg[2] += rgb[o * 3 + 2];
    known++;
  }
  if (known) avg = avg.map((v) => v / known);
  const far = (o: number, dx: number, dy: number, dz: number, step: number) => {
    const v = d[o + dx + n * (dy + n * dz)] + step;
    if (v < d[o]) d[o] = v;
  };
  const forward: [number, number, number, number][] = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dz < 0 || (dz === 0 && dy < 0) || (dz === 0 && dy === 0 && dx < 0)) forward.push([dx, dy, dz, Math.hypot(dx, dy, dz) * cell]);
  }
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = x + n * (y + n * z);
    for (const [dx, dy, dz, st] of forward) {
      if (x + dx < 0 || x + dx >= n || y + dy < 0 || y + dy >= n || z + dz < 0) continue;
      far(o, dx, dy, dz, st);
    }
  }
  for (let z = n - 1; z >= 0; z--) for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const o = x + n * (y + n * z);
    for (const [dx, dy, dz, st] of forward) {
      const ex = x - dx, ey = y - dy, ez = z - dz;
      if (ex < 0 || ex >= n || ey < 0 || ey >= n || ez < 0 || ez >= n) continue;
      far(o, -dx, -dy, -dz, st);
    }
  }
  for (let o = 0; o < total; o++) {
    if (dmin[o] === Infinity) {
      // a lower bound is all the tracer needs: shave the sweep's rounding
      d[o] = isFinite(d[o]) ? d[o] * 0.85 : 4 * k;
      rgb[o * 3] = avg[0] || 1;
      rgb[o * 3 + 1] = avg[1] || 1;
      rgb[o * 3 + 2] = avg[2] || 1;
    }
  }
  return { grid: { n, cell, d, rgb }, center: [cx, cy, cz], used: ids.length };
}
