/**
 * Rearrange Pixels, the maths (no GPU, no DOM): which pixel of picture A goes to which place of picture B, and where every pixel is
 * part-way through the move.
 *
 * Both pictures are boiled down to the same grid of cells (`cols` x `rows`). An assignment says which SOURCE cell fills each TARGET cell
 * (`assign[target] = source`, every source cell used exactly once). Putting source cell i at target cell j costs
 *   (1 - keepNear) * colourDistance(i, j) + keepNear * POS_WEIGHT * distance(home(i), home(j))
 * with colours in Oklab and homes in 0..1 of the picture. The solver starts from a cheap guess (split both sets in halves along the direction they vary
 * most, again and again, and pair the halves, or "everything stays home" when that is cheaper) and then improves it by swapping the sources of pairs of
 * target cells whenever that lowers the total cost. It works in slices (`step(ms)`) so a live page never freezes, and it is fully
 * deterministic (seeded), so the same two pictures and settings always give the same assignment.
 */
import { srgbToOklab } from './pixel-color';
import { crowdPosition, type CrowdTrajectory } from './rearrange-crowd';
import { evalCurve } from './util-curve';
import type { CurveValue } from '../types';

/** How much walking across the whole picture counts against colour. */
const POS_WEIGHT = 0.5;
/** Chroma counts a bit more than lightness in the colour distance (as in the pixel-art nodes). */
const CHROMA_WEIGHT = 1.6;

export interface CellGrid {
  cols: number;
  rows: number;
}

/** Cells (cols x rows) for about `detail` x `detail` cells in a frame of this shape. */
export function gridFor(detail: number, width: number, height: number): CellGrid {
  const d = Math.max(2, Math.round(detail));
  const aspect = Math.max(1e-3, width) / Math.max(1e-3, height);
  const cols = Math.max(2, Math.round(d * Math.sqrt(aspect)));
  const rows = Math.max(2, Math.round(d / Math.sqrt(aspect)));
  return { cols, rows };
}

/** Straight RGBA bytes (cols*rows*4, row 0 on top) to Oklab triples. Alpha is ignored: cells are already opaque. */
export function cellsToLab(rgba: ArrayLike<number>, n: number): Float32Array {
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = srgbToOklab([rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255]);
    lab[i * 3] = o[0];
    lab[i * 3 + 1] = o[1];
    lab[i * 3 + 2] = o[2];
  }
  return lab;
}

/** FNV-1a of some bytes: the identity of a set of cells for caches. */
export function hashBytes(data: ArrayLike<number>): string {
  let h = 2166136261;
  let g = 0x9e3779b1;
  for (let i = 0; i < data.length; i++) {
    h = Math.imul(h ^ data[i], 16777619);
    g = Math.imul(g + data[i] + i, 0x85ebca6b) ^ (g >>> 13);
  }
  return `${(h >>> 0).toString(36)}${(g >>> 0).toString(36)}`;
}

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

export interface SolveInput extends CellGrid {
  /** Oklab of the source cells and of the target cells (cols*rows*3 each). */
  from: Float32Array;
  into: Float32Array;
  /** 0..1: 0 = pixels go anywhere to match colour best, 1 = every pixel stays home. */
  keepNear: number;
}

/**
 * The assignment, built in slices. `assign[j]` = the source cell that ends up at target cell j. Read `assign` only when `done`
 * (before that it is a valid but unfinished arrangement: still a permutation).
 */
export class RearrangeSolver {
  readonly cols: number;
  readonly rows: number;
  readonly n: number;
  readonly assign: Int32Array;
  done = false;
  /** Rounds of swapping so far and the most it will do. */
  round = 0;
  readonly maxRounds: number;
  private readonly from: Float32Array;
  private readonly into: Float32Array;
  private readonly k: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly rand: () => number;
  private quiet = 0;

  constructor(input: SolveInput) {
    this.cols = input.cols;
    this.rows = input.rows;
    this.n = input.cols * input.rows;
    this.from = input.from;
    this.into = input.into;
    this.k = Math.min(1, Math.max(0, input.keepNear));
    this.px = new Float32Array(this.n);
    this.py = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.px[i] = ((i % this.cols) + 0.5) / this.cols;
      this.py[i] = (Math.floor(i / this.cols) + 0.5) / this.rows;
    }
    this.rand = mulberry32(12345 + this.n);
    this.maxRounds = 140;
    this.assign = this.startingGuess();
  }

  /** Cost of putting source cell `i` at target cell `j`. */
  cost(i: number, j: number): number {
    const f = this.from;
    const t = this.into;
    const dl = f[i * 3] - t[j * 3];
    const da = f[i * 3 + 1] - t[j * 3 + 1];
    const db = f[i * 3 + 2] - t[j * 3 + 2];
    const dx = this.px[i] - this.px[j];
    const dy = this.py[i] - this.py[j];
    return (1 - this.k) * (dl * dl + CHROMA_WEIGHT * (da * da + db * db)) + this.k * POS_WEIGHT * (dx * dx + dy * dy);
  }

  /** The total cost of the current arrangement. */
  total(): number {
    let s = 0;
    for (let j = 0; j < this.n; j++) s += this.cost(this.assign[j], j);
    return s;
  }

  /** Share of the work done, 0..1 (an estimate: it is done early when the swapping stops helping). */
  get progress(): number {
    return this.done ? 1 : Math.min(0.99, this.round / this.maxRounds);
  }

  /**
   * The cost is a squared distance between feature vectors (colour and home position, scaled by their weights), so the cheap guess is
   * a recursive median split: take the direction in which both sets vary most, cut both sets in half there, pair the lower halves with
   * each other and the upper halves with each other, and go on until single cells are paired. It is close to the best pairing already.
   */
  private startingGuess(): Int32Array {
    const n = this.n;
    const wc = 1 - this.k;
    const wp = this.k * POS_WEIGHT;
    const D = 5;
    const scale = [Math.sqrt(wc), Math.sqrt(wc * CHROMA_WEIGHT), Math.sqrt(wc * CHROMA_WEIGHT), Math.sqrt(wp), Math.sqrt(wp)];
    const feat = (lab: Float32Array) => {
      const f = new Float32Array(n * D);
      for (let i = 0; i < n; i++) {
        f[i * D] = lab[i * 3] * scale[0];
        f[i * D + 1] = lab[i * 3 + 1] * scale[1];
        f[i * D + 2] = lab[i * 3 + 2] * scale[2];
        f[i * D + 3] = this.px[i] * scale[3];
        f[i * D + 4] = this.py[i] * scale[4];
      }
      return f;
    };
    const fs = feat(this.from);
    const ft = feat(this.into);
    const src = new Uint32Array(n);
    const dst = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      src[i] = i;
      dst[i] = i;
    }
    const ranked = new Int32Array(n);
    const stack: [number, number][] = [[0, n]];
    while (stack.length) {
      const [lo, hi] = stack.pop()!;
      const m = hi - lo;
      if (m === 1) {
        ranked[dst[lo]] = src[lo];
        continue;
      }
      // the direction with the widest spread over both sets
      let axis = 0;
      let best = -1;
      for (let d = 0; d < D; d++) {
        let mean = 0;
        for (let q = lo; q < hi; q++) mean += fs[src[q] * D + d] + ft[dst[q] * D + d];
        mean /= 2 * m;
        let v = 0;
        for (let q = lo; q < hi; q++) v += (fs[src[q] * D + d] - mean) ** 2 + (ft[dst[q] * D + d] - mean) ** 2;
        if (v > best) {
          best = v;
          axis = d;
        }
      }
      src.subarray(lo, hi).sort((a, b) => fs[a * D + axis] - fs[b * D + axis] || a - b);
      dst.subarray(lo, hi).sort((a, b) => ft[a * D + axis] - ft[b * D + axis] || a - b);
      const mid = lo + (m >> 1);
      stack.push([lo, mid], [mid, hi]);
    }
    const home = new Int32Array(n);
    for (let j = 0; j < n; j++) home[j] = j;
    let costRanked = 0;
    let costHome = 0;
    for (let j = 0; j < n; j++) {
      costRanked += this.cost(ranked[j], j);
      costHome += this.cost(home[j], j);
    }
    return costHome <= costRanked ? home : ranked;
  }

  /** Swap for about `ms` milliseconds (at least one round). Returns true when finished. */
  step(ms: number): boolean {
    if (this.done) return true;
    const stop = performance.now() + Math.max(0, ms);
    do {
      this.oneRound();
    } while (!this.done && performance.now() < stop);
    return this.done;
  }

  private oneRound(): void {
    const n = this.n;
    const cols = this.cols;
    const rows = this.rows;
    const a = this.assign;
    const rand = this.rand;
    // the near swaps shrink from half the picture down to a few cells; a third of the tries reach across the whole picture
    const radius = Math.max(2, Math.round(Math.max(cols, rows) * 0.5 * Math.pow(0.88, this.round)));
    let accepted = 0;
    for (let t = 0; t < n; t++) {
      const j1 = (rand() * n) | 0;
      let j2: number;
      if (rand() < 0.33) j2 = (rand() * n) | 0;
      else {
        const cx = (j1 % cols) + Math.round((rand() * 2 - 1) * radius);
        const cy = Math.floor(j1 / cols) + Math.round((rand() * 2 - 1) * radius);
        if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
        j2 = cy * cols + cx;
      }
      if (j1 === j2) continue;
      const i1 = a[j1];
      const i2 = a[j2];
      if (this.cost(i2, j1) + this.cost(i1, j2) < this.cost(i1, j1) + this.cost(i2, j2) - 1e-9) {
        a[j1] = i2;
        a[j2] = i1;
        accepted++;
      }
    }
    this.round++;
    this.quiet = accepted < n * 0.002 ? this.quiet + 1 : 0;
    if (this.round >= this.maxRounds || (this.quiet >= 3 && radius <= 3)) this.done = true;
  }
}

/** Solve in one go (tests, exports). */
export function solveAssignment(input: SolveInput): Int32Array {
  const s = new RearrangeSolver(input);
  while (!s.step(1e9)) {
    /* step runs until done */
  }
  return s.assign;
}

/* ----------------------------------------------------------------------------------------------------------------------------- */
/* Motion                                                                                                                          */
/* ----------------------------------------------------------------------------------------------------------------------------- */

export type RearrangeEasing = 'smooth' | 'linear' | 'slow-start' | 'slow-end' | 'custom';
export type RearrangePath = 'crowd' | 'straight' | 'swirl' | 'arc';

export function ease(name: string, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (name === 'linear') return x;
  if (name === 'slow-start') return x * x * x;
  if (name === 'slow-end') return 1 - (1 - x) * (1 - x) * (1 - x);
  return x * x * (3 - 2 * x);
}

/**
 * How far along the move is (0..1) for a point of the project loop. Over the loop the move plays across the middle 70%, with a hold of
 * 15% at each end ('once'), or goes there and back ('pingpong'). 'slider' ignores the loop and uses `slider`.
 */
export function playProgress(play: string, phase: number, slider: number): number {
  if (play === 'slider') return Math.min(1, Math.max(0, slider));
  const p = ((phase % 1) + 1) % 1;
  const u = play === 'pingpong' ? (p < 0.5 ? p * 2 : (1 - p) * 2) : p;
  const HOLD = play === 'pingpong' ? 0.1 : 0.15;
  return Math.min(1, Math.max(0, (u - HOLD) / (1 - 2 * HOLD)));
}

export interface MotionOptions {
  /** 0..1 how far along. */
  t: number;
  path: RearrangePath;
  /** 0..1 how much of the move is spent waiting for the start (some pixels leave earlier). */
  stagger: number;
  staggerBy: 'distance' | 'random';
  easing: string;
  /** The drawn speed curve, used when `easing` is 'custom'. Its output is not clamped, so a curve that goes above 1 overshoots. */
  curve?: CurveValue;
  /** 0..1, crowd path only: 0 = pixels glide in without swinging past their spot, 1 = the original swinging crowd. Default 1. */
  bounce?: number;
  /** 0..1 tint toward the target picture's colours. */
  blend: number;
  /** The simulated crowd, used when `path` is 'crowd' (without it the pixels go in straight lines). */
  crowd?: CrowdTrajectory;
}

export interface Particles {
  /** Output-pixel centres of every particle (x, y interleaved), indexed by SOURCE cell. */
  pos: Float32Array;
  /** Straight rgba 0..1 per particle (4 floats). */
  col: Float32Array;
}

/** Inverse of an assignment: `dest[source] = target cell`. */
export function destinations(assign: Int32Array): Int32Array {
  const dest = new Int32Array(assign.length);
  for (let j = 0; j < assign.length; j++) dest[assign[j]] = j;
  return dest;
}

function hash01(i: number): number {
  let h = Math.imul(i + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Takes the swinging out of a crowd position `c` (cell units, in place). The move from the start `s` to the target `g` is split into
 * how far along the trip the pixel is and how far off to the side. With `bounce` 0 the along-trip part is just the speed curve value
 * `e` (so a pixel never passes its spot unless the drawn curve itself goes above 1), and the sideways jostle stays but fades to nothing
 * at both ends. With `bounce` 1 the crowd position is left exactly as simulated.
 */
function calmCrowd(c: number[], sx: number, sy: number, gx: number, gy: number, e: number, bounce: number): void {
  const tx = gx - sx;
  const ty = gy - sy;
  const len2 = tx * tx + ty * ty;
  const dx = c[0] - sx;
  const dy = c[1] - sy;
  const a = len2 > 1e-9 ? (dx * tx + dy * ty) / len2 : 0; // how far along the trip the crowd has taken it
  const px = dx - tx * a; // the sideways part
  const py = dy - ty * a;
  const along = e + (a - e) * bounce;
  const side = e > 0 && e < 1 ? bounce + (1 - bounce) * Math.min(1, 4 * e * (1 - e)) : 0;
  c[0] = sx + tx * along + px * side;
  c[1] = sy + ty * along + py * side;
}

/**
 * Where every pixel is, and what colour, at `opts.t`. Particle i is source cell i: it starts at its own cell in picture A and ends at
 * cell dest[i], the place it fills in picture B. `from` / `into` are straight rgba bytes of the cells (cols*rows*4).
 */
export function particlesAt(grid: CellGrid, dest: Int32Array, from: ArrayLike<number>, into: ArrayLike<number>, width: number, height: number, opts: MotionOptions): Particles {
  const { cols, rows } = grid;
  const n = cols * rows;
  const pos = new Float32Array(n * 2);
  const col = new Float32Array(n * 4);
  const cw = width / cols;
  const ch = height / rows;
  const stagger = Math.min(0.95, Math.max(0, opts.stagger));
  let maxDist = 1e-6;
  if (stagger > 0 && opts.staggerBy === 'distance') {
    for (let i = 0; i < n; i++) {
      const j = dest[i];
      maxDist = Math.max(maxDist, Math.hypot(((j % cols) - (i % cols)) * cw, (Math.floor(j / cols) - Math.floor(i / cols)) * ch));
    }
  }
  const cx = width / 2;
  const cy = height / 2;
  const blend = Math.min(1, Math.max(0, opts.blend));
  const xy = [0, 0];
  const bounce = Math.min(1, Math.max(0, opts.bounce ?? 1));
  for (let i = 0; i < n; i++) {
    const j = dest[i];
    const sx = ((i % cols) + 0.5) * cw;
    const sy = (Math.floor(i / cols) + 0.5) * ch;
    const tx = ((j % cols) + 0.5) * cw;
    const ty = (Math.floor(j / cols) + 0.5) * ch;
    let local = opts.t;
    if (stagger > 0) {
      const d = opts.staggerBy === 'random' ? hash01(i) : 1 - Math.hypot(tx - sx, ty - sy) / maxDist; // the longest trips leave first
      local = (opts.t - d * stagger) / (1 - stagger);
    }
    const e = opts.easing === 'custom' && opts.curve ? evalCurve(opts.curve, Math.min(1, Math.max(0, local)), { loop: false }) : ease(opts.easing, local);
    let x = sx + (tx - sx) * e;
    let y = sy + (ty - sy) * e;
    if (opts.path === 'crowd' && opts.crowd) {
      const gx = tx / cw;
      const gy = ty / ch;
      crowdPosition(opts.crowd, i, e, gx, gy, xy);
      if (bounce < 1) calmCrowd(xy, sx / cw, sy / ch, gx, gy, e, bounce);
      x = xy[0] * cw;
      y = xy[1] * ch;
    } else if (opts.path !== 'straight' && opts.path !== 'crowd' && e > 0 && e < 1) {
      const bump = Math.sin(Math.PI * e);
      if (opts.path === 'arc') {
        // bow the path sideways by a fifth of the trip
        const dx = tx - sx;
        const dy = ty - sy;
        x += -dy * 0.2 * bump;
        y += dx * 0.2 * bump;
      } else {
        // swirl about the middle of the picture, most in the middle of the trip
        const ang = bump * 1.4;
        const rx = x - cx;
        const ry = y - cy;
        x = cx + rx * Math.cos(ang) - ry * Math.sin(ang);
        y = cy + rx * Math.sin(ang) + ry * Math.cos(ang);
      }
    }
    pos[i * 2] = x;
    pos[i * 2 + 1] = y;
    const m = blend * e;
    for (let c = 0; c < 4; c++) {
      const a = from[i * 4 + c] / 255;
      const b = into[j * 4 + c] / 255;
      col[i * 4 + c] = a + (b - a) * m;
    }
  }
  return { pos, col };
}

/**
 * Two built-in pictures as cells, for a node with nothing wired: a rainbow that fades to dark at the bottom, and a heart of the same
 * colours (bright inside, dark outside). Returned as straight rgba bytes (cols*rows*4, row 0 on top).
 */
export function builtinCells(which: 'from' | 'into', grid: CellGrid): Uint8ClampedArray {
  const { cols, rows } = grid;
  const out = new Uint8ClampedArray(cols * rows * 4);
  const hsv = (h: number, s: number, v: number): [number, number, number] => {
    const f = (n: number) => {
      const k = (n + h * 6) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return [f(5), f(3), f(1)];
  };
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const u = (x + 0.5) / cols;
      const v = (y + 0.5) / rows;
      let c: number[];
      if (which === 'from') {
        c = hsv(u * 0.85, 0.85, 1 - 0.8 * v);
      } else {
        // heart: (x² + y² − 1)³ − x²y³ < 0, with the picture's short side as the scale
        const aspect = cols / rows;
        const hx = ((u - 0.5) * 2 * aspect) / 0.75;
        const hy = (0.45 - v) * 2 / 0.75;
        const f = Math.pow(hx * hx + hy * hy - 1, 3) - hx * hx * hy * hy * hy;
        if (f < 0) {
          // inside the heart: the bright colours, the hue running round the middle of the heart
          const turn = (Math.atan2(hy - 0.1, hx) / (2 * Math.PI) + 1) % 1;
          c = hsv(turn * 0.85, 0.85, 0.62 + 0.38 * Math.max(0, 1 - Math.hypot(hx, hy - 0.1)));
        } else {
          // outside: the dark colours, laid out like the rainbow
          c = hsv(u * 0.85, 0.85, 0.2 + 0.4 * (1 - v));
        }
      }
      const o = (y * cols + x) * 4;
      out[o] = c[0] * 255;
      out[o + 1] = c[1] * 255;
      out[o + 2] = c[2] * 255;
      out[o + 3] = 255;
    }
  }
  return out;
}
