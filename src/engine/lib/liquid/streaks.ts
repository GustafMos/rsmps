/**
 * How Liquid 3D's rain is drawn: a falling drop is a short streak (more positions behind it along its velocity), drops resting on things
 * stay round. Made from the positions of this frame and the one before, so a frame looks the same however it was reached.
 */

/** Slower than this (units per second) a particle is drawn as it is. */
const FAST = 1.5;
/** Most positions added behind one particle. */
const TAIL = 6;
/** Gap between them, in particle spacings. */
const GAP = 0.7;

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
  /** The speed a newborn particle falls at. */
  birthSpeed: number;
  /** Particles below this are left out. */
  lowest: number;
}

export function rainStreaks(o: StreakInput): Float32Array {
  const { cur, prev, spacing, cap } = o;
  const n = cur.length / 3;
  const out = new Float32Array(n * 3 * (TAIL + 1));
  const newborn = o.born - o.bornBefore;
  let len = 0;
  const put = (x: number, y: number, z: number) => {
    out[len++] = x;
    out[len++] = y;
    out[len++] = z;
  };
  for (let i = 0; i < n; i++) {
    const x = cur[i * 3];
    const y = cur[i * 3 + 1];
    const z = cur[i * 3 + 2];
    if (y < o.lowest) continue;
    put(x, y, z);
    let vx = 0;
    let vy = -o.birthSpeed;
    let vz = 0;
    const age = (((i - o.bornBefore) % cap) + cap) % cap;
    if (age >= newborn && i * 3 < prev.length) {
      vx = (x - prev[i * 3]) / o.frameSeconds;
      vy = (y - prev[i * 3 + 1]) / o.frameSeconds;
      vz = (z - prev[i * 3 + 2]) / o.frameSeconds;
    }
    const speed = Math.hypot(vx, vy, vz);
    if (!(speed > FAST)) continue;
    const gap = GAP * spacing;
    const count = Math.min(TAIL, Math.floor((speed * o.frameSeconds * 0.5) / gap));
    for (let k = 1; k <= count; k++) {
      const s = (k * gap) / speed;
      put(x - vx * s, y - vy * s, z - vz * s);
    }
  }
  return out.slice(0, len);
}
