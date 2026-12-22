/**
 * Raytraced 3D Scene, step 3 brief J: a Liquid 3D's particles as a surface the tracer can hit (CPU only, no GPU, no imports from
 * model-render).
 *
 * Method: every particle adds a smooth bump (radius 2 x spacing) to a grid of numbers; one 3 x 3 x 3 blur; the surface is where the
 * field crosses half of what a single lone particle leaves at its own centre (so a drop of one particle still has a skin); then SURFACE NETS:
 * one corner per grid cell the surface crosses (the mean of where it crosses the cell's edges) and one quad per grid edge that changes
 * sign. No lookup tables. Normals come from the slope of the field and point out of the liquid.
 */
import type { ParsedModel } from '../gen-model';
import { DEFAULT_MATERIAL } from '../gen-model';

/** Cells on the longest side of the grid; the cell grows to fit. */
export const LIQUID_GRID_MAX = 128;
/** Above this many triangles the cell grows by 1.25 and the surface is built again. */
export const LIQUID_MAX_TRIANGLES = 400_000;

/** Cell size as a share of the particle spacing, bump radius in spacings, empty cells kept around the particles' box. */
const CELL = 0.6;
const FINE_CELLS = 8e6;
const RADIUS = 2;
const PAD = 4;

const cache = new WeakMap<Float32Array, { spacing: number; mesh: ParsedModel }>();

function emptyMesh(): ParsedModel {
  return {
    positions: new Float32Array(0), normals: new Float32Array(0), uvs: new Float32Array(0), colors: new Uint8Array(0), indices: new Uint32Array(0),
    groups: [], materials: [{ ...DEFAULT_MATERIAL }], bounds: { min: [0, 0, 0], max: [0, 0, 0] },
    vertexCount: 0, triangleCount: 0, hasUVs: false, hasColors: false, notes: [],
  };
}

/** The mesh if it was built before (never builds one): the 3D Scene's size check must stay cheap. */
export function liquidSurfaceCached(positions: Float32Array, spacing: number): ParsedModel | null {
  const c = cache.get(positions);
  return c && c.spacing === spacing ? c.mesh : null;
}

/** The liquid's surface as a mesh in the liquid's own space; cached per `positions` array. An empty array gives a mesh with 0 triangles. */
export function liquidSurface(positions: Float32Array, spacing: number): ParsedModel {
  const hit = liquidSurfaceCached(positions, spacing);
  if (hit) return hit;
  let mesh = emptyMesh();
  const n = Math.floor(positions.length / 3);
  const s = Number.isFinite(spacing) && spacing > 0 ? spacing : 0;
  if (n > 0 && s > 0) {
    let cell = CELL * s;
    for (let tries = 0; tries < 24; tries++) {
      const m = build(positions, n, s, cell);
      mesh = m;
      if (m.triangleCount <= LIQUID_MAX_TRIANGLES) break;
      cell *= 1.25;
    }
  }
  cache.set(positions, { spacing, mesh });
  return mesh;
}

function build(P: Float32Array, n: number, spacing: number, cell0: number): ParsedModel {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let used = 0;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!Number.isFinite(x + y + z)) continue;
    used++;
    if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z;
    if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
  }
  if (!used) return emptyMesh();
  // the cell grows until the longest side fits
  const longest = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  let cell = Math.max(cell0, longest / (LIQUID_GRID_MAX - 2 * PAD - 1));
  // tiny drops spread over a wide space (rain) would fall between the cells: allow a finer grid, within a total number of cells
  if (cell > spacing) {
    const volume = (hi[0] - lo[0] + 2 * PAD * spacing) * (hi[1] - lo[1] + 2 * PAD * spacing) * (hi[2] - lo[2] + 2 * PAD * spacing);
    cell = Math.min(cell, Math.max(cell0, 0.75 * spacing, Math.cbrt(volume / FINE_CELLS)));
  }
  const R = RADIUS * spacing;
  const inv = 1 / cell;
  const org = [lo[0] - PAD * cell, lo[1] - PAD * cell, lo[2] - PAD * cell];
  const nx = Math.ceil((hi[0] - lo[0]) * inv) + 2 * PAD + 2;
  const ny = Math.ceil((hi[1] - lo[1]) * inv) + 2 * PAD + 2;
  const nz = Math.ceil((hi[2] - lo[2]) * inv) + 2 * PAD + 2;
  const sx = 1, sy = nx, sz = nx * ny;
  let f = new Float32Array(nx * ny * nz);
  const R2 = R * R;
  const reach = Math.ceil(R * inv);
  // ---- bumps
  for (let i = 0; i < n; i++) {
    const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
    if (!Number.isFinite(px + py + pz)) continue;
    const gx = (px - org[0]) * inv, gy = (py - org[1]) * inv, gz = (pz - org[2]) * inv;
    const x0 = Math.max(0, Math.floor(gx) - reach + 1), x1 = Math.min(nx - 1, Math.floor(gx) + reach);
    const y0 = Math.max(0, Math.floor(gy) - reach + 1), y1 = Math.min(ny - 1, Math.floor(gy) + reach);
    const z0 = Math.max(0, Math.floor(gz) - reach + 1), z1 = Math.min(nz - 1, Math.floor(gz) + reach);
    for (let z = z0; z <= z1; z++) {
      const dz = z * cell + org[2] - pz;
      const dz2 = dz * dz;
      if (dz2 >= R2) continue;
      for (let y = y0; y <= y1; y++) {
        const dy = y * cell + org[1] - py;
        const dyz = dz2 + dy * dy;
        if (dyz >= R2) continue;
        let o = z * sz + y * sy + x0;
        for (let x = x0; x <= x1; x++, o++) {
          const dx = x * cell + org[0] - px;
          const d2 = dyz + dx * dx;
          if (d2 >= R2) continue;
          const w = 1 - d2 / R2;
          f[o] += w * w * w;
        }
      }
    }
  }
  // ---- one 3 x 3 x 3 blur (three passes of a 3-wide mean)
  const tmp = new Float32Array(f.length);
  const blur = (src: Float32Array, dst: Float32Array, stride: number, count: number, outer: (cb: (base: number) => void) => void): void => {
    outer((base) => {
      for (let k = 0; k < count; k++) {
        const o = base + k * stride;
        const a = k > 0 ? src[o - stride] : 0;
        const c = k < count - 1 ? src[o + stride] : 0;
        dst[o] = (a + src[o] + c) / 3;
      }
    });
  };
  blur(f, tmp, sx, nx, (cb) => { for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) cb(z * sz + y * sy); });
  blur(tmp, f, sy, ny, (cb) => { for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) cb(z * sz + x); });
  blur(f, tmp, sz, nz, (cb) => { for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) cb(y * sy + x); });
  f = tmp;
  // ---- the level: half of what one lone particle leaves at its own centre (a particle sitting on a grid node)
  let one = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const d2 = (dx * dx + dy * dy + dz * dz) * cell * cell;
    if (d2 < R2) { const w = 1 - d2 / R2; one += w * w * w; }
  }
  const iso = 0.5 * (one / 27);

  // ---- surface nets: a corner per cell the surface crosses
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cellVert = new Int32Array(cx * cy * cz).fill(-1);
  const verts: number[] = [];
  const corner = new Float32Array(8);
  // the 12 cell edges as pairs of corner numbers (corner bits: x = 1, y = 2, z = 4)
  const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let z = 0; z < cz; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
    const o = z * sz + y * sy + x;
    corner[0] = f[o]; corner[1] = f[o + sx]; corner[2] = f[o + sy]; corner[3] = f[o + sx + sy];
    corner[4] = f[o + sz]; corner[5] = f[o + sx + sz]; corner[6] = f[o + sy + sz]; corner[7] = f[o + sx + sy + sz];
    let mask = 0;
    for (let c = 0; c < 8; c++) if (corner[c] >= iso) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let ax = 0, ay = 0, az = 0, cnt = 0;
    for (let e = 0; e < 12; e++) {
      const a = EDGES[e * 2], b = EDGES[e * 2 + 1];
      const ia = (mask >> a) & 1, ib = (mask >> b) & 1;
      if (ia === ib) continue;
      const t = (iso - corner[a]) / (corner[b] - corner[a]);
      ax += (a & 1) + (((b & 1) - (a & 1)) * t);
      ay += ((a >> 1) & 1) + ((((b >> 1) & 1) - ((a >> 1) & 1)) * t);
      az += ((a >> 2) & 1) + ((((b >> 2) & 1) - ((a >> 2) & 1)) * t);
      cnt++;
    }
    cellVert[(z * cy + y) * cx + x] = verts.length / 3;
    verts.push(org[0] + (x + ax / cnt) * cell, org[1] + (y + ay / cnt) * cell, org[2] + (z + az / cnt) * cell);
  }
  const vcount = verts.length / 3;
  const idx: number[] = [];
  const cellAt = (x: number, y: number, z: number): number => cellVert[(z * cy + y) * cx + x];
  // one quad per grid edge that changes sign; the algebraic normal e1 x e2 must point INTO the liquid (the engine's winding)
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const o = z * sz + y * sy + x;
    const v = f[o] >= iso;
    for (let axis = 0; axis < 3; axis++) {
      const o2 = o + (axis === 0 ? sx : axis === 1 ? sy : sz);
      if (axis === 0 && x >= nx - 2) continue;
      if (axis === 1 && y >= ny - 2) continue;
      if (axis === 2 && z >= nz - 2) continue;
      const w = f[o2] >= iso;
      if (v === w) continue;
      let a: number, b: number, c: number, d: number;
      // the four cells around the edge, counter-clockwise in the cyclic (u, v) plane
      if (axis === 0) { a = cellAt(x, y - 1, z - 1); b = cellAt(x, y, z - 1); c = cellAt(x, y, z); d = cellAt(x, y - 1, z); }
      else if (axis === 1) { a = cellAt(x - 1, y, z - 1); b = cellAt(x - 1, y, z); c = cellAt(x, y, z); d = cellAt(x, y, z - 1); }
      else { a = cellAt(x - 1, y - 1, z); b = cellAt(x, y - 1, z); c = cellAt(x, y, z); d = cellAt(x - 1, y, z); }
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      // this order has the algebraic normal along +axis; the liquid is on the low side when `v`, so +axis points out of it
      if (v) idx.push(a, d, c, a, c, b); else idx.push(a, b, c, a, c, d);
    }
  }
  if (!idx.length) return emptyMesh();
  // ---- normals from the slope of the field (trilinear between node slopes), pointing out of the liquid
  const positions = new Float32Array(verts);
  const normals = new Float32Array(vcount * 3);
  const slope = (x: number, y: number, z: number, out: number[]): void => {
    const xa = Math.max(0, x - 1), xb = Math.min(nx - 1, x + 1), ya = Math.max(0, y - 1), yb = Math.min(ny - 1, y + 1), za = Math.max(0, z - 1), zb = Math.min(nz - 1, z + 1);
    out[0] = f[z * sz + y * sy + xb] - f[z * sz + y * sy + xa];
    out[1] = f[z * sz + yb * sy + x] - f[z * sz + ya * sy + x];
    out[2] = f[zb * sz + y * sy + x] - f[za * sz + y * sy + x];
  };
  const g = [0, 0, 0];
  for (let i = 0; i < vcount; i++) {
    const gx = (positions[i * 3] - org[0]) * inv, gy = (positions[i * 3 + 1] - org[1]) * inv, gz = (positions[i * 3 + 2] - org[2]) * inv;
    const x0 = Math.min(nx - 2, Math.max(0, Math.floor(gx))), y0 = Math.min(ny - 2, Math.max(0, Math.floor(gy))), z0 = Math.min(nz - 2, Math.max(0, Math.floor(gz)));
    const fx = Math.min(1, Math.max(0, gx - x0)), fy = Math.min(1, Math.max(0, gy - y0)), fz = Math.min(1, Math.max(0, gz - z0));
    let nxs = 0, nys = 0, nzs = 0;
    for (let c = 0; c < 8; c++) {
      const bx = c & 1, by = (c >> 1) & 1, bz = (c >> 2) & 1;
      const wgt = (bx ? fx : 1 - fx) * (by ? fy : 1 - fy) * (bz ? fz : 1 - fz);
      slope(x0 + bx, y0 + by, z0 + bz, g);
      nxs += g[0] * wgt; nys += g[1] * wgt; nzs += g[2] * wgt;
    }
    // the field is high inside: out of the liquid is the way it falls
    let l = Math.hypot(nxs, nys, nzs);
    if (l < 1e-12) { normals[i * 3 + 1] = 1; continue; }
    l = 1 / l;
    normals[i * 3] = -nxs * l; normals[i * 3 + 1] = -nys * l; normals[i * 3 + 2] = -nzs * l;
  }
  const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vcount; i++) for (let k = 0; k < 3; k++) { const v = positions[i * 3 + k]; if (v < bmin[k]) bmin[k] = v; if (v > bmax[k]) bmax[k] = v; }
  return {
    positions, normals, uvs: new Float32Array(vcount * 2), colors: new Uint8Array(vcount * 4).fill(255), indices: Uint32Array.from(idx),
    groups: [], materials: [{ ...DEFAULT_MATERIAL }],
    bounds: { min: [bmin[0], bmin[1], bmin[2]], max: [bmax[0], bmax[1], bmax[2]] },
    vertexCount: vcount, triangleCount: idx.length / 3, hasUVs: false, hasColors: false, notes: [],
  };
}
