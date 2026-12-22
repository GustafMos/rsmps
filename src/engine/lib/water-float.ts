/**
 * A thing riding the waves without physics (Group 3D or Model Array with Water wired): lifted by the water under it and tipped with its
 * slope. The same surface as the Water Surface draws (lib/water.ts `waveAt`), so it sits on the waves you see. Its own height 0 is the
 * waterline.
 *
 * How a hull rides: the water is read at a grid over its whole footprint and a plane is fitted through it. Waves shorter than about the
 * hull, along the way they travel, are left out (they cancel out under it), and a hull as big as the waves or bigger answers their slope
 * only partly (it is heavy). Something much smaller than the waves, a buoy, tips with them.
 */
import type { Vec3, WaterValue } from '../types';
import { mul4 } from './path-copies';
import { translation } from './place-parts';
import { waveAt } from './water';

/** The part of a thing on the water: its middle, the direction of its `a` side (a unit vector on the water) and its half sizes. */
export interface Hull {
  x: number;
  z: number;
  ux: number;
  uz: number;
  a: number;
  b: number;
}

/** The hull of a box given in its own frame and placed by the column-major matrix `m` (a turned boat keeps its own length and width). */
export function hullOf(box: { min: Vec3; max: Vec3 }, m: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]): Hull {
  const c = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2);
  const scale = Math.hypot(m[0], m[1], m[2]) || 1;
  const flat = Math.hypot(m[0], m[2]);
  return {
    x: m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12],
    z: m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14],
    ux: flat > 1e-9 ? m[0] / flat : 1,
    uz: flat > 1e-9 ? m[2] / flat : 0,
    a: (scale * (box.max[0] - box.min[0])) / 2,
    b: (scale * (box.max[2] - box.min[2])) / 2,
  };
}

/** Grid points along the two sides, as shares of the half size. */
const ALONG = [-0.9, -0.45, 0, 0.45, 0.9];
const ACROSS = [-0.8, 0, 0.8];
/** Waves are gone under a hull about 1.4 times their length, and fully felt under a third of it (with `waveAt`'s fade). */
const FEEL = 0.25;

/** The column-major 4x4 that puts a thing (calm water at height 0) with this hull on the water; `rock` = how much it tips (1 = as the water). */
export function floatMatrix(w: WaterValue, hull: Hull, rock: number): number[] {
  const { x: cx, z: cz, ux, uz } = hull;
  const a = Math.max(0.02, hull.a), b = Math.max(0.02, hull.b);
  const vx = -uz, vz = ux;
  // how long the hull is along the way a wave travels
  const feel = (dx: number, dz: number) => FEEL * 2 * Math.hypot(a * (dx * ux + dz * uz), b * (dx * vx + dz * vz));
  let sum = 0, su = 0, sv = 0, uu = 0, vv = 0;
  for (const s of ALONG) {
    for (const t of ACROSS) {
      const du = s * a, dv = t * b;
      const h = waveAt(cx + ux * du + vx * dv, cz + uz * du + vz * dv, w.phase, w.waves, feel)[0];
      sum += h;
      su += h * du;
      sv += h * dv;
      uu += du * du;
      vv += dv * dv;
    }
  }
  const lift = w.level + sum / (ALONG.length * ACROSS.length);
  // a heavy hull: about its size against the biggest wave, it takes only part of the slope
  const big = (a + b) / Math.max(1e-4, w.waves.size);
  const keep = rock / (1 + 1.5 * big * big);
  const sa = (su / uu) * keep, sb = (sv / vv) * keep;
  const nx = -(sa * ux + sb * vx), nz = -(sa * uz + sb * vz);
  // turn straight up onto the water's normal (nx, 1, nz)
  const l = Math.hypot(nx, 1, nz);
  const [x, y, z] = [nx / l, 1 / l, nz / l];
  const k = 1 / (1 + y);
  const tilt = [1 - x * x * k, -x, -x * z * k, 0, x, y, z, 0, -x * z * k, -z, 1 - z * z * k, 0, 0, 0, 0, 1];
  return mul4(translation([cx, lift, cz]), mul4(tilt, translation([-cx, 0, -cz])));
}
