/**
 * Liquid 3D simulation: a small particle liquid on the CPU (position based fluids), deterministic and cached per frame.
 *
 * METHOD. Position based fluids (Macklin and Mueller 2013) rather than classic SPH: the density is a CONSTRAINT that is solved on the
 * positions, so it stays stable with a big time step (one project frame cut into 1 to 3 substeps) and no stiffness constant to tune.
 * One substep: gravity and the old velocity move every particle to a guess; a uniform hash grid finds the neighbours; a few Jacobi
 * iterations push particles apart where the liquid is too dense (the lambda / delta-p of the paper, spiky gradient, poly6 density);
 * the floor and walls clamp the guesses; the velocity is what the correction left; XSPH smooths the velocity (that is the viscosity:
 * honey and slime use a lot of it) and the liquid loses a little speed to drag.
 * Sticking together (surface tension) comes from letting under-dense particles (the free surface) pull inwards a little instead of
 * ignoring them ("cohesion"); it is kept small because strong pull makes particles clump.
 * Units are scene units and seconds (y up); the floor is a plane at `floor`, the container walls are optional.
 *
 * TIME. Frame 0 is the start; frame k is frame k - 1 stepped once. `LiquidRun` keeps the positions of every simulated frame (capped
 * by memory), so playing forward costs one step per frame and scrubbing only looks frames up, giving exactly the same numbers.
 * Runs live in a small module level store keyed by everything the simulation depends on (like lib/physics/sim.ts).
 */

import { ACC, BODY0, BODY_V4, CONTACT_PULL, RAIN_HOLD, RAIN_PULL, RAIN_REACH, EMPTY_SET, MAX_FLOATERS, SETTLED, accumulateLevel, contactVelocity, initBodies, packColliders, pushOut, sweepShapes, PACK_FLOATS, stepBodies, type BodyWorld, type ColliderSet, type FloaterSpec, type PackCounts } from './colliders';
import { fract } from '../num';

export type LiquidStart = 'pour' | 'drop' | 'dam' | 'rain';
export type LiquidContainer = 'box' | 'open' | 'none';

export interface LiquidSpec {
  /** Particle budget. */
  count: number;
  start: LiquidStart;
  /** Volume of liquid in cubic scene units. */
  volume: number;
  /** Where the stream / blob is above: x and z. */
  pour: [number, number];
  /** Height of the stream's nozzle (or the blob's centre) above the floor. */
  height: number;
  container: LiquidContainer;
  boxW: number;
  boxD: number;
  /** y of the floor. */
  floor: number;
  gravity: number;
  /** 0 water .. 1 very thick (honey). */
  viscosity: number;
  /** 0..1 how much the liquid sticks together. */
  cohesion: number;
  fps: number;
  /** Which solver made the run: part of the cache key so processor and graphics card runs never mix. Left out = processor. */
  device?: 'cpu' | 'gpu';
  /** Things that float or sink in the liquid (left out when there are none, so older projects keep their cache key). */
  floaters?: FloaterSpec[];
  /** Rain only: how much falls at once (the node's Amount; 1 when left out). */
  flow?: number;
  /** Rain only: degrees the rain leans from straight down, and which way (0 = away from the viewer, +Z; 90 = to the right). Left out when it falls straight. */
  slant?: number;
  slantDir?: number;
  /** Names the node whose wired things this run is simulated with (left out when nothing is wired). */
  feed?: string;
}

/** Frames kept per run are limited by memory: this many bytes of positions per run. */
const RUN_BYTES = 48e6;
export const MAX_FRAMES = 4000;
const MAX_RUNS = 3;
const GRID = 1 << 13;
export const MAXN = 44;
/** No particle moves faster than this (units per second): a safety net, a pour from 2 units falls at about 6. */
export const VMAX = 14;

export const hash = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/** Rain: how long a drop lives (seconds) before its particles are taken for new drops, and how fast it starts to fall. */
export const RAIN_LIFE = 5;
export const RAIN_SPEED = 3;
/** Rain: particles born per second at Amount 1 (never more than the particle budget allows). */
export const RAIN_RATE = 800;
/** Rain: the particle spacing as a share of the wider of Box width and Box depth, so drops stay small at every quality. */
export const RAIN_DROP = 0.011;
/** The particle spacing of a run of `n` particles: from the volume, except for rain (see RAIN_DROP). */
export const spacingOf = (spec: LiquidSpec, n: number): number => (spec.start === 'rain' ? RAIN_DROP * Math.max(spec.boxW, spec.boxD) : Math.cbrt(Math.max(1e-6, spec.volume) / n));
export const substepsOf = (fps: number): number => Math.max(1, Math.min(3, Math.round(60 / Math.max(1, fps))));
/** Rain: particles born per second in a run of `cap` particles. */
export const rainRate = (spec: LiquidSpec, cap: number): number => Math.min(cap / RAIN_LIFE, RAIN_RATE * (spec.flow ?? 1));

/** Rain: particles born by the end of frame `frame` (the emitter of both solvers, counted without simulating). */
export function rainBorn(spec: LiquidSpec, cap: number, frame: number): number {
  const sub = substepsOf(spec.fps);
  const per = rainRate(spec, cap) * (1 / Math.max(1, spec.fps) / sub);
  let acc = 0;
  let drop = 0;
  let born = 0;
  for (let s = 0; s < frame * sub; s++) {
    acc += per;
    while (acc >= rainSize(drop)) {
      const size = rainSize(drop++);
      acc -= size;
      born += size;
    }
  }
  return born;
}

/** How many particles drop `k` is (1 to 3). */
export const rainSize = (k: number): number => 1 + Math.floor(hash(k * 5 + 1) * 3);
/** Slanted rain: how far upwind the drops are born, as a share of the Height's lean (the things stand about that far under it). */
const RAIN_LEAD = 0.55;
/** A particle counts as falling (and takes the wind) when it falls faster than this. */
export const RAIN_AIRBORNE = 2;
/** With no floor, a particle this far under the floor height is gone: it waits (RAIN_AGAIN a second) and falls as a drop again. */
const RAIN_SPENT = 0.6;
const RAIN_AGAIN = 0.8;

/** A number 0..1 from three whole numbers, the same on the card (gpu-sim.ts's `rainHash`). */
export function rainHash(a: number, b: number, c: number): number {
  let n = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 8) / 16777216;
}

/** What both solvers need to know about falling rain. */
export interface RainAir {
  /** A new drop's velocity. */
  birth: [number, number, number];
  /** The wind's push on falling drops (x, z), so that gravity does not straighten the slant. */
  wind: [number, number];
  /** The middle of the area drops are born over (x, z): upwind of the Box area. */
  from: [number, number];
  /** Born at this height; under `spent` a particle is gone and, `again` a second, falls anew. */
  top: number;
  spent: number;
  again: number;
}

export function rainAir(spec: LiquidSpec): RainAir {
  const t = Math.tan((Math.min(60, Math.max(0, spec.slant ?? 0)) * Math.PI) / 180);
  const a = ((spec.slantDir ?? 0) * Math.PI) / 180;
  const x = t * Math.sin(a);
  const z = t * Math.cos(a);
  return {
    birth: [RAIN_SPEED * x, -RAIN_SPEED, RAIN_SPEED * z],
    wind: [spec.gravity * x, spec.gravity * z],
    from: [spec.pour[0] - x * spec.height * RAIN_LEAD, spec.pour[1] - z * spec.height * RAIN_LEAD],
    top: spec.floor + spec.height,
    spent: spec.container === 'none' ? spec.floor - RAIN_SPENT : -1e9,
    again: RAIN_AGAIN * (spec.flow ?? 1),
  };
}

/** How fast a drop creeps down a steep surface at most, units a second: its own for every drop. */
export const rainRun = (i: number): number => 0.1 + 0.3 * rainHash(i >>> 2, 0, 9);
/** Surfaces whose way out points up at least this much hold a bead; on steeper ones it runs down. */
export const RAIN_FLAT = 0.75;
/** The share of gravity along a steep surface that speeds a drop up: it stays a moment, then runs. */
export const RAIN_SLIDE = 0.06;
/** The share of a creeping drop's sideways speed that stays from one substep to the next. */
export const RAIN_SIDE = 0.5;
/** A hanging drop (under a thing) with more neighbours than this is too heavy to hold. */
export const RAIN_HEAVY = 9;
const DROP_SHAPE: [number, number, number][] = [[0, 0, 0], [0.8, 0, 0], [0, 0.8, 0], [0, 0, 0.8]];

/** The particles of drop `k`, the same for both solvers: evenly at random over the box width and depth around Pour X / Z, at the pour height (spread over one substep's fall). */
export function rainDrop(k: number, spec: LiquidSpec, d: number, dt: number): [number, number, number][] {
  const from = rainAir(spec).from;
  const x = from[0] + (hash(k * 5 + 2) - 0.5) * spec.boxW;
  const z = from[1] + (hash(k * 5 + 3) - 0.5) * spec.boxD;
  const y = spec.floor + spec.height + hash(k * 5 + 4) * RAIN_SPEED * dt;
  return DROP_SHAPE.slice(0, rainSize(k)).map((o) => [x + o[0] * d, y + o[1] * d, z + o[2] * d]);
}

export class LiquidWorld {
  readonly cap: number;
  na = 0;
  /** lattice spacing: the particle spacing of liquid at rest */
  readonly d: number;
  readonly h: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly lam: Float32Array;
  private readonly dx: Float32Array;
  private readonly dy: Float32Array;
  private readonly dz: Float32Array;
  private readonly cellOf: Int32Array;
  private readonly cellStart = new Int32Array(GRID + 1);
  private readonly order: Int32Array;
  private readonly nOff: Int32Array;
  private readonly nList: Int32Array;
  private readonly rho0: number;
  private readonly c6: number;
  private readonly cs: number;
  private readonly substeps: number;
  private readonly dt: number;
  private lo: [number, number, number] = [-1e4, -1e4, -1e4];
  private hi: [number, number, number] = [1e4, 1e4, 1e4];
  private emitAcc = 0;
  private emitted = 0;
  /** rain: particles born so far; the ring slot of the next one is born % cap */
  private born = 0;
  /** substeps since the start */
  private tick = 0;
  private readonly air: RainAir;
  private stream: [number, number][] = [];
  private streamSpeed = 2.6;
  steps = 0;
  /** Solid things this frame and the one before (the node's wired things), and the packed copy of them for the substep. */
  private readonly col = new Float32Array(PACK_FLOATS);
  private readonly counts: PackCounts = { boxes: 0, caps: 0, bodies: 0 };
  private readonly bod: Float32Array;
  private readonly acc = new Int32Array(MAX_FLOATERS * ACC);
  private readonly bodyWorld: BodyWorld;
  private readonly cmargin: number;
  private readonly tmp = new Float64Array(7);
  private readonly rainy: boolean;
  private active = false;
  private prevSet: ColliderSet | null = null;
  private curSet: ColliderSet = EMPTY_SET;
  readonly nFloaters: number;

  constructor(readonly spec: LiquidSpec) {
    const n = Math.max(64, Math.round(spec.count));
    this.cap = n;
    this.d = spacingOf(spec, n);
    this.rainy = spec.start === 'rain';
    this.air = rainAir(spec);
    this.h = this.d * 1.9;
    const mk = () => new Float32Array(n);
    [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.px, this.py, this.pz, this.lam, this.dx, this.dy, this.dz] = [mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk(), mk()];
    this.cellOf = new Int32Array(n);
    this.order = new Int32Array(n);
    this.nOff = new Int32Array(n + 1);
    this.nList = new Int32Array(n * MAXN);
    const h = this.h;
    this.c6 = 315 / (64 * Math.PI * Math.pow(h, 9));
    this.cs = 45 / (Math.PI * Math.pow(h, 6));
    // density of a particle inside a cubic lattice of spacing d (the rest density)
    let rho = 0;
    const m = Math.ceil(h / this.d) + 1;
    for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) for (let k = -m; k <= m; k++) rho += this.W((i * i + j * j + k * k) * this.d * this.d);
    this.rho0 = rho;
    this.substeps = substepsOf(spec.fps);
    this.dt = 1 / Math.max(1, spec.fps) / this.substeps;
    // container
    const f = spec.floor;
    const margin = this.d * 0.75;
    if (spec.container === 'box') {
      this.lo = [-spec.boxW / 2 + margin, f + margin, -spec.boxD / 2 + margin];
      this.hi = [spec.boxW / 2 - margin, 1e4, spec.boxD / 2 - margin];
    } else if (spec.container === 'open') {
      this.lo = [-60, f + margin, -60];
      this.hi = [60, 1e4, 60];
    }
    this.seed();
    this.nFloaters = Math.min(MAX_FLOATERS, spec.floaters?.length ?? 0);
    this.cmargin = this.d * 0.75;
    if (this.nFloaters) this.col.set(initBodies(spec.floaters!), BODY0 * 4);
    this.bod = this.col.subarray(BODY0 * 4);
    this.counts.bodies = this.nFloaters;
    const box = spec.container === 'box';
    this.bodyWorld = { dt: this.dt, g: spec.gravity, h: this.h, d: this.d, floor: spec.container === 'none' ? -1e4 : spec.floor, x0: box ? -spec.boxW / 2 : -1e4, x1: box ? spec.boxW / 2 : 1e4, z0: box ? -spec.boxD / 2 : -1e4, z1: box ? spec.boxD / 2 : 1e4 };
  }

  private W(r2: number): number {
    const t = this.h * this.h - r2;
    return t > 0 ? this.c6 * t * t * t : 0;
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    const i = this.na;
    if (i >= this.cap) return false;
    const j = 0.04 * this.d;
    this.x[i] = x + (hash(i * 3 + 1) - 0.5) * j;
    this.y[i] = y + (hash(i * 3 + 2) - 0.5) * j;
    this.z[i] = z + (hash(i * 3 + 3) - 0.5) * j;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.na++;
    return true;
  }

  /** The starting state: a blob, a block, or (pour) nothing yet and the stream's cross-section ready. */
  private seed(): void {
    const s = this.spec;
    const d = this.d;
    const fl = s.container === 'none' ? s.floor : this.lo[1];
    if (s.start === 'rain') return;
    if (s.start === 'pour') {
      const rs = 0.28;
      const m = Math.ceil(rs / d);
      for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) if (i * i + j * j <= (rs / d) * (rs / d)) this.stream.push([i * d, j * d]);
      return;
    }
    if (s.start === 'drop') {
      const r = Math.cbrt((3 * s.volume) / (4 * Math.PI));
      const cy = s.floor + Math.max(s.height, r + 0.2);
      const m = Math.ceil(r / d);
      for (let k = -m; k <= m; k++) for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
        const dx = i * d;
        const dy = k * d;
        const dz = j * d;
        if (dx * dx + dy * dy + dz * dz <= r * r && !this.add(s.pour[0] + dx, cy + dy, s.pour[1] + dz, 0, 0, 0)) return;
      }
      return;
    }
    // dam break: a block on the left side of the box, as deep as the box
    const depth = s.container === 'box' ? s.boxD - 1.5 * d : 2;
    const hgt = Math.max(0.3, Math.min(1.5, Math.cbrt(s.volume)));
    const w = s.volume / (depth * hgt);
    const x0 = (s.container === 'box' ? -s.boxW / 2 + 0.75 * d : -1) + d * 0.5;
    const nx = Math.max(1, Math.round(w / d));
    const nz = Math.max(1, Math.round(depth / d));
    const ny = Math.max(1, Math.round(hgt / d));
    for (let k = 0; k < ny; k++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!this.add(x0 + i * d, fl + d * 0.25 + k * d, -depth / 2 + d * 0.5 + j * d, 0, 0, 0)) return;
    }
  }

  /** New layers of the stream arrive as the nozzle's flow requires. */
  private emit(dt: number): void {
    if (this.spec.start === 'rain') return this.rain(dt);
    if (this.spec.start !== 'pour' || this.na >= this.cap) return;
    const sp = this.streamSpeed;
    this.emitAcc += sp * dt;
    const y0 = this.spec.floor + this.spec.height;
    while (this.emitAcc >= this.d && this.na < this.cap) {
      this.emitAcc -= this.d;
      const yy = y0 + this.emitAcc;
      for (const [ox, oz] of this.stream) if (!this.add(this.spec.pour[0] + ox, yy, this.spec.pour[1] + oz, 0, -sp, 0)) break;
      this.emitted++;
    }
  }

  private rain(dt: number): void {
    this.emitAcc += rainRate(this.spec, this.cap) * dt;
    while (this.emitAcc >= rainSize(this.emitted)) {
      const drop = rainDrop(this.emitted++, this.spec, this.d, dt);
      this.emitAcc -= drop.length;
      for (const [x, y, z] of drop) {
        const i = this.born++ % this.cap;
        this.x[i] = x;
        this.y[i] = y;
        this.z[i] = z;
        [this.vx[i], this.vy[i], this.vz[i]] = this.air.birth;
        if (i >= this.na) this.na = i + 1;
      }
    }
  }

  private clamp(i: number): void {
    const lo = this.lo;
    const hi = this.hi;
    if (this.px[i] < lo[0]) this.px[i] = lo[0];
    else if (this.px[i] > hi[0]) this.px[i] = hi[0];
    if (this.py[i] < lo[1]) this.py[i] = lo[1];
    else if (this.py[i] > hi[1]) this.py[i] = hi[1];
    if (this.pz[i] < lo[2]) this.pz[i] = lo[2];
    else if (this.pz[i] > hi[2]) this.pz[i] = hi[2];
    if (this.active && pushOut(this.col, this.counts, this.cmargin, this.px[i], this.py[i], this.pz[i], this.tmp)) {
      this.px[i] = this.tmp[0];
      this.py[i] = this.tmp[1];
      this.pz[i] = this.tmp[2];
      // (the pushed particle may have left the container: back in, the thing then pushes along the wall)
      if (this.px[i] < lo[0]) this.px[i] = lo[0];
      else if (this.px[i] > hi[0]) this.px[i] = hi[0];
      if (this.py[i] < lo[1]) this.py[i] = lo[1];
      else if (this.py[i] > hi[1]) this.py[i] = hi[1];
      if (this.pz[i] < lo[2]) this.pz[i] = lo[2];
      else if (this.pz[i] > hi[2]) this.pz[i] = hi[2];
    }
  }

  /** One project frame. `prev` and `cur` are the solid things at the frame before and at this frame (none: nothing in the way). */
  step(prev: ColliderSet | null = null, cur: ColliderSet | null = null): void {
    const dt = this.dt;
    this.prevSet = prev;
    this.curSet = cur ?? EMPTY_SET;
    for (let s = 0; s < this.substeps; s++) {
      const [nb, nc, ns] = packColliders(this.prevSet, this.curSet, (s + 1) / this.substeps, dt * this.substeps, this.col);
      this.counts.boxes = nb;
      this.counts.caps = nc;
      this.counts.shapes = ns;
      this.counts.fields = this.curSet.shapes?.map((x) => x.field);
      this.active = nb + nc + ns + this.nFloaters > 0;
      this.tick = this.steps * this.substeps + s;
      this.substep(dt);
    }
    this.steps++;
  }

  /** The floaters' state (8 vec4 per body, see colliders.ts), for the poses of a frame and for checkpoints. */
  bodiesState(): Float32Array {
    return Float32Array.from(this.bod.subarray(0, MAX_FLOATERS * BODY_V4 * 4));
  }

  private substep(dt: number): void {
    this.emit(dt);
    const n = this.na;
    if (n === 0) return;
    const { x, y, z, vx, vy, vz, px, py, pz, lam, dx, dy, dz } = this;
    const g = this.spec.gravity;
    const visc = this.spec.viscosity;
    const damp = Math.exp(-(0.05 + 3 * visc * visc) * dt);
    const air = this.air;
    for (let i = 0; i < n; i++) {
      if (this.rainy) {
        if (y[i] < air.spent && rainHash(i, this.tick, 0) < air.again * dt) {
          x[i] = air.from[0] + (rainHash(i, this.tick, 1) - 0.5) * this.spec.boxW;
          z[i] = air.from[1] + (rainHash(i, this.tick, 2) - 0.5) * this.spec.boxD;
          y[i] = air.top + rainHash(i, this.tick, 3) * RAIN_SPEED * dt;
          [vx[i], vy[i], vz[i]] = air.birth;
        }
        if (vy[i] < -RAIN_AIRBORNE) {
          vx[i] += air.wind[0] * dt;
          vz[i] += air.wind[1] * dt;
        }
      }
      vy[i] -= g * dt;
      vx[i] *= damp;
      vy[i] *= damp;
      vz[i] *= damp;
      px[i] = x[i] + vx[i] * dt;
      py[i] = y[i] + vy[i] * dt;
      pz[i] = z[i] + vz[i] * dt;
      // rain drops are tiny and fast: they are traced against boxes and capsules too
      if (this.counts.shapes || (this.rainy && this.counts.boxes + this.counts.caps)) {
        const p = this.tmp;
        p[0] = px[i];
        p[1] = py[i];
        p[2] = pz[i];
        sweepShapes(this.col, this.counts, this.cmargin, x[i], y[i], z[i], p, this.rainy);
        px[i] = p[0];
        py[i] = p[1];
        pz[i] = p[2];
      }
      this.clamp(i);
    }
    this.neighbours(n);
    const h = this.h;
    const h2 = h * h;
    const { nOff, nList, rho0, c6, cs } = this;
    const coh = Math.min(0.3, this.spec.cohesion * 0.3);
    const eps = 0.08 / h2;
    const iters = 3;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < n; i++) {
        let rho = c6 * h2 * h2 * h2;
        let gx = 0;
        let gy = 0;
        let gz = 0;
        let gsum = 0;
        const xi = px[i];
        const yi = py[i];
        const zi = pz[i];
        for (let q = nOff[i], e = nOff[i + 1]; q < e; q++) {
          const j = nList[q];
          const rx = xi - px[j];
          const ry = yi - py[j];
          const rz = zi - pz[j];
          const r2 = rx * rx + ry * ry + rz * rz;
          if (r2 >= h2) continue;
          const t = h2 - r2;
          rho += c6 * t * t * t;
          const r = Math.sqrt(r2) + 1e-9;
          const k = (-cs * (h - r) * (h - r)) / (r * rho0);
          const ax = k * rx;
          const ay = k * ry;
          const az = k * rz;
          gx += ax;
          gy += ay;
          gz += az;
          gsum += ax * ax + ay * ay + az * az;
        }
        let C = rho / rho0 - 1;
        if (C < 0) C *= coh;
        lam[i] = -C / (gsum + gx * gx + gy * gy + gz * gz + eps);
      }
      for (let i = 0; i < n; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        const xi = px[i];
        const yi = py[i];
        const zi = pz[i];
        const li = lam[i];
        for (let q = nOff[i], e = nOff[i + 1]; q < e; q++) {
          const j = nList[q];
          const rx = xi - px[j];
          const ry = yi - py[j];
          const rz = zi - pz[j];
          const r2 = rx * rx + ry * ry + rz * rz;
          if (r2 >= h2) continue;
          const r = Math.sqrt(r2) + 1e-9;
          const k = ((li + lam[j]) * -cs * (h - r) * (h - r)) / (r * rho0);
          sx += k * rx;
          sy += k * ry;
          sz += k * rz;
        }
        dx[i] = sx;
        dy[i] = sy;
        dz[i] = sz;
      }
      // damped (Jacobi over-corrects when many neighbours push at once) and capped, so a squeezed corner cannot throw particles
      const cap = 0.4 * this.d;
      for (let i = 0; i < n; i++) {
        let ex = dx[i] * 0.7;
        let ey = dy[i] * 0.7;
        let ez = dz[i] * 0.7;
        const l = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (l > cap) {
          const k = cap / l;
          ex *= k;
          ey *= k;
          ez *= k;
        }
        px[i] += ex;
        py[i] += ey;
        pz[i] += ez;
        this.clamp(i);
      }
    }
    // velocity from the motion, then XSPH viscosity
    const inv = 1 / dt;
    for (let i = 0; i < n; i++) {
      vx[i] = (px[i] - x[i]) * inv;
      vy[i] = (py[i] - y[i]) * inv;
      vz[i] = (pz[i] - z[i]) * inv;
      const sp2 = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
      if (sp2 > VMAX * VMAX) {
        const k = VMAX / Math.sqrt(sp2);
        vx[i] *= k;
        vy[i] *= k;
        vz[i] *= k;
      }
      // a particle touching a solid thing takes some of its velocity (a moving paddle drags the liquid along)
      const t = this.tmp;
      if (this.active && contactVelocity(this.col, this.counts, this.cmargin, px[i], py[i], pz[i], t, this.rainy ? RAIN_REACH : 1.5)) {
        if (this.rainy && t[4] < RAIN_FLAT) {
          this.runDown(i, nOff[i + 1] - nOff[i], t, dt);
          continue;
        }
        const pull = this.rainy ? RAIN_PULL : CONTACT_PULL;
        vx[i] += (t[0] - vx[i]) * pull;
        vy[i] += (t[1] - vy[i]) * pull;
        vz[i] += (t[2] - vz[i]) * pull;
        // a rain drop that is only slowly coming off the thing stays on it (it beads, and hangs under rims)
        const away = (vx[i] - t[0]) * t[3] + (vy[i] - t[1]) * t[4] + (vz[i] - t[2]) * t[5];
        if (this.rainy && away > 0 && away < RAIN_HOLD) {
          const back = away + Math.max(0, t[6] - this.cmargin) * inv;
          vx[i] -= t[3] * back;
          vy[i] -= t[4] * back;
          vz[i] -= t[5] * back;
        }
      }
    }
    const c = 0.015 + 0.85 * visc;
    for (let i = 0; i < n; i++) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let w = 0;
      for (let q = nOff[i], e = nOff[i + 1]; q < e; q++) {
        const j = nList[q];
        const rx = px[i] - px[j];
        const ry = py[i] - py[j];
        const rz = pz[i] - pz[j];
        const r2 = rx * rx + ry * ry + rz * rz;
        if (r2 >= h2) continue;
        const t = h2 - r2;
        const k = t * t * t;
        sx += (vx[j] - vx[i]) * k;
        sy += (vy[j] - vy[i]) * k;
        sz += (vz[j] - vz[i]) * k;
        w += k;
      }
      // normalised: c = 1 would replace the velocity by the weighted average of the neighbourhood; stored first so every particle sees the old velocities
      const f = w > 0 ? c / (w + h2 * h2 * h2) : 0;
      dx[i] = sx * f;
      dy[i] = sy * f;
      dz[i] = sz * f;
    }
    for (let i = 0; i < n; i++) {
      vx[i] += dx[i];
      vy[i] += dy[i];
      vz[i] += dz[i];
      x[i] = px[i];
      y[i] = py[i];
      z[i] = pz[i];
    }
    // floaters: what the settled particles near each one say about the surface and the flow, then the bodies move
    if (this.nFloaters) {
      this.acc.fill(0);
      for (let i = 0; i < n; i++) {
        if (nOff[i + 1] - nOff[i] >= SETTLED) accumulateLevel(this.bod, this.nFloaters, this.acc, h, x[i], y[i], z[i], vx[i], vy[i], vz[i]);
      }
      stepBodies(this.bod, this.nFloaters, this.acc, this.bodyWorld);
    }
  }

  /**
   * A rain drop on a steep surface or under one (the contact in `t`): it creeps down along it at its own speed, a little faster from a
   * standstill every substep; it is held on, but hanging under something only while it is small (the card's `velocity` is the same).
   */
  private runDown(i: number, near: number, t: Float64Array, dt: number): void {
    const { vx, vy, vz } = this;
    const nx = t[3];
    const ny = t[4];
    const nz = t[5];
    let rx = vx[i] - t[0];
    let ry = vy[i] - t[1];
    let rz = vz[i] - t[2];
    let away = rx * nx + ry * ny + rz * nz;
    rx -= nx * away;
    ry -= ny * away;
    rz -= nz * away;
    // it arrived fast: it all but stops where it hit
    const k = Math.hypot(rx, ry, rz) > 1 ? 0.05 : 1;
    // what gravity adds along the surface in a substep
    const gd = this.spec.gravity * dt;
    const gx = gd * ny * nx;
    const gy = gd * (ny * ny - 1);
    const gz = gd * ny * nz;
    // only the way downhill carries on; what goes sideways (or anywhere, flat under something) soon stops
    const gl = Math.hypot(gx, gy, gz);
    const down = gl > 0.15 * gd ? Math.max(0, (rx * gx + ry * gy + rz * gz) / gl) / gl : 0;
    let sx = (gx * down + (rx - gx * down) * RAIN_SIDE) * k + gx * RAIN_SLIDE;
    let sy = (gy * down + (ry - gy * down) * RAIN_SIDE) * k + gy * RAIN_SLIDE;
    let sz = (gz * down + (rz - gz * down) * RAIN_SIDE) * k + gz * RAIN_SLIDE;
    const run = rainRun(i);
    const sp = Math.hypot(sx, sy, sz);
    if (sp > run) {
      sx *= run / sp;
      sy *= run / sp;
      sz *= run / sp;
    }
    away *= 1 - RAIN_PULL;
    const hold = ny < -0.3 && near > RAIN_HEAVY ? 0 : RAIN_HOLD;
    if (away > 0 && away < hold) away = -Math.max(0, t[6] - this.cmargin) / dt;
    vx[i] = t[0] + sx - gx + nx * away;
    vy[i] = t[1] + sy - gy + ny * away;
    vz[i] = t[2] + sz - gz + nz * away;
  }

  /** Neighbour lists (within the kernel radius, from the guessed positions) with a hashed uniform grid and a counting sort. */
  private neighbours(n: number): void {
    const { px, py, pz, cellOf, cellStart, order, nOff, nList } = this;
    const inv = 1 / this.h;
    const h2 = this.h * this.h;
    cellStart.fill(0);
    const cell = (cx: number, cy: number, cz: number) => (((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) >>> 0) & (GRID - 1);
    for (let i = 0; i < n; i++) {
      const c = cell(Math.floor(px[i] * inv), Math.floor(py[i] * inv), Math.floor(pz[i] * inv));
      cellOf[i] = c;
      cellStart[c + 1]++;
    }
    for (let c = 0; c < GRID; c++) cellStart[c + 1] += cellStart[c];
    const next = this.cellScratch();
    for (let c = 0; c < GRID; c++) next[c] = cellStart[c];
    for (let i = 0; i < n; i++) order[next[cellOf[i]]++] = i;
    let w = 0;
    for (let i = 0; i < n; i++) {
      nOff[i] = w;
      const cx = Math.floor(px[i] * inv);
      const cy = Math.floor(py[i] * inv);
      const cz = Math.floor(pz[i] * inv);
      let count = 0;
      for (let a = -1; a <= 1 && count < MAXN; a++) {
        for (let b = -1; b <= 1 && count < MAXN; b++) {
          for (let c = -1; c <= 1; c++) {
            const k = cell(cx + a, cy + b, cz + c);
            for (let q = cellStart[k], e = cellStart[k + 1]; q < e; q++) {
              const j = order[q];
              if (j === i) continue;
              const rx = px[i] - px[j];
              const ry = py[i] - py[j];
              const rz = pz[i] - pz[j];
              if (rx * rx + ry * ry + rz * rz < h2 && count < MAXN) {
                nList[w++] = j;
                count++;
              }
            }
          }
        }
      }
    }
    nOff[n] = w;
  }

  private scratch: Int32Array | null = null;
  private cellScratch(): Int32Array {
    return (this.scratch ??= new Int32Array(GRID));
  }

  /** Positions of the active particles, x y z interleaved. */
  snapshot(): Float32Array {
    const out = new Float32Array(this.na * 3);
    for (let i = 0; i < this.na; i++) {
      out[i * 3] = this.x[i];
      out[i * 3 + 1] = this.y[i];
      out[i * 3 + 2] = this.z[i];
    }
    return out;
  }

  /** Velocities of the active particles, x y z interleaved (tests). */
  velocities(): Float32Array {
    const out = new Float32Array(this.na * 3);
    for (let i = 0; i < this.na; i++) {
      out[i * 3] = this.vx[i];
      out[i * 3 + 1] = this.vy[i];
      out[i * 3 + 2] = this.vz[i];
    }
    return out;
  }

  /** The container's limits, for tests and the renderer: [x0, y0, z0, x1, z1] (the walls the particle centres cannot cross). */
  bounds(): { lo: [number, number, number]; hi: [number, number, number] } {
    return { lo: this.lo, hi: this.hi };
  }
}

/** Where a run asks for the solid things of a frame it has to simulate (the node fills it in before it asks for the frame). */
export interface ColliderFeed {
  get(frame: number): ColliderSet | undefined;
}

/** One cached simulation: the positions of every frame. */
export class LiquidRun implements LiquidRunLike {
  readonly frames: Float32Array[] = [];
  /** floaters' state of each frame (empty arrays when there are none) */
  private readonly poses: Float32Array[] = [];
  /** the solid things each simulated frame was made with */
  private readonly sets = new Map<number, ColliderSet>();
  private world: LiquidWorld | null;
  private chain: Promise<unknown> = Promise.resolve();
  lastUse = 0;
  /** Total time spent in `step`, ms, and how many steps (diagnostics). */
  stepMs = 0;
  stepCount = 0;
  readonly maxFrames: number;

  constructor(readonly spec: LiquidSpec) {
    this.world = new LiquidWorld(spec);
    this.maxFrames = Math.max(60, Math.min(MAX_FRAMES, Math.floor(RUN_BYTES / (spec.count * 12))));
    this.frames.push(this.world.snapshot());
    this.poses.push(this.world.nFloaters ? this.world.bodiesState() : EMPTY_POSE);
  }

  get frontier(): number {
    return this.frames.length - 1;
  }
  get radius(): number {
    return this.world ? this.world.d : 0.1;
  }
  get spacing(): number {
    return this.world?.d ?? Math.cbrt(this.spec.volume / this.spec.count);
  }

  /** What the solid things of frame `frame` were when it was simulated (undefined: not known). */
  setSig(frame: number): string | undefined {
    return this.sets.get(frame)?.sig;
  }

  /** The frames from `frame` on are no longer right (the wired things changed): forget them, simulate again from `frame - 1`. */
  invalidateFrom(frame: number): void {
    const f = Math.max(1, Math.floor(frame));
    if (f > this.frontier) {
      for (const k of [...this.sets.keys()]) if (k >= f) this.sets.delete(k);
      return;
    }
    this.frames.length = f;
    this.poses.length = f;
    for (const k of [...this.sets.keys()]) if (k >= f) this.sets.delete(k);
    // the processor's world cannot step back: start it again and replay the frames that are still right
    this.world = new LiquidWorld(this.spec);
    for (let j = 1; j < f; j++) this.world.step(this.sets.get(j - 1) ?? null, this.sets.get(j) ?? null);
  }

  /** Make frame `frame` available, stepping forward from the last simulated frame; yields to the browser now and then. */
  ensure(frame: number, feed?: ColliderFeed): Promise<number> {
    const want = Math.max(0, Math.min(this.maxFrames - 1, Math.floor(frame)));
    const job = this.chain.then(async () => {
      let t0 = now();
      while (this.frontier < want && this.world) {
        const f = this.frontier + 1;
        const prev = this.sets.get(f - 1) ?? feed?.get(f - 1) ?? null;
        const cur = feed?.get(f) ?? null;
        if (prev && !this.sets.has(f - 1)) this.sets.set(f - 1, prev);
        if (cur) this.sets.set(f, cur);
        const a = now();
        this.world.step(prev, cur);
        this.stepMs += now() - a;
        this.stepCount++;
        this.frames.push(this.world.snapshot());
        this.poses.push(this.world.nFloaters ? this.world.bodiesState() : EMPTY_POSE);
        if (now() - t0 > 14 && this.frontier < want) {
          await new Promise((r) => setTimeout(r, 0));
          t0 = now();
        }
      }
      return Math.min(want, this.frontier);
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  at(k: number): Float32Array {
    return this.frames[Math.max(0, Math.min(this.frontier, Math.floor(k)))];
  }

  /** The floaters' state at frame `frame` (8 vec4 per body), or null when there are none. */
  bodies(frame: number): Float32Array | null {
    return this.world?.nFloaters || this.spec.floaters?.length ? this.poses[Math.max(0, Math.min(this.frontier, Math.floor(frame)))] : null;
  }

  /** Frame `frame` (as far as it can be simulated): steps forward when needed. */
  async get(frame: number, feed?: ColliderFeed): Promise<Float32Array> {
    const got = await this.ensure(frame, feed);
    return this.at(got);
  }

  dispose(): void {}

  /** The live world (tests). */
  get live(): LiquidWorld | null {
    return this.world;
  }
}

const EMPTY_POSE = new Float32Array(0);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** What the node needs of a run, whichever solver made it. */
export interface LiquidRunLike {
  readonly spec: LiquidSpec;
  lastUse: number;
  readonly spacing: number;
  /** Positions (x y z interleaved) of frame `frame`, simulating forward (or back to a checkpoint and forward) when needed. `feed` brings the solid things of the frames to simulate. */
  get(frame: number, feed?: ColliderFeed, opts?: { lookahead?: boolean }): Promise<Float32Array>;
  /** How far the run has been simulated. */
  readonly frontier: number;
  /** The solid things of a simulated frame, by their signature (undefined: not simulated). */
  setSig(frame: number): string | undefined;
  /** Forget every frame from `frame` on (the wired things changed there). */
  invalidateFrom(frame: number): void;
  /** The floaters' state at a frame that was just asked for (8 vec4 per body; null: there are none). */
  bodies(frame: number): Float32Array | null;
  dispose(): void;
  /** The device object a graphics card run was built on (a new device means a new run). */
  readonly owner?: object;
}

const runs = new Map<string, LiquidRunLike>();
let useClock = 0;

export const liquidSignature = (spec: LiquidSpec): string => JSON.stringify(spec);

export function getLiquidRun(spec: LiquidSpec): LiquidRun;
export function getLiquidRun(spec: LiquidSpec, makeGpu?: () => LiquidRunLike, owner?: object): LiquidRunLike;
/** The run for this spec. A `device: 'gpu'` spec needs `makeGpu` (and `owner`, the device it is built on) to create its run. */
export function getLiquidRun(spec: LiquidSpec, makeGpu?: () => LiquidRunLike, owner?: object): LiquidRunLike {
  const key = liquidSignature(spec);
  let r = runs.get(key);
  if (r && r.owner !== owner && spec.device === 'gpu') {
    r.dispose();
    runs.delete(key);
    r = undefined;
  }
  if (!r) {
    if (spec.device === 'gpu') {
      if (!makeGpu) throw new Error('liquid: no graphics card solver given');
      r = makeGpu();
    } else r = new LiquidRun(spec);
    runs.set(key, r);
    while (runs.size > MAX_RUNS) {
      let oldest: [string, LiquidRunLike] | null = null;
      for (const e of runs) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
      if (!oldest) break;
      oldest[1].dispose();
      runs.delete(oldest[0]);
    }
  }
  r.lastUse = ++useClock;
  return r;
}

export function clearLiquidRuns(): void {
  for (const r of runs.values()) r.dispose();
  runs.clear();
}
