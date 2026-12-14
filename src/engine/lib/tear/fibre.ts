/**
 * Tear Apart, Stringy: a tough, fibrous sheet (think of a piece of meat) that opens slowly. It is Paper's sheet (see paper.ts), made soft
 * and given a tear line with a grain, plus a bundle of strands across the line that hold the halves together.
 *  - Body: the sheet stretches about a tenth before the tear line opens (so it stores spring), the line is cut by construction (a
 *    wandering line, shifted band by band into interlocking tongues), links along the pull are twice as strong as across it. The line
 *    opens as a front that moves down it with the hands' travel, in a few jerks with short pauses; the hands wait for it (the sheet
 *    never stretches far past its limit), so the opening takes the time it takes.
 *  - Strands: each is a chain of little particles whose two ends are tied to sheet points on opposite sides of the line. They sit in clumps
 *    with empty stretches between, lean up to 20 degrees off the pull, a fifth of them fork. A strand is slack until the line opens next
 *    to it and the halves have moved apart by its slack; then it pulls its roots into a little peak. A strand that is pulled draws out
 *    (its rest length follows its length at a limited rate), so it stays long and thin. It snaps at a seeded stretch ratio: ~30% are
 *    brittle, ~55% middling, ~15% tough. The strands that are left carry more (the closer the strand, the more), so snapping speeds up by
 *    itself and the last ones go together. Past a set travel of the hands (a share of the sheet's width) nothing holds.
 *  - A snapped strand breaks at a seeded point; both stubs pull back to about 0.4 of their length in 0.2 s, whip, and dangle under Sag.
 * Every threshold is a share of the sheet's width or of the hands' travel, so Pull speed scales every time alike. Only + - * / and sqrt
 * in the per-step maths (see common.ts), so the same input gives the same numbers on every device.
 */
import { builtInTearLine, expNeg, frontShare, hash01, len3, planFront, pullAmount, type TearLine } from './common';
import { PaperSolver, type PaperSnapshot } from './paper';
import type { TearMask, TearSettings, TearSheet } from './types';

/** Gravity on a strand at Sag = 1 (scene units per second squared). */
const STRAND_GRAVITY = 1.2;
const STRAND_AIR = 3;
/** Strands per unit of tear line at Strands = 0.5 (it is 3 times fewer at 0 and 3 times more at 1). */
const DENSITY = 30;
/** How far the roots are from the line, as shares of the sheet's width. */
const ROOT_MIN = 0.012;
const ROOT_MAX = 0.05;
/** The grain: the line is shifted by up to this share of the width, in bands this many rows tall. */
const GRAIN = 0.06;
const GRAIN_ROWS_MIN = 2;
const GRAIN_ROWS_MAX = 5;
/** The front of the opening line moves from this travel of the hands to this one (shares of the width). */
const FRONT_START = 0.07;
const FRONT_END = 0.19;
/** Nothing holds past this travel of the hands (a share of the width): the gap is twice that, one sheet width. */
const CAP_TRAVEL = 0.5;
/** A strand's rest length follows its length at this share of the way (limited, so it stays long and thin). */
const DRAW = 0.2;
/** How hard the strands that are left are loaded for every snapped strand: stretch x (1 + SHARE x share^3). */
const SHARE = 4;
/** How much of a strand's pull the sheet's own point gives way to (the strand's chain gives way fully), and how stiff the chain is. */
const ROOT_WEIGHT = 0.3;
const STIFF = 0.5;
/** A snapped stub pulls back to this share of its length. */
const STUB = 0.4;
const LOAD_FROM = 0.78;
const LOAD_W = 0.08;
const ENV_W = 0.3;
const TAU_SPAN = 0.6;
const LOAD_FLOOR = 0.45;
const LOAD_RAMP = 0.04;
/** A strand's lean off the pull is made by tying its far end this far along the line (a share of the width) per unit of lean. */
const LEAN_REACH = 0.3;
/** How far a strand is drawn out (a share of... scene units) before it gives half as easily. */
const DRAW_FADE = 1;
/** How much of the load a strand feels comes from its near neighbours (the rest from the whole line). */
const LOCAL = 0.5;
const SHARE_BINS = 16;
const CRACK_BINS = 128;

export interface FibreSnapshot extends PaperSnapshot {
  fib?: {
    cx: Float32Array;
    cv: Float32Array;
    rest: Float32Array;
    lmax: Float32Array;
    drawn: Float32Array;
    state: Uint8Array;
    cut: Uint8Array;
    shrink: Float32Array;
    stubA: Float32Array;
    stubB: Float32Array;
    snapStep: Int32Array;
    stubLen: Float32Array;
    rootA: Int32Array;
    rootB: Int32Array;
    g0: Float32Array;
    r0: Float32Array;
    crackLo: Float32Array;
    crackHi: Float32Array;
    binSnapped: Int32Array;
    snapped: number;
    letGo: number;
  };
}

/** The tear line in the sheet's own frame: where it is at a position u along it (0..1), and where along it a point is. */
interface Course {
  /** Total length, scene units. */
  length: number;
  /** The point at u (a line's middle). NaN x for a place where there is no line (a drawn line with a gap). */
  at(u: number): [number, number];
  uOf(x: number, y: number): number;
  /** Unit direction of the pull across the line. */
  pull: [number, number];
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The built-in line with a grain: shifted by a seeded amount band by band (2 to 5 rows tall), so the two edges are interlocking tongues. */
function grainLine(base: TearLine, sh: TearSheet, s: TearSettings): TearLine {
  const [x0, y0, , x1, y1] = sh.box;
  const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
  const across = s.pullAxis === 1;
  const a0 = across ? x0 : y0, span = across ? W : H;
  const sp = sh.spacing;
  const edges: number[] = [0], offs: number[] = [];
  let k = 0;
  while (edges[edges.length - 1] < span && k < 4000) {
    const rows = GRAIN_ROWS_MIN + Math.floor(hash01(k, s.seed + 31) * (GRAIN_ROWS_MAX - GRAIN_ROWS_MIN + 1));
    edges.push(edges[edges.length - 1] + rows * sp);
    offs.push((hash01(k, s.seed + 32) * 2 - 1) * GRAIN * W);
    k++;
  }
  const tw = 2 * sp;
  const shift = (a: number): number => {
    // a is the position along the line from the top (or the left)
    const p = Math.max(0, Math.min(span, across ? a - a0 : y1 - a));
    let lo = 0, hi = offs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (edges[mid] <= p) lo = mid; else hi = mid - 1; }
    const prev = p - edges[lo], next = edges[lo + 1] - p;
    if (lo > 0 && prev < tw / 2) return offs[lo - 1] + (offs[lo] - offs[lo - 1]) * smooth(0.5 + prev / tw);
    if (lo < offs.length - 1 && next < tw / 2) return offs[lo] + (offs[lo + 1] - offs[lo]) * smooth(0.5 - next / tw);
    return offs[lo];
  };
  const centre = (a: number) => base.centre(a) + shift(a);
  const half = sp;
  return {
    centre,
    at(x, y) {
      const a = across ? x : y, w = across ? y : x;
      // across the line, as a perpendicular distance (a steep step of the grain is still a line)
      const c0 = centre(a - 0.5 * sp), c1 = centre(a + 0.5 * sp);
      const slope = (c1 - c0) / sp;
      const q = (w - centre(a)) / (half * Math.sqrt(1 + slope * slope));
      return expNeg(q * q);
    },
  };
}

/** Hanging: a line across the corner that the right hand pulls off, from the right edge to the bottom, wandering a little. */
function hangGeometry(sh: TearSheet, s: TearSettings): { ax: number; ay: number; bx: number; by: number; wander: (u: number) => number } {
  const [x0, y0, , x1, y1] = sh.box;
  const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
  const rag = Math.max(0, Math.min(1, s.raggedness));
  const ph1 = hash01(s.seed, 303) * 6.2832, ph2 = hash01(s.seed, 404) * 6.2832;
  // u = 0 at the right edge
  const amp = (0.02 + 0.06 * rag) * W;
  const wander = (u: number) => amp * (0.6 * Math.sin(ph1 + 2.3 * u * 3.1416) + 0.4 * Math.sin(ph2 + 5.1 * u * 3.1416)) * (u * (1 - u) * 4);
  return { ax: x1, ay: y0 + 0.55 * H, bx: x0 + 0.5 * W, by: y0, wander };
}

function hangLine(sh: TearSheet, s: TearSettings): TearLine {
  const g = hangGeometry(sh, s);
  const dx = g.bx - g.ax, dy = g.by - g.ay, L = len3(dx, dy, 0) || 1e-9;
  const tx = dx / L, ty = dy / L, nx = -ty, ny = tx;
  const sp = sh.spacing;
  return {
    centre: () => 0,
    at(x, y) {
      let u = ((x - g.ax) * tx + (y - g.ay) * ty) / L;
      const d = (x - g.ax) * nx + (y - g.ay) * ny - g.wander(Math.max(0, Math.min(1, u)));
      // past the ends the line fades out
      const over = u < 0 ? -u * L : u > 1 ? (u - 1) * L : 0;
      u = Math.sqrt(d * d + over * over);
      const q = u / sp;
      return expNeg(q * q);
    },
  };
}

interface Strand {
  /** Where along the line (0..1). */
  u: number;
  /** How far its roots are from the crack (scene units), a lean off the pull (a tangent), and for a fork how far along the line its second end is. */
  aOff: number;
  bOff: number;
  lean: number;
  lat: number;
  m: number;
  th: number;
  /** Stretch ratio at which it snaps. */
  ratio: number;
  /** How slack: its length is this many times the distance of its roots. */
  tau: number;
  /** The share of the cap that this one holds for (a little spread, so the last ones do not go on one step). */
  cap: number;
  cutAt: number;
}

export class FibreSolver extends PaperSolver {
  /** The line's course (for placing strands and the opening front). */
  private course!: Course;
  private ready = false;
  private grid = new Map<number, number[]>();
  private cell = 1;
  private rootA!: Int32Array;
  private rootB!: Int32Array;
  private g0!: Float32Array;
  private r0!: Float32Array;
  private crackLo!: Float32Array;
  private crackHi!: Float32Array;
  private maskRef: TearMask | null = null;
  private comp!: Int32Array;
  private strands: Strand[] = [];
  private S = 0;
  private C = 0;
  private cOff!: Int32Array;
  private cx!: Float32Array;
  private cv!: Float32Array;
  private cxp!: Float32Array;
  private sRest!: Float32Array;
  private lmax!: Float32Array;
  /** How far each strand has been drawn out (its rest length is its first length plus this). */
  private drawn!: Float32Array;
  /** 0 = in the sheet (the line is not open next to it), 1 = holding, 2 = snapped. */
  private state!: Uint8Array;
  private cut!: Uint8Array;
  private shrink!: Float32Array;
  private stubA!: Float32Array;
  private stubB!: Float32Array;
  /** Each stub's length when it snapped. */
  private stubLen!: Float32Array;
  private snapStep!: Int32Array;
  private binSnapped!: Int32Array;
  private binCount!: Int32Array;
  private snapped = 0;
  /** Step of the last strand's snap, -1 while some are left. */
  private letGo = -1;
  private linkU!: Float32Array;
  private frontNow = 0;
  private frontPlan!: { t0: number; t1: number; p: number }[];
  private capNow = 0;
  private gapNow = 0;
  private airS = 0;
  private thMed = 1;

  constructor(sheet: TearSheet, s: TearSettings, mask: TearMask | null = null) {
    super(sheet, s, mask);
    this.maskRef = mask;
    this.course = this.makeCourse(mask);
    this.linkU = new Float32Array(this.Lcap);
    this.fillLinkU();
    this.frontPlan = planFront(this.s.seed);
    this.crackLo = new Float32Array(CRACK_BINS).fill(Infinity);
    this.crackHi = new Float32Array(CRACK_BINS).fill(-Infinity);
    this.cell = Math.max(1e-6, this.sheet.spacing * 2);
    this.binSnapped = new Int32Array(SHARE_BINS);
    this.binCount = new Int32Array(SHARE_BINS);
    this.airS = expNeg(STRAND_AIR * this.dt);
    this.gate = (l) => this.linkU[l] <= this.frontNow;
    this.placeStrands();
    this.ready = true;
    this.base = this.snapshot();
  }

  /* ------------------------------ the sheet (what differs from Paper) ------------------------------ */

  protected makeLine(mask: TearMask | null): TearLine | null {
    if (mask) return null;
    if (this.s.how === 'hang') return hangLine(this.sheet, this.s);
    return grainLine(builtInTearLine(this.sheet, this.s), this.sheet, this.s);
  }

  /** Links along the pull are twice as strong as across it. */
  protected linkFactor(_l: number, a: number, b: number): number {
    const P = this.sheet.P;
    const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1];
    const len = len3(dx, dy, 0) || 1e-9;
    const [px, py] = this.pullDir();
    const c = (dx * px + dy * py) / len;
    return 1 + c * c;
  }

  private pullDir(): [number, number] {
    if (this.s.how === 'hang') return [0.9, -0.43];
    return this.s.pullAxis === 1 ? [0, 1] : [1, 0];
  }

  /**
   * How fast the two edges of the tear move apart per unit of the hands' travel, for each way of tearing (both hands pulled: 2; ripped: the
   * hands go 0.85 of the way out; hanging: one corner moves, 1.05 of the way). The hands' travel is scaled so the gap opens at the same
   * pace whichever way it is torn, and so the pacing (a share of the width) is the same.
   */
  private gapSpeed(): number {
    return this.s.how === 'hang' ? 1.05 : this.s.how === 'rip' ? 1.1 : 2;
  }

  /** The hands wait for the opening like Paper's, and go faster for the ways whose edges part more slowly. */
  protected slowdown(): number {
    return super.slowdown() * (2 / this.gapSpeed());
  }

  protected tearLink(l: number): void {
    // where the crack is, row by row, in coordinates along the pull (before the points are split, so the ends are the sheet's own)
    const P = this.sheet.P;
    const a = this.origOf[this.la[l]], b = this.origOf[this.lb[l]];
    const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
    super.tearLink(l);
    const l2 = this.L - 1;
    this.linkU[l2] = this.linkU[l];
    if (!this.ready) return;
    const [px, py] = this.course.pull;
    const pc = mx * px + my * py;
    const k = Math.max(0, Math.min(CRACK_BINS - 1, Math.floor(this.linkU[l] * CRACK_BINS)));
    if (pc < this.crackLo[k]) this.crackLo[k] = pc;
    if (pc > this.crackHi[k]) this.crackHi[k] = pc;
  }

  /* ------------------------------ the course of the line and the front ------------------------------ */

  private makeCourse(mask: TearMask | null): Course {
    const sh = this.sheet, s = this.s;
    const [x0, y0, , x1, y1] = sh.box;
    const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
    const pull = this.pullDir();
    if (s.how === 'hang') {
      const g = hangGeometry(sh, s);
      const dx = g.bx - g.ax, dy = g.by - g.ay, L = len3(dx, dy, 0) || 1e-9;
      const tx = dx / L, ty = dy / L;
      return {
        length: L, pull,
        at: (u) => [g.ax + dx * u - ty * g.wander(u), g.ay + dy * u + tx * g.wander(u)],
        uOf: (x, y) => Math.max(0, Math.min(1, ((x - g.ax) * tx + (y - g.ay) * ty) / L)),
      };
    }
    const across = s.pullAxis === 1;
    const line = this.line;
    // where the line is, along it: the built-in one, or the middle of what is drawn
    let centre: (a: number) => number;
    let has: (u: number) => boolean = () => true;
    let lengthShare = 1;
    if (line) centre = line.centre;
    else {
      const bands = 48;
      const mid = new Float32Array(bands).fill(NaN);
      if (mask) {
        const sum = new Float32Array(bands), pos = new Float32Array(bands);
        for (let i = 0; i < sh.count; i++) {
          if (!sh.present[i]) continue;
          const px = sh.P[i * 3], py = sh.P[i * 3 + 1];
          const m = mask.data[Math.max(0, Math.min(mask.height - 1, Math.floor(((y1 - py) / H) * mask.height))) * mask.width + Math.max(0, Math.min(mask.width - 1, Math.floor(((px - x0) / W) * mask.width)))];
          if (m < 0.3) continue;
          const b = Math.max(0, Math.min(bands - 1, Math.floor((across ? (px - x0) / W : (y1 - py) / H) * bands)));
          sum[b] += m; pos[b] += m * (across ? py : px);
        }
        let n = 0;
        for (let b = 0; b < bands; b++) if (sum[b] > 0.5) { mid[b] = pos[b] / sum[b]; n++; }
        lengthShare = n / bands;
      }
      const fb = across ? (y0 + y1) / 2 : (x0 + x1) / 2;
      centre = (a: number) => {
        const f = Math.max(0, Math.min(1, across ? (a - x0) / W : (y1 - a) / H)) * bands - 0.5;
        const b = Math.max(0, Math.min(bands - 1, Math.round(f)));
        return Number.isNaN(mid[b]) ? fb : mid[b];
      };
      has = (u) => !Number.isNaN(mid[Math.max(0, Math.min(bands - 1, Math.floor(u * bands)))]);
    }
    const along = across ? W : H;
    return {
      length: along * lengthShare, pull,
      at: (u) => {
        if (!has(u)) return [NaN, NaN];
        return across ? [x0 + u * W, centre(x0 + u * W)] : [centre(y1 - u * H), y1 - u * H];
      },
      uOf: (x, y) => Math.max(0, Math.min(1, across ? (x - x0) / W : (y1 - y) / H)),
    };
  }

  private fillLinkU(): void {
    const P = this.sheet.P;
    for (let l = 0; l < this.L; l++) {
      const a = this.la[l], b = this.lb[l];
      this.linkU[l] = this.course.uOf((P[a * 3] + P[b * 3]) / 2, (P[a * 3 + 1] + P[b * 3 + 1]) / 2);
    }
  }

  /** How far down the line the opening has got when the hands have (nominally) travelled `travel` units: 0..1.02. */
  private frontAt(travel: number): number {
    const W = Math.max(1e-6, this.sheet.box[3] - this.sheet.box[0]);
    return frontShare(this.frontPlan, (travel / W - FRONT_START) / (FRONT_END - FRONT_START));
  }

  protected beforeSolve(): void {
    const t = this.step * this.dt;
    const nominal = pullAmount(this.s, t);
    this.frontNow = this.frontAt(nominal);
    const W = Math.max(1e-6, this.sheet.box[3] - this.sheet.box[0]);
    // a tougher sheet holds a little longer (the hard cap comes later), a weaker one lets go sooner
    this.capNow = nominal / W / (0.85 + 0.15 * Math.min(2, Math.max(0.5, this.s.toughness)));
    this.gapNow = (this.pulled * this.gapSpeed()) / W;
    this.predict();
  }

  /* ------------------------------ strands ------------------------------ */

  /** Where the crack is at a sheet point's own place along the line: the span (in coordinates along the pull) the torn seams of its row and the rows next to it cover; null when no seam is torn there yet. */
  private crackAt(u: number): [number, number] | null {
    const b = Math.max(0, Math.min(CRACK_BINS - 1, Math.floor(u * CRACK_BINS)));
    let lo = Infinity, hi = -Infinity;
    for (let k = Math.max(0, b - 1); k <= Math.min(CRACK_BINS - 1, b + 1); k++) {
      if (this.crackLo[k] < lo) lo = this.crackLo[k];
      if (this.crackHi[k] > hi) hi = this.crackHi[k];
    }
    return lo <= hi ? [lo, hi] : null;
  }

  /** How weak the sheet is at a point (the line or the drawing), 0..1. */
  private weakAt(x: number, y: number): number {
    if (this.line) return this.line.at(x, y);
    const m = this.maskRef;
    if (!m) return 0;
    const [x0, , , x1, y1] = this.sheet.box;
    const y0 = this.sheet.box[1];
    return m.data[Math.max(0, Math.min(m.height - 1, Math.floor(((y1 - y) / Math.max(1e-6, y1 - y0)) * m.height))) * m.width + Math.max(0, Math.min(m.width - 1, Math.floor(((x - x0) / Math.max(1e-6, x1 - x0)) * m.width)))];
  }

  /**
   * Where the crack can be, near position u of the line: the span along the pull (as coordinates along it) that the weak line covers in the
   * rows around it (the grain shifts the line from row to row, and a step is a diagonal), plus half a gap each side. A strand's roots lie
   * clear of this span, so they are on opposite sides of the crack however it runs inside it.
   */
  private envelope(u: number): [number, number] {
    const sp = this.sheet.spacing, [px, py] = this.course.pull;
    const du = (0.8 * sp) / Math.max(1e-6, this.course.length);
    let lo = Infinity, hi = -Infinity;
    for (let k = -2; k <= 2; k++) {
      const [qx, qy] = this.course.at(Math.max(0, Math.min(1, u + k * du)));
      if (Number.isNaN(qx)) continue;
      for (let s = -1.6; s <= 1.6; s += 0.25) {
        // along the pull, from the nominal line point, up to 1.6 W/ 10 away
        const d = s * 0.5 * (this.sheet.box[3] - this.sheet.box[0]) * 0.25;
        if (this.weakAt(qx + px * d, qy + py * d) > ENV_W) {
          const pc = (qx + px * d) * px + (qy + py * d) * py;
          if (pc < lo) lo = pc;
          if (pc > hi) hi = pc;
        }
      }
    }
    if (lo > hi) { const [qx, qy] = this.course.at(u); lo = hi = qx * px + qy * py; }
    return [lo - 0.5 * sp, hi + 0.5 * sp];
  }

  /**
   * Which side of the line each sheet point is on, by how far along the pull it is from the line at its own place: 0 before it, 1 after it,
   * and -1 for the points right on it (within a gap and a half), which a strand is never tied to. Returns the two side numbers, or null
   * when the line has nothing on one side.
   */
  private sides(): [number, number] | null {
    const n = this.n0, P = this.sheet.P;
    const [px, py] = this.course.pull;
    const margin = 1.6 * this.sheet.spacing;
    this.comp = new Int32Array(n).fill(-1);
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      if (!this.sheet.present[i]) continue;
      const [lx, ly] = this.course.at(this.course.uOf(P[i * 3], P[i * 3 + 1]));
      if (Number.isNaN(lx)) continue;
      const d = (P[i * 3] - lx) * px + (P[i * 3 + 1] - ly) * py;
      if (d < -margin) { this.comp[i] = 0; a++; } else if (d > margin) { this.comp[i] = 1; b++; }
    }
    return a && b ? [0, 1] : null;
  }

  /** The nearest sheet point (that can move) to the target on the given side of the line, or -1. */
  private rootNear(tx: number, ty: number, want: number): number {
    const P = this.sheet.P, cell = this.cell;
    const cx = Math.floor(tx / cell), cy = Math.floor(ty / cell);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 6 && best < 0; r++) {
      for (let j = cy - r; j <= cy + r; j++) for (let i = cx - r; i <= cx + r; i++) {
        const list = this.grid.get(i * 100003 + j);
        if (!list) continue;
        for (const p of list) {
          if (this.invMass[p] === 0 || this.comp[p] !== want) continue;
          const d = (P[p * 3] - tx) ** 2 + (P[p * 3 + 1] - ty) ** 2;
          if (d >= bd) continue;
          bd = d; best = p;
        }
      }
    }
    return best;
  }

  /** Tie strand i's two ends to the sheet clear of the crack's span, on either side; false when there is no place. */
  private tie(q: Strand, sides: [number, number]): { ra: number; rb: number; g0: number } | null {
    const [px, py] = this.course.pull;
    const [qx, qy] = this.course.at(q.u);
    if (Number.isNaN(qx)) return null;
    const [lo, hi] = this.envelope(q.u);
    const pcq = qx * px + qy * py;
    const nx = -py, ny = px;
    // the strand's direction: the pull, leaned a little
    const dx = px + nx * q.lean, dy = py + ny * q.lean;
    const dl = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / dl, uy = dy / dl;
    const ra = this.rootNear(qx + px * (lo - pcq) - ux * q.aOff, qy + py * (lo - pcq) - uy * q.aOff, sides[0]);
    // the lean is carried by where the far root is along the line, so the strand keeps its angle as the halves part
    const lat = q.lat + q.lean * LEAN_REACH * (this.sheet.box[3] - this.sheet.box[0]);
    const rb = this.rootNear(qx + px * (hi - pcq) + ux * q.bOff + nx * lat, qy + py * (hi - pcq) + uy * q.bOff + ny * lat, sides[1]);
    if (ra < 0 || rb < 0 || ra === rb) return null;
    const P = this.sheet.P;
    return { ra, rb, g0: len3(P[ra * 3] - P[rb * 3], P[ra * 3 + 1] - P[rb * 3 + 1], P[ra * 3 + 2] - P[rb * 3 + 2]) };
  }

  private placeStrands(): void {
    const { sheet: sh, s } = this;
    const [x0, , , x1] = sh.box;
    const W = Math.max(1e-6, x1 - x0);
    const sd = s.seed;
    const cell = this.cell;
    const grid = this.grid;
    for (let i = 0; i < this.n0; i++) {
      if (!sh.present[i]) continue;
      const key = Math.floor(sh.P[i * 3] / cell) * 100003 + Math.floor(sh.P[i * 3 + 1] / cell);
      const l = grid.get(key);
      if (l) l.push(i); else grid.set(key, [i]);
    }
    const knob = Math.max(0, Math.min(1, s.strands ?? 0.5));
    // 3 ^ (2 knob - 1) from only * and expNeg: 3^x = 1 / e^(-x ln 3)
    const dens = DENSITY / expNeg(((knob - 0.5) * 2) * 1.0986);
    const want = Math.max(12, Math.round(dens * this.course.length));
    // clumps: seeded centres along the line in slots, some slots empty, so the strands bunch with real gaps between
    const slots = Math.max(6, Math.ceil(want / 3.2 / 0.6));
    const out: Strand[] = [];
    const thMedian = 0.045 * Math.sqrt(90 / want);
    this.thMed = thMedian;
    const stretchy = Math.max(1.5, s.stretchiness);
    const tough = Math.max(0.2, s.toughness);
    for (let k = 0; k < slots; k++) {
      if (hash01(k, sd + 601) > 0.6) continue;
      const centre = (k + hash01(k, sd + 602)) / slots;
      const count = 1 + Math.floor(5 * hash01(k, sd + 603) * hash01(k, sd + 604) * 1.3);
      const spread = 0.35 / slots;
      for (let j = 0; j < count; j++) {
        const id = k * 16 + j;
        const u = Math.max(0, Math.min(1, centre + (hash01(id, sd + 605) - 0.5) * spread * 2));
        const [cxp] = this.course.at(u);
        if (Number.isNaN(cxp)) continue;
        // a clump leans together: its strands' angles are near one another (the clump's own lean, plus a little of their own), up to 20 degrees
        const lc = hash01(k, sd + 606) * 2 - 1, lo = hash01(id, sd + 607) * 2 - 1;
        // (leaning clearly one way or the other: a clump is seldom dead straight)
        const lean = (lc < 0 ? -1 : 1) * (0.4 + 0.6 * Math.abs(lc)) * 0.364 * 0.6 + lo * 0.364 * 0.4;
        const aOff = Math.max(ROOT_MIN * W, 1.6 * sh.spacing) + (ROOT_MAX - ROOT_MIN) * W * hash01(id, sd + 608);
        const bOff = Math.max(ROOT_MIN * W, 1.6 * sh.spacing) + (ROOT_MAX - ROOT_MIN) * W * hash01(id, sd + 609);
        const mk = (jid: number, lat: number): Strand => {
          const kind = hash01(jid, sd + 611), kk = hash01(jid, sd + 612);
          let ratio: number;
          if (kind < 0.3) ratio = 1.05 + 0.25 * kk;
          else if (kind < 0.82) ratio = 1 + (1.5 / expNeg(kk * 0.98083) - 1) * tough;
          else ratio = 1 + ((Math.min(4, stretchy) + (Math.max(4, stretchy) - Math.min(4, stretchy)) * kk) - 1) * tough;
          // thickness: heavy tailed (many hairs, few cords): e to the power of a roughly normal number
          const z = (hash01(jid, sd + 613) + hash01(jid, sd + 614) + hash01(jid, sd + 615) + hash01(jid, sd + 616) - 2) * 1.732;
          const zz = z * 0.9;
          const th = thMedian * (zz >= 0 ? 1 / expNeg(zz) : expNeg(-zz));
          return {
            u, aOff, bOff, lean, lat, m: 6 + Math.floor(hash01(jid, sd + 617) * 3), th, ratio, tau: 1 + TAU_SPAN * hash01(jid, sd + 610),
            cap: 1 - 0.03 * hash01(jid, sd + 618), cutAt: hash01(jid, sd + 619),
          };
        };
        out.push(mk(id, 0));
        // one in five forks: a second strand from the same root to another place on the other side
        if (hash01(id, sd + 620) < 0.2) {
          const s2 = mk(id + 8, (hash01(id, sd + 621) < 0.5 ? -1 : 1) * (0.01 + 0.02 * hash01(id, sd + 622)) * this.course.length);
          s2.th *= 0.7;
          out.push(s2);
        }
      }
    }
    out.sort((p, q) => p.u - q.u);
    const tiesOk: { ra: number; rb: number; g0: number }[] = [];
    const kept: Strand[] = [];
    const sides = this.sides();
    if (sides) for (const q of out) { const t = this.tie(q, sides); if (t) { tiesOk.push(t); kept.push(q); } }
    out.length = 0;
    out.push(...kept);
    this.strands = out;
    this.S = out.length;
    this.cOff = new Int32Array(this.S + 1);
    let C = 0;
    for (let i = 0; i < this.S; i++) { this.cOff[i] = C; C += out[i].m; }
    this.cOff[this.S] = C;
    this.C = C;
    this.cx = new Float32Array(C * 3);
    this.cv = new Float32Array(C * 3);
    this.cxp = new Float32Array(C * 3);
    this.sRest = new Float32Array(this.S);
    this.rootA = new Int32Array(this.S).fill(-1);
    this.rootB = new Int32Array(this.S).fill(-1);
    this.g0 = new Float32Array(this.S);
    this.r0 = new Float32Array(this.S);
    this.lmax = new Float32Array(this.S);
    this.drawn = new Float32Array(this.S);
    this.state = new Uint8Array(this.S);
    this.cut = new Uint8Array(this.S);
    this.shrink = new Float32Array(this.S).fill(1);
    this.stubA = new Float32Array(this.S);
    this.stubB = new Float32Array(this.S);
    this.stubLen = new Float32Array(this.S * 2);
    this.snapStep = new Int32Array(this.S).fill(-1);
    for (let i = 0; i < this.S; i++) {
      this.cut[i] = 1 + Math.floor(out[i].cutAt * (out[i].m - 1));
      this.rootA[i] = tiesOk[i].ra; this.rootB[i] = tiesOk[i].rb; this.g0[i] = tiesOk[i].g0;
      this.r0[i] = Math.max(1e-4, tiesOk[i].g0 * out[i].tau);
      this.sRest[i] = this.r0[i]; this.lmax[i] = this.r0[i];
    }
    this.binCount.fill(0);
    for (const q of out) this.binCount[Math.min(SHARE_BINS - 1, Math.floor(q.u * SHARE_BINS))]++;
  }

  /** Put strand i's chain on the straight line between its roots (where it lies while it is still in the sheet). */
  private layChain(i: number): void {
    const q = this.strands[i];
    const x = this.x, ra = this.rootA[i], rb = this.rootB[i];
    if (ra < 0) return;
    for (let k = 0; k < q.m; k++) {
      const t = (k + 1) / (q.m + 1), p = (this.cOff[i] + k) * 3;
      for (let c = 0; c < 3; c++) this.cx[p + c] = x[ra * 3 + c] + (x[rb * 3 + c] - x[ra * 3 + c]) * t;
      this.cv[p] = this.cv[p + 1] = this.cv[p + 2] = 0;
    }
  }

  private predict(): void {
    const g = STRAND_GRAVITY * this.s.sag, dt = this.dt;
    const x = this.x;
    for (let i = 0; i < this.S; i++) {
      const st = this.state[i];
      if (st === 0 || st === 3) {
        // still in the sheet: it follows its roots
        this.layChain(i);
        const q = this.strands[i];
        for (let k = 0; k < q.m; k++) { const p = (this.cOff[i] + k) * 3; for (let c = 0; c < 3; c++) this.cxp[p + c] = this.cx[p + c]; }
        continue;
      }
      const q = this.strands[i];
      if (st === 2) this.shrink[i] = STUB + (this.shrink[i] - STUB) * 0.95;
      for (let k = 0; k < q.m; k++) {
        const p = (this.cOff[i] + k) * 3;
        this.cv[p + 1] -= g * dt;
        this.cxp[p] = this.cx[p] + this.cv[p] * dt;
        this.cxp[p + 1] = this.cx[p + 1] + this.cv[p + 1] * dt;
        this.cxp[p + 2] = this.cx[p + 2] + this.cv[p + 2] * dt;
      }
    }
    void x;
  }

  protected solveExtra(): void {
    const xp = this.xp, invMass = this.invMass;
    for (let i = 0; i < this.S; i++) {
      const st = this.state[i];
      if (st === 0 || st === 3) continue;
      const q = this.strands[i];
      const base = this.cOff[i];
      if (st === 1) {
        const thf = Math.max(0.25, Math.min(4, q.th / this.thMed));
        const seg = this.sRest[i] / (q.m + 1);
        const wa = ROOT_WEIGHT * thf * invMass[this.rootA[i]], wb = ROOT_WEIGHT * thf * invMass[this.rootB[i]];
        // nodes 0..m+1: the roots and the chain; two sweeps, one each way
        for (let sweep = 0; sweep < 2; sweep++) {
          for (let e = 0; e <= q.m; e++) {
            const f = sweep === 0 ? e : q.m - e;
            this.pull(this.node(f, i, base), this.node(f + 1, i, base), seg, f === 0 ? wa : 1, f + 1 === q.m + 1 ? wb : 1);
          }
        }
      } else {
        // snapped: two stubs, each held by its own root; no pull on the sheet
        const c = this.cut[i];
        const sa = this.stubA[i] * this.shrink[i], sb = this.stubB[i] * this.shrink[i];
        for (let sweep = 0; sweep < 2; sweep++) {
          for (let e = 0; e < c; e++) {
            const f = sweep === 0 ? e : c - 1 - e;
            this.pull(this.node(f, i, base), this.node(f + 1, i, base), sa, f === 0 ? 0 : 1, 1);
          }
          for (let e = 0; e < q.m - c; e++) {
            const f = sweep === 0 ? e : q.m - c - 1 - e;
            // stub B from its root (node m + 1) back toward the cut
            this.pull(this.node(q.m + 1 - f, i, base), this.node(q.m - f, i, base), sb, f === 0 ? 0 : 1, 1);
          }
        }
      }
    }
    void xp;
  }

  /** Node k of a strand as a code: roots are -1 - (sheet point), chain nodes are chain particle numbers. */
  private node(k: number, i: number, base: number): number {
    if (k === 0) return -1 - this.rootA[i];
    if (k === this.strands[i].m + 1) return -1 - this.rootB[i];
    return base + k - 1;
  }

  /** Pull two nodes together if they are farther apart than `rest` (a rope: it never pushes), each moving by its weight. */
  private pull(a: number, b: number, rest: number, wa: number, wb: number): void {
    const xp = this.xp, cxp = this.cxp;
    const pa = a < 0 ? xp : cxp, ia = (a < 0 ? -1 - a : a) * 3;
    const pb = b < 0 ? xp : cxp, ib = (b < 0 ? -1 - b : b) * 3;
    const w = wa + wb;
    if (w === 0) return;
    const dx = pb[ib] - pa[ia], dy = pb[ib + 1] - pa[ia + 1], dz = pb[ib + 2] - pa[ia + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
    if (d <= rest) return;
    const k = ((d - rest) / d) * STIFF / w;
    pa[ia] += dx * k * wa; pa[ia + 1] += dy * k * wa; pa[ia + 2] += dz * k * wa;
    pb[ib] -= dx * k * wb; pb[ib + 1] -= dy * k * wb; pb[ib + 2] -= dz * k * wb;
  }

  protected afterSolve(): void {
    const dt = this.dt, damp = this.airS;
    // chain: new speeds and positions
    for (let i = 0; i < this.S; i++) {
      if (this.state[i] === 0 || this.state[i] === 3) continue;
      const q = this.strands[i];
      for (let k = 0; k < q.m * 3; k++) {
        const p = this.cOff[i] * 3 + k;
        this.cv[p] = Math.fround(((this.cxp[p] - this.cx[p]) / dt) * damp);
        this.cx[p] = this.cxp[p];
      }
    }
    this.judge();
  }

  /** Arming, drawing out, snapping. */
  private judge(): void {
    const x = this.x;
    const step = this.step;
    const sNow = this.S > 0 ? this.snapped / this.S : 1;
    // the strands that are left can take the load of the ones that went until the hands have travelled this far (a share of the width)
    const floor = smooth((this.capNow - LOAD_FLOOR) / LOAD_RAMP);
    for (let i = 0; i < this.S; i++) {
      const q = this.strands[i];
      let st = this.state[i];
      if (st >= 2) continue;
      if (st === 0 && this.capNow >= CAP_TRAVEL * q.cap) {
        // the line never opened next to it: it goes with the rest
        this.state[i] = 3; this.snapStep[i] = step; this.snapped++;
        if (this.snapped === this.S) this.letGo = step;
        continue;
      }
      if (st === 0) {
        // the line is open next to it: tie it to the sheet on both sides of the crack (a try every few steps until the crack is there)
        if ((step + i) % 4 !== 0 || !this.crackAt(q.u)) continue;
        this.state[i] = 1;
        this.layChain(i);
      }
      const len = this.strandLength(i);
      // draws out: its rest length follows its length, at a share of the way (so it stays long and thin). Its stretch ratio is its length
      // over its first length (the distance of its roots when the sheet was whole), drawn out the same way.
      if (len > this.lmax[i]) {
        // the more it is drawn out, the less it gives (the first stretch draws out easily, a long one does not)
        const give = DRAW * (len - this.lmax[i]) / (1 + Math.max(0, this.lmax[i] - this.g0[i]) / DRAW_FADE);
        this.drawn[i] += give;
        this.lmax[i] = len;
        this.sRest[i] = this.r0[i] + this.drawn[i];
      }
      const ratio = len / (this.g0[i] + this.drawn[i]);
      // the load of the ones that went: the whole line's share, and the neighbours' (weighted more)
      const bin = Math.min(SHARE_BINS - 1, Math.floor(q.u * SHARE_BINS));
      let loc = this.binSnapped[bin], cnt = this.binCount[bin];
      if (bin > 0) { loc += 0.5 * this.binSnapped[bin - 1]; cnt += 0.5 * this.binCount[bin - 1]; }
      if (bin < SHARE_BINS - 1) { loc += 0.5 * this.binSnapped[bin + 1]; cnt += 0.5 * this.binCount[bin + 1]; }
      const share = (1 - LOCAL) * sNow + LOCAL * (cnt > 0 ? loc / cnt : sNow);
      const load = 1 + SHARE * smooth((share - LOAD_FROM) / LOAD_W) * floor;
      if (ratio * load >= q.ratio || this.capNow >= CAP_TRAVEL * q.cap) this.snap(i, step);
    }
  }

  private snap(i: number, step: number): void {
    const q = this.strands[i];
    const x = this.x;
    this.state[i] = 2;
    this.snapStep[i] = step;
    const c = this.cut[i], base = this.cOff[i];
    const ra = this.rootA[i], rb = this.rootB[i];
    const at = (k: number): [number, number, number] => k === 0 ? [x[ra * 3], x[ra * 3 + 1], x[ra * 3 + 2]] : k === q.m + 1 ? [x[rb * 3], x[rb * 3 + 1], x[rb * 3 + 2]] : [this.cx[(base + k - 1) * 3], this.cx[(base + k - 1) * 3 + 1], this.cx[(base + k - 1) * 3 + 2]];
    const A = at(0), Ac = at(c), B = at(q.m + 1), Bc = at(c + 1);
    this.stubA[i] = len3(Ac[0] - A[0], Ac[1] - A[1], Ac[2] - A[2]) / c;
    this.stubB[i] = len3(Bc[0] - B[0], Bc[1] - B[1], Bc[2] - B[2]) / (q.m - c);
    this.stubLen[i * 2] = this.stubA[i] * c; this.stubLen[i * 2 + 1] = this.stubB[i] * (q.m - c);
    this.shrink[i] = 1;
    this.snapped++;
    this.binSnapped[Math.min(SHARE_BINS - 1, Math.floor(q.u * SHARE_BINS))]++;
    if (this.snapped === this.S) this.letGo = step;
  }

  /* ------------------------------ for the picture and for tests ------------------------------ */

  get strandCount(): number { return this.S; }
  /** The median drawn thickness of the strands (scene units): the picture caps a strand at a few times this and fans anything thicker into several. */
  get thicknessMedian(): number { return this.thMed; }
  /** How many strands still hold (not snapped); those not yet reached by the opening count. */
  get strandsLeft(): number { return this.S - this.snapped; }
  get hasLetGo(): boolean { return this.S > 0 && this.snapped === this.S; }
  /** Seconds at which the last strand went, -1 while some are left. */
  letGoTime(): number { return this.letGo < 0 ? -1 : (this.letGo + 1) * this.dt; }
  snapTime(i: number): number { return this.snapStep[i] < 0 ? -1 : (this.snapStep[i] + 1) * this.dt; }
  strandInfo(i: number): { u: number; ra: number; rb: number; m: number; thickness: number; state: number; cut: number; len0: number; rest: number } {
    const q = this.strands[i];
    return { u: q.u, ra: this.rootA[i], rb: this.rootB[i], m: q.m, thickness: q.th, state: this.state[i], cut: this.cut[i], len0: this.g0[i], rest: this.sRest[i] };
  }
  /** Strand i's end to end length now. */
  strandLength(i: number): number {
    const x = this.x, ra = this.rootA[i], rb = this.rootB[i];
    if (ra < 0) return 0;
    return len3(x[ra * 3] - x[rb * 3], x[ra * 3 + 1] - x[rb * 3 + 1], x[ra * 3 + 2] - x[rb * 3 + 2]);
  }
  /** Its first length: the strand's own length when it was laid, as it held then (the first length it had as a taut thing). */
  strandFirstLength(i: number): number { return this.r0[i]; }
  /** Points to draw strand i through: the whole chain from root to root while it holds, or the two stubs (root first) after it snapped. */
  strandPaths(i: number): { held: boolean; paths: Float32Array[]; widthK: number } | null {
    const q = this.strands[i], st = this.state[i];
    if (st === 0 || st === 3) return null;
    const x = this.x, base = this.cOff[i], ra = this.rootA[i], rb = this.rootB[i];
    const pt = (k: number, out: number[]) => {
      if (k === 0) out.push(x[ra * 3], x[ra * 3 + 1], x[ra * 3 + 2]);
      else if (k === q.m + 1) out.push(x[rb * 3], x[rb * 3 + 1], x[rb * 3 + 2]);
      else { const p = (base + k - 1) * 3; out.push(this.cx[p], this.cx[p + 1], this.cx[p + 2]); }
    };
    const stretch = Math.max(1, this.strandLength(i) / this.r0[i]);
    if (st === 1) {
      const a: number[] = [];
      for (let k = 0; k <= q.m + 1; k++) pt(k, a);
      return { held: true, paths: [Float32Array.from(a)], widthK: q.th / Math.sqrt(stretch) };
    }
    const c = this.cut[i];
    const a: number[] = [], b: number[] = [];
    for (let k = 0; k <= c; k++) pt(k, a);
    for (let k = q.m + 1; k >= c + 1; k--) pt(k, b);
    return { held: false, paths: [Float32Array.from(a), Float32Array.from(b)], widthK: q.th };
  }
  /** The longer stub of a snapped strand: its length now and when it snapped. */
  stubLengths(i: number): { now: number; atSnap: number } | null {
    if (this.state[i] !== 2) return null;
    const q = this.strands[i], x = this.x, base = this.cOff[i], c = this.cut[i];
    const ra = this.rootA[i], rb = this.rootB[i];
    const ca = (base + c - 1) * 3, cb = (base + c) * 3;
    const a = len3(this.cx[ca] - x[ra * 3], this.cx[ca + 1] - x[ra * 3 + 1], this.cx[ca + 2] - x[ra * 3 + 2]);
    const b = len3(this.cx[cb] - x[rb * 3], this.cx[cb + 1] - x[rb * 3 + 1], this.cx[cb + 2] - x[rb * 3 + 2]);
    void q;
    const sa = this.stubLen[i * 2], sb = this.stubLen[i * 2 + 1];
    return sa >= sb ? { now: a, atSnap: sa } : { now: b, atSnap: sb };
  }
  /** The two roots of strand i (sheet point numbers). */
  roots(i: number): [number, number] { return [this.rootA[i], this.rootB[i]]; }
  /** Where the tear line is, at u. */
  lineAt(u: number): [number, number] { return this.course.at(u); }
  lineLength(): number { return this.course.length; }

  /* ------------------------------ snapshot ------------------------------ */

  snapshot(): FibreSnapshot {
    const sn: FibreSnapshot = super.snapshot();
    if (!this.ready) return sn;
    sn.fib = {
      cx: this.cx.slice(), cv: this.cv.slice(), rest: this.sRest.slice(), lmax: this.lmax.slice(), drawn: this.drawn.slice(), state: this.state.slice(), cut: this.cut.slice(),
      shrink: this.shrink.slice(), stubA: this.stubA.slice(), stubB: this.stubB.slice(), snapStep: this.snapStep.slice(), stubLen: this.stubLen.slice(), rootA: this.rootA.slice(), rootB: this.rootB.slice(), g0: this.g0.slice(), r0: this.r0.slice(), crackLo: this.crackLo.slice(), crackHi: this.crackHi.slice(),
      binSnapped: this.binSnapped.slice(), snapped: this.snapped, letGo: this.letGo,
    };
    return sn;
  }

  restore(sn: FibreSnapshot): void {
    super.restore(sn);
    const f = sn.fib;
    if (!f || !this.ready) return;
    this.cx.set(f.cx); this.cv.set(f.cv); this.sRest.set(f.rest); this.lmax.set(f.lmax); this.drawn.set(f.drawn); this.state.set(f.state); this.cut.set(f.cut);
    this.shrink.set(f.shrink); this.stubA.set(f.stubA); this.stubB.set(f.stubB); this.snapStep.set(f.snapStep); this.stubLen.set(f.stubLen); this.rootA.set(f.rootA); this.rootB.set(f.rootB); this.g0.set(f.g0); this.r0.set(f.r0); this.crackLo.set(f.crackLo); this.crackHi.set(f.crackHi);
    this.binSnapped.set(f.binSnapped); this.snapped = f.snapped; this.letGo = f.letGo;
  }
}

