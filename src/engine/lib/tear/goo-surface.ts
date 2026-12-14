/**
 * Tear Apart, Goo: the slime as ONE smooth surface. A field on a small 3D grid is built from soft balls (the particles) and capsules
 * (the stretched links, thinner the longer they are: r = r0 * sqrt(rest0 / length), so a strand keeps its volume), joined by a smooth
 * union, and turned into a mesh by surface nets (see surface.ts). Pieces that touch run together; a stretched neck becomes a thread
 * that sags, and a snapped end is a rounded tip.
 *
 * Smooth union: every shape i has a signed reach g_i = r_i - distance (positive inside). The field is sqrt(sum of max(0, g_i + s)^2) - s.
 * One shape alone gives exactly g_i (its own radius); shapes that overlap add up and blend, with a soft fillet of about s between them.
 */
import { meshNormals, smoothSurface, surfaceNets } from './surface';
import type { GooSolver } from './goo';

/** Longest side of the grid, in cells (the cell count is also capped). */
const GRID = 96;
const MAX_CELLS = 200_000;
/** The grid cell is at least this share of a particle gap. */
const MIN_CELL = 0.38;
/** A thread is never thinner than this many cells (it would fall between the grid points and break into beads). */
const MIN_STRAND = 0.8;
/** Links this much longer than at the start get a capsule of their own (shorter ones are covered by the balls). */
const STRAND_FROM = 1.35;
/** Size of the soft fillet between shapes, in particle gaps. */
const BLEND = 0.6;
/** Rounds of smoothing the extracted surface gets. */
const SMOOTH_ROUNDS = 3;
/** Rounds of blurring the body of the slime on the grid. */
const BLUR_ROUNDS = 3;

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

/** A light blur (1 2 1 along each axis), `rounds` times, in place. */
function blur(v: Float32Array, nx: number, ny: number, nz: number, rounds: number): void {
  const tmp = new Float32Array(v.length);
  const pass = (stride: number, count: number, outer: (cb: (base: number) => void) => void) => {
    outer((base) => {
      for (let q = 0; q < count; q++) {
        const i = base + q * stride;
        const a = q > 0 ? v[i - stride] : v[i], c = q < count - 1 ? v[i + stride] : v[i];
        tmp[i] = 0.25 * a + 0.5 * v[i] + 0.25 * c;
      }
    });
    v.set(tmp);
  };
  for (let r = 0; r < rounds; r++) {
    pass(1, nx, (cb) => { for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) cb(nx * (j + ny * k)); });
    pass(nx, ny, (cb) => { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) cb(i + nx * ny * k); });
    pass(nx * ny, nz, (cb) => { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) cb(i + nx * j); });
  }
}

export function gooSurface(sv: GooSolver, base: [number, number, number], info?: GooSurfaceInfo): GooSurface | null {
  const { sheet: sh, n, x } = sv;
  const sp = sh.spacing;
  // bounds of the slime now
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  let any = false;
  const vb = gooViewBox(sh.box);
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!sh.present[i]) continue;
    if (x[i * 3] < vb[0] || x[i * 3] > vb[3] || x[i * 3 + 1] < vb[1] || x[i * 3 + 1] > vb[4] || x[i * 3 + 2] < vb[2] || x[i * 3 + 2] > vb[5]) continue;
    seen[i] = 1;
    any = true;
    const px = x[i * 3], py = x[i * 3 + 1], pz = x[i * 3 + 2];
    if (px < x0) x0 = px; if (px > x1) x1 = px;
    if (py < y0) y0 = py; if (py > y1) y1 = py;
    if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
  }
  if (!any) return null;
  const R0 = sp * 1.0;
  const s = sp * BLEND;
  const reach = R0 + s;
  const longest = Math.max(x1 - x0, y1 - y0, z1 - z0) + 2 * reach;
  // no finer than about a third of a particle gap: the particles cannot show more than that, and the grid is what costs
  let cell = Math.max(longest / GRID, sp * MIN_CELL);
  const dims = (c: number) => [Math.ceil((x1 - x0 + 2 * reach) / c) + 3, Math.ceil((y1 - y0 + 2 * reach) / c) + 3, Math.ceil((z1 - z0 + 2 * reach) / c) + 3];
  let [nx, ny, nz] = dims(cell);
  while (nx * ny * nz > MAX_CELLS) { cell *= 1.1; [nx, ny, nz] = dims(cell); }
  const ox = x0 - reach - cell, oy = y0 - reach - cell, oz = z0 - reach - cell;
  const total = nx * ny * nz;
  const acc = new Float32Array(total);
  /** Strands: the highest reach (g + s) of any tube at a cell, 0 where none. */
  const accS = new Float32Array(total);
  const scol = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const minR = MIN_STRAND * cell;
  const inv = 1 / cell;

  // how stretched each particle is: the mean of its live links
  const sum = new Float32Array(n), cnt = new Uint16Array(n);
  const strand: number[] = [];
  for (let l = 0; l < sv.L; l++) {
    if (sv.broken[l]) continue;
    const a = sv.la[l], b = sv.lb[l];
    if (!seen[a] || !seen[b]) continue;
    const len = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    const e = len / sv.rest0[l];
    sum[a] += e; sum[b] += e; cnt[a]++; cnt[b]++;
    if (e > STRAND_FROM) strand.push(l);
  }

  const cr = sh.color;
  const addCell = (into: Float32Array, idx: number, g: number, r: number, gg: number, bb: number) => {
    const w = (g + s) * (g + s);
    into[idx] += w;
    col[idx * 3] += w * r; col[idx * 3 + 1] += w * gg; col[idx * 3 + 2] += w * bb;
  };

  // balls
  const ballR = new Float32Array(n);
  let balls = 0;
  for (let i = 0; i < n; i++) {
    if (!seen[i]) continue;
    const st = cnt[i] ? Math.max(1, sum[i] / cnt[i]) : 1;
    const r = Math.max(minR, R0 / Math.sqrt(st));
    ballR[i] = r;
    balls++;
    const px = (x[i * 3] - ox) * inv, py = (x[i * 3 + 1] - oy) * inv, pz = (x[i * 3 + 2] - oz) * inv;
    const rr = (r + s) * inv;
    const ia = Math.max(0, Math.floor(px - rr)), ib = Math.min(nx - 1, Math.ceil(px + rr));
    const ja = Math.max(0, Math.floor(py - rr)), jb = Math.min(ny - 1, Math.ceil(py + rr));
    const ka = Math.max(0, Math.floor(pz - rr)), kb = Math.min(nz - 1, Math.ceil(pz + rr));
    const c0 = cr[i * 4], c1 = cr[i * 4 + 1], c2 = cr[i * 4 + 2];
    const rc = r * inv, lim = (r + s) * inv;
    const lim2 = lim * lim;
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
          addCell(acc, idx, (rc - Math.sqrt(dx * dx + dyz)) * cell, c0, c1, c2);
        }
      }
    }
  }

  // strands: a tube for each link that is stretched (a chain of balls along it, and the highest one wins, so tubes that run side by side
  // or overlap do not add up to something fatter). Only where the tube is inside or within half a cell of it.
  let strands = 0;
  for (const l of strand) {
    const a = sv.la[l], b = sv.lb[l];
    const ax = (x[a * 3] - ox) * inv, ay = (x[a * 3 + 1] - oy) * inv, az = (x[a * 3 + 2] - oz) * inv;
    const bx = (x[b * 3] - ox) * inv, by = (x[b * 3 + 1] - oy) * inv, bz = (x[b * 3 + 2] - oz) * inv;
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const lenC = Math.sqrt(ex * ex + ey * ey + ez * ez);
    const len = lenC * cell;
    // short links are covered by the balls at their ends
    if (len < 0.9 * (ballR[a] + ballR[b])) continue;
    const r = Math.max(minR, Math.min(R0, R0 * Math.sqrt(sv.rest0[l] / len)));
    const rc = r * inv;
    const lim = rc + 0.5;
    const lim2 = lim * lim;
    const ca0 = cr[a * 4], ca1 = cr[a * 4 + 1], ca2 = cr[a * 4 + 2], cb0 = cr[b * 4], cb1 = cr[b * 4 + 1], cb2 = cr[b * 4 + 2];
    strands++;
    const steps = Math.max(1, Math.ceil(lenC / Math.max(0.6, 0.6 * rc)));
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
            const w = (rc - Math.sqrt(dx * dx + dyz)) * cell + s;
            if (w > accS[idx]) { accS[idx] = w; scol[idx * 3] = c0; scol[idx * 3 + 1] = c1; scol[idx * 3 + 2] = c2; }
          }
        }
      }
    }
  }
  void base;

  // the body (balls) is smoothed on the grid, so the lumps of single particles melt into one smooth shape; the strands are not (a thread
  // about one cell wide would be blurred away), and the two are joined with the same smooth union
  const body = new Float32Array(total);
  for (let i = 0; i < total; i++) body[i] = Math.sqrt(acc[i]) - s;
  blur(body, nx, ny, nz, BLUR_ROUNDS);
  const field = body;
  for (let i = 0; i < total; i++) {
    if (accS[i] === 0) continue;
    const b = Math.max(0, body[i] + s);
    field[i] = Math.sqrt(b * b + accS[i] * accS[i]) - s;
  }
  if (info) { info.cells = total; info.balls = balls; info.strands = strands; }
  const mesh = surfaceNets(field, nx, ny, nz, 0, false);
  if (!mesh) return null;
  // colours are read at the grid positions, then the surface is smoothed
  const m = mesh.positions.length / 3;
  const positions = new Float32Array(m * 3), colors = new Float32Array(m * 3);
  for (let q = 0; q < m; q++) {
    const gx = mesh.positions[q * 3], gy = mesh.positions[q * 3 + 1], gz = mesh.positions[q * 3 + 2];
    positions[q * 3] = ox + gx * cell; positions[q * 3 + 1] = oy + gy * cell; positions[q * 3 + 2] = oz + gz * cell;
    // the colour of the shapes around this point (weighted by how much each reaches here)
    const i0 = Math.floor(gx), j0 = Math.floor(gy), k0 = Math.floor(gz);
    let w = 0, r = 0, g = 0, b = 0;
    for (let c = 0; c < 8; c++) {
      const idx = i0 + (c & 1) + nx * (j0 + ((c >> 1) & 1) + ny * (k0 + ((c >> 2) & 1)));
      const a = acc[idx];
      if (a > 0) { w += a; r += col[idx * 3]; g += col[idx * 3 + 1]; b += col[idx * 3 + 2]; }
      const sw = accS[idx] * accS[idx];
      if (sw > 0) { w += sw; r += sw * scol[idx * 3]; g += sw * scol[idx * 3 + 1]; b += sw * scol[idx * 3 + 2]; }
    }
    if (w > 0) { colors[q * 3] = r / w; colors[q * 3 + 1] = g / w; colors[q * 3 + 2] = b / w; }
    else { colors[q * 3] = base[0]; colors[q * 3 + 1] = base[1]; colors[q * 3 + 2] = base[2]; }
  }
  smoothSurface({ positions, normals: mesh.normals, indices: mesh.indices }, SMOOTH_ROUNDS);
  return { positions, normals: meshNormals(positions, mesh.indices, m), colors, indices: mesh.indices };
}
