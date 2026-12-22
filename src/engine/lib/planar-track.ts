/**
 * Planar Track: the maths, pure (no GPU, no DOM). It follows a flat surface (a screen, a wall, a sign) through a clip as a
 * homography from the REFERENCE frame to every other frame. From the reference frame forward, then backward:
 *
 *  a) predict: corners inside the quad are followed from the frame before (stabilize.ts) and a homography is fitted with RANSAC
 *     (affine, then similarity, when the matches are few or badly spread);
 *  b) refine against the REFERENCE picture, so errors do not add up: inverse compositional Gauss-Newton with 8 parameters, coarse
 *     to fine, brightness gain and offset solved, robust weights, only pixels inside the quad, inside the frame and not ignored;
 *  c) score: zero-mean correlation with the reference over the pixels that can be seen. Good, uncertain, or lost (hold the last
 *     good shape). Lost planes are searched for again on every later frame.
 *
 * Points are 0..1 of the picture, x right, y down, as in Corner Pin. Internally everything is in pixel-index coordinates of the
 * grey pictures (pixel i is centred on (i + 0.5) / width).
 */
import { applyH, det3, homography, invert3, isConvexQuad, quadWinding, type M3, type Pt } from './warp';
import { solveLinear } from './marker-pose';
import { down2, findCorners, followCornersCore, followPoint, hashGrey, ransacSimilarity, applySim, toGrey, type Grey } from './stabilize';

/** A grey picture (luma 0..255) in any array type: the session keeps bytes. */
export interface GreyLike {
  w: number;
  h: number;
  d: ArrayLike<number>;
}

export const PLANE_GOOD = 0;
export const PLANE_UNCERTAIN = 1;
export const PLANE_LOST = 2;

export interface PlanarResult {
  /** 9 numbers per frame (row-major): a point of the reference frame to where it is in this frame, both 0..1. Lost frames hold the last good one. */
  h: Float32Array;
  /** Correlation with the reference over what can be seen of the surface, 0..1. */
  score: Float32Array;
  /** PLANE_GOOD, PLANE_UNCERTAIN or PLANE_LOST per frame. */
  state: Uint8Array;
  /** Set when nothing could be tracked at all, in plain words. */
  reason?: string;
}

export interface PlanarOptions {
  /** Pictures (any size) marking what is not part of the surface: values above 127 are left out. One for the clip, or one per frame. */
  ignore?: GreyLike | readonly (GreyLike | null | undefined)[] | null;
  /** 0..1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

/** Longest side of the pictures the plane is tracked on (smaller for long clips, to bound memory). */
export const planarSide = (frames: number): number => (frames > 900 ? 480 : 640);

const MAX_POINTS = 5000;
/** The surface is split into CELLS x CELLS parts, each judged alone, so that something passing in front is left out. */
const CELLS = 7;
const GOOD_SCORE = 0.8;
const LOST_SCORE = 0.5;
/** A part agrees when it correlates this well (small soft patches of unrelated pictures often reach 0.6)... */
const AGREE = 0.75;
/** ...and with fewer of the visible parts agreeing than this the surface is not there. */
const LOST_PART = 0.35;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Pictures                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

/** A frame as kept: grey bytes, the longer side at most `side`. */
export function greyBytes(rgba: ArrayLike<number>, w: number, h: number, side: number): GreyLike {
  const g = toGrey(rgba, w, h, side);
  return { w: g.w, h: g.h, d: Uint8Array.from(g.d, (v) => Math.round(v)) };
}

/** A light 1-2-1 blur: less noise, and less error from sampling between pixels. */
function blur(g: Grey): Grey {
  const { w, h, d } = g;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) tmp[r + x] = (d[r + (x > 0 ? x - 1 : x)] + 2 * d[r + x] + d[r + (x < w - 1 ? x + 1 : x)]) * 0.25;
  }
  for (let y = 0; y < h; y++) {
    const r = y * w;
    const u = y > 0 ? r - w : r;
    const n = y < h - 1 ? r + w : r;
    for (let x = 0; x < w; x++) out[r + x] = (tmp[u + x] + 2 * tmp[r + x] + tmp[n + x]) * 0.25;
  }
  return { w, h, d: out };
}

/** Level 0 is the blurred picture, then halves. */
function planePyramid(g: GreyLike): Grey[] {
  const d = new Float32Array(g.w * g.h);
  for (let i = 0; i < d.length; i++) d[i] = g.d[i];
  const out = [blur({ w: g.w, h: g.h, d })];
  while (out.length < 4 && Math.max(out[out.length - 1].w, out[out.length - 1].h) >= 160) out.push(down2(out[out.length - 1]));
  return out;
}

type Ignored = (x0: number, y0: number) => boolean;
const NOTHING: Ignored = () => false;

/** Whether the level-0 pixel position (or a pixel next to it, whose value bleeds into it) is ignored. */
function ignoredOn(mask: GreyLike | null | undefined, w: number, h: number): Ignored {
  if (!mask) return NOTHING;
  const at = (x: number, y: number) => {
    const mx = Math.max(0, Math.min(mask.w - 1, Math.floor(((x + 0.5) / w) * mask.w)));
    const my = Math.max(0, Math.min(mask.h - 1, Math.floor(((y + 0.5) / h) * mask.h)));
    return mask.d[my * mask.w + mx] > 127;
  };
  return (x, y) => at(x, y) || at(x - 2, y - 2) || at(x + 2, y - 2) || at(x - 2, y + 2) || at(x + 2, y + 2);
}

interface Frame {
  pyr: Grey[];
  ignored: Ignored;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Template: the pixels of the surface in the reference picture                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

interface Level {
  level: number;
  n: number;
  /** Position in the reference picture of this level. */
  x: Float32Array;
  y: Float32Array;
  t: Float32Array;
  /** 8 steepest descent values per point. */
  j: Float32Array;
  cell: Uint8Array;
  /** Centre and half size of the quad at this level: the parameters are solved in these units. */
  cx: number;
  cy: number;
  s: number;
}

interface Template {
  levels: Level[];
  /** The quad in level-0 pixels of the picture the template was cut from. */
  quad: Pt[];
  /** Smaller eigenvalue of the mean gradient structure of the finest level: how much there is to hold on to. */
  texture: number;
}

const toLevel = (v: number, level: number) => (v + 0.5) / 2 ** level - 0.5;

function insideQuad(q: readonly Pt[], x: number, y: number): boolean {
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c > 0) pos++;
    else if (c < 0) neg++;
  }
  return pos === 0 || neg === 0;
}

function makeTemplate(f: Frame, quad: Pt[]): Template {
  const levels: Level[] = [];
  let texture = 0;
  for (let l = 0; l < f.pyr.length; l++) {
    const g = f.pyr[l];
    const q = quad.map((p): Pt => [toLevel(p[0], l), toLevel(p[1], l)]);
    const xs = q.map((p) => p[0]);
    const ys = q.map((p) => p[1]);
    const x0 = Math.max(1, Math.ceil(Math.min(...xs)));
    const x1 = Math.min(g.w - 2, Math.floor(Math.max(...xs)));
    const y0 = Math.max(1, Math.ceil(Math.min(...ys)));
    const y1 = Math.min(g.h - 2, Math.floor(Math.max(...ys)));
    const bw = Math.max(...xs) - Math.min(...xs);
    const bh = Math.max(...ys) - Math.min(...ys);
    if (l > 0 && Math.min(bw, bh) < 20) break;
    let area = 0;
    for (let i = 0; i < 4; i++) area += q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1];
    // one point from every step x step block: the one with the strongest gradient
    const step = Math.max(1, Math.sqrt(Math.abs(area) / 2 / MAX_POINTS));
    const cx = (xs[0] + xs[1] + xs[2] + xs[3]) / 4;
    const cy = (ys[0] + ys[1] + ys[2] + ys[3]) / 4;
    const s = Math.max(1, (bw + bh) / 4);
    const px: number[] = [];
    const py: number[] = [];
    for (let by = y0; by <= y1; by += step) {
      for (let bx = x0; bx <= x1; bx += step) {
        let best = -1;
        let ux = 0;
        let uy = 0;
        for (let y = Math.ceil(by); y < by + step && y <= y1; y++) {
          for (let x = Math.ceil(bx); x < bx + step && x <= x1; x++) {
            const i = y * g.w + x;
            const m = Math.abs(g.d[i + 1] - g.d[i - 1]) + Math.abs(g.d[i + g.w] - g.d[i - g.w]);
            if (m > best && insideQuad(q, x, y) && !f.ignored((x + 0.5) * 2 ** l - 0.5, (y + 0.5) * 2 ** l - 0.5)) {
              best = m;
              ux = x;
              uy = y;
            }
          }
        }
        if (best >= 0) {
          px.push(ux);
          py.push(uy);
        }
      }
    }
    const n = px.length;
    if (n < 40) break;
    const lv: Level = { level: l, n, x: Float32Array.from(px), y: Float32Array.from(py), t: new Float32Array(n), j: new Float32Array(n * 8), cell: new Uint8Array(n), cx, cy, s };
    const unit = homography([[0, 0], [1, 0], [1, 1], [0, 1]], q);
    const back = unit ? invert3(unit) : null;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (let k = 0; k < n; k++) {
      const i = py[k] * g.w + px[k];
      lv.t[k] = g.d[i];
      const gx = (g.d[i + 1] - g.d[i - 1]) * 0.5;
      const gy = (g.d[i + g.w] - g.d[i - g.w]) * 0.5;
      sxx += gx * gx;
      syy += gy * gy;
      sxy += gx * gy;
      const x = (px[k] - cx) / s;
      const y = (py[k] - cy) / s;
      const a = gx * s;
      const b = gy * s;
      lv.j.set([a * x, a * y, a, b * x, b * y, b, -x * (a * x + b * y), -y * (a * x + b * y)], k * 8);
      const [u, v] = back ? applyH(back, [px[k], py[k]]) : [0, 0];
      lv.cell[k] = Math.max(0, Math.min(CELLS - 1, Math.floor(v * CELLS))) * CELLS + Math.max(0, Math.min(CELLS - 1, Math.floor(u * CELLS)));
    }
    if (l === 0) texture = (sxx + syy - Math.sqrt((sxx - syy) * (sxx - syy) + 4 * sxy * sxy)) / (2 * n);
    levels.push(lv);
  }
  return { levels, quad, texture };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Homographies in pixels                                                                                             */
/* ------------------------------------------------------------------------------------------------------------------ */

const ID: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul3(a: M3, b: M3): M3 {
  const o = new Array<number>(9) as M3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

/** Scaled so the last entry is 1; null when that cannot be done. */
function norm3(m: M3): M3 | null {
  if (!m.every(Number.isFinite) || Math.abs(m[8]) < 1e-9) return null;
  return m.map((v) => v / m[8]) as M3;
}

/** Level-0 pixels to the pixels of `level`, and back. */
const down = (level: number): M3 => {
  const k = 1 / 2 ** level;
  return [k, 0, 0.5 * k - 0.5, 0, k, 0.5 * k - 0.5, 0, 0, 1];
};
const up = (level: number): M3 => {
  const k = 2 ** level;
  return [k, 0, 0.5 * k - 0.5, 0, k, 0.5 * k - 0.5, 0, 0, 1];
};

/** The shape H gives the quad is still a believable view of it: not flipped or folded, the area within 1/20..20. */
export function plausible(H: M3, quad: Pt[]): boolean {
  for (const p of quad) if (H[6] * p[0] + H[7] * p[1] + H[8] <= 1e-6) return false;
  const q = quad.map((p) => applyH(H, p));
  if (!isConvexQuad(q) || quadWinding(q) !== quadWinding(quad)) return false;
  const area = (v: Pt[]) => Math.abs(v.reduce((a, p, i) => a + p[0] * v[(i + 1) % 4][1] - v[(i + 1) % 4][0] * p[1], 0)) / 2;
  const r = area(q) / Math.max(1e-9, area(quad));
  return r > 1 / 20 && r < 20 && Math.abs(det3(H)) > 1e-9;
}

/** No corner of the quad went further than a fifth of the picture, and its area changed less than twofold. */
function near(a: M3, b: M3, quad: Pt[], long: number): boolean {
  const p = quad.map((v) => applyH(a, v));
  const q = quad.map((v) => applyH(b, v));
  const area = (v: Pt[]) => Math.abs(v.reduce((s, c, i) => s + c[0] * v[(i + 1) % 4][1] - v[(i + 1) % 4][0] * c[1], 0)) / 2;
  const r = area(q) / Math.max(1e-9, area(p));
  return r > 0.5 && r < 2 && p.every((c, i) => Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) < 0.2 * long);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Sampling the current picture                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Catmull-Rom between the 4x4 pixels around (x, y); the caller keeps 1 <= x < w - 2 and the same for y. */
function cubic(g: Grey, x: number, y: number): number {
  const ix = x | 0;
  const iy = y | 0;
  const fx = x - ix;
  const fy = y - iy;
  const w = g.w;
  const d = g.d;
  const a0 = fx * (-0.5 + fx * (1 - 0.5 * fx));
  const a1 = 1 + fx * fx * (-2.5 + 1.5 * fx);
  const a2 = fx * (0.5 + fx * (2 - 1.5 * fx));
  const a3 = fx * fx * (-0.5 + 0.5 * fx);
  let i = (iy - 1) * w + ix - 1;
  const r0 = a0 * d[i] + a1 * d[i + 1] + a2 * d[i + 2] + a3 * d[i + 3];
  i += w;
  const r1 = a0 * d[i] + a1 * d[i + 1] + a2 * d[i + 2] + a3 * d[i + 3];
  i += w;
  const r2 = a0 * d[i] + a1 * d[i + 1] + a2 * d[i + 2] + a3 * d[i + 3];
  i += w;
  const r3 = a0 * d[i] + a1 * d[i + 1] + a2 * d[i + 2] + a3 * d[i + 3];
  return r0 * fy * (-0.5 + fy * (1 - 0.5 * fy)) + r1 * (1 + fy * fy * (-2.5 + 1.5 * fy)) + r2 * fy * (0.5 + fy * (2 - 1.5 * fy)) + r3 * fy * fy * (-0.5 + 0.5 * fy);
}

interface Warped {
  /** The current picture at every template point; NaN where it cannot be seen. */
  v: Float32Array;
  seen: number;
}

/** `H` maps level pixels of the reference to level pixels of the current picture. */
function warp(lv: Level, H: M3, f: Frame, out: Float32Array): Warped {
  const g = f.pyr[lv.level];
  const k = 2 ** lv.level;
  const masked = f.ignored !== NOTHING;
  let seen = 0;
  for (let i = 0; i < lv.n; i++) {
    const x = lv.x[i];
    const y = lv.y[i];
    const z = H[6] * x + H[7] * y + H[8];
    const u = (H[0] * x + H[1] * y + H[2]) / z;
    const v = (H[3] * x + H[4] * y + H[5]) / z;
    if (!(z > 0 && u >= 1 && v >= 1 && u < g.w - 2 && v < g.h - 2) || (masked && f.ignored((u + 0.5) * k - 0.5, (v + 0.5) * k - 0.5))) {
      out[i] = NaN;
      continue;
    }
    out[i] = cubic(g, u, v);
    seen++;
  }
  return { v: out, seen };
}

/** Correlation of the template with the warped picture in every cell; NaN for a cell with too little seen or too little detail. */
function cellScores(lv: Level, v: Float32Array): Float64Array {
  const m = CELLS * CELLS;
  const n = new Float64Array(m);
  const a = new Float64Array(m);
  const b = new Float64Array(m);
  const aa = new Float64Array(m);
  const bb = new Float64Array(m);
  const ab = new Float64Array(m);
  for (let i = 0; i < lv.n; i++) {
    const q = v[i];
    if (q !== q) continue;
    const t = lv.t[i];
    const c = lv.cell[i];
    n[c]++;
    a[c] += t;
    b[c] += q;
    aa[c] += t * t;
    bb[c] += q * q;
    ab[c] += t * q;
  }
  const out = new Float64Array(m).fill(NaN);
  for (let c = 0; c < m; c++) {
    if (n[c] < 12) continue;
    const va = aa[c] / n[c] - (a[c] / n[c]) ** 2;
    const vb = bb[c] / n[c] - (b[c] / n[c]) ** 2;
    if (va < 9) continue;
    out[c] = vb < 1 ? 0 : (ab[c] / n[c] - (a[c] / n[c]) * (b[c] / n[c])) / Math.sqrt(va * vb);
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Refinement                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Inverse compositional Gauss-Newton on one level. `H` is in the pixels of that level. */
function refineLevel(lv: Level, H: M3, f: Frame): M3 {
  const n = lv.n;
  const buf = new Float32Array(n);
  const res = new Float32Array(n);
  const A: M3 = [lv.s, 0, lv.cx, 0, lv.s, lv.cy, 0, 0, 1];
  const Ai: M3 = [1 / lv.s, 0, -lv.cx / lv.s, 0, 1 / lv.s, -lv.cy / lv.s, 0, 0, 1];
  let gain = 1;
  let off = 0;
  let keep: Uint8Array | null = null;
  const row = new Float64Array(10);
  const M = new Float64Array(100);
  const rhs = new Float64Array(10);
  const iterations = lv.level === 0 ? 20 : 12;
  for (let it = 0; it < iterations; it++) {
    const { v } = warp(lv, H, f, buf);
    if (it === 0 || it === 4) {
      // leave out parts that show something else (a thing in front), unless that would leave too little to work with
      const cs = cellScores(lv, v);
      let good = 0;
      let all = 0;
      for (const c of cs) {
        if (c !== c) continue;
        all++;
        if (c > 0.45) good++;
      }
      keep = good >= Math.max(3, all * 0.3) ? Uint8Array.from(cs, (c) => (c <= 0.45 ? 0 : 1)) : null;
      // first guess of the brightness change, from mean and spread
      let c = 0;
      let a = 0;
      let b = 0;
      let aa = 0;
      let bb = 0;
      for (let i = 0; i < n; i++) {
        const q = v[i];
        if (q !== q || (keep && !keep[lv.cell[i]])) continue;
        c++;
        a += lv.t[i];
        b += q;
        aa += lv.t[i] * lv.t[i];
        bb += q * q;
      }
      if (c > 20 && it === 0) {
        const sa = Math.sqrt(Math.max(1e-6, aa / c - (a / c) ** 2));
        const sb = Math.sqrt(Math.max(0, bb / c - (b / c) ** 2));
        gain = Math.max(0.1, Math.min(10, sb / sa));
        off = b / c - gain * (a / c);
      }
    }
    const sample: number[] = [];
    let used = 0;
    for (let i = 0; i < n; i++) {
      const q = v[i];
      const r = q !== q || (keep && !keep[lv.cell[i]]) ? NaN : q - (gain * lv.t[i] + off);
      res[i] = r;
      if (r !== r) continue;
      if (used % 7 === 0) sample.push(Math.abs(r));
      used++;
    }
    if (used < 30) break;
    sample.sort((a, b) => a - b);
    const cut = 4.685 * Math.max(3, 1.4826 * sample[sample.length >> 1]);
    M.fill(0);
    rhs.fill(0);
    for (let i = 0; i < n; i++) {
      const r = res[i];
      if (!(Math.abs(r) < cut)) continue;
      const u = 1 - (r / cut) * (r / cut);
      const w = u * u;
      const o = i * 8;
      for (let a = 0; a < 8; a++) row[a] = lv.j[o + a];
      row[8] = lv.t[i];
      row[9] = 1;
      for (let a = 0; a < 10; a++) {
        const wa = w * row[a];
        rhs[a] += wa * r;
        for (let b = a; b < 10; b++) M[a * 10 + b] += wa * row[b];
      }
    }
    for (let a = 0; a < 10; a++) {
      M[a * 10 + a] *= 1 + 1e-6;
      for (let b = 0; b < a; b++) M[a * 10 + b] = M[b * 10 + a];
    }
    const x = solveLinear(Array.from(M), Array.from(rhs), 10);
    if (!x || !x.every(Number.isFinite)) break;
    const d = x.slice(0, 8).map((p) => p / gain);
    const inc = invert3([1 + d[0], d[1], d[2], d[3], 1 + d[4], d[5], d[6], d[7], 1]);
    if (!inc) break;
    const next = norm3(mul3(H, mul3(A, mul3(inc, Ai))));
    if (!next) break;
    H = next;
    gain = Math.max(0.1, Math.min(10, gain + x[8]));
    off += x[9];
    // stop when no point of the quad moves more than a few thousandths of a pixel
    if ((Math.abs(d[2]) + Math.abs(d[5]) + Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[3]) + Math.abs(d[4]) + Math.abs(d[6]) + Math.abs(d[7])) * lv.s < 0.004) break;
  }
  return H;
}

interface Candidate {
  /** Reference level-0 pixels to current level-0 pixels. */
  H: M3;
  score: number;
  state: number;
}

/** How well H explains the current picture. */
function judge(tpl: Template, H: M3, f: Frame): Candidate {
  const lv = tpl.levels[0];
  if (!plausible(H, tpl.quad)) return { H, score: 0, state: PLANE_LOST };
  const { v, seen } = warp(lv, H, f, new Float32Array(lv.n));
  const cs = cellScores(lv, v);
  let good = 0;
  let all = 0;
  for (const c of cs) {
    if (c !== c) continue;
    all++;
    if (c > AGREE) good++;
  }
  const part = all ? good / all : 0;
  let n = 0;
  let a = 0;
  let b = 0;
  let aa = 0;
  let bb = 0;
  let ab = 0;
  for (let i = 0; i < lv.n; i++) {
    const q = v[i];
    // the parts that show something else do not count, as long as enough of the rest agrees
    if (q !== q || (part >= LOST_PART && !(cs[lv.cell[i]] > AGREE))) continue;
    const t = lv.t[i];
    n++;
    a += t;
    b += q;
    aa += t * t;
    bb += q * q;
    ab += t * q;
  }
  const va = n ? aa / n - (a / n) ** 2 : 0;
  const vb = n ? bb / n - (b / n) ** 2 : 0;
  const score = n > 30 && va > 1 && vb > 1 ? Math.max(0, Math.min(1, (ab / n - (a / n) * (b / n)) / Math.sqrt(va * vb))) : 0;
  const enough = seen >= lv.n * 0.08 && seen >= 100;
  let state = PLANE_UNCERTAIN;
  if (!enough || score < LOST_SCORE || part < LOST_PART) state = PLANE_LOST;
  else if (score >= GOOD_SCORE && part >= 0.45) state = PLANE_GOOD;
  return { H, score, state };
}

/** Coarse to fine from `start` (level-0 pixels), then judged. */
function refine(tpl: Template, start: M3, f: Frame): Candidate {
  let H = start;
  for (let k = tpl.levels.length - 1; k >= 0; k--) {
    const lv = tpl.levels[k];
    const local = norm3(mul3(down(lv.level), mul3(H, up(lv.level))));
    if (!local) break;
    const full = norm3(mul3(up(lv.level), mul3(refineLevel(lv, local, f), down(lv.level))));
    if (full && plausible(full, tpl.quad)) H = full;
  }
  return judge(tpl, H, f);
}

/** Better state first, then the higher score. */
const better = (a: Candidate, b: Candidate | null) => !b || a.state < b.state || (a.state === b.state && a.score > b.score);

/* ------------------------------------------------------------------------------------------------------------------ */
/* Prediction                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

/** The whole-pixel shift (level-0 pixels) of the surface, seen through `H`, that matches best within `range` of the picture's long side. */
function regionShift(tpl: Template, H: M3, f: Frame, range: number): { dx: number; dy: number; score: number } {
  const lv = tpl.levels[Math.min(tpl.levels.length - 1, 2)];
  const g = f.pyr[lv.level];
  const k = 2 ** lv.level;
  const local = mul3(down(lv.level), mul3(H, up(lv.level)));
  const stride = Math.max(1, Math.floor(lv.n / 500));
  const px: number[] = [];
  const py: number[] = [];
  const t: number[] = [];
  for (let i = 0; i < lv.n; i += stride) {
    const [u, v] = applyH(local, [lv.x[i], lv.y[i]]);
    if (!Number.isFinite(u + v)) continue;
    px.push(Math.round(u));
    py.push(Math.round(v));
    t.push(lv.t[i]);
  }
  const r = 2 * Math.round((range * Math.max(g.w, g.h)) / 2);
  let best = { dx: 0, dy: 0, score: -2 };
  let bestAdj = -9;
  const tryAt = (sx: number, sy: number) => {
    let n = 0;
    let a = 0;
    let b = 0;
    let aa = 0;
    let bb = 0;
    let ab = 0;
    for (let i = 0; i < t.length; i++) {
      const x = px[i] + sx;
      const y = py[i] + sy;
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      const q = g.d[y * g.w + x];
      n++;
      a += t[i];
      b += q;
      aa += t[i] * t[i];
      bb += q * q;
      ab += t[i] * q;
    }
    if (n < t.length * 0.4 || n < 30) return;
    const va = aa - (a * a) / n;
    const vb = bb - (b * b) / n;
    if (va < n || vb < n) return;
    const score = (ab - (a * b) / n) / Math.sqrt(va * vb);
    // a small pull toward no shift settles ties on repeating textures
    const adj = score - (0.04 * (sx * sx + sy * sy)) / (r * r || 1);
    if (adj > bestAdj) {
      bestAdj = adj;
      best = { dx: sx, dy: sy, score };
    }
  };
  // every second position, then the neighbours of the best
  for (let sy = -r; sy <= r; sy += 2) for (let sx = -r; sx <= r; sx += 2) tryAt(sx, sy);
  const { dx, dy } = best;
  for (let sy = dy - 1; sy <= dy + 1; sy++) for (let sx = dx - 1; sx <= dx + 1; sx++) tryAt(sx, sy);
  return { dx: best.dx * k, dy: best.dy * k, score: best.score };
}

const shifted = (H: M3, dx: number, dy: number): M3 => mul3([1, 0, dx, 0, 1, dy, 0, 0, 1], H);

/** Least squares homography (8 unknowns) or affine (6) over the pairs `idx`; the points are already well conditioned. */
function leastSquares(p: Pt[], q: Pt[], idx: number[], unknowns: 6 | 8): M3 | null {
  const M = new Array<number>(unknowns * unknowns).fill(0);
  const rhs = new Array<number>(unknowns).fill(0);
  const add = (row: number[], v: number) => {
    for (let a = 0; a < unknowns; a++) {
      rhs[a] += row[a] * v;
      for (let b = 0; b < unknowns; b++) M[a * unknowns + b] += row[a] * row[b];
    }
  };
  for (const i of idx) {
    const [x, y] = p[i];
    const [u, v] = q[i];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solveLinear(M, rhs, unknowns);
  if (!h || !h.every(Number.isFinite)) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6] ?? 0, h[7] ?? 0, 1];
}

/** RANSAC homography from four pairs at a time (a fixed pseudo-random sequence), then refitted on the pairs that agree. */
function ransacHomography(p: Pt[], q: Pt[], tol: number): { H: M3; idx: number[] } | null {
  const n = p.length;
  if (n < 8) return null;
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const agree = (H: M3) => {
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const [u, v] = applyH(H, p[i]);
      if (Math.hypot(u - q[i][0], v - q[i][1]) < tol) idx.push(i);
    }
    return idx;
  };
  let best: { H: M3; idx: number[] } | null = null;
  for (let it = 0; it < 200; it++) {
    const s = [rnd(), rnd(), rnd(), rnd()];
    if (new Set(s).size < 4) continue;
    const H = homography(s.map((i) => p[i]), s.map((i) => q[i]));
    if (!H) continue;
    const idx = agree(H);
    if (!best || idx.length > best.idx.length) best = { H, idx };
  }
  if (!best || best.idx.length < 6) return null;
  for (let round = 0; round < 2; round++) {
    const H: M3 | null = leastSquares(p, q, best.idx, 8);
    if (!H) break;
    const idx: number[] = agree(H);
    if (idx.length < 6) break;
    best = { H, idx };
  }
  return best;
}

/** How the surface moved from the frame before (level-0 pixels), from corners followed into the current one. Null with too few. */
function motion(prev: Frame, cur: Frame, quad: Pt[], shift: { dx: number; dy: number }): M3 | null {
  const g = prev.pyr[0];
  const long = Math.max(g.w, g.h);
  const corners = findCorners(g, { cell: Math.max(8, Math.round(long / 40)), min: 8 }).filter((c) => insideQuad(quad, c.x, c.y) && !prev.ignored(c.x, c.y));
  if (corners.length < 3) return null;
  const startLevel = Math.min(2, prev.pyr.length - 1);
  const gx = shift.dx / 2 ** startLevel;
  const gy = shift.dy / 2 ** startLevel;
  const found = followCornersCore(prev.pyr, cur.pyr, corners, startLevel, gx, gy, 1);
  // conditioned coordinates: centred on the quad, about -1..1
  const cx = (quad[0][0] + quad[1][0] + quad[2][0] + quad[3][0]) / 4;
  const cy = (quad[0][1] + quad[1][1] + quad[2][1] + quad[3][1]) / 4;
  const s = long / 4;
  const p: Pt[] = [];
  const q: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    const d = found ? (found[i * 3] ? [found[i * 3 + 1], found[i * 3 + 2]] : null) : followPoint(prev.pyr, cur.pyr, c.x, c.y, startLevel, gx, gy);
    if (!d || cur.ignored(c.x + d[0], c.y + d[1])) continue;
    p.push([(c.x - cx) / s, (c.y - cy) / s]);
    q.push([(c.x + d[0] - cx) / s, (c.y + d[1] - cy) / s]);
  }
  const n = p.length;
  if (n < 3) return null;
  const tol = 2 / s;
  const back = (H: M3) => norm3(mul3([s, 0, cx, 0, s, cy, 0, 0, 1], mul3(H, [1 / s, 0, -cx / s, 0, 1 / s, -cy / s, 0, 0, 1])));
  /** The matches cover enough of the surface to fix its perspective. */
  const spread = (idx: number[]) =>
    [0, 1].every((a) => {
      const all = quad.map((v) => (v[a] - (a ? cy : cx)) / s);
      const got = idx.map((i) => p[i][a]);
      return Math.max(...got) - Math.min(...got) > 0.4 * (Math.max(...all) - Math.min(...all));
    });
  const fit = ransacHomography(p, q, tol);
  if (fit && fit.idx.length >= 12 && spread(fit.idx)) return back(fit.H);
  if (fit && spread(fit.idx)) {
    const A = leastSquares(p, q, fit.idx, 6);
    if (A) return back(A);
  }
  const sim = ransacSimilarity(Float64Array.from(p, (v) => v[0]), Float64Array.from(p, (v) => v[1]), Float64Array.from(q, (v) => v[0]), Float64Array.from(q, (v) => v[1]), tol);
  if (!sim || sim.inliers < 3) return null;
  const [tx, ty] = applySim(sim.sim, 0, 0);
  const [ax, ay] = applySim(sim.sim, 1, 0);
  return back([ax - tx, -(ay - ty), tx, ay - ty, ax - tx, ty, 0, 0, 1]);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The clip                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

const aborted = () => Object.assign(new Error('Tracking was cancelled'), { name: 'AbortError' });
const breathe = () => new Promise<void>((ok) => setTimeout(ok, 0));

/** Why the surface cannot be tracked at all, or null. */
function refusal(quad: Pt[], tpl: Template | null): string | null {
  if (!isConvexQuad(quad)) return 'The corners are crossed or on a line: drag them apart';
  if (!tpl || !tpl.levels.length) return 'The quad shows too little of the picture: make it larger or move it inside';
  if (tpl.texture < 4) return 'The surface has no detail to hold on to: put the quad on something with texture, or on a frame where it shows';
  return null;
}

/**
 * Follows the surface inside `quad` of frame `ref` through `frames` (all one size). The promise only waits so that a cancel and the
 * progress can get through; it rejects with an AbortError when `signal` fires.
 */
export async function trackPlane(frames: readonly GreyLike[], ref: number, quad: readonly Pt[], opts: PlanarOptions = {}): Promise<PlanarResult> {
  const n = frames.length;
  const out: PlanarResult = { h: new Float32Array(n * 9), score: new Float32Array(n), state: new Uint8Array(n).fill(PLANE_LOST) };
  for (let i = 0; i < n; i++) out.h.set(ID, i * 9);
  if (opts.signal?.aborted) throw aborted();
  if (!n) return out;
  if (!Number.isInteger(ref) || ref < 0 || ref >= n) throw new Error('The reference frame is not part of the clip');
  const { w, h } = frames[ref];
  if (frames.some((f) => f.w !== w || f.h !== h || f.d.length < w * h)) throw new Error('The frames are not all the same size');
  const masks = opts.ignore;
  const maskOf = (i: number): GreyLike | null | undefined => (Array.isArray(masks) ? masks[i] : (masks as GreyLike | null | undefined));
  const load = (i: number): Frame => ({ pyr: planePyramid(frames[i]), ignored: ignoredOn(maskOf(i), w, h) });

  const q: Pt[] = quad.map((p) => [p[0] * w - 0.5, p[1] * h - 0.5]);
  const reference = load(ref);
  const tpl = q.length === 4 && q.every((p) => Number.isFinite(p[0] + p[1])) && isConvexQuad(q) ? makeTemplate(reference, q) : null;
  const why = refusal(q, tpl);
  if (why || !tpl) return { ...out, reason: why ?? undefined };

  // pixels <-> 0..1
  const P: M3 = [w, 0, -0.5, 0, h, -0.5, 0, 0, 1];
  const Pi: M3 = [1 / w, 0, 0.5 / w, 0, 1 / h, 0.5 / h, 0, 0, 1];
  const store = (i: number, c: Candidate, H: M3) => {
    out.h.set(norm3(mul3(Pi, mul3(H, P))) ?? ID, i * 9);
    out.score[i] = c.score;
    out.state[i] = c.state;
  };
  store(ref, { H: ID, score: 1, state: PLANE_GOOD }, ID);
  let done = 1;
  opts.onProgress?.(done / n);

  for (const dir of [1, -1]) {
    let prev = reference;
    let prevHash = hashGrey(prev.pyr[0]);
    let last: M3 = ID; // the last shape that was not lost
    let lost = false;
    let held: Candidate = { H: ID, score: 1, state: PLANE_GOOD };
    /** The last frame that matched very well: a second reference for when the first has changed too much. */
    let second: { frame: number; H: M3; tpl: Template | null } | null = null;
    for (let i = ref + dir; i >= 0 && i < n; i += dir) {
      await breathe();
      if (opts.signal?.aborted) throw aborted();
      const cur = load(i);
      const hash = hashGrey(cur.pyr[0]);
      // the same picture again (a held still): exactly the same answer, so nothing pinned to it can swim
      if (hash === prevHash && maskOf(i) === maskOf(i - dir)) {
        store(i, held, held.state === PLANE_LOST ? last : held.H);
        prev = cur;
        opts.onProgress?.(++done / n);
        continue;
      }
      const shift = regionShift(tpl, last, cur, lost ? 0.5 : 0.25);
      let best: Candidate | null = null;
      let predicted: M3 | null = null;
      const attempt = (c: Candidate) => {
        // a doubtful match must also be near where the surface was, and after it was lost only a sure one brings it back
        if (c.state === PLANE_UNCERTAIN && (lost || !near(last, c.H, tpl.quad, Math.max(w, h)))) c = { ...c, state: PLANE_LOST };
        if (better(c, best)) best = c;
      };
      const settled = () => (best as Candidate | null)?.state === PLANE_GOOD;
      if (!lost) {
        const step = motion(prev, cur, tpl.quad.map((p) => applyH(last, p)), shift);
        predicted = step ? norm3(mul3(step, last)) : null;
        if (predicted && plausible(predicted, tpl.quad)) attempt(refine(tpl, predicted, cur));
        else predicted = null;
      }
      if (!settled()) attempt(refine(tpl, last, cur));
      if (!settled() && shift.score > 0.3) attempt(refine(tpl, shifted(last, shift.dx, shift.dy), cur));
      if (!settled() && second) {
        second.tpl ??= makeTemplate(load(second.frame), tpl.quad.map((p) => applyH(second!.H, p)));
        const inv = invert3(second.H);
        const start = inv ? norm3(mul3(predicted ?? last, inv)) : null;
        if (start && second.tpl.levels.length && plausible(start, second.tpl.quad)) {
          const rel = refine(second.tpl, start, cur);
          const H = norm3(mul3(rel.H, second.H));
          if (rel.state !== PLANE_LOST && H && plausible(H, tpl.quad)) {
            attempt(refine(tpl, H, cur));
            // the first reference cannot vouch for it, the second can: kept, but never called good
            attempt({ H, score: rel.score * 0.9, state: PLANE_UNCERTAIN });
          }
        }
      }
      // weak: the followed corners alone may be nearer than what the refinement made of them
      if (predicted && !settled()) attempt(judge(tpl, predicted, cur));
      const c = best as Candidate | null;
      if (c && c.state !== PLANE_LOST) {
        last = c.H;
        lost = false;
        held = c;
        if (c.state === PLANE_GOOD && c.score > 0.9) second = { frame: i, H: c.H, tpl: null };
      } else {
        lost = true;
        held = { H: last, score: c?.score ?? 0, state: PLANE_LOST };
      }
      store(i, held, held.state === PLANE_LOST ? last : held.H);
      prev = cur;
      prevHash = hash;
      opts.onProgress?.(++done / n);
    }
  }
  return out;
}
