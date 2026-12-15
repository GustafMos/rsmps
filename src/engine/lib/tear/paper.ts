/**
 * Tear Apart, Paper: a sheet of triangles held together by links that break. Nothing moves the pieces apart except the held parts
 * (hands), gravity and the links themselves.
 *  - Links: one along every triangle edge (stretch) and one across every shared edge, joining the two opposite corners (bend, keeps the
 *    sheet stiff). Solved by position-based dynamics in small fixed steps, link by link in colour batches (Gauss-Seidel; see colourLinks).
 *  - Tearing: an edge link breaks when it is pulled too hard (Toughness x its own strength: seeded noise for Raggedness, weaker along
 *    "Tear here"). The two triangles on either side then no longer share that edge, and every point of it whose ring of triangles falls
 *    into separate groups is split in two (same place, same speed), each group going with its own copy. No triangle is ever removed, so a
 *    tear is a clean separation with two ragged edges. The pull concentrates at the tip of a crack, so cracks run on their own.
 * Pure TS; the same input gives the same numbers (no random numbers, fixed order).
 */
import { builtInTearLine, colourLinks, expNeg, frontShare, handOffset, hash01, len3, noise2, planFront, planHands, pullAmount, sampleMask, type TearLine, type TearSim } from './common';
import type { TearMask, TearSettings, TearSheet } from './types';

/** Gravity at Sag = 1 (scene units per second squared); paper is light. */
const GRAVITY = 0.3;
/** A link breaks when it is pulled by this share of its length (Toughness = 1, average strength). */
export const PAPER_BREAK = 0.03;
/** How soft a stretch link is (0 = rigid) and a bend link (higher = floppier), as correction left over per pass. */
const STRETCH_SOFT = 0.005;
const BEND_SOFT = 2.5;
const OMEGA = 1;
const AIR = 1.1;
const FOCUS = 0.93;
/** How much weaker the links next to a torn edge are (the pull piles up at the tip of a crack). */
const DAMAGE = 0.15;
/** How many times within one small step a crack may run one link further. */
const CRACK_ROUNDS = 4;
/** A crack goes on only toward its own direction: within this angle (cosine) of the way it was going. */
const CONTINUE_COS = 0.5;
/** How many seams one round may open (a crack goes on a little at a time). */
const MAX_BREAKS_PER_ROUND = 3;
/** A new crack away from an existing one needs this much more pull (times 1 at Raggedness 1). */
const NUCLEATE = 5;
/** A break that would leave a piece of fewer triangles than this joined to nothing is held off unless the pull is this many times the limit. */
const ISLAND = 60;
const SCRAP_BREAK = 2.5;
/** ...but once the tear front has reached the end of the line the last seams are let go at this, so the halves part when the hands have pulled a little, not never. */
const SCRAP_BREAK_LATE = 1.3;
/** The paper within this many rings of a grip is reinforced: up to 1 + GRIP_BOOST times as strong at the grip, fading to normal. */
const GRIP_RINGS = 8;
/** ...but never farther from a grip than these shares of the sheet's width (a sheet of few big pieces would otherwise have a grip as big as itself). */
const GRIP_SHARE = 0.1;
const GUARD_SHARE = 0.04;
const GRIP_BOOST = 2;
/** Seams within this many rings of a moving hand never break. */
const GUARD_RINGS = 3;
/** The built-in tear line is this many times stronger away from the line than a drawn one is (the paper only tears along the line), and 0.13 on it. */
const LINE_OFF = 3;
/** How deep the first cut is at most (a share of the height): it only starts the tear, the built-in tear line carries it on. */
const SLIT_DEPTH = 0.15;


const f32 = Math.fround;

/** What differs between the materials that tear as a sheet. Paper's numbers are the constants above. */
export interface SheetTune {
  /** Multiplies the strain a seam takes before it breaks. */
  breakScale: number;
  /** Strength of the sheet away from the tear line, and on it (before the grain). */
  lineOff: number;
  lineOn: number;
  /** How much weaker the paper at the tip of a crack is (and on the line). */
  damage: number;
  /** Hold back a break that would cut off a scrap of fewer than ISLAND triangles (Paper); Stringy's tongues are small islands by design. */
  scrap: boolean;
  /** The hands slow down from rho = stall - band and stop at rho = stall. */
  stall: number;
  band: number;
  /** How strained the sheet is for the hands' waiting (rho) is the most strained seam's share times this (Stringy: its seams open at a small strain but the sheet may stretch to a tenth). */
  rhoScale: number;
  /** A round breaks only the seams within this share of the most strained one (Paper: one crack at a time; Stringy: every seam past its limit that the front has reached). */
  focus: number;
  /** Paper (Pulled, Ripped): a crack may not outrun a front that goes down the line with the hands' travel, from the first to the second of these seconds at the default pace. */
  front?: [number, number];
}
/** Ripped from the top: the hands are already at the line's start and pull harder, so the front runs a little quicker (the halves part by about 3 s). */
const PAPER_RIP_FRONT: [number, number] = [0.6, 1.9];
const PAPER_TUNE: SheetTune = { breakScale: 1, lineOff: LINE_OFF, lineOn: 0.13, damage: DAMAGE, scrap: true, stall: 1.1, band: 0.3, rhoScale: 1, focus: FOCUS, front: [0.6, 2.4] };
/**
 * Stringy: a soft sheet. The tear line is weak (it opens at 0.03 x 0.67 = 2 percent of stretch) but it opens only as far as the tear front
 * allows (see fibre.ts); the hands wait when the sheet is stretched by about a tenth (rhoScale), so the halves stretch that far first, and
 * the rest of the sheet is much stronger than the line. No tip effect: the line opens as far as the front lets it, not by running away.
 */
const STRINGY_TUNE: SheetTune = { breakScale: 1, lineOff: 14, lineOn: 0.67, damage: 1, scrap: false, stall: 1.6, band: 0.5, rhoScale: 0.2, focus: 0 };
export const tuneFor = (s: TearSettings): SheetTune => (s.material === 'stringy' ? STRINGY_TUNE : PAPER_TUNE);

export interface PaperSnapshot {
  n: number;
  L: number;
  step: number;
  torns: number;
  pulled: number;
  rho: number;
  x: Float32Array;
  v: Float32Array;
  pcolor: Float32Array;
  torn: Float32Array;
  tris: Uint32Array;
  triLink: Uint32Array;
  la: Uint32Array;
  lb: Uint32Array;
  rest: Float32Array;
  strength: Float32Array;
  col: Uint8Array;
  sA: Int32Array;
  sB: Int32Array;
  tornL: Uint8Array;
  bAlive: Uint8Array;
  ratio: Float32Array;
  origOf: Int32Array;
  onLine: Float32Array;
}

export class PaperSolver implements TearSim {
  readonly material = 'paper';
  n: number;
  readonly n0: number;
  readonly cap: number;
  step = 0;
  /** Breaks so far (links torn, counting the first cut). */
  torns = 0;
  /** How far the hands have moved (they slow down when the paper is about to give way, so the tear runs by itself instead of the whole sheet failing at once). */
  pulled = 0;
  /** The most strained link, as a share of what it can take (1 = about to tear). */
  rho = 0;
  x: Float32Array;
  v: Float32Array;
  protected xp: Float32Array;
  protected invMass: Float32Array;
  protected pinBase: Float32Array;
  protected pinKind: Uint8Array;
  protected pinOf: Int32Array;
  pcolor: Float32Array;
  torn: Float32Array;
  tris: Uint32Array;
  triLink: Uint32Array;
  /** Links. */
  L = 0;
  readonly Lcap: number;
  la: Uint32Array;
  lb: Uint32Array;
  rest: Float32Array;
  strength: Float32Array;
  col: Uint8Array;
  /** The two triangles of a link (-1 = none): a link with both is the seam between them and can break. */
  sA: Int32Array;
  sB: Int32Array;
  tornL: Uint8Array;
  bAlive: Uint8Array;
  protected brest: Float32Array;
  protected bcol: Uint8Array;
  protected ratio: Float32Array;
  protected lam: Float32Array;
  protected lamB: Float32Array;
  protected eLists: number[][] = [];
  protected bLists: number[][] = [];
  protected vtris: number[][] = [];
  readonly dt: number;
  protected base!: PaperSnapshot;
  /** The particle each point came from (a tear copies points): the sheet's own position and neighbourhood are what say where a crack goes. */
  origOf: Int32Array;
  /** How many triangles each starting point has around it, and whether it is on the border of the sheet. */
  protected origFan!: Uint16Array;
  /** 1 for a starting point within GUARD_RINGS rings of a moving hand: the seams there never open, so a hand never tears its own grip off. */
  protected guard!: Uint8Array;
  /** 1 for the links and starting points of the first cut (see addSlit). */
  slitLink!: Uint8Array;
  slitPoint!: Uint8Array;
  protected border!: Uint8Array;
  /** The tear line that stands in for a "Tear here" drawing (Pulled apart and Ripped from the top, none wired). */
  protected line: TearLine | null = null;
  /** How much of the built-in tear line a seam is on (0..1; seams a break makes take their parent's). */
  protected onLine!: Float32Array;
  protected readonly damp: number;
  /** What differs between the materials that tear as a sheet (Paper, Stringy). */
  protected readonly tune: SheetTune;
  /** A seam may open only when this says so (null: always). Stringy and the tear front use it. */
  protected gate: ((l: number) => boolean) | null = null;
  /** The most strained seam that the gate is holding closed, this round. */
  protected gateWorst = 0;
  /** Paper's front: where each link is along the line (0 top .. 1 bottom), the front's plan and where it is now. */
  protected pfU: Float32Array | null = null;
  protected pfPlan: { t0: number; t1: number; p: number }[] = [];
  protected pfNow = 0;
  protected pfT: [number, number] = [0, 1];

  constructor(readonly sheet: TearSheet, readonly s: TearSettings, mask: TearMask | null = null) {
    this.n0 = sheet.count;
    this.n = sheet.count;
    this.cap = this.n0 * 4 + 64;
    this.dt = 1 / (Math.max(1, s.fps) * Math.max(1, s.substeps));
    const cap = this.cap;
    this.x = new Float32Array(cap * 3);
    this.v = new Float32Array(cap * 3);
    this.xp = new Float32Array(cap * 3);
    this.invMass = new Float32Array(cap);
    this.pinOf = new Int32Array(cap).fill(-1);
    this.origOf = new Int32Array(cap);
    for (let i = 0; i < cap; i++) this.origOf[i] = i < this.n0 ? i : 0;
    this.damp = expNeg(AIR * this.dt);
    this.pcolor = new Float32Array(cap * 4);
    this.torn = new Float32Array(cap);
    const T = sheet.tris.length / 3;
    this.tris = Uint32Array.from(sheet.tris);
    this.triLink = new Uint32Array(T * 3);
    const Lc = Math.max(8, T * 3 * 2);
    this.Lcap = Lc;
    this.la = new Uint32Array(Lc);
    this.lb = new Uint32Array(Lc);
    this.rest = new Float32Array(Lc);
    this.strength = new Float32Array(Lc);
    this.col = new Uint8Array(Lc);
    this.sA = new Int32Array(Lc).fill(-1);
    this.sB = new Int32Array(Lc).fill(-1);
    this.tornL = new Uint8Array(Lc);
    this.bAlive = new Uint8Array(Lc);
    this.brest = new Float32Array(Lc);
    this.bcol = new Uint8Array(Lc).fill(255);
    this.ratio = new Float32Array(Lc);
    this.lam = new Float32Array(Lc);
    this.lamB = new Float32Array(Lc);
    this.pinBase = new Float32Array(0);
    this.pinKind = new Uint8Array(0);
    this.tune = tuneFor(s);
    this.line = this.makeLine(mask);
    this.onLine = new Float32Array(Lc);
    this.build(mask);
    this.addSlit(mask);
    this.setupFront(mask);
    // what the first cut made, so the picture can keep it invisible until the hands have really opened it
    this.slitLink = new Uint8Array(this.Lcap);
    this.slitPoint = new Uint8Array(this.n0);
    for (let l = 0; l < this.L; l++) if (this.tornL[l]) { this.slitLink[l] = 1; this.slitPoint[this.origOf[this.la[l]]] = 1; this.slitPoint[this.origOf[this.lb[l]]] = 1; }
    this.base = this.snapshot();
  }

  /** The tear line that stands in for a "Tear here" drawing (none for Hanging). Subclasses lay out their own. */
  protected makeLine(mask: TearMask | null): TearLine | null {
    return !mask && this.s.how !== 'hang' ? builtInTearLine(this.sheet, this.s) : null;
  }

  /** How much the hands slow down as the paper is about to give way (1 = not at all). */
  protected slowdown(): number {
    return Math.max(0, Math.min(1, (this.tune.stall - this.rho) / this.tune.band));
  }

  /** Strength of link `l` (ends `a`, `b`) times this; 1 for Paper. */
  protected linkFactor(_l: number, _a: number, _b: number): number {
    return 1;
  }

  /** Paper's front (Pulled, Ripped, built-in line): the seams may open only behind it, so the tear is seen to travel down the line. */
  private setupFront(mask: TearMask | null): void {
    const fr = this.s.how === 'rip' && this.tune.front ? PAPER_RIP_FRONT : this.tune.front;
    if (!fr || mask || this.s.how === 'hang') return;
    const REF = { ...this.s, delay: 0.3, pullSpeed: 0.7 };
    this.pfT = [pullAmount(REF, fr[0]), pullAmount(REF, fr[1])];
    this.pfPlan = planFront(this.s.seed);
    const [x0, y0, , x1, y1] = this.sheet.box;
    const across = this.s.pullAxis === 1;
    const span = Math.max(1e-6, across ? x1 - x0 : y1 - y0);
    const P = this.sheet.P;
    const u = new Float32Array(this.Lcap);
    for (let l = 0; l < this.L; l++) {
      const a = this.origOf[this.la[l]], b = this.origOf[this.lb[l]];
      u[l] = across ? ((P[a * 3] + P[b * 3]) / 2 - x0) / span : (y1 - (P[a * 3 + 1] + P[b * 3 + 1]) / 2) / span;
    }
    this.pfU = u;
    this.pfNow = -1;
    this.gate = (l) => u[l] <= this.pfNow;
  }

  /** Before the sheet is solved in a small step (strands: predict), once the sheet's predicted positions are set. */
  protected beforeSolve(): void {
    if (this.pfU) this.pfNow = frontShare(this.pfPlan, (pullAmount(this.s, this.step * this.dt) - this.pfT[0]) / Math.max(1e-6, this.pfT[1] - this.pfT[0]));
  }
  /** Inside each relaxation pass, after the sheet's links. */
  protected solveExtra(): void {}
  /** After the sheet's new positions and speeds are known. */
  protected afterSolve(): void {}

  /* ---------------------------------- build ---------------------------------- */

  protected build(mask: TearMask | null): void {
    const { sheet: sh, n, s } = this;
    const P = sh.P;
    this.x.set(P.subarray(0, n * 3));
    this.pcolor.set(sh.color.subarray(0, n * 4));
    const hands = planHands(sh, s);
    this.pinBase = new Float32Array(hands.idx.length * 3);
    this.pinKind = Uint8Array.from(hands.kind);
    hands.idx.forEach((i, q) => {
      this.pinBase.set(P.subarray(i * 3, i * 3 + 3), q * 3);
      this.pinOf[i] = q;
    });
    for (let i = 0; i < n; i++) this.invMass[i] = sh.present[i] && this.pinOf[i] < 0 ? 1 : 0;
    const T = this.tris.length / 3;
    const edge = new Map<number, number>();
    const la = this.la, lb = this.lb, sA = this.sA, sB = this.sB;
    let L = 0;
    for (let t = 0; t < T; t++) {
      for (let e = 0; e < 3; e++) {
        const a = this.tris[t * 3 + e], b = this.tris[t * 3 + ((e + 1) % 3)];
        const lo = Math.min(a, b), hi = Math.max(a, b);
        const key = lo * n + hi;
        let id = edge.get(key);
        if (id === undefined) {
          id = L++;
          edge.set(key, id);
          la[id] = lo; lb[id] = hi; sA[id] = t;
        } else if (sB[id] < 0) sB[id] = t;
        this.triLink[t * 3 + e] = id;
      }
    }
    this.L = L;
    this.origFan = new Uint16Array(n);
    this.border = new Uint8Array(n);
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) this.origFan[this.tris[t * 3 + k]]++;
    for (let l = 0; l < L; l++) if (sB[l] < 0) { this.border[la[l]] = 1; this.border[lb[l]] = 1; }
    const [x0, y0, , x1, y1] = sh.box;
    const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
    const freq = 1 / Math.max(1e-6, sh.spacing * 3.5);
    const rag = Math.max(0, Math.min(1, s.raggedness));
    // how far each particle is from a hand: the links next to a hand are made stronger, so the sheet does not just tear off its grip
    const ring = new Int32Array(n).fill(99);
    let front: number[] = [];
    for (let i = 0; i < n; i++) if (this.pinOf[i] >= 0) { ring[i] = 0; front.push(i); }
    const nb: number[][] = Array.from({ length: n }, () => []);
    for (let l = 0; l < L; l++) { nb[la[l]].push(lb[l]); nb[lb[l]].push(la[l]); }
    // (in rings, but never farther than a share of the sheet from a hand, so a coarse sheet does not get a grip as big as itself)
    const handAt: number[] = [];
    for (let i = 0; i < n; i++) if (this.pinOf[i] >= 0) handAt.push(P[i * 3], P[i * 3 + 1]);
    const nearHand = (j: number, reach: number): boolean => {
      for (let q = 0; q < handAt.length; q += 2) if (Math.abs(P[j * 3] - handAt[q]) <= reach && Math.abs(P[j * 3 + 1] - handAt[q + 1]) <= reach) return true;
      return false;
    };
    for (let r = 1; r <= GRIP_RINGS && front.length; r++) {
      const next: number[] = [];
      for (const i of front) for (const j of nb[i]) if (ring[j] > r && nearHand(j, GRIP_SHARE * W)) { ring[j] = r; next.push(j); }
      front = next;
    }
    this.guard = new Uint8Array(n);
    {
      let gf: number[] = [];
      for (let i = 0; i < n; i++) if (s.how !== 'pulled' && this.pinOf[i] >= 0 && this.pinKind[this.pinOf[i]] !== 0) { this.guard[i] = 1; gf.push(i); }
      for (let r = 1; r <= GUARD_RINGS && gf.length; r++) {
        const next: number[] = [];
        for (const i of gf) for (const j of nb[i]) if (!this.guard[j] && nearHand(j, GUARD_SHARE * W)) { this.guard[j] = 1; next.push(j); }
        gf = next;
      }
    }
    for (let l = 0; l < L; l++) {
      const a = la[l], b = lb[l];
      const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2];
      this.rest[l] = len3(dx, dy, dz);
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
      // how strong the link is: a smooth wandering weak line plus fibres (per link), Raggedness is how much
      const smooth = noise2(mx * freq, my * freq, s.seed) * 2 - 1;
      const fine = hash01(l, s.seed) * 2 - 1;
      let str = 1 + rag * 0.5 * (0.5 * smooth + 0.5 * fine);
      // the tear line (drawn, or the built-in wandering one) is much weaker than the rest of the sheet, so the rip runs along it
      if (mask) str *= 1.25 - 1.12 * sampleMask(mask, (mx - x0) / W, (y1 - my) / H);
      else if (this.line) { const w = this.line.at(mx, my); this.onLine[l] = w; str *= this.tune.lineOff - (this.tune.lineOff - this.tune.lineOn) * w; }
      str *= this.linkFactor(l, a, b);
      const r = Math.min(ring[a], ring[b]);
      // the paper next to a grip is reinforced (like a thumb pad), fading over GRIP_RINGS rings, so a hand pulls the sheet and does not tear off its own grip
      if (r <= GRIP_RINGS) str *= 1 + GRIP_BOOST * (GRIP_RINGS - r) / GRIP_RINGS;
      this.strength[l] = Math.max(0.12, Math.min(16, str));
    }
    // bend links: across every shared edge
    const bendA = new Uint32Array(L), bendB = new Uint32Array(L);
    const has: boolean[] = new Array(L).fill(false);
    for (let l = 0; l < L; l++) {
      if (sB[l] < 0) continue;
      const o1 = this.opposite(sA[l], la[l], lb[l]), o2 = this.opposite(sB[l], la[l], lb[l]);
      if (o1 === o2) continue;
      has[l] = true;
      bendA[l] = o1; bendB[l] = o2;
      this.bAlive[l] = 1;
      this.brest[l] = len3(P[o1 * 3] - P[o2 * 3], P[o1 * 3 + 1] - P[o2 * 3 + 1], P[o1 * 3 + 2] - P[o2 * 3 + 2]);
    }
    const colE = colourLinks(la, lb, L, n);
    this.col.set(colE);
    this.bcol.set(colourLinks(bendA, bendB, L, n, (l) => !has[l]));
    this.rebuildLists();
    this.rebuildFans();
  }

  protected opposite(t: number, a: number, b: number): number {
    for (let k = 0; k < 3; k++) {
      const v = this.tris[t * 3 + k];
      if (v !== a && v !== b) return v;
    }
    return this.tris[t * 3];
  }

  protected rebuildLists(): void {
    this.eLists = [];
    this.bLists = [];
    for (let l = 0; l < this.L; l++) {
      const c = this.col[l];
      (this.eLists[c] ??= []).push(l);
      if (this.bAlive[l]) (this.bLists[this.bcol[l]] ??= []).push(l);
    }
  }

  protected rebuildFans(): void {
    this.vtris = Array.from({ length: this.n }, () => []);
    const T = this.tris.length / 3;
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) this.vtris[this.tris[t * 3 + k]].push(t);
  }

  /** The first cut: the top of the tear line is opened (a short slit, no deeper than SLIT_DEPTH of the height) where Pulled apart and Ripped from the top start. A "Tear here" drawing says where by itself, and Hanging starts where the hands really tear. */
  protected addSlit(mask: TearMask | null): void {
    if (this.s.material === 'stringy') return;
    const { sheet: sh, line } = this;
    if (mask || !line) return;
    const [, y0, , , y1] = sh.box;
    const H = Math.max(1e-6, y1 - y0);
    for (let l = 0, L0 = this.L; l < L0; l++) {
      if (this.sB[l] < 0) continue;
      const a = this.la[l], b = this.lb[l];
      const ay = this.x[a * 3 + 1], by = this.x[b * 3 + 1];
      const my = (ay + by) / 2;
      if (my < y1 - SLIT_DEPTH * H) continue;
      const c = line.centre(my);
      const ax = this.x[a * 3], bx = this.x[b * 3];
      if (!((ax < c && bx >= c) || (bx < c && ax >= c))) continue;
      this.tearLink(l);
    }
  }

  /* ---------------------------------- running ---------------------------------- */

  reset(): void {
    this.restore(this.base);
  }

  /** Open the seam `l` and split the points of its two ends where their ring of triangles now falls apart. */
  protected tearLink(l: number): void {
    const tB = this.sB[l];
    const l2 = this.L++;
    this.la[l2] = this.la[l]; this.lb[l2] = this.lb[l];
    this.rest[l2] = this.rest[l]; this.strength[l2] = this.strength[l]; this.onLine[l2] = this.onLine[l]; this.col[l2] = this.col[l];
    this.sA[l2] = tB; this.sB[l2] = -1; this.sB[l] = -1;
    if (this.pfU) this.pfU[l2] = this.pfU[l];
    this.lam[l2] = 0; this.lamB[l2] = 0; this.ratio[l2] = 0; this.bAlive[l2] = 0;
    this.tornL[l] = 1; this.tornL[l2] = 1;
    this.bAlive[l] = 0;
    for (let e = 0; e < 3; e++) if (this.triLink[tB * 3 + e] === l) this.triLink[tB * 3 + e] = l2;
    (this.eLists[this.col[l2]] ??= []).push(l2);
    this.torns++;
    this.splitVertex(this.la[l]);
    this.splitVertex(this.lb[l]);
    this.torn[this.la[l]] = 1;
    this.torn[this.lb[l]] = 1;
  }

  protected splitVertex(p: number): void {
    const fan = this.vtris[p].sort((a, b) => a - b);
    if (fan.length < 2 || this.invMass[p] === 0) return;
    const group = new Map<number, number>();
    let groups = 0;
    for (const t0 of fan) {
      if (group.has(t0)) continue;
      const g = groups++;
      const stack = [t0];
      group.set(t0, g);
      while (stack.length) {
        const t = stack.pop()!;
        for (let e = 0; e < 3; e++) {
          const m = this.triLink[t * 3 + e];
          if (this.la[m] !== p && this.lb[m] !== p) continue;
          const u = this.sA[m] === t ? this.sB[m] : this.sA[m];
          if (u < 0 || group.has(u)) continue;
          group.set(u, g);
          stack.push(u);
        }
      }
    }
    if (groups < 2 || this.n + groups - 1 > this.cap) return;
    const keep: number[] = [];
    const move: number[][] = Array.from({ length: groups }, () => []);
    for (const t of fan) {
      const g = group.get(t)!;
      if (g === 0) keep.push(t); else move[g].push(t);
    }
    for (let g = 1; g < groups; g++) {
      const q = this.n++;
      for (let k = 0; k < 3; k++) { this.x[q * 3 + k] = this.x[p * 3 + k]; this.v[q * 3 + k] = this.v[p * 3 + k]; this.xp[q * 3 + k] = this.xp[p * 3 + k]; }
      for (let k = 0; k < 4; k++) this.pcolor[q * 4 + k] = this.pcolor[p * 4 + k];
      this.invMass[q] = 1;
      this.torn[q] = 1;
      this.origOf[q] = this.origOf[p];
      for (const t of move[g]) {
        for (let k = 0; k < 3; k++) if (this.tris[t * 3 + k] === p) this.tris[t * 3 + k] = q;
        for (let e = 0; e < 3; e++) {
          const m = this.triLink[t * 3 + e];
          if (this.la[m] === p) this.la[m] = q;
          else if (this.lb[m] === p) this.lb[m] = q;
        }
      }
      this.vtris[q] = move[g].sort((a, b) => a - b);
    }
    this.vtris[p] = keep;
    this.torn[p] = 1;
  }

  protected solveEdges(): void {
    const { la, lb, rest, lam, invMass, xp, eLists } = this;
    const invSp = 1 / this.sheet.spacing;
    for (let c = 0; c < eLists.length; c++) {
      const list = eLists[c];
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const l = list[k];
        const a = la[l], b = lb[l];
        const wa = invMass[a], wb = invMass[b];
        const w = wa + wb;
        if (w === 0) continue;
        const dx = xp[a * 3] - xp[b * 3], dy = xp[a * 3 + 1] - xp[b * 3 + 1], dz = xp[a * 3 + 2] - xp[b * 3 + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const soft = STRETCH_SOFT * rest[l] * invSp;
        const d = (rest[l] - len - soft * lam[l]) / (w + soft);
        lam[l] += d;
        const f = (d * OMEGA) / len;
        xp[a * 3] += dx * f * wa; xp[a * 3 + 1] += dy * f * wa; xp[a * 3 + 2] += dz * f * wa;
        xp[b * 3] -= dx * f * wb; xp[b * 3 + 1] -= dy * f * wb; xp[b * 3 + 2] -= dz * f * wb;
      }
    }
  }

  protected solveBends(): void {
    const { la, lb, sA, sB, brest, lamB, invMass, xp, tris, bLists } = this;
    for (let c = 0; c < bLists.length; c++) {
      const list = bLists[c];
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const l = list[k];
        if (!this.bAlive[l]) continue;
        const a0 = la[l], b0 = lb[l];
        let a = -1, b = -1;
        for (let q = 0; q < 3; q++) {
          const v1 = tris[sA[l] * 3 + q], v2 = tris[sB[l] * 3 + q];
          if (v1 !== a0 && v1 !== b0) a = v1;
          if (v2 !== a0 && v2 !== b0) b = v2;
        }
        if (a < 0 || b < 0 || a === b) continue;
        const wa = invMass[a], wb = invMass[b];
        const w = wa + wb;
        if (w === 0) continue;
        const dx = xp[a * 3] - xp[b * 3], dy = xp[a * 3 + 1] - xp[b * 3 + 1], dz = xp[a * 3 + 2] - xp[b * 3 + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const d = (brest[l] - len - BEND_SOFT * lamB[l]) / (w + BEND_SOFT);
        lamB[l] += d;
        const f = d / len;
        xp[a * 3] += dx * f * wa; xp[a * 3 + 1] += dy * f * wa; xp[a * 3 + 2] += dz * f * wa;
        xp[b * 3] -= dx * f * wb; xp[b * 3 + 1] -= dy * f * wb; xp[b * 3 + 2] -= dz * f * wb;
      }
    }
  }

  /** One small step. */
  stepOnce(): void {
    const { n, x, v, xp, invMass, s, dt } = this;
    const t = this.step * dt;
    const g = GRAVITY * s.sag;
    // the hands: they start after the delay, ease in, and slow down as the paper is about to give
    const u = t - s.delay;
    if (u > 0) this.pulled += s.pullSpeed * dt * Math.min(1, u / 0.4) * this.slowdown();
    const amount = this.pulled;
    const damp = this.damp;
    const off = new Float32Array(3);
    for (let i = 0; i < n; i++) {
      if (invMass[i] > 0) {
        v[i * 3 + 1] -= g * dt;
        xp[i * 3] = x[i * 3] + v[i * 3] * dt;
        xp[i * 3 + 1] = x[i * 3 + 1] + v[i * 3 + 1] * dt;
        xp[i * 3 + 2] = x[i * 3 + 2] + v[i * 3 + 2] * dt;
      } else if (this.pinOf[i] >= 0) {
        const q = this.pinOf[i];
        handOffset(this.pinKind[q] as 0, s, amount, off);
        xp[i * 3] = this.pinBase[q * 3] + off[0];
        xp[i * 3 + 1] = this.pinBase[q * 3 + 1] + off[1];
        xp[i * 3 + 2] = this.pinBase[q * 3 + 2] + off[2];
      } else { xp[i * 3] = x[i * 3]; xp[i * 3 + 1] = x[i * 3 + 1]; xp[i * 3 + 2] = x[i * 3 + 2]; }
    }
    this.lam.fill(0, 0, this.L);
    this.lamB.fill(0, 0, this.L);
    this.beforeSolve();
    for (let it = 0; it < s.iterations; it++) {
      this.solveEdges();
      this.solveBends();
      this.solveExtra();
    }
    // breaks (and a crack running on within the step)
    this.breakPass();
    for (let i = 0; i < n * 3; i++) {
      v[i] = f32(((xp[i] - x[i]) / dt) * damp);
      x[i] = xp[i];
    }
    this.afterSolve();
    this.step++;
  }

  /**
   * How near a seam is to breaking (1 = about to): how far the two sides of the edge are pulled apart, as a share of what this paper takes
   * there. -1 for a seam that cannot break (a border, a held point). A crack that has started goes on at its tip (the paper there is weaker,
   * and the pull piles up), while a new crack elsewhere needs much more pull (so a pull makes one main rip, and branches come with
   * Raggedness).
   */
  protected seamRatio(l: number, thr: number, nucleate: number): number {
    const { la, lb, sA, sB, brest, strength, invMass, xp: x, torn, tris, bAlive } = this;
    if (sB[l] < 0 || !bAlive[l]) return -1;
    const a0 = la[l], b0 = lb[l];
    if (invMass[a0] === 0 || invMass[b0] === 0) return -1;
    if (this.guard[this.origOf[a0]] || this.guard[this.origOf[b0]]) return -1;
    let a = -1, b = -1;
    for (let q = 0; q < 3; q++) {
      const v1 = tris[sA[l] * 3 + q], v2 = tris[sB[l] * 3 + q];
      if (v1 !== a0 && v1 !== b0) a = v1;
      if (v2 !== a0 && v2 !== b0) b = v2;
    }
    if (a < 0 || b < 0) return -1;
    const len = Math.sqrt((x[a * 3] - x[b * 3]) ** 2 + (x[a * 3 + 1] - x[b * 3 + 1]) ** 2 + (x[a * 3 + 2] - x[b * 3 + 2]) ** 2);
    const tip = this.continuesCrack(a0, b0) || this.continuesCrack(b0, a0);
    // along the built-in tear line the paper is already weakened (a perforation), so a new crack there starts as easily as a running one elsewhere
    const nuc = nucleate + (this.tune.damage - nucleate) * this.onLine[l];
    const r = (len / brest[l] - 1) / (thr * strength[l] * (tip ? this.tune.damage : nuc));
    // a seam the tear front has not reached yet cannot open, but it still counts for how strained the sheet is (the hands wait for the front)
    if (this.gate && !this.gate(l)) { { const g = this.pfU ? r * 0.35 : r; if (g > this.gateWorst) this.gateWorst = g; } return -1; }
    return r;
  }

  /**
   * True when `t` is the tip of a crack (a point that has been torn but whose ring of triangles is still one piece: the crack ends there,
   * it has not gone through) and the seam from `t` to `w` goes on the way the crack was going (within about 60 degrees). Points a crack has
   * gone through (split in two) and seams that turn away are not tips: they take as much pull as any new crack.
   */
  protected continuesCrack(t: number, w: number): boolean {
    if (this.torn[t] <= 0 || t >= this.n0 || this.border[t] || this.vtris[t].length !== this.origFan[t]) return false;
    const { la, lb, sA, sB, tornL, triLink } = this;
    const P = this.sheet.P;
    // the way the crack came in: from the other end of the half-seams torn at this point
    let dx = 0, dy = 0, dz = 0, c = 0;
    for (const tr of this.vtris[t]) {
      for (let e = 0; e < 3; e++) {
        const m = triLink[tr * 3 + e];
        if (!tornL[m] || sB[m] >= 0 || sA[m] < 0) continue;
        const u = la[m] === t ? lb[m] : lb[m] === t ? la[m] : -1;
        if (u < 0) continue;
        const o = this.origOf[u];
        dx += P[t * 3] - P[o * 3]; dy += P[t * 3 + 1] - P[o * 3 + 1]; dz += P[t * 3 + 2] - P[o * 3 + 2]; c++;
      }
    }
    if (!c) return false;
    const ow = this.origOf[w];
    const ex = P[ow * 3] - P[t * 3], ey = P[ow * 3 + 1] - P[t * 3 + 1], ez = P[ow * 3 + 2] - P[t * 3 + 2];
    const dl = len3(dx, dy, dz), el = len3(ex, ey, ez);
    if (dl < 1e-9 || el < 1e-9) return false;
    return (dx * ex + dy * ey + dz * ez) / (dl * el) > CONTINUE_COS;
  }

  /** True when opening seam `l` would cut off a small island of triangles (confetti): fewer than ISLAND triangles that nothing else holds. */
  protected cutsOffScrap(l: number): boolean {
    const { sA, sB, triLink } = this;
    const from = (start: number, target: number): boolean => {
      const seen = new Set<number>([start]);
      const stack = [start];
      while (stack.length) {
        const t = stack.pop()!;
        for (let e = 0; e < 3; e++) {
          const m = triLink[t * 3 + e];
          if (m === l) continue;
          const u = sA[m] === t ? sB[m] : sA[m];
          if (u < 0 || seen.has(u)) continue;
          if (u === target) return false;
          seen.add(u);
          if (seen.size >= ISLAND) return false;
          stack.push(u);
        }
      }
      return true;
    };
    return from(sA[l], sB[l]) || from(sB[l], sA[l]);
  }

  /**
   * One round of breaking: the most strained seams (all of them, or only `only`) over their limit go, nearest-the-limit first so one crack
   * runs on instead of a whole area crumbling. Returns the seams that broke.
   */
  protected breakRound(only: number[] | null, global: boolean): number[] {
    const thr = PAPER_BREAK * this.tune.breakScale * Math.max(0.05, this.s.toughness);
    const nucleate = 1 + (1 - Math.max(0, Math.min(1, this.s.raggedness))) * NUCLEATE;
    const ratio = this.ratio;
    const cand: number[] = [];
    let worst = 0;
    const visit = (l: number) => {
      const r = this.seamRatio(l, thr, nucleate);
      ratio[l] = r;
      if (r > worst) worst = r;
      if (r > 1) cand.push(l);
    };
    if (only) for (const l of only) visit(l);
    else for (let l = 0, L = this.L; l < L; l++) visit(l);
    if (global) { this.rho = (worst > this.gateWorst ? worst : this.gateWorst) * this.tune.rhoScale; this.gateWorst = 0; }
    const out: number[] = [];
    const cut = Math.max(1, this.tune.focus * worst);
    cand.sort((p, q) => ratio[q] - ratio[p] || p - q);
    for (const l of cand) {
      if (ratio[l] < cut || this.sB[l] < 0 || this.L >= this.Lcap) continue;
      if (out.length >= MAX_BREAKS_PER_ROUND) break;
      // a piece that would be only a scrap is left joined unless the pull is far past what the paper takes
      if (this.tune.scrap && ratio[l] < (this.pfNow >= 1 ? SCRAP_BREAK_LATE : SCRAP_BREAK) && this.cutsOffScrap(l)) continue;
      this.tearLink(l);
      out.push(l);
    }
    return out;
  }

  /** The seams near the points a crack just reached. */
  protected seamsNear(torn: number[]): number[] {
    const seen = new Set<number>();
    for (const l of torn) {
      for (const v of [this.la[l], this.lb[l]]) {
        for (const t of this.vtris[v]) for (let e = 0; e < 3; e++) seen.add(this.triLink[t * 3 + e]);
      }
      for (const t of [this.sA[l]]) if (t >= 0) for (let e = 0; e < 3; e++) seen.add(this.triLink[t * 3 + e]);
    }
    return [...seen].sort((a, b) => a - b);
  }

  protected breakPass(): number {
    // the whole sheet is looked over every other small step (a crack runs on within that step)
    let torn = (this.step & 1) === 0 ? this.breakRound(null, true) : [];
    let total = torn.length;
    // a crack runs on within the step: look again only around the points it just reached
    for (let r = 1; r < CRACK_ROUNDS && torn.length; r++) {
      this.solveEdges();
      this.solveBends();
      torn = this.breakRound(this.seamsNear(torn), false);
      total += torn.length;
    }
    return total;
  }

  advance(steps: number): void {
    for (let k = 0; k < steps; k++) this.stepOnce();
  }

  get brokenCount(): number {
    return this.torns;
  }

  /** How far open the first cut is, 0..1: the picture shows its white edge only as the hands open it (a closed slit is just a hairline). */
  slitOpen(): number {
    return Math.max(0, Math.min(1, this.pulled / 0.12));
  }

  snapshot(): PaperSnapshot {
    const { n, L } = this;
    const T = this.tris.length;
    return {
      n, L, step: this.step, torns: this.torns, pulled: this.pulled, rho: this.rho,
      x: this.x.slice(0, n * 3), v: this.v.slice(0, n * 3), pcolor: this.pcolor.slice(0, n * 4), torn: this.torn.slice(0, n),
      tris: this.tris.slice(0, T), triLink: this.triLink.slice(0, T),
      la: this.la.slice(0, L), lb: this.lb.slice(0, L), rest: this.rest.slice(0, L), strength: this.strength.slice(0, L), col: this.col.slice(0, L),
      sA: this.sA.slice(0, L), sB: this.sB.slice(0, L), tornL: this.tornL.slice(0, L), bAlive: this.bAlive.slice(0, L), ratio: this.ratio.slice(0, L), origOf: this.origOf.slice(0, n), onLine: this.onLine.slice(0, L),
    };
  }

  restore(sn: PaperSnapshot): void {
    this.n = sn.n; this.L = sn.L; this.step = sn.step; this.torns = sn.torns; this.pulled = sn.pulled; this.rho = sn.rho;
    this.x.set(sn.x); this.v.set(sn.v); this.pcolor.set(sn.pcolor); this.torn.fill(0); this.torn.set(sn.torn);
    this.tris.set(sn.tris); this.triLink.set(sn.triLink);
    this.la.set(sn.la); this.lb.set(sn.lb); this.rest.set(sn.rest); this.strength.set(sn.strength); this.col.set(sn.col);
    this.sA.fill(-1); this.sB.fill(-1);
    this.sA.set(sn.sA); this.sB.set(sn.sB); this.tornL.fill(0); this.tornL.set(sn.tornL); this.bAlive.fill(0); this.bAlive.set(sn.bAlive); this.ratio.fill(0); this.ratio.set(sn.ratio);
    for (let i = sn.n; i < this.cap; i++) this.invMass[i] = 1;
    for (let i = this.n0; i < this.cap; i++) { this.invMass[i] = 1; this.pinOf[i] = -1; }
    for (let i = 0; i < this.cap; i++) this.origOf[i] = i < this.n0 ? i : 0;
    this.origOf.set(sn.origOf);
    this.onLine.set(sn.onLine);
    this.rebuildLists();
    this.rebuildFans();
  }

  /** The seam links torn open, as the boundary links that tearing made (for the paper edge). */
  tornEdges(): number[] {
    const out: number[] = [];
    for (let l = 0; l < this.L; l++) if (this.tornL[l] && this.sB[l] < 0 && this.sA[l] >= 0) out.push(l);
    return out;
  }

  stats(): { torn: Float32Array; stretch: Float32Array } {
    const n = this.n;
    const torn = this.torn.slice(0, n), stretch = new Float32Array(n).fill(1), c = new Float32Array(n);
    const sum = new Float32Array(n);
    for (let l = 0; l < this.L; l++) {
      const a = this.la[l], b = this.lb[l];
      const len = len3(this.x[a * 3] - this.x[b * 3], this.x[a * 3 + 1] - this.x[b * 3 + 1], this.x[a * 3 + 2] - this.x[b * 3 + 2]);
      const st = len / Math.max(1e-9, this.rest[l]);
      sum[a] += st; sum[b] += st; c[a]++; c[b]++;
    }
    for (let i = 0; i < n; i++) if (c[i] > 0) stretch[i] = sum[i] / c[i];
    return { torn, stretch };
  }
}
