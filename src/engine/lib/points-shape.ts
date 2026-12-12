/**
 * Points and SDF shapes, both ways (the rulebook rows `sdf-to-points` and `points-to-sdf`, To Points "A shape", Blobs from Points).
 *
 *  - `pointsFromSdf`: points ON the surface of a shape field (or filling its inside), each with the surface direction (N) and the colour of the
 *    shape there. Works on the CPU with the same distance functions the renderer has (lib/sdf-eval.ts), so no graphics card is needed and
 *    the same shape and seed always give the same points.
 *  - `blobsFromPoints`: a smooth blobby shape around points (a ball per point, melted together), baked into a distance grid (lib/sdf-grid.ts)
 *    that the SDF Scene draws like any other shape. At most MAX_BLOB_POINTS points are used.
 */
import type { PointAttr, PointsValue, SdfNode, SdfValue, Vec3 } from '../types';
import { mulberry32 } from './prng';
import { buildBlobGrid, GRID_SIZES, MAX_BLOB_POINTS } from './sdf-grid';
import { nearestShape, sdfDistance } from './sdf-eval';
import { sdfBounds, sdfFind, sdfShape, sdfValue, sdfWalk } from './sdf-scene';
import { defaultPointSize, makePoints, pointsBounds } from './points';

/** A plane or a repeat that goes on forever has no box: points are made inside this box around the middle (scene units). */
export const UNBOUNDED_HALF = 3;
/** Most points one shape makes. */
export const MAX_SHAPE_POINTS = 400_000;

export interface ShapePointsOptions {
  where: 'surface' | 'inside';
  count: number;
  seed: number;
}

const boxOf = (root: SdfNode | null): { c: Vec3; h: number } => {
  const b = sdfBounds(root);
  if (!Number.isFinite(b.radius) || b.radius <= 0) return { c: [0, 0, 0], h: UNBOUNDED_HALF };
  // a little room: the bounding sphere of a shape that is round is already loose, but a smooth join can push out past it
  return { c: b.center, h: b.radius * 1.05 + 1e-4 };
};

/** The colour of the shape nearest to `p` (one shape: always its colour). */
function colourFinder(v: SdfValue): (p: Vec3) => Vec3 {
  const shapes: { id: string; color: Vec3 }[] = [];
  sdfWalk(v.root, (n) => {
    if (n.t === 'shape') shapes.push({ id: n.id, color: n.color });
  });
  if (shapes.length === 0) return () => [0.8, 0.8, 0.8];
  if (shapes.length === 1) return () => shapes[0].color;
  return (p) => {
    const hit = sdfFind(v.root, nearestShape(v.root, p, v.picture));
    return hit && hit.t === 'shape' ? hit.color : shapes[0].color;
  };
}

/** Surface direction (the way the distance grows) at a point, by central differences. Zero-length is turned into straight up. */
function gradient(root: SdfNode | null, p: Vec3, e: number, picture: SdfValue['picture']): Vec3 {
  const d = (x: number, y: number, z: number) => sdfDistance(root, [x, y, z], picture);
  const gx = d(p[0] + e, p[1], p[2]) - d(p[0] - e, p[1], p[2]);
  const gy = d(p[0], p[1] + e, p[2]) - d(p[0], p[1] - e, p[2]);
  const gz = d(p[0], p[1], p[2] + e) - d(p[0], p[1], p[2] - e);
  const l = Math.hypot(gx, gy, gz);
  return l > 1e-12 ? [gx / l, gy / l, gz / l] : [0, 1, 0];
}

/** Points on the surface of (or inside) a shape field. Empty when the shape is empty. */
export function pointsFromSdf(value: SdfValue, o: ShapePointsOptions): PointsValue {
  const root = value.root;
  const n = Math.min(MAX_SHAPE_POINTS, Math.max(0, Math.floor(o.count)));
  if (!root || n === 0) return makePoints(new Float32Array(0));
  const pic = value.picture;
  const { c, h } = boxOf(root);
  const rand = mulberry32(o.seed * 7919 + 31);
  const at = (): Vec3 => [c[0] + (rand() * 2 - 1) * h, c[1] + (rand() * 2 - 1) * h, c[2] + (rand() * 2 - 1) * h];
  const colourAt = colourFinder(value);
  const boxVol = (2 * h) ** 3;
  const P: number[] = [];
  const N: number[] = [];
  const Cd: number[] = [];
  const push = (p: Vec3, nrm: Vec3) => {
    P.push(p[0], p[1], p[2]);
    N.push(nrm[0], nrm[1], nrm[2]);
    const col = colourAt(p);
    Cd.push(col[0], col[1], col[2], 1);
  };
  let gap: number;
  if (o.where === 'surface') {
    // candidates within a thin band round the surface (the band is picked so about one in ten lands in it), each slid onto the surface
    const probe = 3000;
    const ds: number[] = [];
    for (let i = 0; i < probe; i++) ds.push(Math.abs(sdfDistance(root, at(), pic)));
    ds.sort((a, b) => a - b);
    const w = Math.max(ds[Math.floor(probe * 0.1)] ?? h * 0.05, h * 1e-3);
    const area = (0.1 * boxVol) / (2 * w);
    gap = Math.sqrt(area / n);
    const e = Math.max(h * 1e-4, 1e-6);
    let tries = 0;
    const maxTries = Math.max(200_000, n * 400);
    while (P.length < n * 3 && tries < maxTries) {
      tries++;
      let p = at();
      let d = sdfDistance(root, p, pic);
      if (Math.abs(d) > w) continue;
      let g: Vec3 = [0, 1, 0];
      for (let it = 0; it < 4; it++) {
        g = gradient(root, p, e, pic);
        p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d];
        d = sdfDistance(root, p, pic);
        if (Math.abs(d) < w * 0.01) break;
      }
      if (Math.abs(d) > w * 0.25) continue; // would not settle (a sharp edge or a far-off bound): skip it
      push(p, gradient(root, p, e, pic));
    }
  } else {
    // a jittered grid over the box, keeping the cells that are inside; the spacing comes from how much of the box is inside
    let inside = 0;
    const probe = 20_000;
    for (let i = 0; i < probe; i++) if (sdfDistance(root, at(), pic) < 0) inside++;
    if (inside === 0) return makePoints(new Float32Array(0));
    const vol = (inside / probe) * boxVol;
    let s = Math.cbrt(vol / n);
    const e = Math.max(h * 1e-4, 1e-6);
    for (let attempt = 0; attempt < 2; attempt++) {
      P.length = 0;
      N.length = 0;
      Cd.length = 0;
      const cells = Math.min(220, Math.max(1, Math.ceil((2 * h) / s)));
      const step = (2 * h) / cells;
      for (let z = 0; z < cells; z++) for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
        const p: Vec3 = [c[0] - h + (x + rand()) * step, c[1] - h + (y + rand()) * step, c[2] - h + (z + rand()) * step];
        if (sdfDistance(root, p, pic) < 0) push(p, gradient(root, p, e, pic));
      }
      const got = P.length / 3;
      if (got >= n * 0.9 || attempt === 1) break;
      s *= Math.cbrt(Math.max(got, 1) / n); // too few: a finer grid
    }
    // too many: keep an evenly spread n of them
    const got = P.length / 3;
    if (got > n) {
      const keep = new Float32Array(n * 3), nk = new Float32Array(n * 3), ck = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const j = Math.min(got - 1, Math.floor(((i + 0.5) * got) / n));
        keep.set(P.slice(j * 3, j * 3 + 3), i * 3);
        nk.set(N.slice(j * 3, j * 3 + 3), i * 3);
        ck.set(Cd.slice(j * 4, j * 4 + 4), i * 4);
      }
      return finish(keep, nk, ck, Math.cbrt(vol / n));
    }
    gap = Math.cbrt(vol / Math.max(1, got));
  }
  return finish(new Float32Array(P), new Float32Array(N), new Float32Array(Cd), gap);
}

function finish(P: Float32Array, N: Float32Array, Cd: Float32Array, gap: number): PointsValue {
  const count = P.length / 3;
  const attrs: Record<string, PointAttr> = {
    Cd: { size: 4, data: Cd },
    N: { size: 3, data: N },
    // a dot a bit smaller than the gap between points (the size Draw Points and Blobs from Points both expect)
    size: { size: 1, data: new Float32Array(count).fill(Math.max(0.002, 0.8 * gap)) },
  };
  return makePoints(P, attrs);
}

export interface BlobsOptions {
  /** Multiplies every point's size to get its blob radius. 1 = points of normal spacing melt into one solid. */
  size: number;
  /** 0 = balls only touch, 1 = they melt together across a wide neck. */
  smoothness: number;
  /** 0..3: cells per side (32, 48, 64, 96). */
  detail: number;
}

/** A blob radius is this multiple of the point's size (size is about 0.8 x the gap between points, so a ball reaches about the gap). */
const RADIUS_PER_SIZE = 1.2;

export interface BlobsResult {
  value: SdfValue;
  /** Points that made it into the blobs (after dropping size 0 and thinning to the cap). */
  used: number;
  /** All the points that were offered (live ones). */
  offered: number;
}

/** A blobby shape around points, or null when there is nothing to make it from (no points, or every size is 0). */
export function blobsFromPoints(points: PointsValue, o: BlobsOptions, id = 'blobs'): BlobsResult | null {
  const n = points.count;
  if (n <= 0 || points.P.length < n * 3) return null;
  const sizeAttr = points.attrs.size;
  const hasSize = !!sizeAttr && sizeAttr.size === 1 && sizeAttr.data.length >= n;
  const dflt = defaultPointSize(points, pointsBounds(points));
  const cd = points.attrs.Cd;
  const live: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = hasSize ? sizeAttr.data[i] : dflt;
    if (s > 0 && isFinite(s)) live.push(i);
  }
  if (!live.length) return null;
  // thin to the cap evenly, here, so the radii and colours line up with the positions
  const stride = Math.max(1, Math.ceil(live.length / MAX_BLOB_POINTS));
  const use = stride > 1 ? live.filter((_, j) => j % stride === 0) : live;
  const m = use.length;
  const P = new Float32Array(m * 3);
  const radius = new Float32Array(m);
  const rgb = new Float32Array(m * 3);
  let rsum = 0;
  for (let j = 0; j < m; j++) {
    const i = use[j];
    P[j * 3] = points.P[i * 3];
    P[j * 3 + 1] = points.P[i * 3 + 1];
    P[j * 3 + 2] = points.P[i * 3 + 2];
    const s = hasSize ? sizeAttr.data[i] : dflt;
    radius[j] = Math.max(1e-5, s * RADIUS_PER_SIZE * Math.max(0.01, o.size));
    rsum += radius[j];
    if (cd && cd.size === 4 && cd.data.length >= n * 4) {
      rgb[j * 3] = cd.data[i * 4];
      rgb[j * 3 + 1] = cd.data[i * 4 + 1];
      rgb[j * 3 + 2] = cd.data[i * 4 + 2];
    } else rgb.fill(0.85, j * 3, j * 3 + 3);
  }
  const smooth = Math.max(0, Math.min(1, o.smoothness)) * (rsum / m) * 1.2;
  const size = GRID_SIZES[Math.max(0, Math.min(GRID_SIZES.length - 1, Math.round(o.detail)))];
  const built = buildBlobGrid({ P, count: m, radius, rgb }, { n: size, smooth });
  if (!built) return null;
  const shape = sdfShape(id, 'cloud', { pos: built.center, size: [built.grid.cell, built.grid.n, 0], color: [1, 1, 1], grid: built.grid });
  return { value: sdfValue(shape), used: built.used, offered: live.length };
}
