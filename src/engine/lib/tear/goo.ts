/**
 * Tear Apart, Goo: a lump of slime made of particles in 3D, each joined to its neighbours (within about 1.5 gaps) by links, held and
 * pulled only by the hands, gravity and the links. Solved link by link in colour batches (see colourLinks), in small fixed steps.
 *  - Flow: slime that is strained past its yield keeps the new shape. Around every particle the pull is measured as how its ring of
 *    neighbours has changed shape (no fixed direction: a pull along a diagonal, or a wired shape, works the same). That change, with its
 *    volume kept (longer means thinner across), is slowly taken over as the particle's own "rest shape", and every link's rest length
 *    follows it. So a stretched part stays long and gets thin instead of springing back: strands. Thin parts are softer, so they take
 *    the next pull and thin more: a neck.
 *  - Snap: a link breaks only when it is longer than Stretchiness times its first length (with a little spread from link to link, and
 *    weaker along "Tear here"). As links snap, the ones left carry more, so a neck thins to a few strands and then goes.
 * Pure TS, only + - * / and sqrt in the per-step maths (see expNeg), so the same input gives the same numbers on every device.
 */
import { cbrtPos, colourLinks, expNeg, handOffset, hash01, len3, noise2, planHands, pullAmount, sampleMask, trimmedBox, type TearSim } from './common';
import { buildNearGrid, forEachWithin } from '../points-near';
import type { TearMask, TearSettings, TearSheet } from './types';

/** Gravity at Sag = 1 (scene units per second squared). */
const GRAVITY = 130;
/** A link is strained past its yield at this much of its rest length: below it, it springs back. */
const YIELD = 1.15;
/** How fast the rest shape follows (per second). */
const FLOW = 30;
const SOFT = 0.12;
/** A link that has flowed to F times its length is softer by F cubed (its cross-section is 1/F as large), up to SOFT_MAX. */
const SOFT_MAX = 12;
/** How fast slime creeps below its yield: the share of its strain it gives up per second. */
const CREEP = 2;
/** A link pulled to this many times its (flowed) rest length snaps at once, whatever it has flowed. */
const ELASTIC_SNAP = 2;
const AIR = 1.4;
/** Links join particles up to this many gaps apart. */
const REACH = 1.5;
/** Without a "Tear here" drawing the slime is a little weaker in the middle (the waist), so it thins there. */
const WAIST = 0.8;
/** Next to a grip the slime is firmer: up to 1 + GRIP_BOOST times, fading to normal over this share of the lump's size. */
const GRIP_REACH = 0.15;
const GRIP_BOOST = 2;
/** A link's rest length is at most this much more than its length. */
const SLACK = 1.3;
/** The rest length of a link is kept between these shares of its first length. */
const REST_MIN = 0.3;
const REST_MAX = 12;
/** How much of the identity the neighbourhood shape is mixed with (a share of a typical gap squared), so a particle with few links stays sane. */
const REG = 0.1;
const LUCKA = 0.8;
const LUCKB = 1.2;
/** Surface tension: slime that has flowed pulls its neighbours together (a share of the way to their middle per step, times how drawn out it is), so a thinning part keeps thinning into a neck and a thread. */
const COHESION = 1;
/** The most surface tension moves a particle in a step: this many times what gravity (at Sag 1) moves a falling particle in its first step. Less than the weight of a hanging lump, so a hanging lump is never held up by it. */
const COH_MAX = 10;

const f32 = Math.fround;

export interface GooSnapshot {
  x: Float32Array;
  v: Float32Array;
  /** What the slime has flowed into: the rest shape of each particle, and what follows from it. */
  shape: Float32Array;
  rest: Float32Array;
  soft: Float32Array;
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
  soft!: Float32Array;
  private lists: number[][] = [];
  /** The rest shape of the slime around each particle: a symmetric 3x3 (xx xy xz yy yz zz), the identity = not flowed. A link's rest length is the root of d0 C d0. Volume is kept: det = 1. */
  shape: Float32Array;
  private pstr: Float32Array;
  /** A fixed number 0..1 per link: some links hold on longer than others, so the slime thins to a few strands before it lets go. */
  private luck!: Float32Array;
  private yieldAt: Float32Array;
  private cohD: Float32Array;
  private readonly off = new Float32Array(3);
  readonly dt: number;
  private readonly damp: number;

  constructor(readonly sheet: TearSheet, readonly s: TearSettings, mask: TearMask | null = null) {
    this.n = sheet.count;
    this.dt = 1 / (Math.max(1, s.fps) * Math.max(1, s.substeps));
    this.damp = expNeg(AIR * this.dt);
    this.x = new Float32Array(this.n * 3);
    this.v = new Float32Array(this.n * 3);
    this.xp = new Float32Array(this.n * 3);
    this.shape = new Float32Array(this.n * 6);
    this.pstr = new Float32Array(this.n).fill(1);
    this.yieldAt = new Float32Array(this.n);
    this.cohD = new Float32Array(this.n * 3);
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
    this.soft = new Float32Array(L).fill(SOFT);
    this.luck = new Float32Array(L);
    // some threads hold on much longer than others: the luck is shared along a thread (a line of particles in the pull direction), with a
    // little per link, so a neck thins to a few long strands instead of letting go all at once
    {
      const ax = s.how === 'hang' ? 1 : 0;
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
    // how far each link is from the nearest grip, as a share of the lump: the slime next to a grip is held firmer, so the neck (not the grip) gives
    const hx: number[] = [];
    for (let q = 0; q < this.pinIdx.length; q++) { const i = this.pinIdx[q]; hx.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    const size = Math.max(W, H);
    const gripReach = GRIP_REACH * size;
    for (let l = 0; l < L; l++) {
      const a = la[l], b = lb[l];
      this.rest0[l] = len3(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, mz = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      const smooth = noise2(mx * freq + mz * freq * 0.7, my * freq, s.seed) * 2 - 1;
      let str = 1 + 0.16 * smooth + 0.1 * (hash01(l, s.seed) * 2 - 1);
      if (mask) str *= 1.2 - 0.85 * sampleMask(mask, (mx - x0) / W, (y1 - my) / H);
      else if (s.how === 'hang') { const q = (my - (y0 + 0.5 * H)) / (0.15 * H); str *= 1 - 0.85 * expNeg(q * q); }
      else { const q = (mx - (x0 + x1) / 2) / (0.1 * W); str *= 1 - WAIST * expNeg(q * q); }
      let near = 1e9;
      for (let q = 0; q < hx.length; q += 3) { const d = len3(hx[q] - mx, hx[q + 1] - my, hx[q + 2] - mz); if (d < near) near = d; }
      if (near < gripReach) { const k = 1 - near / gripReach; str *= 1 + GRIP_BOOST * k * k * (3 - 2 * k); }
      this.strength[l] = Math.max(0.2, Math.min(4, str));
    }
    this.rest.set(this.rest0);
    const cnt = new Float32Array(n);
    this.pstr.fill(0);
    for (let l = 0; l < L; l++) { this.pstr[la[l]] += this.strength[l]; this.pstr[lb[l]] += this.strength[l]; cnt[la[l]]++; cnt[lb[l]]++; }
    for (let i = 0; i < n; i++) this.pstr[i] = cnt[i] ? this.pstr[i] / cnt[i] : 1;
    const tough = Math.max(0.2, s.toughness);
    for (let i = 0; i < n; i++) this.yieldAt[i] = 1 + (YIELD - 1) * this.pstr[i] * this.pstr[i] * (0.9 + 0.1 * tough);
    const deg = new Uint32Array(n + 1);
    for (let l = 0; l < L; l++) { deg[la[l] + 1]++; deg[lb[l] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.adjStart = deg;
    this.adj = new Uint32Array(deg[n]);
    this.adjLink = new Uint32Array(deg[n]);
    const fill = deg.slice(0, n);
    for (let l = 0; l < L; l++) { this.adj[fill[la[l]]] = lb[l]; this.adjLink[fill[la[l]]++] = l; this.adj[fill[lb[l]]] = la[l]; this.adjLink[fill[lb[l]]++] = l; }
    const col = colourLinks(this.la, this.lb, L, n);
    for (let l = 0; l < L; l++) (this.lists[col[l]] ??= []).push(l);
  }

  private identity(): void {
    const sh = this.shape;
    sh.fill(0);
    for (let i = 0; i < this.n; i++) { sh[i * 6] = 1; sh[i * 6 + 3] = 1; sh[i * 6 + 5] = 1; }
  }

  reset(): void {
    this.x.set(this.sheet.P);
    this.v.fill(0);
    this.rest.set(this.rest0);
    this.soft.fill(SOFT);
    this.identity();
    this.broken.fill(0);
    this.step = 0;
    this.snaps = 0;
  }

  get brokenCount(): number {
    return this.snaps;
  }

  stepOnce(): void {
    const { n, x, v, xp, invMass, s, dt, off } = this;
    const t = this.step * dt;
    const g = GRAVITY * s.sag;
    const amount = pullAmount(s, t);
    const damp = this.damp;
    for (let i = 0; i < n; i++) {
      if (invMass[i] > 0) {
        v[i * 3 + 1] -= g * dt;
        xp[i * 3] = x[i * 3] + v[i * 3] * dt;
        xp[i * 3 + 1] = x[i * 3 + 1] + v[i * 3 + 1] * dt;
        xp[i * 3 + 2] = x[i * 3 + 2] + v[i * 3 + 2] * dt;
      } else { xp[i * 3] = x[i * 3]; xp[i * 3 + 1] = x[i * 3 + 1]; xp[i * 3 + 2] = x[i * 3 + 2]; }
    }
    for (let q = 0; q < this.pinIdx.length; q++) {
      const i = this.pinIdx[q];
      handOffset(this.pinKind[q] as 0, s, amount, off);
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
    this.cohesion();
    for (let i = 0; i < n * 3; i++) {
      v[i] = f32(((xp[i] - x[i]) / dt) * damp);
      x[i] = xp[i];
    }
    this.flowAndSnap();
    this.step++;
  }

  /** Surface tension: each particle that has flowed moves toward the middle of its live neighbours (all moves are worked out first, then applied). */
  private cohesion(): void {
    const { n, xp, shape, adjStart, adj, adjLink, broken, invMass, cohD } = this;
    const cmax = COH_MAX * GRAVITY * this.dt * this.dt;
    for (let i = 0; i < n; i++) {
      cohD[i * 3] = 0; cohD[i * 3 + 1] = 0; cohD[i * 3 + 2] = 0;
      if (invMass[i] === 0) continue;
      const o = i * 6;
      const drawn = (shape[o] + shape[o + 3] + shape[o + 5]) / 3 - 1;
      if (drawn <= 0.02) continue;
      let sx = 0, sy = 0, sz = 0, c = 0;
      for (let k = adjStart[i]; k < adjStart[i + 1]; k++) {
        if (broken[adjLink[k]]) continue;
        const j = adj[k];
        sx += xp[j * 3]; sy += xp[j * 3 + 1]; sz += xp[j * 3 + 2]; c++;
      }
      if (!c) continue;
      const f = COHESION * Math.min(1, drawn);
      let cx = (sx / c - xp[i * 3]) * f, cy = (sy / c - xp[i * 3 + 1]) * f, cz = (sz / c - xp[i * 3 + 2]) * f;
      // a pull of bounded strength (less than the weight of the slime), so a hanging lump is never held up by it
      const cl = len3(cx, cy, cz);
      if (cl > cmax) { const k = cmax / cl; cx *= k; cy *= k; cz *= k; }
      cohD[i * 3] = cx; cohD[i * 3 + 1] = cy; cohD[i * 3 + 2] = cz;
    }
    for (let i = 0; i < n * 3; i++) xp[i] += cohD[i];
  }

  /**
   * Flow and snap. Around each particle, the ring of live neighbours is compared with how it was at the start: the best-fitting 3x3
   * change of shape F (least squares, a little mixed with "no change" so a particle with few links stays sane). When the strain on the
   * particle's links (length over rest length) is past its yield, its rest shape moves toward F with the volume kept (longer is thinner
   * across): the slime has flowed. Link rest lengths are the rest shape applied to the link's first vector (the mean of its two ends), so
   * a stretched region stays long AND gets thinner. A link that got too long snaps.
   */
  private flowAndSnap(): void {
    const { la, lb, rest, rest0, broken, strength, x, dt, shape, adjStart, adj, adjLink, invMass, soft, yieldAt, pstr } = this;
    const P = this.sheet.P;
    const snap = Math.max(1.2, this.s.stretchiness);
    const tough = Math.max(0.2, this.s.toughness);
    const rate = Math.min(1, (FLOW * dt) / tough);
    const reg = REG * this.sheet.spacing * this.sheet.spacing;
    for (let i = 0; i < this.n; i++) {
      const s0 = adjStart[i], s1 = adjStart[i + 1];
      // A = sum d0 d0^T, M = sum d d0^T over live links; and the strongest stretch / squeeze of the links
      let a00 = reg, a01 = 0, a02 = 0, a11 = reg, a12 = 0, a22 = reg;
      let m00 = reg, m01 = 0, m02 = 0, m10 = 0, m11 = reg, m12 = 0, m20 = 0, m21 = 0, m22 = reg;
      let emax = 0, emin = 1e9, live = 0;
      const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
      const xi = x[i * 3], yi = x[i * 3 + 1], zi = x[i * 3 + 2];
      for (let k = s0; k < s1; k++) {
        const l = adjLink[k];
        if (broken[l]) continue;
        const j = adj[k];
        const bx = P[j * 3] - px, by = P[j * 3 + 1] - py, bz = P[j * 3 + 2] - pz;
        const cx = x[j * 3] - xi, cy = x[j * 3 + 1] - yi, cz = x[j * 3 + 2] - zi;
        a00 += bx * bx; a01 += bx * by; a02 += bx * bz; a11 += by * by; a12 += by * bz; a22 += bz * bz;
        m00 += cx * bx; m01 += cx * by; m02 += cx * bz;
        m10 += cy * bx; m11 += cy * by; m12 += cy * bz;
        m20 += cz * bx; m21 += cz * by; m22 += cz * bz;
        const e = Math.sqrt(cx * cx + cy * cy + cz * cz) / rest[l];
        if (e > emax) emax = e;
        if (e < emin) emin = e;
        live++;
      }
      if (!live) continue;
      // runaway thinning: the more a part has been drawn out, the thinner it is and the less it takes to move it further, so the thinnest part of a neck gives first
      const so = i * 6;
      const drawn2 = Math.max(1, (shape[so] + shape[so + 3] + shape[so + 5]) / 3);
      const yl = 1 + (yieldAt[i] - 1) / drawn2;
      let amt = 0;
      if (emax > yl) {
        // past its yield the slime flows at a steady rate (its thickness), faster the further past (so the most strained part runs away: a neck)
        amt = Math.min(1, rate * (1 - yl / emax));
      } else if (emax > 1) {
        // below its yield it still creeps, slowly, like slime does (this is what makes a heavy lump drip)
        amt = Math.min(0.5, CREEP * dt * (emax - 1)) * (pstr[i] < 0.9 ? 2 : 1);
      }
      if (emin * yl < 1) amt = Math.max(amt, Math.min(1, rate * (1 - emin * yl)));
      if (amt <= 0) continue;
      // thinner, weaker slime runs more easily (and the firm slime next to a grip hardly at all): the flow follows the strength, so a weak band takes all the stretch
      const ps = Math.max(0.3, pstr[i]);
      amt = Math.min(1, amt / (ps * ps));
      // F = M A^-1 (A is symmetric): the inverse by cofactors
      const c00 = a11 * a22 - a12 * a12, c01 = a02 * a12 - a01 * a22, c02 = a01 * a12 - a02 * a11;
      const det = a00 * c00 + a01 * c01 + a02 * c02;
      if (!(det > 1e-12)) continue;
      const c11 = a00 * a22 - a02 * a02, c12 = a01 * a02 - a00 * a12, c22 = a00 * a11 - a01 * a01;
      const id = 1 / det;
      const i00 = c00 * id, i01 = c01 * id, i02 = c02 * id, i11 = c11 * id, i12 = c12 * id, i22 = c22 * id;
      const f00 = m00 * i00 + m01 * i01 + m02 * i02, f01 = m00 * i01 + m01 * i11 + m02 * i12, f02 = m00 * i02 + m01 * i12 + m02 * i22;
      const f10 = m10 * i00 + m11 * i01 + m12 * i02, f11 = m10 * i01 + m11 * i11 + m12 * i12, f12 = m10 * i02 + m11 * i12 + m12 * i22;
      const f20 = m20 * i00 + m21 * i01 + m22 * i02, f21 = m20 * i01 + m21 * i11 + m22 * i12, f22 = m20 * i02 + m21 * i12 + m22 * i22;
      const dF = f00 * (f11 * f22 - f12 * f21) - f01 * (f10 * f22 - f12 * f20) + f02 * (f10 * f21 - f11 * f20);
      if (!(dF > 1e-4)) continue;
      // the stretch part only (F^T F, no turning), with the volume kept
      const cb = cbrtPos(dF);
      const nrm = 1 / (cb * cb);
      const k00 = (f00 * f00 + f10 * f10 + f20 * f20) * nrm, k01 = (f00 * f01 + f10 * f11 + f20 * f21) * nrm, k02 = (f00 * f02 + f10 * f12 + f20 * f22) * nrm;
      const k11 = (f01 * f01 + f11 * f11 + f21 * f21) * nrm, k12 = (f01 * f02 + f11 * f12 + f21 * f22) * nrm, k22 = (f02 * f02 + f12 * f12 + f22 * f22) * nrm;
      const o = i * 6;
      shape[o] += (k00 - shape[o]) * amt; shape[o + 1] += (k01 - shape[o + 1]) * amt; shape[o + 2] += (k02 - shape[o + 2]) * amt;
      shape[o + 3] += (k11 - shape[o + 3]) * amt; shape[o + 4] += (k12 - shape[o + 4]) * amt; shape[o + 5] += (k22 - shape[o + 5]) * amt;
    }
    for (let l = 0; l < this.L; l++) {
      if (broken[l]) continue;
      const a = la[l], b = lb[l];
      const len = len3(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
      const r0 = rest0[l];
      const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2];
      const oa = a * 6, ob = b * 6;
      const c0 = shape[oa] + shape[ob], c1 = shape[oa + 1] + shape[ob + 1], c2 = shape[oa + 2] + shape[ob + 2];
      const c3 = shape[oa + 3] + shape[ob + 3], c4 = shape[oa + 4] + shape[ob + 4], c5 = shape[oa + 5] + shape[ob + 5];
      let r = Math.sqrt(0.5 * Math.max(0, c0 * dx * dx + c3 * dy * dy + c5 * dz * dz + 2 * (c1 * dx * dy + c2 * dx * dz + c4 * dy * dz)));
      if (r < REST_MIN * r0) r = REST_MIN * r0; else if (r > REST_MAX * r0) r = REST_MAX * r0;
      // slime does not hold a slack longer than it is drawn: a link is never more than a little longer than it needs to be (it is not springy beyond that), so the weight hangs on every strand that is drawn out
      if (r > len * SLACK && r > r0) r = Math.max(r0, len * SLACK);
      rest[l] = r;
      // a link that has been drawn out is thinner (the volume is kept) and so softer
      const F = r / r0;
      const sw = strength[l] < 1 ? 1 / strength[l] : 1;
      soft[l] = Math.min(SOFT_MAX, SOFT * sw * (F > 1 ? F * F * F : 1));
      if (invMass[a] === 0 || invMass[b] === 0) continue;
      if (len > r0 * (1.3 + (snap - 1.3) * (0.65 + 0.35 * Math.min(1.3, strength[l]) ** 2) * (LUCKA + LUCKB * this.luck[l] * this.luck[l])) || len > r * ELASTIC_SNAP) { broken[l] = 1; this.snaps++; }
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
    return len3(this.x[a * 3] - this.x[b * 3], this.x[a * 3 + 1] - this.x[b * 3 + 1], this.x[a * 3 + 2] - this.x[b * 3 + 2]) / this.rest0[l];
  }

  snapshot(): GooSnapshot {
    return { x: this.x.slice(), v: this.v.slice(), shape: this.shape.slice(), rest: this.rest.slice(), soft: this.soft.slice(), broken: this.broken.slice(), step: this.step, snaps: this.snaps };
  }

  restore(sn: GooSnapshot): void {
    this.x.set(sn.x); this.v.set(sn.v); this.shape.set(sn.shape); this.rest.set(sn.rest); this.soft.set(sn.soft); this.broken.set(sn.broken);
    this.step = sn.step; this.snaps = sn.snaps;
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
