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
  positions: Float32Array;
  state: Uint8Array;
  /** surface point and normal, 6 a particle */
  at: Float32Array;
}
/** Kept as long as the positions array lives (the run's cache of frames), like the trails and splashes made from them. */
const contacts = new WeakMap<Float32Array, Contacts>();

/** Every solid thing packed by itself with the box around the places it can be touched from, so that only near ones are measured. */
interface Finder {
  key: string;
  cols: Float32Array[];
  counts: PackCounts[];
  /** lo x y z, hi x y z for each */
  bounds: Float64Array;
  /** around all of them */
  all: Float64Array;
}
/** The last one only. */
let lastFinder: Finder | null = null;

function makeFinder(set: ColliderSet, d: number, key: string): Finder {
  const reach = TOUCH * d;
  const cols: Float32Array[] = [];
  const counts: PackCounts[] = [];
  const bounds: number[] = [];
  const all = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const add = (one: ColliderSet, c: readonly number[], e: readonly number[], pad: number) => {
    const col = new Float32Array(PACK_FLOATS);
    const [boxes, caps, shapes] = packColliders(null, one, 1, 1, col);
    cols.push(col);
    counts.push({ boxes, caps, bodies: 0, shapes, fields: one.shapes?.map((s) => s.field) });
    for (let k = 0; k < 3; k++) bounds.push(c[k] - e[k] - pad);
    for (let k = 0; k < 3; k++) bounds.push(c[k] + e[k] + pad);
    for (let k = 0; k < 3; k++) {
      all[k] = Math.min(all[k], c[k] - e[k] - pad);
      all[k + 3] = Math.max(all[k + 3], c[k] + e[k] + pad);
    }
  };
  const none = { boxes: [], caps: [], sig: '', ignored: 0 };
  for (const b of set.boxes) add({ ...none, boxes: [b] }, b.c, [0, 1, 2].map((k) => Math.abs(b.ax[k]) * b.half[0] + Math.abs(b.ay[k]) * b.half[1] + Math.abs(b.az[k]) * b.half[2]), 2 * reach);
  for (const c of set.caps) {
    add({ ...none, caps: [c] }, [0, 1, 2].map((k) => (c.a[k] + c.b[k]) / 2), [0, 1, 2].map((k) => Math.abs(c.a[k] - c.b[k]) / 2 + c.r), 2 * reach);
  }
  for (const s of set.shapes ?? []) {
    const f = s.field;
    const half = [0, 1, 2].map((k) => (f.dims[k] * f.voxel) / 2);
    const mid = [0, 1, 2].map((k) => f.lo[k] + half[k]);
    // an open sheet has a thickness of its own
    const thick = f.open ? Math.max(0.75 * d, (f.shell ?? 0) * s.size) : 0;
    add(
      { ...none, shapes: [s] },
      [0, 1, 2].map((k) => s.c[k] + s.size * (s.ax[k] * mid[0] + s.ay[k] * mid[1] + s.az[k] * mid[2])),
      [0, 1, 2].map((k) => s.size * (Math.abs(s.ax[k]) * half[0] + Math.abs(s.ay[k]) * half[1] + Math.abs(s.az[k]) * half[2])),
      Math.max(2 * reach, reach + thick),
    );
  }
  return { key, cols, counts, bounds: Float64Array.from(bounds), all };
}

const tried = new Float64Array(8);
const nearest = new Float64Array(8);

/** `contactVelocity` over all the things, asking only those whose box holds the point. The result is in `nearest`. */
function touching(f: Finder, margin: number, x: number, y: number, z: number): boolean {
  const all = f.all;
  if (!(x >= all[0] && x <= all[3] && y >= all[1] && y <= all[4] && z >= all[2] && z <= all[5])) return false;
  const b = f.bounds;
  let found = false;
  for (let c = 0, o = 0; c < f.cols.length; c++, o += 6) {
    if (x < b[o] || x > b[o + 3] || y < b[o + 1] || y > b[o + 4] || z < b[o + 2] || z > b[o + 5]) continue;
    if (!contactVelocity(f.cols[c], f.counts[c], margin, x, y, z, tried, TOUCH / 0.75)) continue;
    if (found && !(tried[6] < nearest[6])) continue;
    nearest.set(tried);
    found = true;
  }
  return found;
}

function contactsOf(positions: Float32Array, key: string): Contacts {
  let c = contacts.get(positions);
  if (!c || c.key !== key) {
    const m = positions.length / 3;
    c = { key, positions, state: new Uint8Array(m), at: new Float32Array(m * 6) };
    contacts.set(positions, c);
  }
  return c;
}

/** What particle `i` of these positions is on. */
function stateOf(c: Contacts, i: number, o: WetInput, f: Finder): number {
  const got = c.state[i];
  if (got) return got;
  const { positions, at } = c;
  const d = o.spacing;
  const margin = 0.75 * d;
  const x = positions[i * 3];
  const y = positions[i * 3 + 1];
  const z = positions[i * 3 + 2];
  const j = i * 6;
  let s = NONE;
  if (o.floor !== null && y < o.floor + 1.5 * d) {
    s = FLOOR;
    at[j] = x;
    at[j + 1] = o.floor;
    at[j + 2] = z;
    at[j + 4] = 1;
  } else if (touching(f, margin, x, y, z)) {
    s = THING;
    const nx = nearest[3];
    const ny = nearest[4];
    const nz = nearest[5];
    const open = nearest[7] > 0;
    let by = nearest[6] + nearest[7];
    let px = x - nx * by;
    let py = y - ny * by;
    let pz = z - nz * by;
    // once more from there: a measured shape's distance is not exact from afar (an open sheet has no inside to measure from)
    if (!open && touching(f, margin, px, py, pz)) {
      by = nearest[6];
      px -= nearest[3] * by;
      py -= nearest[4] * by;
      pz -= nearest[5] * by;
    }
    at[j] = px;
    at[j + 1] = py;
    at[j + 2] = pz;
    at[j + 3] = nx;
    at[j + 4] = ny;
    at[j + 5] = nz;
  }
  c.state[i] = s;
  return s;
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

/** Radius of the drop a particle makes, in spacings: worked out once a particle number (there are at most as many as particles). */
let sizes = new Float64Array(0);
const dropSize = (id: number): number => {
  if (id >= sizes.length) {
    const bigger = new Float64Array(Math.max(id + 1, sizes.length * 2, 4096));
    bigger.set(sizes);
    sizes = bigger;
  }
  return sizes[id] || (sizes[id] = DROP_MIN + (DROP_MAX - DROP_MIN) * rainHash(id, 1, 11) ** DROP_SKEW);
};

/** Whether particle `i` went from `a` to `b` by falling or running (not reborn at the top). */
const same = (a: Float32Array, b: Float32Array, i: number): boolean => i * 3 < a.length && b[i * 3 + 1] - a[i * 3 + 1] < REBORN;

/** A number for a positions array: what a cache remembers of its other frames, without holding on to them. */
const serials = new WeakMap<Float32Array, number>();
let serialCount = 0;
const serial = (a: Float32Array): number => {
  let n = serials.get(a);
  if (n === undefined) serials.set(a, (n = ++serialCount));
  return n;
};

/* ---- what a pair of history frames leaves behind: it never changes, only fade and age do ------------------------------------------ */

interface Trail {
  key: string;
  /** `serial` of the earlier frame's positions. */
  from: number;
  frame: number;
  /** As `RainWet.trails`, the fade left to write. */
  segs: Float32Array;
  /** The little drops left behind, as `RainWet.drops` with the radius left to write, and their radius when new. */
  left: Float32Array;
  radius: Float64Array;
}
/** By the later frame of the pair. */
const trailsSeen = new WeakMap<Float32Array, Trail>();

function trailOf(a: { frame: number; positions: Float32Array }, b: { positions: Float32Array }, o: WetInput, f: Finder): Trail {
  const P = a.positions;
  const Q = b.positions;
  const hit = trailsSeen.get(Q);
  if (hit && hit.from === serial(P) && hit.frame === a.frame && hit.key === f.key) return hit;
  const d = o.spacing;
  const A = contactsOf(P, f.key);
  const B = contactsOf(Q, f.key);
  const u = A.at;
  const v = B.at;
  const segs = new List();
  const left = new List();
  const radius: number[] = [];
  const far = (TRAIL_JUMP * d) ** 2;
  const still = (TRAIL_STILL * d) ** 2;
  const m = Math.min(P.length, Q.length) / 3;
  for (let i = 0; i < m; i++) {
    const dx = Q[i * 3] - P[i * 3];
    const dy = Q[i * 3 + 1] - P[i * 3 + 1];
    const dz = Q[i * 3 + 2] - P[i * 3 + 2];
    const step = dx * dx + dy * dy + dz * dz;
    if (step > far || step < still) continue;
    if (stateOf(A, i, o, f) !== THING || stateOf(B, i, o, f) !== THING) continue;
    const j = i * 6;
    segs.push8(u[j], u[j + 1], u[j + 2], TRAIL_WIDTH * d * dropSize(i), v[j], v[j + 1], v[j + 2], 0);
    if (a.frame % 2 || rainHash(i, a.frame, 7) >= LEFT_SHARE) continue;
    radius.push(d * (LEFT_MIN + (LEFT_MAX - LEFT_MIN) * rainHash(i, a.frame, 19)));
    left.push8(u[j], u[j + 1], u[j + 2], 0, u[j + 3], u[j + 4], u[j + 5], rainHash(i, a.frame, 23) * 40);
  }
  const made = { key: f.key, from: serial(P), frame: a.frame, segs: segs.done(), left: left.done(), radius: Float64Array.from(radius) };
  trailsSeen.set(Q, made);
  return made;
}

/* ---- splashes: fast a frame before, on a surface now ----------------------------------------------------------------------------- */

interface Splash {
  key: string;
  /** `serial` of the two frames before. */
  p1: number;
  p2: number;
  frame: number;
  fps: number;
  /** x y z (where it hit), vx vy vz (as thrown up), radius: a droplet. */
  drops: Float64Array;
}
/** By the frame of the hit. */
const splashesSeen = new WeakMap<Float32Array, Splash>();

function splashOf(p0: Float32Array, p1: Float32Array, p2: Float32Array, h: number, fps: number, o: WetInput, f: Finder): Float64Array {
  const hit = splashesSeen.get(p0);
  if (hit && hit.p1 === serial(p1) && hit.p2 === serial(p2) && hit.frame === h && hit.fps === fps && hit.key === f.key) return hit.drops;
  const d = o.spacing;
  const at = contactsOf(p0, f.key);
  const before = contactsOf(p1, f.key);
  const out: number[] = [];
  const m = p0.length / 3;
  // the particles of one raindrop hit together: one splash for them
  let lx = Infinity;
  let ly = 0;
  let lz = 0;
  for (let i = 0; i < m; i++) {
    if (!same(p2, p1, i) || !same(p1, p0, i)) continue;
    if (Math.hypot(p1[i * 3] - p2[i * 3], p1[i * 3 + 1] - p2[i * 3 + 1], p1[i * 3 + 2] - p2[i * 3 + 2]) * fps <= FAST) continue;
    if (stateOf(at, i, o, f) === NONE || stateOf(before, i, o, f) !== NONE) continue;
    const j = i * 6;
    const x = at.at[j];
    const y = at.at[j + 1];
    const z = at.at[j + 2];
    const nx = at.at[j + 3];
    const ny = at.at[j + 4];
    const nz = at.at[j + 5];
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
    for (let k = 0; k < SPLASH_DROPS; k++) {
      const id = i * 8 + k;
      const away = SPLASH_OUT[0] + (SPLASH_OUT[1] - SPLASH_OUT[0]) * rainHash(id, h, 31);
      const turn = rainHash(id, h, 37) * Math.PI * 2;
      const side = SPLASH_SIDE * rainHash(id, h, 41);
      const c = Math.cos(turn) * side;
      const e = Math.sin(turn) * side;
      out.push(x, y, z, nx * away + ax * c + bx * e, ny * away + ay * c + by * e, nz * away + az * c + bz * e, d * (SPLASH_MIN + (SPLASH_MAX - SPLASH_MIN) * rainHash(id, h, 43)));
    }
  }
  const drops = Float64Array.from(out);
  splashesSeen.set(p0, { key: f.key, p1: serial(p1), p2: serial(p2), frame: h, fps, drops });
  return drops;
}

/** As `crowded` of the loose ones: a few are quicker counted against all than with a grid. */
function crowdedFew(points: Float32Array, n: number, spacing: number, loose: Uint8Array, few: number): Uint8Array {
  if (few * n > 250_000) return crowded(points.subarray(0, n * 3), spacing, loose);
  // the same reach and count as `crowded`
  const reach = 1.6 * spacing;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!loose[i]) continue;
    const x = points[i * 3];
    const y = points[i * 3 + 1];
    const z = points[i * 3 + 2];
    let near = 0;
    for (let j = 0; j < n && near <= 9; j++) {
      const dx = points[j * 3] - x;
      if (dx > reach || dx < -reach || j === i) continue;
      if (Math.hypot(dx, points[j * 3 + 1] - y, points[j * 3 + 2] - z) <= reach) near++;
    }
    if (near > 9) out[i] = 1;
  }
  return out;
}

export function rainWet(o: WetInput): RainWet {
  const d = o.spacing;
  const k = o.frame;
  const history = o.history;
  const at = (frame: number): Float32Array | undefined => {
    for (let s = history.length - 1; s >= 0; s--) if (history[s].frame === frame) return history[s].positions;
    return undefined;
  };
  const cur = at(k)!;
  const prev = at(k - 1) ?? cur;
  const key = `${o.set.sig} ${d} ${o.floor}`;
  if (lastFinder?.key !== key) lastFinder = makeFinder(o.set, d, key);
  const finder = lastFinder;
  const now = contactsOf(cur, key);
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
  const birthSpeed = Math.hypot(o.birth[0], o.birth[1], o.birth[2]);
  const lowest = o.floor !== null ? o.floor - 1 : -Infinity;
  const moved = prev !== cur;
  let nr = 0;
  for (let i = 0; i < count; i++) {
    const x = cur[i * 3];
    const y = cur[i * 3 + 1];
    const z = cur[i * 3 + 2];
    if (y < lowest) continue;
    let speed = birthSpeed;
    if (moved && same(prev, cur, i)) speed = Math.hypot(x - prev[i * 3], y - prev[i * 3 + 1], z - prev[i * 3 + 2]) * fps;
    if (speed > FAST) continue;
    ids[nr] = i;
    rest[nr * 3] = x;
    rest[nr * 3 + 1] = y;
    rest[nr * 3 + 2] = z;
    nr++;
  }
  // who touches nothing: only those need to know whether they are in a crowd
  const loose = new Uint8Array(nr);
  let few = 0;
  for (let j = 0; j < nr; j++) {
    if (stateOf(now, ids[j], o, finder) !== NONE) continue;
    loose[j] = 1;
    few++;
  }
  const inPool = few ? crowdedFew(rest, nr, d, loose, few) : loose;
  const a = now.at;
  for (let j = 0; j < nr; j++) {
    const i = ids[j];
    const s = now.state[i];
    const x = cur[i * 3];
    const y = cur[i * 3 + 1];
    const z = cur[i * 3 + 2];
    if (s === THING) {
      drops.push8(a[i * 6], a[i * 6 + 1], a[i * 6 + 2], d * dropSize(i), a[i * 6 + 3], a[i * 6 + 4], a[i * 6 + 5], rainHash(i, 2, 13) * 40);
    } else if (s === FLOOR || inPool[j]) {
      const p = pool.room(3);
      p[pool.n++] = x;
      p[pool.n++] = y;
      p[pool.n++] = z;
    } else {
      const has = moved && same(prev, cur, i);
      drips.push7(x, y, z, has ? (x - prev[i * 3]) * fps : 0, has ? (y - prev[i * 3 + 1]) * fps : 0, has ? (z - prev[i * 3 + 2]) * fps : 0, d * Math.min(1, dropSize(i)) * 0.6);
    }
  }

  // trails and the little drops left along them, from every even frame up to this one
  const from = Math.max(0, k - WET_HISTORY);
  let last: (typeof history)[number] | null = null;
  for (let s = 0; s < history.length; s++) {
    const next = history[s];
    if (next.frame < from || (next.frame % 2 !== 0 && next.frame !== k)) continue;
    const first = last;
    last = next;
    if (!first) continue;
    const fade = 1 - (k - (first.frame + next.frame) / 2) / WET_HISTORY;
    const age = (k - first.frame) / WET_HISTORY;
    if (!(fade > 0)) continue;
    const t = trailOf(first, next, o, finder);
    const n = t.segs.length;
    const out = trails.room(n);
    out.set(t.segs, trails.n);
    for (let j = trails.n + 7; j < trails.n + n; j += 8) out[j] = fade;
    trails.n += n;
    const left = t.left;
    const into = drops.room(left.length);
    for (let j = 0, q = 0; j < left.length; j += 8, q++) {
      const r = t.radius[q] * (1 - age);
      if (!(r > 0)) continue;
      const m = drops.n;
      into[m] = left[j];
      into[m + 1] = left[j + 1];
      into[m + 2] = left[j + 2];
      into[m + 3] = r;
      into[m + 4] = left[j + 4];
      into[m + 5] = left[j + 5];
      into[m + 6] = left[j + 6];
      into[m + 7] = left[j + 7];
      drops.n = m + 8;
    }
  }

  for (let h = Math.max(2, k - SPLASH_FRAMES); h <= k; h++) {
    const p2 = at(h - 2);
    const p1 = at(h - 1);
    const p0 = at(h);
    if (!p0 || !p1 || !p2) continue;
    const hits = splashOf(p0, p1, p2, h, fps, o, finder);
    const t = (k - h + 0.5) / fps;
    for (let j = 0; j < hits.length; j += 7) {
      const vx = hits[j + 3];
      const vy = hits[j + 4];
      const vz = hits[j + 5];
      splashes.push7(hits[j] + vx * t, hits[j + 1] + vy * t - 0.5 * o.gravity * t * t, hits[j + 2] + vz * t, vx, vy - o.gravity * t, vz, hits[j + 6]);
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

/** Every fine drop there will ever be on the models as they stand: only when it is born and how far it has grown depend on the time. */
interface Mist {
  key: string;
  born: Float64Array;
  /** Radius when grown. */
  radius: Float64Array;
  /** As `RainWet.fine`, with the grown radius. */
  drops: Float32Array;
}
/** The last one only (its key holds numbers, not the meshes). */
let lastMist: Mist | null = null;
const meshIds = new WeakMap<object, number>();
let meshCount = 0;

const solid = (q: ModelPart): boolean => !q.mesh.liveKey && q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.liquid && !q.volume && !q.light && !q.lampBody && !q.catcher;

function mistOf(o: WetInput, share: number): Mist {
  const d = o.spacing;
  const parts = o.parts.filter(solid);
  let key = `${d} ${share} ${o.flow} ${o.top} ${o.birth[0]} ${o.birth[1]} ${o.birth[2]}`;
  for (const q of parts) {
    let id = meshIds.get(q.mesh);
    if (id === undefined) meshIds.set(q.mesh, (id = ++meshCount));
    key += `|${id} ${q.matrix.join()}`;
  }
  if (lastMist?.key === key) return lastMist;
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
  const fall = Math.max(RAIN_SPEED, speed);
  const drops = new Float32Array(FINE_MAX * 8);
  const born = new Float64Array(FINE_MAX);
  const radius = new Float64Array(FINE_MAX);
  let n = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const count = Math.floor(wanted[pi] * cut);
    if (count < 1) continue;
    const places = placesOn(parts[pi], count);
    const m = parts[pi].matrix;
    for (let i = 0; i * 6 < places.length && n < FINE_MAX; i++) {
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
      born[n] = -Math.log(Math.max(1e-7, rainHash(id, 5, 53))) / Math.max(1e-6, rate * exposure) + Math.max(0, o.top - py) / fall;
      radius[n] = d * (0.06 + 0.4 * rainHash(id, 7, 59) ** 4);
      const j = n * 8;
      drops[j] = m[0] * x + m[4] * y + m[8] * z + m[12];
      drops[j + 1] = py;
      drops[j + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      drops[j + 3] = radius[n];
      drops[j + 4] = nx;
      drops[j + 5] = ny;
      drops[j + 6] = nz;
      drops[j + 7] = rainHash(id, 9, 61) * 40;
      n++;
    }
  }
  lastMist = { key, born: born.slice(0, n), radius: radius.slice(0, n), drops: drops.slice(0, n * 8) };
  return lastMist;
}

function fineDrops(o: WetInput): Float32Array {
  const share = Math.min(1, Math.max(0, o.fineShare));
  const t = o.frame / Math.max(1, o.fps);
  if (!(share > 0) || !(t > 0)) return new Float32Array(0);
  const { born, radius, drops } = mistOf(o, share);
  const out = new Float32Array(drops.length);
  let n = 0;
  for (let i = 0, j = 0; i < born.length; i++, j += 8) {
    const since = t - born[i];
    if (!(since > 0)) continue;
    out[n] = drops[j];
    out[n + 1] = drops[j + 1];
    out[n + 2] = drops[j + 2];
    // (still growing: smaller than the one kept)
    out[n + 3] = since < FINE_GROW ? radius[i] * (0.4 + 0.6 * (since / FINE_GROW)) : drops[j + 3];
    out[n + 4] = drops[j + 4];
    out[n + 5] = drops[j + 5];
    out[n + 6] = drops[j + 6];
    out[n + 7] = drops[j + 7];
    n += 8;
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

/** What stays the same of each streak: speed and where it starts (0..1 across the volume), and its look. */
let airHash = new Float64Array(0);
let airLook = new Float32Array(0);
function airTable(want: number): void {
  const have = airHash.length / 4;
  if (want <= have) return;
  const hash = new Float64Array(want * 4);
  const look = new Float32Array(want * 2);
  hash.set(airHash);
  look.set(airLook);
  for (let i = have; i < want; i++) {
    hash[i * 4] = AIR_SPEED[0] + (AIR_SPEED[1] - AIR_SPEED[0]) * rainHash(i, 1, 67);
    hash[i * 4 + 1] = rainHash(i, 2, 71);
    hash[i * 4 + 2] = rainHash(i, 3, 73);
    hash[i * 4 + 3] = rainHash(i, 4, 79);
    streakLook(i + 1000003, look, i * 2);
  }
  airHash = hash;
  airLook = look;
}

/** Streaks that never touch anything, all around the box the rain falls in: a closed form of time. Head, tail; brightness, width. */
export function airRain(o: AirRainInput): { data: Float32Array; look: Float32Array } {
  const want = Math.round(AIR_COUNT * Math.max(0, o.amount) * Math.max(0, o.flow));
  airTable(want);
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
    const speed = airHash[i * 4];
    const vx = o.birth[0] * speed;
    const vy = o.birth[1] * speed;
    const vz = o.birth[2] * speed;
    const x = o.center[0] - W / 2 + W * wrap(airHash[i * 4 + 1] + (vx * t) / W);
    const y = bottom + H * wrap(airHash[i * 4 + 2] + (vy * t) / H);
    const z = o.center[1] - D / 2 + D * wrap(airHash[i * 4 + 3] + (vz * t) / D);
    if (Math.abs(x - o.center[0]) < o.boxW / 2 && Math.abs(z - o.center[1]) < o.boxD / 2 && y > o.floor && y < o.top) continue;
    const j = n * 6;
    data[j] = x;
    data[j + 1] = y;
    data[j + 2] = z;
    data[j + 3] = x - vx * SHUTTER;
    data[j + 4] = y - vy * SHUTTER;
    data[j + 5] = z - vz * SHUTTER;
    look[n * 2] = airLook[i * 2];
    look[n * 2 + 1] = airLook[i * 2 + 1];
    n++;
  }
  return { data: data.slice(0, n * 6), look: look.slice(0, n * 2) };
}
