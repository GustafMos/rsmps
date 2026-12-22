/**
 * Freeze into Points: the capture maths, as pure functions (no GPU). A freeze is a set of picture samples (pixel, colour, depth value)
 * turned into room positions through the camera that saw them.
 *
 *   pixel -> ray       the same `viewSetup(camera, W, H)` as Image to Splats (lib/splat-math.ts). The pixel is measured from the frame centre,
 *                      divided by half the short side and moved back by the lens shift; that is x, y in "short half-sides". Times tanH it is
 *                      in focal lengths, where the camera's lens bend `lensK` lives (x_d = x_u (1 + k r_u^2), COLMAP's SIMPLE_RADIAL). The bend is
 *                      undone first (two Newton steps), then   dir = normalize(fwd + x_u right + y_u up)   and   P = position + t dir.
 *   t, the distance    A  depth already in room units (3D nodes, World AR Camera): t = depth, exact.
 *                      B1 relative depth + spots the camera really saw: 1/t = a d + b (AI depth is a straight line in 1/distance), fitted
 *                         robustly (RANSAC over pairs, then least squares on the inliers; 12 inliers and a > 0 needed).
 *                      B2 relative depth + known floor: the lowest rows of the mask meet the floor at t0; t = t0 - amount R (d - d0).
 *                      B3 relative depth, nothing known: the same relief formula around `distance`.
 *                      C  no depth: a flat cut-out facing the camera at the t0 of B2 or B3.
 *                      S  "Known height" (`placeBy` 'size'; perspective camera, depth relative or none): B3 or C around `distance` (no floor, no
 *                         known spots), trim, then the whole cloud is scaled about the camera by knownHeight / measured height. Exact,
 *                         because every distance is proportional to t0. Height = extent along the room's up axis plus 3 sample sizes (the
 *                         mask erode and the sample centres), and the base plane stands upright (a camera tilted down would otherwise
 *                         lean the cut-out and put it too far away). Looking steeply up or down: the camera's up axis, plane facing it.
 *                      An orthographic camera has parallel rays: P = origin + t fwd (t along the view axis).
 *   size               the gap between neighbouring samples at that distance (t x the angle of one sample step), so cubes just touch.
 *   trim               (0 = off) samples whose depth is far from the median of the thing (a mask that lags or is a pixel too wide catches the
 *                      background) are dropped: more than (1.5 - trim) x 3 median deviations away.
 *   catch              positions as 16-bit steps inside the bounding box + RGBA8 colour = 10 bytes a point (`packCatch` / `unpackCatch`).
 *
 * Depth values: `nearIsHigh` true (the default) = white is near, like Depth from Image; false flips it first.
 */
import type { CameraValue } from '../types';
import { mulberry32 } from './prng';
import type { V3 } from './gen-camera';
import { viewSetup, type ViewSetup } from './splat-math';

export type PlaceBy = 'auto' | 'known' | 'floor' | 'distance' | 'size';
export type PlaceHow = 'room-depth' | 'known-spots' | 'floor' | 'distance' | 'size';

/** A small grayscale picture read back from the card (`data.length = width * height`, row 0 on top). */
export interface DepthMap {
  width: number;
  height: number;
  data: Float32Array;
}

export interface CaptureInput {
  camera: CameraValue;
  /** Size of the picture the sample pixels are measured in. */
  width: number;
  height: number;
  /** Pixel centres of the kept samples (y down), colour rgba 0..1 (n x 4). */
  px: Float32Array;
  py: Float32Array;
  color: Float32Array;
  /** Distance in pixels between neighbouring samples. */
  step: number;
  /** The depth picture's value at each sample; null = no depth wired (flat cut-out). */
  depth: Float32Array | null;
  /** 'room' = the values are distances along the ray in room units; 'relative' = any 0..1 depth picture. Default relative. */
  depthKind?: 'room' | 'relative';
  nearIsHigh?: boolean;
  placeBy?: PlaceBy;
  /** How far away the thing sits when nothing else is known. Default 4.5. */
  distance?: number;
  /** `placeBy` 'size': how tall the thing is, in scene units. Default 1.7. */
  knownHeight?: number;
  /** How deep the relief is (1 = as deep as the thing is wide). Default 1. */
  depthAmount?: number;
  /** 0..1, default 0.5. */
  trim?: number;
  /** Room positions (xyz triples) of spots the camera really saw, and the whole depth picture to read them against (B1). */
  known?: Float32Array;
  depthMap?: DepthMap;
  /** The camera's floor height, when it knows (default: camera.ground). */
  ground?: number;
}

export interface Captured {
  count: number;
  P: Float32Array;
  Cd: Float32Array;
  size: Float32Array;
  N: Float32Array;
  /** Size per unit distance from the capture camera (what a catch stores instead of a size per point). */
  angle: number;
  cameraPosition: V3;
  how: PlaceHow;
  /** True when there was no depth: the thing is a flat cut-out. */
  flat: boolean;
  /** B1 only: the fitted line and how many spots agreed. */
  fit: { a: number; b: number; inliers: number } | null;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Rays and their inverse                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

const tanOf = (v: ViewSetup) => (v.persp ? v.tanH : v.orthoHalf);

/** Undo the lens bend: x_d = x_u (1 + k r_u^2), solved for x_u with two Newton steps (exact for small k). */
export function undoLens(x: number, y: number, k: number): [number, number] {
  if (!k) return [x, y];
  const rd = Math.hypot(x, y);
  if (rd < 1e-12) return [x, y];
  let r = rd;
  for (let i = 0; i < 2; i++) r -= (r * (1 + k * r * r) - rd) / (1 + 3 * k * r * r);
  const s = r / rd;
  return [x * s, y * s];
}

/** Apply the lens bend (the other way). */
export function doLens(x: number, y: number, k: number): [number, number] {
  if (!k) return [x, y];
  const s = 1 + k * (x * x + y * y);
  return [x * s, y * s];
}

/** A pixel (y down) to the straight-camera coordinates x, y in tan units (lens bend undone). */
export function pixelToTan(v: ViewSetup, k: number, px: number, py: number): [number, number] {
  const half = Math.min(v.width, v.height) / 2;
  const nx = (px - v.width / 2) / half - v.shift[0];
  const ny = (v.height / 2 - py) / half - v.shift[1];
  const t = tanOf(v);
  return undoLens(nx * t, ny * t, k);
}

/** The inverse: a point in the room to its pixel, or null behind the camera. Also gives the distance along the ray. */
export function roomToPixel(v: ViewSetup, k: number, p: V3): { px: number; py: number; dist: number } | null {
  const d: V3 = [p[0] - v.pos[0], p[1] - v.pos[1], p[2] - v.pos[2]];
  const tx = d[0] * v.right[0] + d[1] * v.right[1] + d[2] * v.right[2];
  const ty = d[0] * v.up[0] + d[1] * v.up[1] + d[2] * v.up[2];
  const tz = d[0] * v.fwd[0] + d[1] * v.fwd[1] + d[2] * v.fwd[2];
  const half = Math.min(v.width, v.height) / 2;
  let x: number;
  let y: number;
  if (v.persp) {
    if (tz < 1e-6) return null;
    [x, y] = doLens(tx / tz, ty / tz, k);
    x /= v.tanH;
    y /= v.tanH;
  } else {
    x = tx / v.orthoHalf;
    y = ty / v.orthoHalf;
  }
  return { px: v.width / 2 + (x + v.shift[0]) * half, py: v.height / 2 - (y + v.shift[1]) * half, dist: Math.hypot(d[0], d[1], d[2]) };
}

interface Ray { o: V3; dir: V3; /** cos of the angle to the view axis (t along the axis = t along the ray x this). */ cosAxis: number }

export function pixelRay(v: ViewSetup, k: number, px: number, py: number): Ray {
  const [x, y] = pixelToTan(v, k, px, py);
  if (!v.persp) {
    const o: V3 = [v.pos[0] + v.right[0] * x + v.up[0] * y, v.pos[1] + v.right[1] * x + v.up[1] * y, v.pos[2] + v.right[2] * x + v.up[2] * y];
    return { o, dir: v.fwd, cosAxis: 1 };
  }
  const d: V3 = [v.fwd[0] + x * v.right[0] + y * v.up[0], v.fwd[1] + x * v.right[1] + y * v.up[1], v.fwd[2] + x * v.right[2] + y * v.up[2]];
  const l = Math.hypot(d[0], d[1], d[2]);
  return { o: v.pos, dir: [d[0] / l, d[1] / l, d[2] / l], cosAxis: 1 / l };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Choosing the samples                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

/** The sample step (pixels) that makes about `detail` samples out of `area` pixels of mask. */
export function sampleStep(area: number, detail: number): number {
  if (!(area > 0) || !(detail > 0)) return 1;
  return Math.max(1, Math.sqrt(area / detail));
}

/** Which grid cells are kept: mask above 0.5 and all four neighbours also above (a 1-sample erode, so edge colours do not bleed). */
export function keepSamples(mask: Float32Array, w: number, h: number): Uint8Array {
  const keep = new Uint8Array(w * h);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] > 0.5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (on(x, y) && on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1)) keep[y * w + x] = 1;
  }
  return keep;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The fit of 1/t = a d + b                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface FitResult { a: number; b: number; inliers: number }

/**
 * Robust line through (d, 1/t) pairs: RANSAC over random pairs (deterministic), the winner refined by least squares on its inliers.
 * Null when fewer than 12 agree or the line does not rise (a > 0: nearer must mean larger d).
 */
export function fitInverseDepth(d: ArrayLike<number>, invT: ArrayLike<number>, opts: { minInliers?: number; tolerance?: number; tries?: number; seed?: number } = {}): FitResult | null {
  const n = d.length;
  const minIn = opts.minInliers ?? 12;
  if (n < minIn) return null;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += Math.abs(invT[i]);
  mean /= n;
  const tol = (opts.tolerance ?? 0.03) * mean;
  const rnd = mulberry32(opts.seed ?? 1);
  const tries = opts.tries ?? 300;
  let best: { a: number; b: number; n: number } | null = null;
  for (let it = 0; it < tries; it++) {
    const i = Math.floor(rnd() * n);
    const j = Math.floor(rnd() * n);
    if (i === j || Math.abs(d[i] - d[j]) < 1e-4) continue;
    const a = (invT[i] - invT[j]) / (d[i] - d[j]);
    if (!(a > 0)) continue;
    const b = invT[i] - a * d[i];
    let c = 0;
    for (let k = 0; k < n; k++) if (Math.abs(a * d[k] + b - invT[k]) <= tol) c++;
    if (!best || c > best.n) best = { a, b, n: c };
  }
  if (!best || best.n < minIn) return null;
  // least squares on the inliers of the winner, twice (the line moves a little)
  let { a, b } = best;
  let count = best.n;
  for (let round = 0; round < 2; round++) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
    for (let k = 0; k < n; k++) {
      if (Math.abs(a * d[k] + b - invT[k]) > tol) continue;
      sx += d[k]; sy += invT[k]; sxx += d[k] * d[k]; sxy += d[k] * invT[k]; m++;
    }
    const den = m * sxx - sx * sx;
    if (m < minIn || Math.abs(den) < 1e-12) break;
    a = (m * sxy - sx * sy) / den;
    b = (sy - a * sx) / m;
    count = m;
  }
  return a > 0 && count >= minIn ? { a, b, inliers: count } : null;
}

const bilinear = (m: DepthMap, px: number, py: number, W: number, H: number): number | null => {
  const x = (px / W) * m.width - 0.5;
  const y = (py / H) * m.height - 0.5;
  if (x < 0 || y < 0 || x > m.width - 1 || y > m.height - 1) return null;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(m.width - 1, x0 + 1), y1 = Math.min(m.height - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const g = (xx: number, yy: number) => m.data[yy * m.width + xx];
  return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
};

/** Case B1: pair every known spot's 1/distance with the depth value where it lands, and fit the line. */
export function fitFromKnown(view: ViewSetup, k: number, known: Float32Array, map: DepthMap, nearIsHigh = true): FitResult | null {
  const ds: number[] = [];
  const is: number[] = [];
  for (let i = 0; i + 2 < known.length; i += 3) {
    const r = roomToPixel(view, k, [known[i], known[i + 1], known[i + 2]]);
    if (!r || r.dist < 1e-6) continue;
    const v = bilinear(map, r.px, r.py, view.width, view.height);
    if (v === null) continue;
    ds.push(nearIsHigh ? v : 1 - v);
    is.push(1 / r.dist);
  }
  return fitInverseDepth(ds, is);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The capture                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

const median = (a: number[]): number => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function capturePoints(inp: CaptureInput): Captured {
  const n = inp.px.length;
  const cam = inp.camera;
  const view = viewSetup(cam, inp.width, inp.height);
  const k = view.persp ? cam.lensK ?? 0 : 0;
  const high = inp.nearIsHigh !== false;
  // an orthographic camera gets no distance from a size: the setting is ignored there (and room depth never reaches it)
  const placeBy = inp.placeBy === 'size' && !view.persp ? 'auto' : inp.placeBy ?? 'auto';
  const distance = Math.max(0.01, inp.distance ?? 4.5);
  const amount = inp.depthAmount ?? 1;
  const trim = Math.min(1, Math.max(0, inp.trim ?? 0.5));
  const ground = inp.ground ?? cam.ground;
  const rays: Ray[] = new Array(n);
  for (let i = 0; i < n; i++) rays[i] = pixelRay(view, k, inp.px[i], inp.py[i]);
  const dv = inp.depth ? Float32Array.from(inp.depth, (v) => (high || inp.depthKind === 'room' ? v : 1 - v)) : null;

  const t = new Float32Array(n); // distance along the ray
  let how: PlaceHow = 'distance';
  let fit: FitResult | null = null;
  let flat = false;
  let planeZ = 0; // for flat: distance along the view axis

  const room = !!dv && inp.depthKind === 'room';
  const bySize = placeBy === 'size' && !room;
  const steep = Math.abs(view.fwd[1]) > 0.7;
  /** 'size' only: the horizontal view direction, the normal of the upright base plane. */
  const level: V3 | null = bySize && !steep ? [view.fwd[0] / Math.hypot(view.fwd[0], view.fwd[2]), 0, view.fwd[2] / Math.hypot(view.fwd[0], view.fwd[2])] : null;
  /** Distance along ray i to the base plane that is `z` away from the camera. */
  const toPlane = (i: number, z: number) => z / (level ? Math.max(0.2, rays[i].dir[0] * level[0] + rays[i].dir[2] * level[2]) : rays[i].cosAxis);

  /** t0 from the floor rule: where the lowest samples' rays meet the floor; null when the floor is unknown or not reached. */
  const floorContact = (): { t0: number; d0: number } | null => {
    if (ground === undefined || n === 0) return null;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => inp.py[b] - inp.py[a]);
    const take = order.slice(0, Math.max(3, Math.ceil(n * 0.03)));
    const ts: number[] = [];
    const ds: number[] = [];
    for (const i of take) {
      const r = rays[i];
      if (r.dir[1] >= -1e-4) continue;
      const tt = (ground - r.o[1]) / r.dir[1];
      if (!(tt > 0.01) || !Number.isFinite(tt)) continue;
      ts.push(tt);
      if (dv) ds.push(dv[i]);
    }
    if (!ts.length) return null;
    return { t0: median(ts), d0: dv ? median(ds) : 0 };
  };

  if (room) {
    how = 'room-depth';
    for (let i = 0; i < n; i++) t[i] = dv![i];
  } else {
    if (dv && inp.known && inp.depthMap && (placeBy === 'auto' || placeBy === 'known')) {
      fit = fitFromKnown(view, k, inp.known, inp.depthMap, high);
    }
    if (dv && fit) {
      how = 'known-spots';
      for (let i = 0; i < n; i++) t[i] = 1 / Math.max(1e-6, fit.a * dv[i] + fit.b);
    } else {
      fit = null;
      const fc = placeBy === 'distance' || bySize ? null : floorContact();
      const t0 = fc ? fc.t0 : distance;
      how = fc ? 'floor' : 'distance';
      if (!dv) {
        flat = true;
        // a plane facing the camera, through the contact point (or `distance` away along the axis)
        planeZ = distance;
        if (fc) {
          // the contact ray's t0 turned into distance along the axis: use the lowest samples' own cosine
          const cs: number[] = [];
          const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => inp.py[b] - inp.py[a]).slice(0, Math.max(3, Math.ceil(n * 0.03)));
          for (const i of order) cs.push(rays[i].cosAxis);
          planeZ = t0 * median(cs);
        }
        for (let i = 0; i < n; i++) t[i] = toPlane(i, planeZ);
      } else {
        let minX = Infinity, maxX = -Infinity;
        for (let i = 0; i < n; i++) { if (inp.px[i] < minX) minX = inp.px[i]; if (inp.px[i] > maxX) maxX = inp.px[i]; }
        const f = Math.min(view.width, view.height) / 2 / tanOf(view);
        const R = Math.max(1e-6, ((maxX - minX) / 2 / f) * (view.persp ? t0 : 1));
        const d0 = fc ? fc.d0 : median(Array.from(dv));
        for (let i = 0; i < n; i++) t[i] = Math.max(0.01, (bySize ? toPlane(i, t0) : t0) - amount * R * (dv[i] - d0));
      }
    }
  }

  // trim stray samples: depth along the view axis far from the median of the thing
  const keep = new Uint8Array(n).fill(1);
  if (!flat && trim > 0 && n > 8) {
    const z = Array.from({ length: n }, (_, i) => t[i] * rays[i].cosAxis);
    const med = median(z);
    const mad = Math.max(median(z.map((v) => Math.abs(v - med))), Math.abs(med) * 1e-3);
    // never tighter than half the thing's width, so an outstretched arm survives a thin core
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, inp.px[i]); x1 = Math.max(x1, inp.px[i]); y0 = Math.min(y0, inp.py[i]); y1 = Math.max(y1, inp.py[i]); }
    const fl = Math.min(view.width, view.height) / 2 / tanOf(view);
    const R = (Math.max(x1 - x0, y1 - y0) / 2 / fl) * (view.persp ? Math.max(med, 0) : 1);
    const lim = Math.max((1.5 - trim) * 3 * mad, 0.5 * R);
    for (let i = 0; i < n; i++) if (Math.abs(z[i] - med) > lim) keep[i] = 0;
  }
  let m = 0;
  for (let i = 0; i < n; i++) m += keep[i];

  const f = Math.min(view.width, view.height) / 2 / tanOf(view);
  const angle = view.persp ? inp.step / f : 0;
  if (bySize && m > 0) {
    const axis: V3 = steep ? view.up : [0, 1, 0];
    let lo = Infinity, hi = -Infinity;
    const zs: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!keep[i]) continue;
      const r = rays[i];
      const h = t[i] * (r.dir[0] * axis[0] + r.dir[1] * axis[1] + r.dir[2] * axis[2]);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
      zs.push(t[i] * r.cosAxis);
    }
    // one sample's height on the base plane (an upright plane seen at an angle stretches it)
    const lean = level ? Math.max(0.3, Math.abs(view.up[1])) : 1;
    const measured = hi - lo + (3 * angle * median(zs)) / lean;
    const s = (inp.knownHeight ?? 1.7) / measured;
    // a zero or broken height: place it by the plain distance rule instead
    if (!(measured > 0 && s > 0 && Number.isFinite(s))) return capturePoints({ ...inp, placeBy: 'distance' });
    how = 'size';
    for (let i = 0; i < n; i++) t[i] *= s;
  }
  const P = new Float32Array(m * 3);
  const Cd = new Float32Array(m * 4);
  const size = new Float32Array(m);
  const N = new Float32Array(m * 3);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    const r = rays[i];
    const x = r.o[0] + t[i] * r.dir[0], y = r.o[1] + t[i] * r.dir[1], z = r.o[2] + t[i] * r.dir[2];
    P[j * 3] = x; P[j * 3 + 1] = y; P[j * 3 + 2] = z;
    for (let c = 0; c < 4; c++) Cd[j * 4 + c] = inp.color[i * 4 + c];
    size[j] = view.persp ? t[i] * angle : inp.step / f;
    const nx = view.pos[0] - x, ny = view.pos[1] - y, nz = view.pos[2] - z;
    const nl = Math.hypot(nx, ny, nz) || 1;
    N[j * 3] = nx / nl; N[j * 3 + 1] = ny / nl; N[j * 3 + 2] = nz / nl;
    j++;
  }
  return { count: m, P, Cd, size, N, angle, cameraPosition: [...view.pos] as V3, how, flat, fit };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* A catch on disk                                                                                                     */
/* ------------------------------------------------------------------------------------------------------------------ */

const MAGIC = 0x46524331; // "FRC1"
const HEADER = 48;

/** Positions as 16-bit steps inside the bounding box + RGBA8 colour: 10 bytes a point, 48 bytes of header. */
export function packCatch(c: Pick<Captured, 'count' | 'P' | 'Cd' | 'angle' | 'cameraPosition'>): Uint8Array {
  const n = c.count;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = c.P[i * 3 + a];
    if (v < min[a]) min[a] = v;
    if (v > max[a]) max[a] = v;
  }
  if (!n) for (let a = 0; a < 3; a++) { min[a] = 0; max[a] = 0; }
  const buf = new ArrayBuffer(HEADER + n * 10);
  const dv = new DataView(buf);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, n, true);
  for (let a = 0; a < 3; a++) { dv.setFloat32(8 + a * 4, min[a], true); dv.setFloat32(20 + a * 4, max[a], true); }
  dv.setFloat32(32, c.angle, true);
  for (let a = 0; a < 3; a++) dv.setFloat32(36 + a * 4, c.cameraPosition[a], true);
  let o = HEADER;
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const span = max[a] - min[a];
      dv.setUint16(o, span > 0 ? Math.round(((c.P[i * 3 + a] - min[a]) / span) * 65535) : 0, true);
      o += 2;
    }
    for (let k = 0; k < 4; k++) dv.setUint8(o++, Math.round(Math.min(1, Math.max(0, c.Cd[i * 4 + k])) * 255));
  }
  return new Uint8Array(buf);
}

/** Back from bytes; null when the bytes are not a catch. Sizes and normals are rebuilt from the capture camera's place. */
export function unpackCatch(bytes: Uint8Array): Captured | null {
  if (bytes.length < HEADER) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) return null;
  const n = dv.getUint32(4, true);
  if (n > 2_000_000 || bytes.length < HEADER + n * 10) return null;
  const min = [0, 1, 2].map((a) => dv.getFloat32(8 + a * 4, true));
  const max = [0, 1, 2].map((a) => dv.getFloat32(20 + a * 4, true));
  const angle = dv.getFloat32(32, true);
  const cp: V3 = [dv.getFloat32(36, true), dv.getFloat32(40, true), dv.getFloat32(44, true)];
  if (![...min, ...max, angle, ...cp].every(Number.isFinite)) return null; // damaged or crafted: never let NaN reach the picture
  const P = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const size = new Float32Array(n);
  const N = new Float32Array(n * 3);
  let o = HEADER;
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) { P[i * 3 + a] = min[a] + (dv.getUint16(o, true) / 65535) * (max[a] - min[a]); o += 2; }
    for (let k = 0; k < 4; k++) Cd[i * 4 + k] = dv.getUint8(o++) / 255;
    const dx = cp[0] - P[i * 3], dy = cp[1] - P[i * 3 + 1], dz = cp[2] - P[i * 3 + 2];
    const l = Math.hypot(dx, dy, dz) || 1;
    size[i] = l * angle;
    N[i * 3] = dx / l; N[i * 3 + 1] = dy / l; N[i * 3 + 2] = dz / l;
  }
  return { count: n, P, Cd, size, N, angle, cameraPosition: cp, how: 'distance', flat: false, fit: null };
}
