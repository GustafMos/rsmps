/**
 * Rain on things: the CPU part of "a resting drop wets the surface under it". A drop is not a ball any more but a splat that the deferred
 * pass (wet-render.ts) lays on the surface the scene actually drew, so it cannot hang in the air. Everything here is a function of the
 * run's history, the wired things and the frame number: the same frame gives the same numbers however it was reached.
 * All in the liquid's own space.
 */
import type { ModelPart } from '../../types';
import { scatterPoints, surfaceTriangles } from '../scatter-surface';
import { PACK_FLOATS, contactVelocity, packColliders, type ColliderSet, type PackCounts } from './colliders';
import { rainHash, RAIN_SPEED } from './sim';
import { FAST, REBORN, SHUTTER, crowded, streakLook } from './streaks';

/** Frames of history the trails reach back. */
export const WET_HISTORY = 36;
/** A particle's middle this near a surface (particle spacings) is on it. */
const TOUCH = 1.8;
/** Drop radius (particle spacings): most small, few big. */
const DROP_MIN = 0.35;
const DROP_MAX = 1.5;
const DROP_SKEW = 3;
/** Trails: width against the drop, a step longer than this (spacings) is a jump, shorter than that is only jitter. */
const TRAIL_WIDTH = 0.5;
const TRAIL_JUMP = 4;
const TRAIL_STILL = 0.3;
/** Share of the earlier places of a running drop that keep a little drop, and its radius (spacings). */
const LEFT_SHARE = 0.45;
const LEFT_MIN = 0.12;
const LEFT_MAX = 0.3;
/** Splash droplets: frames they live, how many, radius (spacings), speed out of the surface and sideways. */
const SPLASH_FRAMES = 4;
const SPLASH_DROPS = 5;
const SPLASH_MIN = 0.05;
const SPLASH_MAX = 0.12;
const SPLASH_OUT: [number, number] = [0.5, 1.4];
const SPLASH_SIDE = 0.6;
/** Hits this near (spacings) the one before are the same drop. */
const SPLASH_ONE = 2.5;
/** Fine drops: one per (this many spacings)^2 of surface, at most so many in all. */
const FINE_EVERY = 1.1;
export const FINE_MAX = 12000;
/** 1 - exp(-rate * 1.1 * 1.5 s) = 0.6: a face turned to the rain has 60% of its fine drops after 1.5 s at Amount 1. */
const FINE_RATE = -Math.log(0.4) / (1.1 * 1.5);
/** Exposure of a face turned away from the rain (spray gets there too). */
const FINE_SPRAY = 0.1;
const FINE_GROW = 0.3;
/** Surrounding rain: streaks at Amount 1, the volume against the box, fall speed against RAIN_SPEED. */
const AIR_COUNT = 1500;
const AIR_WIDE = 5;
const AIR_HIGH = 2.2;
const AIR_SPEED: [number, number] = [1.3, 2.2];

export interface RainWet {
  /** x y z radius, nx ny nz seed: resting drops on surfaces (and the little ones they left behind), their middle ON the surface. */
  drops: Float32Array;
  /** a.xyz width, b.xyz fade: where running drops have been. */
  trails: Float32Array;
  /** x y z, vx vy vz, radius: slow particles that touch nothing (falling off a rim). */
  drips: Float32Array;
  /** Same layout as `drips`: droplets thrown up where a falling drop hit. */
  splashes: Float32Array;
  /** As `drops`: the mist of tiny drops over the wired models. */
  fine: Float32Array;
  /** x y z: particles that keep the smooth liquid surface (on the floor, or a crowd that touches nothing). */
  pool: Float32Array;
}

export interface WetInput {
  /** Frames of the run in ascending order, the last one is `frame`: every even one of the last WET_HISTORY, and the last 7. */
  history: readonly { frame: number; positions: Float32Array }[];
  frame: number;
  set: ColliderSet;
  /** The wired models' parts, placed in the liquid's own space. */
  parts: readonly ModelPart[];
  spacing: number;
  fps: number;
  /** A new drop's velocity (rainAir(spec).birth). */
  birth: readonly [number, number, number];
  /** Height the rain is born at (scene y). */
  top: number;
  /** Floor height, or null with no floor. */
  floor: number | null;
  gravity: number;
  /** The node's Amount. */
  flow: number;
  /** Share of the fine drops, 0..1. */
  fineShare: number;
}

/* ---- where a particle meets a surface ---------------------------------------------------------------------------------------- */

const NONE = 1;
const THING = 2;
const FLOOR = 3;
interface Contacts {
  key: string;
  state: Uint8Array;
  /** surface point and normal, 6 a particle */
  at: Float32Array;
}
const contacts = new WeakMap<Float32Array, Contacts>();

function surfaceFinder(o: WetInput) {
  const col = new Float32Array(PACK_FLOATS);
  const [boxes, caps, shapes] = packColliders(null, o.set, 1, 1, col);
  const n: PackCounts = { boxes, caps, bodies: 0, shapes, fields: o.set.shapes?.map((s) => s.field) };
  const d = o.spacing;
  const margin = 0.75 * d;
  const reach = TOUCH * d;
  // the box of all the things: most particles are in the air, far from all of them
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const grow = (c: readonly number[], e: readonly number[]) => {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], c[k] - e[k] - 2 * reach);
      hi[k] = Math.max(hi[k], c[k] + e[k] + 2 * reach);
    }
  };
  for (const b of o.set.boxes) grow(b.c, [0, 1, 2].map((k) => Math.abs(b.ax[k]) * b.half[0] + Math.abs(b.ay[k]) * b.half[1] + Math.abs(b.az[k]) * b.half[2]));
  for (const c of o.set.caps) {
    grow(c.a, [c.r, c.r, c.r]);
    grow(c.b, [c.r, c.r, c.r]);
  }
  for (const s of o.set.shapes ?? []) {
    const f = s.field;
    const half = [0, 1, 2].map((k) => (f.dims[k] * f.voxel) / 2);
    const mid = [0, 1, 2].map((k) => f.lo[k] + half[k]);
    grow(
      [0, 1, 2].map((k) => s.c[k] + s.size * (s.ax[k] * mid[0] + s.ay[k] * mid[1] + s.az[k] * mid[2])),
      [0, 1, 2].map((k) => s.size * (Math.abs(s.ax[k]) * half[0] + Math.abs(s.ay[k]) * half[1] + Math.abs(s.az[k]) * half[2])),
    );
  }
  const hit = new Float64Array(8);
  const key = `${o.set.sig} ${d} ${o.floor}`;
  return (positions: Float32Array): ((i: number) => number) & { at: Float32Array } => {
    let c = contacts.get(positions);
    if (!c || c.key !== key) {
      const m = positions.length / 3;
      c = { key, state: new Uint8Array(m), at: new Float32Array(m * 6) };
      contacts.set(positions, c);
    }
    const { state, at } = c;
    const get = (i: number): number => {
      if (state[i]) return state[i];
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];
      let s = NONE;
      if (o.floor !== null && y < o.floor + 1.5 * d) {
        s = FLOOR;
        at.set([x, o.floor, z, 0, 1, 0], i * 6);
      } else if (x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2] && contactVelocity(col, n, margin, x, y, z, hit, TOUCH / 0.75)) {
        s = THING;
        let px = x;
        let py = y;
        let pz = z;
        const nx = hit[3];
        const ny = hit[4];
        const nz = hit[5];
        const open = hit[7] > 0;
        let by = hit[6] + hit[7];
        px -= nx * by;
        py -= ny * by;
        pz -= nz * by;
        // once more from there: a measured shape's distance is not exact from afar (an open sheet has no inside to measure from)
        if (!open && contactVelocity(col, n, margin, px, py, pz, hit, TOUCH / 0.75)) {
          by = hit[6];
          px -= hit[3] * by;
          py -= hit[4] * by;
          pz -= hit[5] * by;
        }
        at.set([px, py, pz, nx, ny, nz], i * 6);
      }
      state[i] = s;
      return s;
    };
    return Object.assign(get, { at });
  };
}

/* ---- growing arrays ------------------------------------------------------------------------------------------------------------ */

class List {
  data = new Float32Array(1024);
  n = 0;
  room(k: number): Float32Array {
    if (this.n + k > this.data.length) {
      const bigger = new Float32Array(Math.max(this.data.length * 2, this.n + k));
      bigger.set(this.data);
      this.data = bigger;
    }
    return this.data;
  }
  push8(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number): void {
    const x = this.room(8);
    let n = this.n;
    x[n++] = a; x[n++] = b; x[n++] = c; x[n++] = d; x[n++] = e; x[n++] = f; x[n++] = g; x[n++] = h;
    this.n = n;
  }
  push7(a: number, b: number, c: number, d: number, e: number, f: number, g: number): void {
    const x = this.room(7);
    let n = this.n;
    x[n++] = a; x[n++] = b; x[n++] = c; x[n++] = d; x[n++] = e; x[n++] = f; x[n++] = g;
    this.n = n;
  }
  done(): Float32Array {
    return this.data.slice(0, this.n);
  }
}

/** Radius of the drop a particle makes, in spacings. */
const dropSize = (id: number): number => DROP_MIN + (DROP_MAX - DROP_MIN) * rainHash(id, 1, 11) ** DROP_SKEW;

/** Whether particle `i` went from `a` to `b` by falling or running (not reborn at the top). */
const same = (a: Float32Array, b: Float32Array, i: number): boolean => i * 3 < a.length && b[i * 3 + 1] - a[i * 3 + 1] < REBORN;

export function rainWet(o: WetInput): RainWet {
  const d = o.spacing;
  const k = o.frame;
  const byFrame = new Map(o.history.map((h) => [h.frame, h.positions]));
  const cur = byFrame.get(k)!;
  const prev = byFrame.get(k - 1) ?? cur;
  const find = surfaceFinder(o);
  const now = find(cur);
  const fps = Math.max(1, o.fps);
  const drops = new List();
  const trails = new List();
  const drips = new List();
  const splashes = new List();
  const pool = new List();
  const count = cur.length / 3;

  // resting particles
  const rest = new Float32Array(count * 3);
  const ids = new Uint32Array(count);
  let nr = 0;
  for (let i = 0; i < count; i++) {
    if (o.floor !== null ? cur[i * 3 + 1] < o.floor - 1 : false) continue;
    let speed = Math.hypot(...o.birth);
    if (same(prev, cur, i) && prev !== cur) speed = Math.hypot(cur[i * 3] - prev[i * 3], cur[i * 3 + 1] - prev[i * 3 + 1], cur[i * 3 + 2] - prev[i * 3 + 2]) * fps;
    if (speed > FAST) continue;
    ids[nr] = i;
    rest.set(cur.subarray(i * 3, i * 3 + 3), nr * 3);
    nr++;
  }
  // who touches nothing: only those need to know whether they are in a crowd
  const loose = new Uint8Array(nr);
  let anyLoose = false;
  for (let j = 0; j < nr; j++) {
    if (now(ids[j]) !== NONE) continue;
    loose[j] = 1;
    anyLoose = true;
  }
  const inPool = anyLoose ? crowded(rest.subarray(0, nr * 3), d, loose) : loose;
  for (let j = 0; j < nr; j++) {
    const i = ids[j];
    const s = now(i);
    const x = cur[i * 3];
    const y = cur[i * 3 + 1];
    const z = cur[i * 3 + 2];
    if (s === THING) {
      const a = now.at;
      drops.push8(a[i * 6], a[i * 6 + 1], a[i * 6 + 2], d * dropSize(i), a[i * 6 + 3], a[i * 6 + 4], a[i * 6 + 5], rainHash(i, 2, 13) * 40);
    } else if (s === FLOOR || inPool[j]) {
      const p = pool.room(3);
      p[pool.n++] = x;
      p[pool.n++] = y;
      p[pool.n++] = z;
    } else {
      const has = same(prev, cur, i) && prev !== cur;
      drips.push7(x, y, z, has ? (x - prev[i * 3]) * fps : 0, has ? (y - prev[i * 3 + 1]) * fps : 0, has ? (z - prev[i * 3 + 2]) * fps : 0, d * Math.min(1, dropSize(i)) * 0.6);
    }
  }

  // trails and the little drops left along them, from every even frame up to this one
  const from = Math.max(0, k - WET_HISTORY);
  const samples = o.history.filter((h) => h.frame >= from && (h.frame % 2 === 0 || h.frame === k));
  for (let s = 0; s + 1 < samples.length; s++) {
    const a = samples[s];
    const b = samples[s + 1];
    const A = find(a.positions);
    const B = find(b.positions);
    const P = a.positions;
    const Q = b.positions;
    const fade = 1 - (k - (a.frame + b.frame) / 2) / WET_HISTORY;
    const age = (k - a.frame) / WET_HISTORY;
    if (!(fade > 0)) continue;
    const m = Math.min(P.length, Q.length) / 3;
    for (let i = 0; i < m; i++) {
      const dx = Q[i * 3] - P[i * 3];
      const dy = Q[i * 3 + 1] - P[i * 3 + 1];
      const dz = Q[i * 3 + 2] - P[i * 3 + 2];
      const step = dx * dx + dy * dy + dz * dz;
      if (step > (TRAIL_JUMP * d) ** 2 || step < (TRAIL_STILL * d) ** 2) continue;
      if (A(i) !== THING || B(i) !== THING) continue;
      const u = A.at;
      const v = B.at;
      const j = i * 6;
      trails.push8(u[j], u[j + 1], u[j + 2], TRAIL_WIDTH * d * dropSize(i), v[j], v[j + 1], v[j + 2], fade);
      if (a.frame % 2 || rainHash(i, a.frame, 7) >= LEFT_SHARE) continue;
      const r = d * (LEFT_MIN + (LEFT_MAX - LEFT_MIN) * rainHash(i, a.frame, 19)) * (1 - age);
      if (r > 0) drops.push8(u[j], u[j + 1], u[j + 2], r, u[j + 3], u[j + 4], u[j + 5], rainHash(i, a.frame, 23) * 40);
    }
  }

  // splashes: fast a frame before, on a surface at frame h
  for (let h = Math.max(2, k - SPLASH_FRAMES); h <= k; h++) {
    const p2 = byFrame.get(h - 2);
    const p1 = byFrame.get(h - 1);
    const p0 = byFrame.get(h);
    if (!p0 || !p1 || !p2) continue;
    const at = find(p0);
    const before = find(p1);
    const t = (k - h + 0.5) / fps;
    const m = p0.length / 3;
    // the particles of one raindrop hit together: one splash for them
    let lx = Infinity;
    let ly = 0;
    let lz = 0;
    for (let i = 0; i < m; i++) {
      if (!same(p2, p1, i) || !same(p1, p0, i)) continue;
      if (Math.hypot(p1[i * 3] - p2[i * 3], p1[i * 3 + 1] - p2[i * 3 + 1], p1[i * 3 + 2] - p2[i * 3 + 2]) * fps <= FAST) continue;
      if (at(i) === NONE || before(i) !== NONE) continue;
      const [x, y, z, nx, ny, nz] = at.at.subarray(i * 6, i * 6 + 6);
      if (Math.hypot(x - lx, y - ly, z - lz) < SPLASH_ONE * d) continue;
      lx = x;
      ly = y;
      lz = z;
      // two directions along the surface
      const sx = Math.abs(ny) < 0.9 ? -nz : 0;
      const sy = Math.abs(ny) < 0.9 ? 0 : nz;
      const sz = Math.abs(ny) < 0.9 ? nx : -ny;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const ax = sx / sl;
      const ay = sy / sl;
      const az = sz / sl;
      const bx = ny * az - nz * ay;
      const by = nz * ax - nx * az;
      const bz = nx * ay - ny * ax;
      for (let j = 0; j < SPLASH_DROPS; j++) {
        const id = i * 8 + j;
        const out = SPLASH_OUT[0] + (SPLASH_OUT[1] - SPLASH_OUT[0]) * rainHash(id, h, 31);
        const turn = rainHash(id, h, 37) * Math.PI * 2;
        const side = SPLASH_SIDE * rainHash(id, h, 41);
        const c = Math.cos(turn) * side;
        const e = Math.sin(turn) * side;
        const vx = nx * out + ax * c + bx * e;
        const vy = ny * out + ay * c + by * e;
        const vz = nz * out + az * c + bz * e;
        splashes.push7(x + vx * t, y + vy * t - 0.5 * o.gravity * t * t, z + vz * t, vx, vy - o.gravity * t, vz, d * (SPLASH_MIN + (SPLASH_MAX - SPLASH_MIN) * rainHash(id, h, 43)));
      }
    }
  }

  return { drops: drops.done(), trails: trails.done(), drips: drips.done(), splashes: splashes.done(), fine: fineDrops(o), pool: pool.done() };
}

/* ---- the mist of fine drops ---------------------------------------------------------------------------------------------------- */

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const areas = new WeakMap<object, number>();
const spread = new WeakMap<object, Map<number, Float32Array>>();

/** `count` places spread over a mesh, in its own space: x y z, nx ny nz. Always the same. */
function placesOn(part: ModelPart, count: number): Float32Array {
  let by = spread.get(part.mesh);
  if (!by) spread.set(part.mesh, (by = new Map()));
  let got = by.get(count);
  if (!got) {
    const points = scatterPoints(surfaceTriangles([{ ...part, matrix: IDENTITY }]), count, { seed: 1, onlyOnTop: 0, minDist: 0 });
    got = new Float32Array(points.length * 6);
    for (let i = 0; i < points.length; i++) got.set([...points[i].p, ...points[i].n], i * 6);
    // a few amounts at most are ever asked for (quality, box size)
    if (by.size > 3) by.clear();
    by.set(count, got);
  }
  return got;
}

function fineDrops(o: WetInput): Float32Array {
  const d = o.spacing;
  const share = Math.min(1, Math.max(0, o.fineShare));
  const t = o.frame / Math.max(1, o.fps);
  if (!(share > 0) || !(t > 0)) return new Float32Array(0);
  const parts = o.parts.filter((q) => !q.mesh.liveKey && q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.liquid && !q.volume && !q.light && !q.lampBody && !q.catcher);
  const wanted = parts.map((q) => {
    let area = areas.get(q.mesh);
    if (area === undefined) areas.set(q.mesh, (area = surfaceTriangles([{ ...q, matrix: IDENTITY }]).total));
    const m = q.matrix;
    const s = Math.cbrt(Math.hypot(m[0], m[1], m[2]) * Math.hypot(m[4], m[5], m[6]) * Math.hypot(m[8], m[9], m[10]));
    return (area * s * s) / (FINE_EVERY * d) ** 2;
  });
  const total = wanted.reduce((a, b) => a + b, 0);
  const cut = total > FINE_MAX ? FINE_MAX / total : 1;
  const speed = Math.hypot(...o.birth) || 1;
  const rx = o.birth[0] / speed;
  const ry = o.birth[1] / speed;
  const rz = o.birth[2] / speed;
  const rate = FINE_RATE * Math.max(0, o.flow);
  const out = new Float32Array(FINE_MAX * 8);
  let n = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const count = Math.floor(wanted[pi] * cut);
    if (count < 1) continue;
    const places = placesOn(parts[pi], count);
    const m = parts[pi].matrix;
    for (let i = 0; i * 6 < places.length && n < out.length; i++) {
      const id = i + pi * 65536;
      if (rainHash(id, 3, 47) >= share) continue;
      const a = i * 6;
      const x = places[a];
      const y = places[a + 1];
      const z = places[a + 2];
      const u = places[a + 3];
      const v = places[a + 4];
      const w = places[a + 5];
      let nx = m[0] * u + m[4] * v + m[8] * w;
      let ny = m[1] * u + m[5] * v + m[9] * w;
      let nz = m[2] * u + m[6] * v + m[10] * w;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const py = m[1] * x + m[5] * y + m[9] * z + m[13];
      const exposure = Math.max(0, -(nx * rx + ny * ry + nz * rz)) + FINE_SPRAY;
      // born by chance, and not before the first of the rain has come down to it
      const born = -Math.log(Math.max(1e-7, rainHash(id, 5, 53))) / Math.max(1e-6, rate * exposure) + Math.max(0, o.top - py) / Math.max(RAIN_SPEED, speed);
      if (!(t > born)) continue;
      const grow = 0.4 + 0.6 * Math.min(1, (t - born) / FINE_GROW);
      const r = d * (0.06 + 0.4 * rainHash(id, 7, 59) ** 4) * grow;
      out[n++] = m[0] * x + m[4] * y + m[8] * z + m[12];
      out[n++] = py;
      out[n++] = m[2] * x + m[6] * y + m[10] * z + m[14];
      out[n++] = r;
      out[n++] = nx;
      out[n++] = ny;
      out[n++] = nz;
      out[n++] = rainHash(id, 9, 61) * 40;
    }
  }
  return out.slice(0, n);
}

/* ---- the rain around ------------------------------------------------------------------------------------------------------------ */

export interface AirRainInput {
  /** Middle of the box rain (x, z), its width and depth, and its bottom and top (scene y). */
  center: [number, number];
  boxW: number;
  boxD: number;
  floor: number;
  top: number;
  birth: readonly [number, number, number];
  frame: number;
  fps: number;
  /** The node's Amount and Rain around. */
  flow: number;
  amount: number;
}

const wrap = (v: number) => v - Math.floor(v);

/** Streaks that never touch anything, all around the box the rain falls in: a closed form of time. Head, tail; brightness, width. */
export function airRain(o: AirRainInput): { data: Float32Array; look: Float32Array } {
  const want = Math.round(AIR_COUNT * Math.max(0, o.amount) * Math.max(0, o.flow));
  const data = new Float32Array(want * 6);
  const look = new Float32Array(want * 2);
  const high = Math.max(0.5, o.top - o.floor);
  const W = AIR_WIDE * o.boxW;
  const D = AIR_WIDE * o.boxD;
  const H = AIR_HIGH * high;
  const bottom = o.floor + high / 2 - H / 2;
  const t = o.frame / Math.max(1, o.fps);
  let n = 0;
  for (let i = 0; i < want; i++) {
    const speed = AIR_SPEED[0] + (AIR_SPEED[1] - AIR_SPEED[0]) * rainHash(i, 1, 67);
    const vx = o.birth[0] * speed;
    const vy = o.birth[1] * speed;
    const vz = o.birth[2] * speed;
    const x = o.center[0] - W / 2 + W * wrap(rainHash(i, 2, 71) + (vx * t) / W);
    const y = bottom + H * wrap(rainHash(i, 3, 73) + (vy * t) / H);
    const z = o.center[1] - D / 2 + D * wrap(rainHash(i, 4, 79) + (vz * t) / D);
    if (Math.abs(x - o.center[0]) < o.boxW / 2 && Math.abs(z - o.center[1]) < o.boxD / 2 && y > o.floor && y < o.top) continue;
    data.set([x, y, z, x - vx * SHUTTER, y - vy * SHUTTER, z - vz * SHUTTER], n * 6);
    streakLook(i + 1000003, look, n * 2);
    n++;
  }
  return { data: data.slice(0, n * 6), look: look.slice(0, n * 2) };
}
