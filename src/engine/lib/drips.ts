/**
 * Drops that fall from a moving point and the stains they leave (node `drips`). All from the time alone: when the drops let go is worked
 * out from the start, the place each one starts at is where the point was then, and a stain is as old as now minus its landing.
 */
import type { ModelPart, Vec3 } from '../types';
import { blotMesh, chance, DULL, flatMesh, onSurface } from './flat-mesh';
import type { Ground } from './ground-of';
import type { ParsedModel } from './gen-model';

export interface DripSettings {
  every: number;
  irregular: number;
  rateStart: number;
  rateEnd: number;
  drop: number;
  stain: number;
  spread: number;
  soak: number;
  pool: number;
  gravity: number;
  floor: number;
  color: number[];
  start: number;
  stop: number;
  seed: number;
}

export const MAX_DROPS = 1500;
/** How long it takes the rate to go from start to end when there is no Stop. */
const RAMP = 20;
/** Seconds a stain keeps soaking in. */
const SOAK_TIME = 4;

/** When the drops let go, up to `now`. */
export function dripTimes(s: DripSettings, now: number): number[] {
  const out: number[] = [];
  const last = s.stop > s.start ? Math.min(now, s.stop) : now;
  const ramp = s.stop > s.start ? s.stop - s.start : RAMP;
  let t = s.start + s.every * 0.4 * chance(s.seed, 0);
  for (let k = 1; t <= last && out.length < MAX_DROPS; k++) {
    out.push(t);
    const rate = s.rateStart + (s.rateEnd - s.rateStart) * Math.min(1, (t - s.start) / ramp);
    t += Math.max(0.02, (s.every / Math.max(0.05, rate)) * (1 + s.irregular * (chance(s.seed, k) * 1.6 - 0.8)));
  }
  return out;
}

export interface Fall {
  /** Which drop (its number from the start). */
  k: number;
  t: number;
  /** Where it let go. */
  from: Vec3;
}

interface Landed {
  k: number;
  at: Vec3;
  normal: Vec3;
  radius: number;
  age: number;
  drops: number;
  area: number;
}

const ball = flatMesh(
  [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1],
  [0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 0, 4, 3, 4, 1, 3, 1, 5, 3, 5, 0, 3],
);
const BLOTS = [0, 1, 2, 3, 4].map((v) => blotMesh(v));

const part = (mesh: ParsedModel, matrix: number[], color: number[], dark = 1): ModelPart => ({
  name: 'Drip',
  mesh,
  matrix,
  shading: 'flat',
  material: DULL,
  tint: { mode: 'override', color: [color[0], color[1], color[2], 1] },
  ...(dark < 1 ? { vary: [dark, dark, dark] as [number, number, number] } : {}),
});

const soakOf = (age: number) => Math.min(1, age / SOAK_TIME);

/** A pool that lies on the ground as it is: rings of points each set on the surface under it. */
function poolMesh(at: Vec3, radius: number, lift: number, ground: (x: number, z: number) => number, seed: number): ParsedModel {
  const sides = 18, rings = 3;
  const pos = [at[0], ground(at[0], at[2]) + lift, at[2]];
  const idx: number[] = [];
  for (let j = 1; j <= rings; j++)
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = radius * (j / rings) * (1 + (j === rings ? 0.35 * (chance(seed + i, 9) - 0.5) : 0));
      const x = at[0] + Math.cos(a) * r, z = at[2] + Math.sin(a) * r;
      pos.push(x, ground(x, z) + lift, z);
    }
  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    idx.push(0, 1 + n, 1 + i);
    for (let j = 1; j < rings; j++) {
      const a = 1 + (j - 1) * sides, b = 1 + j * sides;
      idx.push(a + i, a + n, b + i, b + i, a + n, b + n);
    }
  }
  return flatMesh(pos, idx);
}

/** The parts of this moment: drops in the air, stains and splashes, pools. */
export function dripParts(s: DripSettings, falls: readonly Fall[], ground: Ground | null, now: number): ModelPart[] {
  const out: ModelPart[] = [];
  const under = (x: number, z: number) => ground?.(x, z) ?? { y: s.floor, normal: [0, 1, 0] as Vec3 };
  const stains: Landed[] = [];
  for (const f of falls) {
    const [x, y, z] = f.from;
    const hit = under(x, z);
    const height = Math.max(0, y - hit.y);
    const flight = Math.sqrt((2 * height) / s.gravity);
    const age = now - f.t - flight;
    const size = 0.75 + 0.5 * chance(s.seed * 7 + 1, f.k);
    if (age < 0) {
      const tau = now - f.t;
      const speed = s.gravity * tau;
      const r = (s.drop / 2) * size;
      const stretch = 1.2 + Math.min(2.5, speed * 0.5);
      out.push(part(ball, [r, 0, 0, 0, 0, r * stretch, 0, 0, 0, 0, r, 0, x, y - 0.5 * s.gravity * tau * tau, z, 1], s.color));
      continue;
    }
    const radius = (s.stain / 2) * size;
    const soaked = soakOf(age);
    // a drop on (or close to) an earlier mark joins it
    const near = stains.find((m) => Math.hypot(m.at[0] - x, m.at[2] - z) < Math.max(s.stain * 0.8, Math.sqrt(m.area) * 0.9));
    if (near) {
      near.drops++;
      near.area = Math.min((s.pool / 2) ** 2, near.area + radius * radius * soaked * 0.8);
      continue;
    }
    stains.push({ k: f.k, at: [x, hit.y, z], normal: hit.normal, radius, age, drops: 1, area: radius * radius });
  }
  for (const m of stains) {
    const soaked = soakOf(m.age);
    const dark = 1 - s.soak * 0.4 * soaked;
    // each mark a hair higher than the last few, so two never fight for the same place
    const lift = 0.006 + (m.k % 16) * 0.0003;
    const grow = 1 + s.soak * 0.35 * soaked;
    if (m.drops >= 3) {
      const r = Math.min(s.pool / 2, Math.sqrt(m.area) * grow);
      out.push(part(poolMesh(m.at, r, lift + 0.003, (x, z) => under(x, z).y, s.seed + m.k), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], s.color, dark));
    } else {
      const r = Math.sqrt(m.area) * grow;
      out.push(part(BLOTS[m.k % BLOTS.length], onSurface(m.at, m.normal, r, r, chance(s.seed, m.k + 77) * 6.28, lift), s.color, dark));
    }
    const specks = Math.round(s.spread * 7 * chance(s.seed + 13, m.k) + s.spread * 2);
    for (let i = 0; i < specks; i++) {
      const a = chance(m.k * 17 + i, s.seed + 1) * Math.PI * 2;
      const away = m.radius * (1.4 + 3 * s.spread * chance(m.k * 29 + i, s.seed + 2));
      const r = m.radius * (0.14 + 0.22 * chance(m.k * 37 + i, s.seed + 3));
      const x = m.at[0] + Math.cos(a) * away, z = m.at[2] + Math.sin(a) * away;
      const hit = under(x, z);
      out.push(part(BLOTS[(m.k + i) % BLOTS.length], onSurface([x, hit.y, z], hit.normal, r, r, a, lift), s.color, dark));
    }
  }
  return out;
}
