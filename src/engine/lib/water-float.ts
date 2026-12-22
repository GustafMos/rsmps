/**
 * A thing riding the waves without physics (Group 3D with Water wired): lifted by the water under it and tipped with its slope. The same
 * surface as the Water Surface draws (lib/water.ts `waveAt`), so it sits on the waves you see. Its own height 0 is the waterline.
 */
import type { Vec3, WaterValue } from '../types';
import { mul4 } from './path-copies';
import { translation } from './place-parts';
import { waveAt } from './water';

/** The column-major 4x4 that puts a thing whose box is `box` (calm water at height 0) on the water; `rock` 0..1 = how much it tips. */
export function floatMatrix(w: WaterValue, box: { min: Vec3; max: Vec3 }, rock: number): number[] {
  const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2;
  // half its size on the water; waves much shorter than the thing do not move it
  const rx = Math.max(0.05, ((box.max[0] - box.min[0]) / 2) * 0.7), rz = Math.max(0.05, ((box.max[2] - box.min[2]) / 2) * 0.7);
  const feel = Math.min(rx, rz) * 0.4;
  const h = (x: number, z: number) => waveAt(x, z, w.phase, w.waves, feel)[0];
  const xa = h(cx - rx, cz), xb = h(cx + rx, cz), za = h(cx, cz - rz), zb = h(cx, cz + rz);
  const lift = w.level + (h(cx, cz) * 2 + xa + xb + za + zb) / 6;
  const nx = (-(xb - xa) / (2 * rx)) * rock, nz = (-(zb - za) / (2 * rz)) * rock;
  // turn straight up onto the water's normal (nx, 1, nz)
  const l = Math.hypot(nx, 1, nz);
  const [x, y, z] = [nx / l, 1 / l, nz / l];
  const k = 1 / (1 + y);
  const tilt = [1 - x * x * k, -x, -x * z * k, 0, x, y, z, 0, -x * z * k, -z, 1 - z * z * k, 0, 0, 0, 0, 1];
  return mul4(translation([cx, lift, cz]), mul4(tilt, translation([-cx, 0, -cz])));
}
