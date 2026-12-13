/**
 * Tear Apart: the solver. Particles joined by distance links (the edges of the sheet's triangles, plus, for Paper, a few links across
 * neighbouring triangles that keep it stiff), moved in small fixed steps by position-based dynamics with JACOBI passes, so the result
 * does not depend on the order links are visited:
 *   pass A, one job per link: measure the stretch, let Goo flow (the link's rest length grows), break the link when it is stretched too far,
 *           and work out how much the link wants to move its two ends;
 *   pass B, one job per particle: GATHER the wishes of its links from an adjacency list (no atomics, so the same input gives the same
 *           numbers), average them and move.
 * Pure TS, runs on the processor; the numbers are what a graphics-card version has to reproduce.
 * Time: a step is `1 / (fps * substeps)` seconds; the state after N steps does not depend on how it was reached.
 */
import { buildNearGrid, nearestK } from '../points-near';
import type { TearMask, TearSettings, TearSheet } from './types';

/** Gravity at Sag = 1 (scene units per second squared). */
const GRAVITY = 5;
/** Paper is stiff and light: it hardly sags, it drifts down once it is free. */
const PAPER_GRAVITY = 0.3;
/** Goo is heavy but slow: it sags and drips, it does not drop. */
const GOO_GRAVITY = 0.28;
/** A Paper link breaks at this much stretch when Toughness = 1 and the link has an average strength. */
const PAPER_BREAK = 0.07;
/** Goo flows (its links lengthen) above this stretch. */
const GOO_YIELD = 1.12;
/** How fast Goo flows (per second). */
const GOO_FLOW = 4;
/** A Goo link that is stretched this far elastically (a sharp yank) snaps whatever its flow. */
const GOO_YANK = 3.2;
/** Sideways relaxation of the Jacobi passes (over-relaxation helps the pull spread through the sheet). */
const SOR = 1.0;

const f32 = Math.fround;

/** A hash of two integers to 0..1. */
export function hash01(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth value noise in 2D (0..1). */
function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number) => hash01(i * 7919 + j * 104729, seed);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

interface Pins {
  idx: Uint32Array;
  base: Float32Array;
  /** 0 = held where it started, 1 = follows the pull (see fieldDisp). */
  mode: Uint8Array;
}

export interface TearSnapshot {
  x: Float32Array;
  v: Float32Array;
  vd: Float32Array;
  rest: Float32Array;
  broken: Uint8Array;
  step: number;
}

export class TearSolver {
  readonly n: number;
  readonly x: Float32Array;
  readonly v: Float32Array;
  /** The part of v that is the pull itself (so it is not counted twice). */
  private readonly vd: Float32Array;
  private readonly xp: Float32Array;
  private readonly out: Float32Array;
  private readonly vdNext: Float32Array;
  private readonly tmp = new Float32Array(3);
  private readonly tmp2 = new Float32Array(3);
  private readonly invMass: Float32Array;
  /** Links. */
  L = 0;
  la!: Uint32Array;
  lb!: Uint32Array;
  rest0!: Float32Array;
  rest!: Float32Array;
  /** 0 = a link along a triangle edge, 1 = a stiffening link across two triangles (Paper). */
  kind!: Uint8Array;
  /** For a stiffening link: the edge link it crosses (when that one breaks, so does this). */
  private dep!: Int32Array;
  private strength!: Float32Array;
  broken!: Uint8Array;
  private dl!: Float32Array;
  private lam!: Float32Array;
  private adjStart!: Uint32Array;
  private adjLink!: Uint32Array;
  /** Three link numbers per triangle (its edges). */
  triLinks!: Uint32Array;
  private pins!: Pins;
  private readonly pinned: Uint8Array;
  private slit!: Uint8Array;
  /** With a "Tear here" drawing: the x (0..1 across the sheet) of the line, per row of the drawing (row 0 at the top). */
  private seam: Float32Array | null = null;
  readonly dt: number;
  step = 0;
  /** Links that are broken now. */
  get brokenCount(): number {
    return this.countBroken();
  }

  constructor(readonly sheet: TearSheet, readonly s: TearSettings, mask: TearMask | null = null) {
    this.n = sheet.count;
    this.x = new Float32Array(this.n * 3);
    this.v = new Float32Array(this.n * 3);
    this.vd = new Float32Array(this.n * 3);
    this.vdNext = new Float32Array(this.n * 3);
    this.xp = new Float32Array(this.n * 3);
    this.out = new Float32Array(this.n * 3);
    this.invMass = new Float32Array(this.n);
    this.pinned = new Uint8Array(this.n);
    this.dt = 1 / (Math.max(1, s.fps) * Math.max(1, s.substeps));
    this.seam = mask ? seamOf(mask) : null;
    this.buildLinks(mask);
    this.slit = Uint8Array.from(this.broken);
    this.buildPins();
    this.reset();
  }

  /* ---------------------------------- build ---------------------------------- */

  private buildLinks(mask: TearMask | null): void {
    const { sheet: sh, n, s } = this;
    const P = sh.P;
    const edge = new Map<number, number>();
    const la: number[] = [], lb: number[] = [], kind: number[] = [], dep: number[] = [];
    const addEdge = (a: number, b: number): number => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const key = lo * n + hi;
      let id = edge.get(key);
      if (id === undefined) {
        id = la.length;
        edge.set(key, id);
        la.push(lo); lb.push(hi); kind.push(0); dep.push(-1);
      }
      return id;
    };
    const T = sh.tris.length / 3;
    const triLinks = new Uint32Array(T * 3);
    // for bend links: the vertex opposite each edge in the first triangle that has it
    const opposite = new Map<number, number>();
    const bends: [number, number, number][] = [];
    for (let t = 0; t < T; t++) {
      const v = [sh.tris[t * 3], sh.tris[t * 3 + 1], sh.tris[t * 3 + 2]];
      for (let e = 0; e < 3; e++) {
        const a = v[e], b = v[(e + 1) % 3], opp = v[(e + 2) % 3];
        const id = addEdge(a, b);
        triLinks[t * 3 + e] = id;
        const o = opposite.get(id);
        if (o === undefined) opposite.set(id, opp);
        else if (s.material === 'paper' && o !== opp) bends.push([o, opp, id]);
      }
    }
    if (sh.linksOnly) {
      const g = buildNearGrid(P, n, sh.spacing * 2.2);
      const idx = new Int32Array(8), d2 = new Float64Array(8);
      for (let i = 0; i < n; i++) {
        const k = nearestK(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 6, sh.spacing * 2.2, idx, d2, i);
        for (let q = 0; q < k; q++) addEdge(i, idx[q]);
      }
    }
    for (const [a, b, id] of bends) {
      la.push(a); lb.push(b); kind.push(1); dep.push(id);
    }
    const L = la.length;
    this.L = L;
    this.la = Uint32Array.from(la);
    this.lb = Uint32Array.from(lb);
    this.kind = Uint8Array.from(kind);
    this.dep = Int32Array.from(dep);
    this.triLinks = triLinks;
    this.rest0 = new Float32Array(L);
    this.rest = new Float32Array(L);
    this.strength = new Float32Array(L);
    this.broken = new Uint8Array(L);
    this.dl = new Float32Array(L);
    this.lam = new Float32Array(L);
    const [x0, y0, , x1, y1] = sh.box;
    const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
    const freq = 1 / Math.max(1e-6, sh.spacing * 3.5);
    const rag = s.material === 'goo' ? 0.95 : Math.max(0, Math.min(1, s.raggedness));
    for (let l = 0; l < L; l++) {
      const a = la[l], b = lb[l];
      const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2];
      this.rest0[l] = this.rest[l] = Math.hypot(dx, dy, dz);
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
      // how strong this link is: smooth noise (a wandering weak line) plus a bit of per-link noise (fibres), Raggedness is how much
      const smooth = noise2(mx * freq, my * freq, s.seed) * 2 - 1;
      const fine = hash01(l, s.seed) * 2 - 1;
      let str = 1 + rag * 0.9 * (0.6 * smooth + 0.4 * fine);
      // pulled apart / hanging: the middle is a little weaker, so it goes there and not at the held edges
      if (s.how === 'pulled') str *= 1 - 0.14 * Math.exp(-(((mx - (x0 + x1) / 2) / (0.12 * W)) ** 2));
      if (mask) {
        const m = sampleMask(mask, (mx - x0) / W, (y1 - my) / H);
        str *= 1.3 + (0.5 - 1.3) * m;
      }
      this.strength[l] = Math.max(0.2, Math.min(2.5, str));
    }
    // a small slit where the rip starts (Paper only): the first links of the crack are already open
    if (s.material === 'paper') {
      const slit = s.how === 'rip' ? 0.16 : s.how === 'pulled' ? 0.1 : s.how === 'hang' ? 0.1 : 0;
      for (let l = 0; l < L && slit > 0; l++) {
        if (kind[l] !== 0) continue;
        const a = la[l], b = lb[l];
        const ax = P[a * 3], bx = P[b * 3];
        const my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
        const cx = this.seamX(my);
        if (!((ax < cx && bx >= cx) || (bx < cx && ax >= cx))) continue;
        const inSlit = s.how === 'hang' ? my < y0 + slit * H : my > y1 - slit * H;
        if (inSlit) this.broken[l] = 1;
      }
      this.markBends();
    }
    // adjacency (CSR): the links of each particle
    const count = new Uint32Array(n + 1);
    for (let l = 0; l < L; l++) { count[la[l] + 1]++; count[lb[l] + 1]++; }
    for (let i = 0; i < n; i++) count[i + 1] += count[i];
    this.adjStart = count;
    this.adjLink = new Uint32Array(count[n]);
    const fill = count.slice(0, n);
    for (let l = 0; l < L; l++) {
      this.adjLink[fill[la[l]]++] = l;
      this.adjLink[fill[lb[l]]++] = l;
    }
  }

  /** A stiffening link is broken whenever the edge link it crosses is. */
  /** Where the crack runs at height y: the middle, or the drawn line. */
  private seamX(y: number): number {
    const [x0, y0, , x1, y1] = this.sheet.box;
    const W = x1 - x0, H = Math.max(1e-6, y1 - y0);
    if (!this.seam) return (x0 + x1) / 2;
    const row = Math.max(0, Math.min(this.seam.length - 1, Math.floor(((y1 - y) / H) * this.seam.length)));
    return x0 + this.seam[row] * W;
  }

  private markBends(): void {
    for (let l = 0; l < this.L; l++) if (this.kind[l] === 1 && this.dep[l] >= 0 && this.broken[this.dep[l]]) this.broken[l] = 1;
  }

  private buildPins(): void {
    const { sheet: sh, s } = this;
    const [x0, y0, , x1, y1] = sh.box;
    const W = x1 - x0, H = y1 - y0;
    const cx = (x0 + x1) / 2;
    const P = sh.P;
    const idx: number[] = [], mode: number[] = [];
    const goo = s.material === 'goo';
    const patch = Math.max(sh.spacing * 1.5, 0.04 * W);
    for (let i = 0; i < sh.count; i++) {
      if (!sh.present[i]) continue;
      const px = P[i * 3], py = P[i * 3 + 1];
      if (s.how === 'pulled') {
        // Goo: the two lumps are carried (held to the pull) and only the slime between them is free to stretch
        if (goo ? Math.abs(px - cx) >= 0.3 * (W / 2) : px <= x0 + 0.03 * W || px >= x1 - 0.03 * W) { idx.push(i); mode.push(1); }
      } else if (s.how === 'rip') {
        // the two top corners are held by the hands that pull them apart and down; the middle of the bottom is held so the sheet does not just fall
        if (goo) { if (Math.abs(px - cx) >= 0.3 * (W / 2)) { idx.push(i); mode.push(1); } }
        else if (py >= y1 - 0.12 * H && (px <= x0 + 0.1 * W || px >= x1 - 0.1 * W)) { idx.push(i); mode.push(1); }
        else if (py <= y0 + patch && Math.abs(px - cx) <= patch && !goo) { idx.push(i); mode.push(0); }
      } else if (s.how === 'hang') {
        if (goo) {
          if (py >= y1 - Math.max(sh.spacing * 1.2, 0.03 * H)) { idx.push(i); mode.push(0); }
          else if (py <= y1 - 0.65 * H) { idx.push(i); mode.push(1); }
        } else if (py >= y1 - patch && Math.abs(px - cx) <= patch * 1.5) { idx.push(i); mode.push(0); }
        else if (py <= y0 + 0.12 * H && (px <= x0 + 0.1 * W || px >= x1 - 0.1 * W)) { idx.push(i); mode.push(1); }
      } else if (s.how === 'burst') {
        const r = Math.hypot(px - cx, py - (y0 + y1) / 2);
        if (r <= 0.06 * Math.min(W, H)) { idx.push(i); mode.push(1); }
      }
    }
    // a particle must not be pinned if it has nothing to hold on to (a lone point of a cut-out picture)
    const k = idx.length;
    this.pins = { idx: Uint32Array.from(idx), base: new Float32Array(k * 3), mode: Uint8Array.from(mode) };
    for (let q = 0; q < k; q++) {
      const i = idx[q];
      this.pins.base.set(P.subarray(i * 3, i * 3 + 3), q * 3);
      this.pinned[i] = 1;
    }
    for (let i = 0; i < this.n; i++) this.invMass[i] = sh.present[i] && !this.pinned[i] ? 1 : 0;
  }

  /* ---------------------------------- running ---------------------------------- */

  reset(): void {
    this.x.set(this.sheet.P);
    this.v.fill(0);
    this.vd.fill(0);
    this.rest.set(this.rest0);
    this.broken.fill(0);
    this.step = 0;
    // the slit where a Paper rip starts is part of the start
    this.broken.set(this.slit);
  }

  /** How far the pins have moved at time t: held still for `delay`, then an easy start into a steady pull. */
  pullAmount(t: number): number {
    const u = t - this.s.delay;
    if (u <= 0) return 0;
    const ramp = 0.5;
    const d = u < ramp ? (u * u) / (2 * ramp) : u - ramp / 2;
    return this.s.pullSpeed * (this.s.material === 'goo' ? 1.5 : 1) * d;
  }

  private passA(xp: Float32Array, dt: number): void {
    const { la, lb, rest, rest0, kind, strength, broken, dl, lam, s } = this;
    const goo = s.material === 'goo';
    const tough = Math.max(0.05, s.toughness);
    const snap = Math.max(1.2, s.stretchiness);
    const dt2 = dt * dt;
    const flow = Math.min(1, GOO_FLOW * dt);
    for (let l = 0; l < this.L; l++) {
      if (broken[l]) { dl[l] = 0; continue; }
      const a = la[l], b = lb[l];
      const dx = xp[a * 3] - xp[b * 3], dy = xp[a * 3 + 1] - xp[b * 3 + 1], dz = xp[a * 3 + 2] - xp[b * 3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      if (kind[l] === 0) {
        const stretch = len / rest[l];
        if (!goo) {
          if (stretch > 1 + PAPER_BREAK * tough * strength[l]) {
            broken[l] = 1;
            dl[l] = 0;
            continue;
          }
        } else {
          const yieldAt = GOO_YIELD + 0.1 * (tough - 1);
          if (stretch > yieldAt) rest[l] += (len - rest[l] * yieldAt) * flow;
          const e = rest[l] / rest0[l];
          if (e > snap * (0.75 + 0.25 * strength[l]) || stretch > GOO_YANK * tough) {
            broken[l] = 1;
            dl[l] = 0;
            continue;
          }
        }
      }
      // XPBD: how much the link wants to correct its length (compliance: Paper is stiff, a stiffening link and Goo are softer; thin Goo is softer still)
      const e = rest[l] / rest0[l];
      const alpha = goo ? 3e-5 * e * e : kind[l] === 0 ? 1e-8 : 6e-5;
      const at = alpha / dt2;
      const C = len - rest[l];
      const wa = this.invMass[a], wb = this.invMass[b];
      const w = wa + wb;
      if (w === 0) { dl[l] = 0; continue; }
      const d = (-C - at * lam[l]) / (w + at);
      lam[l] += d;
      dl[l] = d;
    }
    // a stiffening link breaks with the edge it crosses
    for (let l = 0; l < this.L; l++) {
      if (kind[l] === 1 && !broken[l] && broken[this.dep[l]]) { broken[l] = 1; dl[l] = 0; }
    }
  }

  private passB(xp: Float32Array): void {
    const { la, lb, dl, broken, adjStart, adjLink, invMass } = this;
    const out = this.out;
    for (let i = 0; i < this.n; i++) {
      const w = invMass[i];
      if (w === 0) { out[i * 3] = xp[i * 3]; out[i * 3 + 1] = xp[i * 3 + 1]; out[i * 3 + 2] = xp[i * 3 + 2]; continue; }
      let sx = 0, sy = 0, sz = 0, c = 0;
      for (let k = adjStart[i]; k < adjStart[i + 1]; k++) {
        const l = adjLink[k];
        if (broken[l]) continue;
        const a = la[l], b = lb[l];
        const dx = xp[a * 3] - xp[b * 3], dy = xp[a * 3 + 1] - xp[b * 3 + 1], dz = xp[a * 3 + 2] - xp[b * 3 + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const sign = a === i ? 1 : -1;
        const f = (sign * dl[l] * w) / len;
        sx += dx * f; sy += dy * f; sz += dz * f;
        c++;
      }
      const k = c > 0 ? SOR / c : 0;
      out[i * 3] = xp[i * 3] + sx * k;
      out[i * 3 + 1] = xp[i * 3 + 1] + sy * k;
      out[i * 3 + 2] = xp[i * 3 + 2] + sz * k;
    }
    xp.set(out);
  }

  /**
   * Where the pull has moved a particle at time t (relative to where it started). Worked out link by link the pull would reach the middle of
   * a big sheet only after hundreds of passes, so the large movement is given: the two halves of the sheet move apart behind a front that
   * runs along the crack (Paper), or in a broad band (Goo); the links then decide where and how things give way, and loose pieces are no
   * longer moved by it. `amount` = how far the held parts have been pulled.
   */
  private fieldDisp(i: number, t: number, amount: number, out: Float32Array): void {
    const { s, sheet: sh } = this;
    out[0] = out[1] = out[2] = 0;
    if (amount <= 0) return;
    const [x0, y0, , x1, y1] = sh.box;
    const W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
    const hw = W / 2;
    const px = sh.P[i * 3], py = sh.P[i * 3 + 1];
    const goo = s.material === 'goo';
    const cx = (x0 + x1) / 2;
    const smooth = (u: number) => { const q = u < 0 ? 0 : u > 1 ? 1 : u; return q * q * (3 - 2 * q); };
    if (s.how === 'burst') {
      // the middle swells toward the viewer and is pushed out: the sheet is stretched round the swelling, so it splits in rays
      const R0 = 0.5 * Math.min(W, H);
      const dx = px - cx, dy = py - (y0 + y1) / 2;
      const g = Math.exp(-((Math.hypot(dx, dy) / R0) ** 2));
      const A = amount * (goo ? 0.5 : 1.0);
      out[0] = dx * A * g;
      out[1] = dy * A * g;
      out[2] = -A * 0.9 * R0 * g;
      return;
    }
    if (goo) {
      // a broad band stretches: two lumps drawn apart, the middle thins into strands
      const dxc = px - cx;
      const band = smooth(Math.abs(dxc) / (0.3 * hw));
      const open = 1 - 0.35 * ((y1 - py) / H);
      if (s.how === 'hang') {
        // held at the top, the weight below hangs down and drags: the slime between thins into a neck
        out[1] = -0.8 * amount * smooth(((y1 - py) / H - 0.25) / 0.4);
        return;
      }
      out[0] = (dxc < 0 ? -1 : 1) * band * amount * open;
      if (s.how === 'rip') {
        out[1] = -0.5 * amount * open * Math.min(1, Math.abs(dxc) / hw) * band;
        out[2] = -0.4 * amount * open * Math.min(1, Math.abs(dxc) / hw) * band;
      }
      return;
    }
    // Paper: the two halves turn away from each other like an opening book, about the end the crack runs toward. The turn is as big as the
    // crack front needs (a link breaks when the gap across the crack passes a small amount), so the crack runs along the sheet at the speed
    // of the front and nothing else is strained. After it got through, the halves keep opening with the pull.
    const pivotBottom = s.how !== 'hang';
    const pivotY = pivotBottom ? y0 : y1;
    const depth = Math.max(0, pivotBottom ? y1 - py : py - y0);
    const slit = s.how === 'pulled' ? 0.1 : 0.16;
    const speed = this.crackSpeed();
    const tEnd = s.delay + (1 - slit) * H / speed;
    const u = Math.max(0, t - s.delay);
    const front = Math.min(H, slit * H + speed * u);
    const bandW0 = sh.spacing * (1.4 + 2.2 * s.raggedness);
    // ahead of the front the turn is spread over a wider band, so the links there are strained far less
    const bandW = bandW0 * (1 + 2.5 * smooth((depth - front) / (0.12 * H)));
    const gstar = PAPER_BREAK * Math.max(0.05, s.toughness) * 2 * bandW0;
    const rFront = Math.max(0.12 * H, H - front);
    let phi = (3.2 * gstar) / (2 * rFront) * Math.min(1, u / 0.1);
    const extra = t > tEnd ? this.pullAmount(t) - this.pullAmount(tEnd) : 0;
    // once the crack has gone through, the halves keep opening (pulled apart: they also slide apart)
    phi += extra / ((s.how === 'pulled' ? 1.5 : 0.7) * H);
    const wander = this.seam ? 0 : (noise2(depth * 0.9, 0.5, s.seed + 11) - 0.5) * 0.22 * W * Math.min(1, depth / (0.15 * H)) * (0.15 + s.raggedness);
    const dxc = px - (this.seamX(py) + wander);
    const side = dxc < 0 ? -1 : 1;
    const ang = (pivotBottom ? side : -side) * phi * smooth(Math.abs(dxc) / bandW);
    const rx = px - cx, ry = py - pivotY;
    const c = Math.cos(ang), sn = Math.sin(ang);
    out[0] = rx * c - ry * sn - rx + (s.how === 'pulled' ? side * smooth(Math.abs(dxc) / bandW) * extra * 0.9 : 0);
    out[1] = rx * sn + ry * c - ry;
    // ripped from the top: the halves also fold toward the viewer
    out[2] = -(s.how === 'rip' ? 0.9 : 0.25) * Math.abs(ang) * Math.abs(rx);
  }

  /** How fast the crack runs (scene units per second). */
  private crackSpeed(): number {
    return (2.4 * this.s.pullSpeed) / Math.sqrt(Math.max(0.2, this.s.toughness));
  }

  /** One small step. */
  stepOnce(): void {
    const { n, x, v, xp, invMass, s, dt, pins } = this;
    const t = this.step * dt;
    const g = GRAVITY * (s.material === 'paper' ? PAPER_GRAVITY : GOO_GRAVITY) * s.sag;
    const damp = Math.exp(-(s.material === 'goo' ? 1.6 : 0.9) * dt);
    const paper = s.material === 'paper';
    for (let i = 0; i < n; i++) {
      if (!this.sheet.present[i]) { xp[i * 3] = x[i * 3]; xp[i * 3 + 1] = x[i * 3 + 1]; xp[i * 3 + 2] = x[i * 3 + 2]; continue; }
      // a stiff sheet that is still joined up holds its shape; a loose piece falls
      if (invMass[i] > 0 && !(paper && this.joined(i))) v[i * 3 + 1] -= g * dt;
      xp[i * 3] = x[i * 3] + v[i * 3] * dt;
      xp[i * 3 + 1] = x[i * 3 + 1] + v[i * 3 + 1] * dt;
      xp[i * 3 + 2] = x[i * 3 + 2] + v[i * 3 + 2] * dt;
    }
    const amount = this.pullAmount(t);
    this.vdNext.fill(0);
    if (amount > 0) {
      const d = this.tmp, d0 = this.tmp2;
      const before = this.pullAmount(t - dt);
      for (let i = 0; i < n; i++) {
        if (invMass[i] === 0) continue;
        // a particle that is still joined to the sheet moves with it; one that broke free is no longer pulled
        let c = 0, ok = 0;
        for (let k = this.adjStart[i]; k < this.adjStart[i + 1]; k++) {
          const l = this.adjLink[k];
          if (this.kind[l] !== 0) continue;
          c++;
          if (!this.broken[l]) ok++;
        }
        if (c === 0 || ok * 2 < c) continue;
        this.fieldDisp(i, t, amount, d);
        this.fieldDisp(i, t - dt, before, d0);
        const f = ok / c;
        for (let q = 0; q < 3; q++) {
          const inc = (d[q] - d0[q]) * f;
          // the velocity already holds last step's pull: take it out, put this step's in
          xp[i * 3 + q] += inc - this.vd[i * 3 + q] * dt;
          this.vdNext[i * 3 + q] = inc / dt;
        }
      }
    }
    for (let q = 0; q < pins.idx.length; q++) {
      const i = pins.idx[q];
      if (pins.mode[q] === 1) {
        this.fieldDisp(i, t, amount, this.tmp);
        xp[i * 3] = pins.base[q * 3] + this.tmp[0];
        xp[i * 3 + 1] = pins.base[q * 3 + 1] + this.tmp[1];
        xp[i * 3 + 2] = pins.base[q * 3 + 2] + this.tmp[2];
      } else {
        xp[i * 3] = pins.base[q * 3];
        xp[i * 3 + 1] = pins.base[q * 3 + 1];
        xp[i * 3 + 2] = pins.base[q * 3 + 2];
      }
    }
    this.lam.fill(0);
    for (let it = 0; it < s.iterations; it++) {
      this.passA(xp, dt);
      this.passB(xp);
    }
    for (let i = 0; i < n * 3; i++) {
      // the air slows what the particle does by itself, not the pull that carries it
      v[i] = f32(((xp[i] - x[i]) / dt - this.vdNext[i]) * damp + this.vdNext[i]);
      x[i] = xp[i];
    }
    this.vd.set(this.vdNext);
    // a particle that lost every link only falls (no pull left)
    this.step++;
  }

  /** Is at least half of this particle's edge links still whole? */
  private joined(i: number): boolean {
    let c = 0, ok = 0;
    for (let k = this.adjStart[i]; k < this.adjStart[i + 1]; k++) {
      const l = this.adjLink[k];
      if (this.kind[l] !== 0) continue;
      c++;
      if (!this.broken[l]) ok++;
    }
    return c > 0 && ok * 2 >= c;
  }

  private countBroken(): number {
    let c = 0;
    for (let l = 0; l < this.L; l++) c += this.broken[l];
    return c;
  }

  advance(steps: number): void {
    for (let k = 0; k < steps; k++) this.stepOnce();
  }

  snapshot(): TearSnapshot {
    return { x: this.x.slice(), v: this.v.slice(), vd: this.vd.slice(), rest: this.rest.slice(), broken: this.broken.slice(), step: this.step };
  }

  restore(sn: TearSnapshot): void {
    this.x.set(sn.x);
    this.v.set(sn.v);
    this.vd.set(sn.vd);
    this.rest.set(sn.rest);
    this.broken.set(sn.broken);
    this.step = sn.step;
  }

  /* ---------------------------------- reading ---------------------------------- */

  /** How far Goo link `l` has lengthened (1 = not at all). */
  elongation(l: number): number {
    return this.rest[l] / this.rest0[l];
  }

  /** From which elongation a Goo triangle opens up (its links stay as strands). */
  holeAt(): number {
    return Math.min(2.4, 1 + 0.3 * Math.max(1.5, this.s.stretchiness));
  }

  /** The triangles that are still whole (Paper: no broken edge; Goo: no broken or over-stretched edge). */
  aliveTris(): Uint32Array {
    const T = this.sheet.tris.length / 3;
    const out: number[] = [];
    const hole = this.s.material === 'goo' ? this.holeAt() : Infinity;
    for (let t = 0; t < T; t++) {
      let ok = true;
      for (let e = 0; e < 3; e++) {
        const l = this.triLinks[t * 3 + e];
        if (this.broken[l] || this.rest[l] / this.rest0[l] > hole) { ok = false; break; }
      }
      if (ok) out.push(this.sheet.tris[t * 3], this.sheet.tris[t * 3 + 1], this.sheet.tris[t * 3 + 2]);
    }
    return Uint32Array.from(out);
  }

  /** Strands (Goo): unbroken links that are stretched past the hole threshold (or every link when the sheet has no triangles). */
  strandLinks(): number[] {
    const out: number[] = [];
    const hole = this.holeAt();
    for (let l = 0; l < this.L; l++) {
      if (this.broken[l] || this.kind[l] !== 0) continue;
      if (this.sheet.linksOnly || (this.s.material === 'goo' && this.rest[l] / this.rest0[l] > hole)) out.push(l);
    }
    return out;
  }

  /**
   * Per particle: `torn` 0..1 (how torn around it: the share of its links that broke, for Goo how close its strands are to snapping)
   * and `stretch` (how far its links are stretched, 1 = not at all).
   */
  stats(): { torn: Float32Array; stretch: Float32Array } {
    const torn = new Float32Array(this.n), stretch = new Float32Array(this.n);
    const snap = Math.max(1.2, this.s.stretchiness);
    for (let i = 0; i < this.n; i++) {
      let c = 0, b = 0, st = 0, close = 0;
      for (let k = this.adjStart[i]; k < this.adjStart[i + 1]; k++) {
        const l = this.adjLink[k];
        if (this.kind[l] !== 0) continue;
        c++;
        if (this.broken[l]) { b++; continue; }
        const a = this.la[l], bb = this.lb[l];
        const len = Math.hypot(this.x[a * 3] - this.x[bb * 3], this.x[a * 3 + 1] - this.x[bb * 3 + 1], this.x[a * 3 + 2] - this.x[bb * 3 + 2]);
        st += len / this.rest0[l];
        close = Math.max(close, Math.min(1, (this.rest[l] / this.rest0[l] - 1) / (snap - 1)));
      }
      const live = c - b;
      stretch[i] = live > 0 ? st / live : 1;
      torn[i] = this.s.material === 'goo' ? (c ? Math.max(close, b / c) : 0) : c ? b / c : 0;
    }
    return { torn, stretch };
  }
}

/** The line a "Tear here" drawing holds, as x (0..1) per row: where each row is whitest (the middle where a row has nothing). */
export function seamOf(m: TearMask): Float32Array {
  const out = new Float32Array(m.height);
  const found = new Uint8Array(m.height);
  for (let y = 0; y < m.height; y++) {
    let best = 0;
    for (let x = 0; x < m.width; x++) best = Math.max(best, m.data[y * m.width + x]);
    if (best < 0.25) continue;
    let sw = 0, sx = 0;
    for (let x = 0; x < m.width; x++) {
      const v = m.data[y * m.width + x];
      if (v >= best * 0.6) { sw += v; sx += v * (x + 0.5); }
    }
    out[y] = sx / sw / m.width;
    found[y] = 1;
  }
  // rows without a line follow the nearest rows that have one (or the middle when the drawing has no line)
  let any = false;
  for (let y = 0; y < m.height; y++) if (found[y]) any = true;
  if (!any) return out.fill(0.5);
  for (let y = 0; y < m.height; y++) {
    if (found[y]) continue;
    let up = -1, down = -1;
    for (let k = y - 1; k >= 0; k--) if (found[k]) { up = k; break; }
    for (let k = y + 1; k < m.height; k++) if (found[k]) { down = k; break; }
    out[y] = up < 0 ? out[down] : down < 0 ? out[up] : out[up] + ((out[down] - out[up]) * (y - up)) / (down - up);
  }
  // smooth it a little, so a pixel-wide line is not a staircase
  const sm = out.slice();
  for (let y = 0; y < m.height; y++) {
    let a = 0, c = 0;
    for (let k = -2; k <= 2; k++) { const q = y + k; if (q >= 0 && q < m.height) { a += out[q]; c++; } }
    sm[y] = a / c;
  }
  return sm;
}

function sampleMask(m: TearMask, u: number, v: number): number {
  const x = Math.max(0, Math.min(m.width - 1, Math.floor(u * m.width)));
  const y = Math.max(0, Math.min(m.height - 1, Math.floor(v * m.height)));
  return m.data[y * m.width + x];
}
