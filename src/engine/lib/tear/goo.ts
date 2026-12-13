/**
 * Tear Apart, Goo: a lump of slime made of particles in 3D, each joined to its neighbours (within about 1.5 gaps) by links, held and
 * pulled only by the hands, gravity and the links. Solved link by link in colour batches (see colourLinks), in small fixed steps.
 *  - Flow: when a link is stretched past its yield, its rest length creeps toward its current length. That is what makes the slime stay
 *    long and thin instead of springing back: strands.
 *  - Snap: a link breaks only when it is longer than Stretchiness times its first length (with a little spread from link to link, and
 *    weaker along "Tear here"). As links snap, the ones left carry more, so a neck thins to a few strands and then goes.
 * Pure TS; the same input gives the same numbers.
 */
import { colourLinks, handOffset, hash01, noise2, planHands, pullAmount, sampleMask, type TearSim } from './common';
import { buildNearGrid, forEachWithin } from '../points-near';
import type { TearMask, TearSettings, TearSheet } from './types';

const GRAVITY = 2.4;
/** A link is stretched past its yield at this much of its rest length: below it, it springs back. */
const YIELD = 1.1;
/** How fast the rest length follows (per second). */
const FLOW = 14;
const SOFT = 0.12;
/** A link pulled to this many times its (flowed) rest length snaps at once, whatever it has flowed. */
const ELASTIC_SNAP = 2.2;
const AIR = 1.4;
/** Links join particles up to this many gaps apart. */
const REACH = 1.5;
/** Without a "Tear here" drawing the slime is a little weaker in the middle (the waist), so it thins there. */
const WAIST = 0.5;

const f32 = Math.fround;

export interface GooSnapshot {
  x: Float32Array;
  v: Float32Array;
  rest: Float32Array;
  flow: Float32Array;
  broken: Uint8Array;
  step: number;
  snaps: number;
}

export class GooSolver implements TearSim {
  readonly material = 'goo';
  readonly n: number;
  step = 0;
  snaps = 0;
  x: Float32Array;
  v: Float32Array;
  private xp: Float32Array;
  private invMass: Float32Array;
  private pinIdx: Int32Array;
  private pinBase: Float32Array;
  private pinKind: Uint8Array;
  L = 0;
  la!: Uint32Array;
  lb!: Uint32Array;
  rest0!: Float32Array;
  rest!: Float32Array;
  private strength!: Float32Array;
  broken!: Uint8Array;
  private lam!: Float32Array;
  private lists: number[][] = [];
  /** How much longer (and thinner across) the slime has flowed around each particle; 1 = not at all. */
  flow: Float32Array;
  private pstr: Float32Array;
  /** A fixed number 0..1 per link: some links hold on longer than others, so the slime thins to a few strands before it lets go. */
  private luck!: Float32Array;
  private num: Float32Array;
  private den: Float32Array;
  private axis: number;
  readonly dt: number;

  constructor(readonly sheet: TearSheet, readonly s: TearSettings, mask: TearMask | null = null) {
    this.n = sheet.count;
    this.dt = 1 / (Math.max(1, s.fps) * Math.max(1, s.substeps));
    this.x = new Float32Array(this.n * 3);
    this.v = new Float32Array(this.n * 3);
    this.xp = new Float32Array(this.n * 3);
    this.flow = new Float32Array(this.n).fill(1);
    this.num = new Float32Array(this.n);
    this.pstr = new Float32Array(this.n).fill(1);
    this.den = new Float32Array(this.n);
    this.axis = s.how === 'hang' ? 1 : s.how === 'burst' ? 2 : 0;
    this.invMass = new Float32Array(this.n);
    const hands = planHands(sheet, s);
    this.pinIdx = Int32Array.from(hands.idx);
    this.pinKind = Uint8Array.from(hands.kind);
    this.pinBase = new Float32Array(hands.idx.length * 3);
    const pinned = new Uint8Array(this.n);
    hands.idx.forEach((i, q) => { this.pinBase.set(sheet.P.subarray(i * 3, i * 3 + 3), q * 3); pinned[i] = 1; });
    for (let i = 0; i < this.n; i++) this.invMass[i] = sheet.present[i] && !pinned[i] ? 1 : 0;
    this.buildLinks(mask);
    this.reset();
  }

  private buildLinks(mask: TearMask | null): void {
    const { sheet: sh, n, s } = this;
    const P = sh.P;
    const reach = sh.spacing * REACH;
    const g = buildNearGrid(P, n, reach);
    const la: number[] = [], lb: number[] = [];
    for (let i = 0; i < n; i++) {
      forEachWithin(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], reach, (j) => { if (j > i) { la.push(i); lb.push(j); } });
    }
    const L = la.length;
    this.L = L;
    this.la = Uint32Array.from(la);
    this.lb = Uint32Array.from(lb);
    this.rest0 = new Float32Array(L);
    this.rest = new Float32Array(L);
    this.strength = new Float32Array(L);
    this.broken = new Uint8Array(L);
    this.lam = new Float32Array(L);
    this.luck = new Float32Array(L);
    for (let l = 0; l < L; l++) this.luck[l] = hash01(l, s.seed + 31);
    const [x0, y0, , x1, y1] = sh.box;
    const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
    const freq = 1 / (sh.spacing * 3);
    for (let l = 0; l < L; l++) {
      const a = la[l], b = lb[l];
      this.rest0[l] = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, mz = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      const smooth = noise2(mx * freq + mz * freq * 0.7, my * freq, s.seed) * 2 - 1;
      let str = 1 + 0.16 * smooth + 0.1 * (hash01(l, s.seed) * 2 - 1);
      if (mask) str *= 1.2 - 0.85 * sampleMask(mask, (mx - x0) / W, (y1 - my) / H);
      else if (s.how === 'hang') str *= 1 - WAIST * Math.exp(-(((my - (y0 + y1) / 2 - 0.1 * H) / (0.16 * H)) ** 2));
      else if (s.how !== 'burst') str *= 1 - WAIST * Math.exp(-(((mx - (x0 + x1) / 2) / (0.14 * W)) ** 2));
      this.strength[l] = Math.max(0.2, Math.min(2, str));
    }
    this.rest.set(this.rest0);
    const cnt = new Float32Array(n);
    this.pstr.fill(0);
    for (let l = 0; l < L; l++) { this.pstr[la[l]] += this.strength[l]; this.pstr[lb[l]] += this.strength[l]; cnt[la[l]]++; cnt[lb[l]]++; }
    for (let i = 0; i < n; i++) this.pstr[i] = cnt[i] ? this.pstr[i] / cnt[i] : 1;
    const col = colourLinks(this.la, this.lb, L, n);
    for (let l = 0; l < L; l++) (this.lists[col[l]] ??= []).push(l);
  }

  reset(): void {
    this.x.set(this.sheet.P);
    this.v.fill(0);
    this.rest.set(this.rest0);
    this.flow.fill(1);
    this.broken.fill(0);
    this.step = 0;
    this.snaps = 0;
  }

  get brokenCount(): number {
    return this.snaps;
  }

  stepOnce(): void {
    const { n, x, v, xp, invMass, s, dt } = this;
    const t = this.step * dt;
    const g = GRAVITY * s.sag;
    const amount = pullAmount(s, t);
    const damp = Math.exp(-AIR * dt);
    for (let i = 0; i < n; i++) {
      if (invMass[i] > 0) {
        v[i * 3 + 1] -= g * dt;
        xp[i * 3] = x[i * 3] + v[i * 3] * dt;
        xp[i * 3 + 1] = x[i * 3 + 1] + v[i * 3 + 1] * dt;
        xp[i * 3 + 2] = x[i * 3 + 2] + v[i * 3 + 2] * dt;
      } else { xp[i * 3] = x[i * 3]; xp[i * 3 + 1] = x[i * 3 + 1]; xp[i * 3 + 2] = x[i * 3 + 2]; }
    }
    const off = new Float32Array(3);
    for (let q = 0; q < this.pinIdx.length; q++) {
      const i = this.pinIdx[q];
      handOffset(this.pinKind[q] as 0, s, amount, off);
      xp[i * 3] = this.pinBase[q * 3] + off[0];
      xp[i * 3 + 1] = this.pinBase[q * 3 + 1] + off[1];
      xp[i * 3 + 2] = this.pinBase[q * 3 + 2] + off[2];
    }
    this.lam.fill(0);
    const { la, lb, rest, lam, broken, lists } = this;
    for (let it = 0; it < s.iterations; it++) {
      for (let c = 0; c < lists.length; c++) {
        const list = lists[c];
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const l = list[k];
          if (broken[l]) continue;
          const a = la[l], b = lb[l];
          const wa = invMass[a], wb = invMass[b];
          const w = wa + wb;
          if (w === 0) continue;
          const dx = xp[a * 3] - xp[b * 3], dy = xp[a * 3 + 1] - xp[b * 3 + 1], dz = xp[a * 3 + 2] - xp[b * 3 + 2];
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
          const d = (rest[l] - len - SOFT * lam[l]) / (w + SOFT);
          lam[l] += d;
          const f = d / len;
          xp[a * 3] += dx * f * wa; xp[a * 3 + 1] += dy * f * wa; xp[a * 3 + 2] += dz * f * wa;
          xp[b * 3] -= dx * f * wb; xp[b * 3 + 1] -= dy * f * wb; xp[b * 3 + 2] -= dz * f * wb;
        }
      }
    }
    for (let i = 0; i < n * 3; i++) {
      v[i] = f32(((xp[i] - x[i]) / dt) * damp);
      x[i] = xp[i];
    }
    this.flowAndSnap();
    this.step++;
  }

  /**
   * Flow and snap. Slime keeps its volume: when a stretch has gone past its yield, the slime has flowed, and what it flowed into is the
   * new rest shape (longer along the pull, thinner across it, `flow[i]` is how much longer around particle i). Link rest lengths follow
   * that shape, so a stretched region stays long AND gets thinner (strands) instead of springing back. A link that got too long snaps.
   */
  private flowAndSnap(): void {
    const { la, lb, rest, rest0, broken, strength, x, dt, flow, num, den, axis, invMass } = this;
    const P = this.sheet.P;
    const snap = Math.max(1.2, this.s.stretchiness);
    const tough = Math.max(0.2, this.s.toughness);
    const rate = Math.min(1, (FLOW * dt) / tough);
    num.fill(0);
    den.fill(0);
    for (let l = 0; l < this.L; l++) {
      if (broken[l]) continue;
      const a = la[l], b = lb[l];
      const cur = x[a * 3 + axis] - x[b * 3 + axis], at0 = P[a * 3 + axis] - P[b * 3 + axis];
      num[a] += cur * at0; num[b] += cur * at0;
      den[a] += at0 * at0; den[b] += at0 * at0;
    }
    for (let i = 0; i < this.n; i++) {
      if (den[i] < 1e-9) continue;
      const lam = Math.max(0.3, Math.min(12, num[i] / den[i]));
      // the weaker the slime around a particle, the sooner it flows: the pull piles up where it is weakest, so a waist forms
      const y = 1 + (YIELD - 1) * this.pstr[i] * this.pstr[i] * (0.9 + 0.1 * tough);
      const f = flow[i];
      if (lam > f * y) flow[i] += (lam / y - f) * rate;
      else if (lam < f / y) flow[i] += (lam * y - f) * rate;
    }
    for (let l = 0; l < this.L; l++) {
      if (broken[l]) continue;
      const a = la[l], b = lb[l];
      const len = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
      const F = (flow[a] + flow[b]) / 2;
      const d0 = P[a * 3 + axis] - P[b * 3 + axis];
      const r0 = rest0[l];
      rest[l] = Math.sqrt(F * F * d0 * d0 + Math.max(0, r0 * r0 - d0 * d0) / F);
      if (invMass[a] === 0 || invMass[b] === 0) continue;
      if (len > r0 * (1.3 + (snap - 1.3) * (0.65 + 0.35 * strength[l] * strength[l]) * (0.45 + 1.1 * this.luck[l])) || len > rest[l] * ELASTIC_SNAP) { broken[l] = 1; this.snaps++; }
    }
  }

  advance(steps: number): void {
    for (let k = 0; k < steps; k++) this.stepOnce();
  }

  /** How far link `l` is stretched (1 = at its first length). */
  elongation(l: number): number {
    const a = this.la[l], b = this.lb[l];
    const len = Math.hypot(this.x[a * 3] - this.x[b * 3], this.x[a * 3 + 1] - this.x[b * 3 + 1], this.x[a * 3 + 2] - this.x[b * 3 + 2]);
    return len / this.rest0[l];
  }

  snapshot(): GooSnapshot {
    return { x: this.x.slice(), v: this.v.slice(), rest: this.rest.slice(), flow: this.flow.slice(), broken: this.broken.slice(), step: this.step, snaps: this.snaps };
  }

  restore(sn: GooSnapshot): void {
    this.x.set(sn.x); this.v.set(sn.v); this.rest.set(sn.rest); this.flow.set(sn.flow); this.broken.set(sn.broken); this.step = sn.step; this.snaps = sn.snaps;
  }

  stats(): { torn: Float32Array; stretch: Float32Array } {
    const n = this.n;
    const torn = new Float32Array(n), stretch = new Float32Array(n).fill(1);
    const c = new Float32Array(n), b = new Float32Array(n), sum = new Float32Array(n), live = new Float32Array(n);
    for (let l = 0; l < this.L; l++) {
      const a = this.la[l], z = this.lb[l];
      c[a]++; c[z]++;
      if (this.broken[l]) { b[a]++; b[z]++; continue; }
      const e = this.elongation(l);
      sum[a] += e; sum[z] += e; live[a]++; live[z]++;
    }
    for (let i = 0; i < n; i++) {
      if (live[i] > 0) stretch[i] = sum[i] / live[i];
      torn[i] = c[i] ? b[i] / c[i] : 0;
    }
    return { torn, stretch };
  }
}
