/**
 * Tear Apart: small shared pieces of the solvers: seeded noise, link colouring (so that links solved together never share a particle),
 * the held parts ("hands") and where they are taken, and the "Tear here" lookup.
 */
import type { TearMask, TearSettings, TearSheet } from './types';

/** A hash of two integers to 0..1. */
export function hash01(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth value noise in 2D (0..1). */
export function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number) => hash01(i * 7919 + j * 104729, seed);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Graph colouring of links: the returned number for each link is such that two links with the same number share no particle. The solver
 * visits the links colour by colour, so a batch can be solved in any order (or all at once on a graphics card) with the same result, and
 * each link sees what the batches before it did (Gauss-Seidel), which carries a pull across a sheet far better than solving all at once.
 * `a`, `b` are the link ends, `skip(l)` leaves a link out (colour 255).
 */
export function colourLinks(a: ArrayLike<number>, b: ArrayLike<number>, count: number, particles: number, skip?: (l: number) => boolean): Uint8Array {
  const out = new Uint8Array(count).fill(255);
  const used = new Uint32Array(particles * 2);
  for (let l = 0; l < count; l++) {
    if (skip && skip(l)) continue;
    const p = a[l], q = b[l];
    let c = 0;
    for (; c < 63; c++) {
      const w = c >> 5, bit = 1 << (c & 31);
      if (!(used[p * 2 + w] & bit) && !(used[q * 2 + w] & bit)) break;
    }
    out[l] = c;
    used[p * 2 + (c >> 5)] |= 1 << (c & 31);
    used[q * 2 + (c >> 5)] |= 1 << (c & 31);
  }
  return out;
}

/** The "Tear here" drawing at (u, v) in 0..1 across the sheet (v = 0 at the top), 0..1. */
export function sampleMask(m: TearMask, u: number, v: number): number {
  const x = Math.max(0, Math.min(m.width - 1, Math.floor(u * m.width)));
  const y = Math.max(0, Math.min(m.height - 1, Math.floor(v * m.height)));
  return m.data[y * m.width + x];
}

/** Paper, Ripped from the top: each hand grips a thumb-sized patch at the top, this far from the middle (a share of the width), and moves at this share of the pull, down and out of the page. */
const RIP_HAND_X = 0.4;
const RIP_HAND_W = 0.06;
const RIP_HAND_H = 0.06;
const RIP_SPEED = 0.85;
/** Stringy, Ripped: each hand holds the top part of the outer side edge of its half (this share of the height), so the soft halves stay flat and facing the camera instead of hanging from a thumb and folding up. */
const STRINGY_RIP_GRIP = 0.8;
const RIP_DOWN = 0.3;
const RIP_OUT = 0.3;
/** Stringy, Ripped: the hands' travel that goes into turning the halves down and out of the picture saturates at about this (like Paper's travel by 4 s). */
const RIP_TURN = 1.4;

/**
 * The tear line a sheet gets when no "Tear here" drawing is wired (Paper, Pulled apart and Ripped from the top): a line from the top
 * middle straight down (across the pull; for a sideways drawing axis, across it), wandering by seeded noise, as far as Raggedness says. It
 * is laid out in the sheet's own 2D frame and follows the middle of what is there (a picture with clear corners, a model), so it works for
 * any wired sheet. Returns how much of the line is at (x, y): 0..1, plus where its middle is.
 */
export interface TearLine {
  /** 0..1 at a point of the sheet. */
  at(x: number, y: number): number;
  /** The x of the middle of the line at height y (for the vertical line). */
  centre(y: number): number;
}

const LINE_BANDS = 48;

export function builtInTearLine(sh: TearSheet, s: TearSettings): TearLine {
  const [x0, y0, , x1, y1] = sh.box;
  const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
  const across = s.pullAxis === 1;
  // the middle of what is there, band by band along the line (empty bands take their neighbours), smoothed
  const a0 = across ? x0 : y0, aSpan = across ? W : H;
  const lo = new Float32Array(LINE_BANDS).fill(1e9), hi = new Float32Array(LINE_BANDS).fill(-1e9);
  for (let i = 0; i < sh.count; i++) {
    if (!sh.present[i]) continue;
    const u = across ? sh.P[i * 3] : sh.P[i * 3 + 1], w = across ? sh.P[i * 3 + 1] : sh.P[i * 3];
    const b = Math.max(0, Math.min(LINE_BANDS - 1, Math.floor(((u - a0) / aSpan) * LINE_BANDS)));
    if (w < lo[b]) lo[b] = w;
    if (w > hi[b]) hi[b] = w;
  }
  const mid = new Float32Array(LINE_BANDS);
  const fallback = across ? (y0 + y1) / 2 : (x0 + x1) / 2;
  for (let b = 0; b < LINE_BANDS; b++) mid[b] = hi[b] >= lo[b] ? (lo[b] + hi[b]) / 2 : NaN;
  for (let b = 0; b < LINE_BANDS; b++) if (Number.isNaN(mid[b])) {
    let k = 1;
    while (k < LINE_BANDS && Number.isNaN(mid[b - k] ?? NaN) && Number.isNaN(mid[b + k] ?? NaN)) k++;
    const v = mid[b - k], w = mid[b + k];
    mid[b] = Number.isNaN(v ?? NaN) ? (w ?? fallback) : Number.isNaN(w ?? NaN) ? v : (v + w) / 2;
  }
  for (let pass = 0; pass < 4; pass++) {
    const m = mid.slice();
    for (let b = 0; b < LINE_BANDS; b++) mid[b] = (m[Math.max(0, b - 1)] + 2 * m[b] + m[Math.min(LINE_BANDS - 1, b + 1)]) / 4;
  }
  const rag = Math.max(0, Math.min(1, s.raggedness));
  const amp = (0.03 + 0.1 * rag) * (across ? H : W);
  // two seeded waves of low frequency: the line wanders, but never turns back on itself
  const ph1 = hash01(s.seed, 101) * 6.2832, ph2 = hash01(s.seed, 202) * 6.2832;
  const wander = (u: number) => amp * (0.6 * Math.sin(ph1 + 2.6 * u * 3.1416) + 0.4 * Math.sin(ph2 + 5.9 * u * 3.1416));
  // and a jagged edge at the scale of the pieces, as much as Raggedness says
  const jagAmp = (0.2 + 1.6 * rag) * sh.spacing, jagFreq = 1 / (sh.spacing * 7);
  const jag = (u: number) => jagAmp * (noise2(u * jagFreq, 0.5, s.seed + 7) * 2 - 1);
  const centre = (u: number): number => {
    const f = Math.max(0, Math.min(1, (u - a0) / aSpan)) * LINE_BANDS - 0.5;
    const b = Math.max(0, Math.min(LINE_BANDS - 1, Math.floor(f))), c = Math.min(LINE_BANDS - 1, b + 1);
    const t = Math.max(0, Math.min(1, f - b));
    return mid[b] * (1 - t) + mid[c] * t + wander((u - a0) / aSpan) + jag(u);
  };
  const half = sh.spacing;
  return {
    centre,
    at(x, y) {
      const d = across ? (y - centre(x)) : (x - centre(y));
      const q = d / half;
      return expNeg(q * q);
    },
  };
}

/** What a held part does: 0 holds still, 1 = the left hand, 2 = the right hand, 4 = pulls down. */
export type HandKind = 0 | 1 | 2 | 4;

export interface Hands {
  idx: number[];
  kind: HandKind[];
}

/** How far the hands have moved at time t: still for `delay`, then an easy start into a steady pull. */
export function pullAmount(s: TearSettings, t: number): number {
  const u = t - s.delay;
  if (u <= 0) return 0;
  const ramp = 0.4;
  const d = u < ramp ? (u * u) / (2 * ramp) : u - ramp / 2;
  return s.pullSpeed * d;
}

/** Where a hand is, relative to where it started, after it has been moved `amt`. */
export function handOffset(kind: HandKind, s: TearSettings, amt: number, out: Float32Array): void {
  out[0] = out[1] = out[2] = 0;
  if (kind === 0 || amt <= 0) return;
  const goo = s.material === 'goo';
  const sgn = kind === 1 ? -1 : 1;
  if (s.how === 'rip') {
    const hs = goo ? 1.15 : RIP_SPEED;
    out[0] = sgn * amt * hs;
    // Stringy's hands travel far (its gap has to open a whole width), so the turn out of the picture is capped: the halves keep facing the camera
    const turn = s.material === 'stringy' ? RIP_TURN * (1 - expNeg(amt / RIP_TURN)) : amt;
    out[1] = -turn * (goo ? 0.4 : RIP_DOWN);
    out[2] = -turn * (goo ? 0.2 : RIP_OUT);
    return;
  }
  if (s.how === 'hang') {
    if (kind === 4) { out[1] = -amt * 1.3; return; }
    out[0] = sgn * amt * 0.95;
    out[1] = -amt * 0.45;
    return;
  }
  out[s.pullAxis ? 1 : 0] = sgn * amt * (goo ? 1.05 : 1);
}

/** Paper, Ripped from the top: how far from the middle (a share of the width) each hand grips, and the grip is a thumb-sized patch. */

/** Goo, Hanging: the grip is a rounded patch this wide (half width) and deep, as shares of the lump. */
const GOO_HANG_W = 0.22;
const GOO_HANG_H = 0.11;
/** ...centred this far below the top, so the top corners are free and the lump hangs from a rounded grip, not a flat block. */
const GOO_HANG_DROP = 0.05;

/** The held parts for a sheet and a way of tearing: the edges or corners that are pulled and the places that are only held. */
export function planHands(sh: TearSheet, s: TearSettings): Hands {
  const [x0, y0, , x1, y1] = sh.box;
  const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const goo = s.material === 'goo';
  const sp = sh.spacing;
  const idx: number[] = [], kind: HandKind[] = [];
  const add = (i: number, k: HandKind) => { idx.push(i); kind.push(k); };
  const edge = Math.max(sp * 1.6, 0.035 * W);
  for (let i = 0; i < sh.count; i++) {
    if (!sh.present[i]) continue;
    const px = sh.P[i * 3], py = sh.P[i * 3 + 1];
    const dx = px - cx, dy = py - cy;
    if (s.how === 'pulled' && s.pullAxis) {
      if (goo) { if (Math.abs(dy) >= 0.34 * H) add(i, dy < 0 ? 1 : 2); }
      else if (py <= y0 + edge) add(i, 1);
      else if (py >= y1 - edge) add(i, 2);
    } else if (s.how === 'pulled') {
      if (goo) { if (Math.abs(dx) >= 0.34 * W) add(i, dx < 0 ? 1 : 2); }
      else if (px <= x0 + edge) add(i, 1);
      else if (px >= x1 - edge) add(i, 2);
    } else if (s.how === 'rip') {
      if (goo) { if (Math.abs(dx) >= 0.36 * W && py > cy - 0.1 * H) add(i, dx < 0 ? 1 : 2); }
      else if (s.material === 'stringy') { if (Math.abs(dx) >= 0.5 * W - Math.max(sp * 3, 0.04 * W) && py >= y1 - STRINGY_RIP_GRIP * H) add(i, dx < 0 ? 1 : 2); }
      else if (py >= y1 - Math.max(sp * 3, RIP_HAND_H * H) && Math.abs(Math.abs(dx) - RIP_HAND_X * W) <= Math.max(sp * 3, RIP_HAND_W * W)) add(i, dx < 0 ? 1 : 2);
          } else if (s.how === 'hang') {
      if (goo) {
        // a rounded patch at the top middle (not a strip across the whole top), so the slime hangs from a grip instead of a clamp
        const qx = dx / Math.max(sp * 3, GOO_HANG_W * W), qy = (y1 - GOO_HANG_DROP * H - py) / Math.max(sp * 3, GOO_HANG_H * H);
        if (qx * qx + qy * qy <= 1) add(i, 0);
      } else if (py >= y1 - Math.max(edge * 1.5, 0.1 * H) && Math.abs(dx) <= 0.3 * W) add(i, 0);
      // only the right hand pulls (the left corner is held), so the sheet rips one way instead of splitting in a V
      else if (py <= y0 + Math.max(edge * 1.5, 0.12 * H) && Math.abs(dx) >= 0.34 * W) add(i, dx < 0 ? 0 : 2);
    }
  }
  return { idx, kind };
}

/** Which way to pull so a "Tear here" drawing is across the pull: 1 (up and down) when the drawing runs mostly sideways, else 0. */
export function pullAxisFor(m: TearMask): 0 | 1 {
  let sw = 0, sx = 0, sy = 0;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) { const w = m.data[y * m.width + x]; sw += w; sx += w * x; sy += w * y; }
  if (sw < 1e-6) return 0;
  const mx = sx / sw, my = sy / sw;
  let vx = 0, vy = 0;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) { const w = m.data[y * m.width + x]; vx += w * (x - mx) * (x - mx); vy += w * (y - my) * (y - my); }
  // in pixels, scaled to the sheet (the drawing covers the whole sheet, so a column is as wide as the sheet is wide / width)
  return vx > vy * 1.5 ? 1 : 0;
}

/** The common face of the two solvers. */
export interface TearSim {
  readonly sheet: TearSheet;
  readonly s: TearSettings;
  /** Particles now (Paper grows as tears split points in two). */
  n: number;
  step: number;
  x: Float32Array;
  /** Links that are broken now. */
  readonly brokenCount: number;
  reset(): void;
  advance(steps: number): void;
  snapshot(): unknown;
  restore(snap: unknown): void;
  /** Per particle: how torn (0..1) and how stretched (1 = not at all). */
  stats(): { torn: Float32Array; stretch: Float32Array };
}

/** x, y bounds of particles 0..n-1 (those with `present`, when given), leaving out the loosest `trim` share at each end: x0 y0 x1 y1. */
export function trimmedBox(x: ArrayLike<number>, n: number, present: ArrayLike<number> | null, trim: number): [number, number, number, number] {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < n; i++) if (!present || present[i]) { xs.push(x[i * 3]); ys.push(x[i * 3 + 1]); }
  if (!xs.length) return [0, 0, 0, 0];
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const lo = Math.floor(xs.length * trim), hi = xs.length - 1 - lo;
  return [xs[lo], ys[lo], xs[hi], ys[hi]];
}

/*
 * Exact-arithmetic helpers. Math.hypot, Math.pow, Math.exp and Math.cbrt may differ in the last bit between browsers and devices, and a
 * simulation that runs thousands of steps turns one bit into a different picture. These use only + - * / and Math.sqrt (which every
 * engine rounds the same way), so a frame is the same number everywhere.
 */

/** sqrt(x*x + y*y + z*z). */
export function len3(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/** e to the power -x for x >= 0, by squaring (1 - x/2^k + ...)^(2^k) of a short series; good to about 1e-7 for x up to 24, and 0 beyond (it is under 1e-10 there). */
export function expNeg(x: number): number {
  if (x <= 0) return 1;
  if (x >= 24) return 0;
  // e^-x = (e^-(x/32))^32; the inner one by a 6-term series
  const y = x * 0.03125;
  let t = 1 - y * (1 - (y / 2) * (1 - (y / 3) * (1 - (y / 4) * (1 - (y / 5) * (1 - y / 6)))));
  t *= t; t *= t; t *= t; t *= t; t *= t;
  return t;
}

/** The cube root of a positive number (Newton steps from a power-of-two guess). */
export function cbrtPos(x: number): number {
  if (!(x > 0)) return 0;
  let g = 1;
  let v = x;
  while (v > 8) { v *= 0.125; g *= 2; }
  while (v < 0.125) { v *= 8; g *= 0.5; }
  // g * cbrt(v), v in [1/8, 8]
  let r = 1;
  for (let i = 0; i < 8; i++) r = (2 * r + v / (r * r)) / 3;
  return g * r;
}

const frontSmooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A front that opens a tear line in a few seeded jerks (3 to 5): each a quick advance and a short pause; the last ends exactly at 1. */
export function planFront(seed: number): { t0: number; t1: number; p: number }[] {
  const J = 3 + Math.floor(hash01(seed, 501) * 3);
  const w: number[] = [];
  let sum = 0;
  for (let j = 0; j < J; j++) { const v = 0.6 + hash01(j, seed + 502); w.push(v); sum += v; }
  const raw: { t0: number; t1: number; p: number }[] = [];
  let acc = 0;
  for (let j = 0; j < J; j++) {
    acc += w[j] / sum;
    raw.push({ t0: j / J, t1: (j + 0.55 + 0.15 * hash01(j, seed + 503)) / J, p: acc });
  }
  const end = raw[J - 1].t1;
  return raw.map((r) => ({ t0: r.t0 / end, t1: r.t1 / end, p: r.p }));
}

/** How far down the line the front is at progress `q` (0..1) of its plan: -1 before it starts, 1.02 when it is done. */
export function frontShare(plan: { t0: number; t1: number; p: number }[], q: number): number {
  if (q <= 0) return -1;
  if (q >= 1) return 1.02;
  let before = 0;
  for (const j of plan) {
    if (q < j.t0) return before;
    const prevP = before;
    if (q < j.t1) return prevP + (j.p - prevP) * frontSmooth((q - j.t0) / (j.t1 - j.t0));
    before = j.p;
  }
  return before;
}
