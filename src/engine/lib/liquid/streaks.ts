/**
 * How Liquid 3D's rain is drawn: a falling drop is not part of the liquid's surface but a thin streak (a line from where it is back along
 * its velocity, as a camera's shutter would smear it), drops resting or creeping on things stay beads in the surface. Made from the
 * positions of this frame and the one before, so a frame looks the same however it was reached.
 */

/** Faster than this (units per second) a particle is a streak, slower a bead. */
const FAST = 1.5;
/** How long the shutter is open, seconds: the streak is the way a drop goes in it. */
const SHUTTER = 1 / 40;
/** The particles of one drop sit together: one streak for those this close (particle spacings) to the one before. */
const SAME_DROP = 1.6;
/** Higher than this above its last place a particle was not there before: it is a new drop. */
const REBORN = 0.3;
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
  /** The falling drops: head x y z, tail x y z for each. */
  streaks: Float32Array;
}

export function rainStreaks(o: StreakInput): RainPicture {
  const { cur, prev, cap } = o;
  const n = cur.length / 3;
  const drops = new Float32Array(n * 3);
  const streaks = new Float32Array(n * 6);
  const newborn = o.born - o.bornBefore;
  const near = SAME_DROP * o.spacing;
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
    ns += 6;
  }
  return { drops: drops.slice(0, nd), streaks: streaks.slice(0, ns) };
}
