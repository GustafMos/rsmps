import { PACK_FLOATS, contactVelocity, packColliders, type ColliderSet } from './colliders';
import { rainHash } from './sim';

/**
 * How Liquid 3D's rain is drawn: a falling drop is not part of the liquid's surface but a thin streak (a line from where it is back along
 * its velocity, as a camera's shutter would smear it), drops resting or creeping on things stay beads in the surface. Made from the
 * positions of this frame and the one before, so a frame looks the same however it was reached.
 */

/** Faster than this (units per second) a particle is a streak, slower a bead. */
export const FAST = 1.5;
/** How long the shutter is open, seconds: the streak is the way a drop goes in it. */
export const SHUTTER = 1 / 24;
/** The particles of one drop sit together: one streak for those this close (particle spacings) to the one before. */
const SAME_DROP = 1.6;
/** Higher than this above its last place a particle was not there before: it is a new drop. */
export const REBORN = 0.3;
/** Width of a streak, in particle spacings. */
export const STREAK_WIDTH = 0.25;

export interface StreakInput {
  /** x y z interleaved; `prev` is the frame before. */
  cur: Float32Array;
  prev: Float32Array;
  spacing: number;
  /** Seconds a frame. */
  frameSeconds: number;
  /** Particles born before the frame `prev` / by this frame (the ring's slot is the number % `cap`): the newborn have no earlier position. */
  bornBefore: number;
  born: number;
  cap: number;
  /** The velocity a newborn particle has. */
  birth: readonly [number, number, number];
  /** Particles below this are left out. */
  lowest: number;
}

export interface RainPicture {
  /** The beads: positions x y z interleaved, drawn as the liquid's surface. */
  drops: Float32Array;
  /** Which particle each bead is: it keeps this number for as long as it lives. */
  ids: Uint32Array;
  /** The falling drops: head x y z, tail x y z for each. */
  streaks: Float32Array;
  /** Brightness and width (times the streak width) of each streak, always the same for the same particle. */
  look: Float32Array;
}

/** A streak's brightness (0.35..1) and width (0.5..1.4) by its number. */
export function streakLook(id: number, out: Float32Array, at: number): void {
  out[at] = 0.35 + 0.65 * rainHash(id, 17, 3);
  out[at + 1] = 0.5 + 0.9 * rainHash(id, 29, 5);
}

export function rainStreaks(o: StreakInput): RainPicture {
  const { cur, prev, cap } = o;
  const n = cur.length / 3;
  const drops = new Float32Array(n * 3);
  const ids = new Uint32Array(n);
  const streaks = new Float32Array(n * 6);
  const newborn = o.born - o.bornBefore;
  const near = SAME_DROP * o.spacing;
  const look = new Float32Array(n * 2);
  let nd = 0;
  let ns = 0;
  let lx = Infinity;
  let ly = Infinity;
  let lz = Infinity;
  for (let i = 0; i < n; i++) {
    const x = cur[i * 3];
    const y = cur[i * 3 + 1];
    const z = cur[i * 3 + 2];
    if (y < o.lowest) continue;
    let [vx, vy, vz] = o.birth;
    const age = (((i - o.bornBefore) % cap) + cap) % cap;
    if (age >= newborn && i * 3 < prev.length && y - prev[i * 3 + 1] < REBORN) {
      vx = (x - prev[i * 3]) / o.frameSeconds;
      vy = (y - prev[i * 3 + 1]) / o.frameSeconds;
      vz = (z - prev[i * 3 + 2]) / o.frameSeconds;
    }
    if (!(Math.hypot(vx, vy, vz) > FAST)) {
      ids[nd / 3] = i;
      drops[nd++] = x;
      drops[nd++] = y;
      drops[nd++] = z;
      continue;
    }
    if (Math.hypot(x - lx, y - ly, z - lz) < near) continue;
    lx = x;
    ly = y;
    lz = z;
    streaks.set([x, y, z, x - vx * SHUTTER, y - vy * SHUTTER, z - vz * SHUTTER], ns);
    streakLook(i, look, ns / 3);
    ns += 6;
  }
  return { drops: drops.slice(0, nd), ids: ids.slice(0, nd / 3), streaks: streaks.slice(0, ns), look: look.slice(0, ns / 3) };
}

/** A bead is looked for on a surface this near (particle spacings), and drawn with its middle this far out of it. */
const SIT_REACH = 1.8;
const SIT = 0.1;

/**
 * Beads as they are drawn on things: the solver keeps a particle's middle clear of a surface, so drawn there it would be a marble standing
 * on it. Each one is sunk until about half of it shows. Only the picture: the simulation does not know.
 */
export function sitOn(drops: Float32Array, set: ColliderSet, spacing: number): Float32Array {
  if (!set.boxes.length && !set.caps.length && !set.shapes?.length) return drops;
  const col = new Float32Array(PACK_FLOATS);
  const [boxes, caps, shapes] = packColliders(null, set, 1, 1, col);
  const n = { boxes, caps, bodies: 0, shapes, fields: set.shapes?.map((s) => s.field) };
  // the solver's own margin, so that a thin sheet has the same thickness here
  const margin = 0.75 * spacing;
  const hit = new Float64Array(7);
  const out = drops.slice();
  for (let i = 0; i < out.length; i += 3) {
    if (!contactVelocity(col, n, margin, out[i], out[i + 1], out[i + 2], hit, SIT_REACH / 0.75)) continue;
    // fully sunk when it touches, less the farther off it is (a second layer, a hanging drop)
    const near = 1 - Math.max(0, hit[6] - margin) / (SIT_REACH * spacing - margin);
    const by = (hit[6] - SIT * spacing) * near;
    for (let k = 0; k < 3; k++) out[i + k] -= hit[3 + k] * by;
  }
  return out;
}

/** A drop with more neighbours than this within BEAD_REACH (particle spacings) is part of a pool. */
const BEAD_REACH = 1.6;
const POOL_OVER = 9;

/** No two drops of rain are the same size: a bead's size against the usual one, always the same for the same particle. Mostly small ones. */
function beadSize(id: number): number {
  const h = (Math.imul(id + 1, 0x9e3779b1) >>> 0) / 2 ** 32;
  return 0.55 + 0.8 * h * h;
}

/** Which of the points (x y z interleaved) sit in a pool: more than POOL_OVER neighbours within BEAD_REACH. */
export function crowded(drops: Float32Array, spacing: number, only?: Uint8Array): Uint8Array {
  const n = drops.length / 3;
  const reach = BEAD_REACH * spacing;
  const grid = new Map<number, number[]>();
  const S = 1 << 17;
  const key = (x: number, y: number, z: number) => ((x + S / 2) * S + (y + S / 2)) * S + (z + S / 2);
  const cell = (v: number) => Math.floor(v / reach);
  for (let i = 0; i < n; i++) {
    const k = key(cell(drops[i * 3]), cell(drops[i * 3 + 1]), cell(drops[i * 3 + 2]));
    const at = grid.get(k);
    if (at) at.push(i);
    else grid.set(k, [i]);
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (only && !only[i]) continue;
    const x = drops[i * 3];
    const y = drops[i * 3 + 1];
    const z = drops[i * 3 + 2];
    let near = 0;
    for (let c = 0; c < 27 && near <= POOL_OVER; c++) {
      for (const j of grid.get(key(cell(x) + (c % 3) - 1, cell(y) + (Math.floor(c / 3) % 3) - 1, cell(z) + Math.floor(c / 9) - 1)) ?? []) {
        if (j !== i && Math.hypot(drops[j * 3] - x, drops[j * 3 + 1] - y, drops[j * 3 + 2] - z) <= reach) near++;
      }
    }
    if (near > POOL_OVER) out[i] = 1;
  }
  return out;
}

/**
 * Resting drops split into lone beads (x y z and size of each, drawn one by one as lenses) and pools (x y z, drawn as the liquid's surface);
 * the order is kept.
 */
export function splitBeads(drops: Float32Array, ids: Uint32Array, spacing: number): { beads: Float32Array; pool: Float32Array } {
  const n = drops.length / 3;
  const inPool = crowded(drops, spacing);
  const beads = new Float32Array(n * 4);
  const pool = new Float32Array(n * 3);
  let nb = 0;
  let np = 0;
  for (let i = 0; i < n; i++) {
    const x = drops[i * 3];
    const y = drops[i * 3 + 1];
    const z = drops[i * 3 + 2];
    if (inPool[i]) {
      pool.set([x, y, z], np);
      np += 3;
    } else {
      beads.set([x, y, z, beadSize(ids[i])], nb);
      nb += 4;
    }
  }
  return { beads: beads.slice(0, nb), pool: pool.slice(0, np) };
}
