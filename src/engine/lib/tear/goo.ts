/**
 * Tear Apart, Goo: a lump of slime made of particles in 3D, each joined to its neighbours (within about 1.5 gaps) by links, held and
 * pulled only by the hands, gravity and the links. Solved link by link in colour batches (see colourLinks), in small fixed steps.
 *  - Flow: when a link is stretched past its yield, its rest length creeps toward its current length. That is what makes the slime stay
 *    long and thin instead of springing back: strands.
 *  - Snap: a link breaks only when it is longer than Stretchiness times its first length (with a little spread from link to link, and
 *    weaker along "Tear here"). As links snap, the ones left carry more, so a neck thins to a few strands and then goes.
 * Pure TS; the same input gives the same numbers.
 */
import { colourLinks, handOffset, hash01, noise2, planHands, pullAmount, sampleMask, trimmedBox, type TearSim } from './common';
import { buildNearGrid, forEachWithin } from '../points-near';
import type { TearMask, TearSettings, TearSheet } from './types';

const GRAVITY = 2.4;
/** Hanging slime is heavy: its weight is what stretches it. */
const HANG_GRAVITY = 120;
/** A drop that has let go falls faster than the pulled slime droops, so it reads as a drip. */
const DRIP_GRAVITY = 1;
/** How far the rim of a burst lump is pulled out, per unit of pull. */
const BURST_OUT = 2.6;
/** A link is stretched past its yield at this much of its rest length: below it, it springs back. */
const YIELD = 1.3;
/** How fast the rest length follows (per second). */
const FLOW = 40;
const SOFT = 0.12;
/** A link that has flowed to F times its length is softer by F to this power (its cross-section is 1/F as large), up to SOFT_MAX. */
const NECK_SOFT = 3;
/** How far past yield (as a share) the slime flows at the full rate. */
const SHARP = 0.12;
/** How fast slime creeps below its yield: the share of its strain it gives up per second. */
const CREEP = 40;
const SOFT_MAX = 12;
/** A link pulled to this many times its (flowed) rest length snaps at once, whatever it has flowed. */
const ELASTIC_SNAP = 3;
const AIR = 1.4;
/** Links join particles up to this many gaps apart. */
const REACH = 1.5;
/** Without a "Tear here" drawing the slime is a little weaker in the middle (the waist), so it thins there. */
const WAIST = 0.8;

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
  private pinDir: Float32Array;
  /** Hanging: 1 for particles still joined to the held top by live links (they carry the weight), 0 for loose drops. */
  private attached!: Uint8Array;
  private adjStart!: Uint32Array;
  private adj!: Uint32Array;
  private adjLink!: Uint32Array;
  L = 0;
  la!: Uint32Array;
  lb!: Uint32Array;
  rest0!: Float32Array;
  rest!: Float32Array;
  private strength!: Float32Array;
  broken!: Uint8Array;
  private lam!: Float32Array;
  /** How soft each link is now: thinner (more flowed) slime is softer, so a thin part strains more under the same pull and goes on thinning. */
  private soft!: Float32Array;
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
    // the direction the slime is stretched in (-1: in every direction across the picture, for Burst)
    this.axis = s.how === 'hang' ? 1 : s.how === 'burst' ? -1 : 0;
    this.invMass = new Float32Array(this.n);
    const hands = planHands(sheet, s);
    this.pinIdx = Int32Array.from(hands.idx);
    this.pinKind = Uint8Array.from(hands.kind);
    this.pinDir = Float32Array.from(hands.dir);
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
    this.soft = new Float32Array(L).fill(SOFT);
    this.luck = new Float32Array(L);
    // some threads hold on much longer than others: the luck is shared along a thread (a line of particles in the pull direction), with a
    // little per link, so a neck thins to a few long strands instead of letting go all at once
    {
      const ax = s.how === 'hang' ? 1 : s.how === 'burst' ? 2 : 0;
      const u = (ax + 1) % 3, w = (ax + 2) % 3;
      const cellSize = sh.spacing * 1.4;
      for (let l = 0; l < L; l++) {
        const a = la[l], b = lb[l];
        const cu = Math.floor(((P[a * 3 + u] + P[b * 3 + u]) / 2) / cellSize), cw = Math.floor(((P[a * 3 + w] + P[b * 3 + w]) / 2) / cellSize);
        this.luck[l] = 0.82 * hash01(cu * 7919 + cw, s.seed + 31) + 0.18 * hash01(l, s.seed + 32);
      }
    }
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
      else if (s.how === 'hang') str *= 1 - 0.85 * Math.exp(-(((my - (y0 + 0.4 * H)) / (0.1 * H)) ** 2));
      else if (s.how === 'burst') str *= 1 - 0.85 * Math.exp(-((Math.hypot(mx - (x0 + x1) / 2, my - (y0 + y1) / 2) / (0.2 * W)) ** 2));
      else str *= 1 - WAIST * Math.exp(-(((mx - (x0 + x1) / 2) / (0.1 * W)) ** 2));
      this.strength[l] = Math.max(0.2, Math.min(2, str));
    }
    this.rest.set(this.rest0);
    const cnt = new Float32Array(n);
    this.pstr.fill(0);
    for (let l = 0; l < L; l++) { this.pstr[la[l]] += this.strength[l]; this.pstr[lb[l]] += this.strength[l]; cnt[la[l]]++; cnt[lb[l]]++; }
    for (let i = 0; i < n; i++) this.pstr[i] = cnt[i] ? this.pstr[i] / cnt[i] : 1;
    const deg = new Uint32Array(n + 1);
    for (let l = 0; l < L; l++) { deg[la[l] + 1]++; deg[lb[l] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.adjStart = deg;
    this.adj = new Uint32Array(deg[n]);
    this.adjLink = new Uint32Array(deg[n]);
    const fill = deg.slice(0, n);
    for (let l = 0; l < L; l++) { this.adj[fill[la[l]]] = lb[l]; this.adjLink[fill[la[l]]++] = l; this.adj[fill[lb[l]]] = la[l]; this.adjLink[fill[lb[l]]++] = l; }
    this.attached = new Uint8Array(n).fill(1);
    const col = colourLinks(this.la, this.lb, L, n);
    for (let l = 0; l < L; l++) (this.lists[col[l]] ??= []).push(l);
  }

  reset(): void {
    this.x.set(this.sheet.P);
    this.v.fill(0);
    this.rest.set(this.rest0);
    this.soft.fill(SOFT);
    this.flow.fill(1);
    this.broken.fill(0);
    this.step = 0;
    this.snaps = 0;
    this.attached.fill(1);
  }

  get brokenCount(): number {
    return this.snaps;
  }

  stepOnce(): void {
    const { n, x, v, xp, invMass, s, dt } = this;
    const t = this.step * dt;
    const g = GRAVITY * s.sag;
    const gHeavy = s.how === 'hang' ? g * HANG_GRAVITY : g;
    const gLoose = s.how === 'hang' ? g * DRIP_GRAVITY : g;
    const attached = this.attached;
    const amount = pullAmount(s, t);
    const damp = Math.exp(-AIR * dt);
    for (let i = 0; i < n; i++) {
      if (invMass[i] > 0) {
        v[i * 3 + 1] -= (attached[i] ? gHeavy : gLoose) * dt;
        xp[i * 3] = x[i * 3] + v[i * 3] * dt;
        xp[i * 3 + 1] = x[i * 3 + 1] + v[i * 3 + 1] * dt;
        xp[i * 3 + 2] = x[i * 3 + 2] + v[i * 3 + 2] * dt;
      } else { xp[i * 3] = x[i * 3]; xp[i * 3 + 1] = x[i * 3 + 1]; xp[i * 3 + 2] = x[i * 3 + 2]; }
    }
    const off = new Float32Array(3);
    for (let q = 0; q < this.pinIdx.length; q++) {
      const i = this.pinIdx[q];
      if (this.pinKind[q] === 5) {
        off[0] = this.pinDir[q * 2] * amount * BURST_OUT; off[1] = this.pinDir[q * 2 + 1] * amount * BURST_OUT; off[2] = 0;
      } else handOffset(this.pinKind[q] as 0, s, amount, off);
      xp[i * 3] = this.pinBase[q * 3] + off[0];
      xp[i * 3 + 1] = this.pinBase[q * 3 + 1] + off[1];
      xp[i * 3 + 2] = this.pinBase[q * 3 + 2] + off[2];
    }
    this.lam.fill(0);
    const { la, lb, rest, lam, broken, lists, soft } = this;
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
          const sf = soft[l];
          const d = (rest[l] - len - sf * lam[l]) / (w + sf);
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
    if (s.how === 'hang') this.markAttached();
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
      const cur = axis < 0 ? Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1]) : x[a * 3 + axis] - x[b * 3 + axis];
      const at0 = axis < 0 ? Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1]) : P[a * 3 + axis] - P[b * 3 + axis];
      num[a] += cur * at0; num[b] += cur * at0;
      den[a] += at0 * at0; den[b] += at0 * at0;
    }
    for (let i = 0; i < this.n; i++) {
      if (den[i] < 1e-9) continue;
      const lam = Math.max(0.3, Math.min(12, num[i] / den[i]));
      // the weaker the slime around a particle, the sooner it flows: the pull piles up where it is weakest, so a waist forms
      const y = 1 + (YIELD - 1) * this.pstr[i] * this.pstr[i] * (0.9 + 0.1 * tough);
      const f = flow[i];
      const e = lam / f;
      // how fast it flows grows steeply with how far past its yield the slime is strained (so the most strained part runs away: a neck)
      if (e > y) {
        const k = Math.min(1, rate * ((e / y - 1) / SHARP) ** 2);
        flow[i] += (lam / y - f) * k;
      } else if (e > 1) {
        // below its yield it still creeps, slowly, like slime does (this is what makes a heavy lump drip)
        flow[i] += (lam - f) * Math.min(0.5, CREEP * (e - 1) * (e - 1) * dt) * (this.pstr[i] < 0.9 ? 2 : 1);
      } else if (e < 1 / y) {
        const k = Math.min(1, rate * ((1 / (e * y) - 1) / SHARP) ** 2);
        flow[i] += (lam * y - f) * k;
      }
    }
    for (let l = 0; l < this.L; l++) {
      if (broken[l]) continue;
      const a = la[l], b = lb[l];
      const len = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
      const F = (flow[a] + flow[b]) / 2;
      const r0 = rest0[l];
      // the part of the link along the stretch is the part that gets softer when the slime has thinned
      let along: number;
      if (axis < 0) {
        // stretched in x and y, thinner in z (the volume stays)
        const dz = P[a * 3 + 2] - P[b * 3 + 2];
        rest[l] = Math.sqrt(F * F * Math.max(0, r0 * r0 - dz * dz) + (dz * dz) / (F * F * F * F));
        along = 1 - (dz * dz) / (r0 * r0);
      } else {
        const d0 = P[a * 3 + axis] - P[b * 3 + axis];
        rest[l] = Math.sqrt(F * F * d0 * d0 + Math.max(0, r0 * r0 - d0 * d0) / F);
        along = (d0 * d0) / (r0 * r0);
      }
      this.soft[l] = Math.min(SOFT_MAX, SOFT * (1 + (Math.pow(F, NECK_SOFT) - 1) * along));
      if (invMass[a] === 0 || invMass[b] === 0) continue;
      if (len > r0 * (1.3 + (snap - 1.3) * (0.65 + 0.35 * strength[l] * strength[l]) * (0.8 + 3 * this.luck[l] ** 2)) || len > rest[l] * ELASTIC_SNAP) { broken[l] = 1; this.snaps++; }
    }
  }

  /** Hanging: which particles are still joined to the held top through live links. Loose drops fall at ordinary speed. */
  private markAttached(): void {
    const { attached, adjStart, adj, adjLink, broken, invMass, n } = this;
    attached.fill(0);
    const stack: number[] = [];
    for (let i = 0; i < n; i++) if (invMass[i] === 0 && this.sheet.present[i]) { attached[i] = 1; stack.push(i); }
    while (stack.length) {
      const i = stack.pop()!;
      for (let k = adjStart[i]; k < adjStart[i + 1]; k++) {
        const j = adj[k];
        if (attached[j] || broken[adjLink[k]]) continue;
        attached[j] = 1;
        stack.push(j);
      }
    }
  }

  advance(steps: number): void {
    for (let k = 0; k < steps; k++) this.stepOnce();
  }

  /** x, y bounds of the slime now, leaving out the loosest 2.5% at each end (a stray drip does not pull the picture around): x0 y0 x1 y1. */
  liveBox(): [number, number, number, number] {
    return trimmedBox(this.x, this.n, this.sheet.present, 0.025);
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
    if (this.s.how === 'hang') this.markAttached(); else this.attached.fill(1);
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
