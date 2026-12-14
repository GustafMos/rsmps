/**
 * Points as the source of a gas (Smoke & Fire 3D "Burn from these points"): every point pours fuel, heat and smoke into the cells round it,
 * so a cloud of points (a particle simulation, a model's skin from To Points) burns or smokes where it is and as it moves.
 *
 * `splatEmission` makes one frame's emission grid (per cell: strength, heat 0..1, 0, 0; the react kernel in sim.ts multiplies it with the
 * look's fuel / smoke / heat rates, so a Smoke column still smokes only). It reads the point's size (bigger = stronger and wider), colour
 * (brighter = hotter, Cd alpha scales it) and age (young points burn most, old ones fade). Pure CPU, at most `MAX_POINTS` points (more are thinned evenly).
 */
import type { GasGeo } from './looks';
import type { PointsValue } from '../../types';
import { defaultPointSize, pointsBounds } from '../points';

/** Most points splatted per frame; more are thinned evenly (each kept one counts for the ones skipped). */
export const MAX_POINTS = 40_000;
/** Strength a cell can reach (several points on top of each other do not pour in without end). */
const MAX_STRENGTH = 1.5;

export interface Emission {
  /** `nx * ny * nz * 4` floats, x fastest. */
  data: Float32Array;
  /** Points that touched the box. */
  inside: number;
}

/** Seconds of age over which a point's emission fades to half (ages from Simulate Points are seconds). */
const AGE_HALF = 1.5;

export function splatEmission(points: PointsValue, geo: Pick<GasGeo, 'nx' | 'ny' | 'nz' | 'cell' | 'lo'>): Emission {
  const { nx, ny, nz, cell, lo } = geo;
  const data = new Float32Array(nx * ny * nz * 4);
  const n = points.count;
  if (n <= 0 || points.P.length < n * 3) return { data, inside: 0 };
  const sz = points.attrs.size && points.attrs.size.size === 1 && points.attrs.size.data.length >= n ? points.attrs.size.data : null;
  const dflt = sz ? 0 : defaultPointSize(points, pointsBounds(points));
  const cd = points.attrs.Cd && points.attrs.Cd.size === 4 && points.attrs.Cd.data.length >= n * 4 ? points.attrs.Cd.data : null;
  const age = points.attrs.age && points.attrs.age.size === 1 && points.attrs.age.data.length >= n ? points.attrs.age.data : null;
  const stride = Math.max(1, Math.ceil(n / MAX_POINTS));
  const heat = new Float32Array(nx * ny * nz);
  let inside = 0;
  for (let i = 0; i < n; i += stride) {
    const s = sz ? sz[i] : dflt;
    if (!(s > 0) || !isFinite(s)) continue;
    const alpha = cd ? cd[i * 4 + 3] : 1;
    if (!(alpha > 0)) continue;
    const fade = age ? 1 / (1 + Math.max(0, age[i]) / AGE_HALF) : 1;
    const bright = cd ? Math.max(cd[i * 4], cd[i * 4 + 1], cd[i * 4 + 2]) : 1;
    const px = (points.P[i * 3] - lo[0]) / cell - 0.5, py = (points.P[i * 3 + 1] - lo[1]) / cell - 0.5, pz = (points.P[i * 3 + 2] - lo[2]) / cell - 0.5;
    // the puff is as wide as the point, at least a cell and a half so a thin cloud still feeds the gas
    const R = Math.min(6, Math.max(1.6, (s / cell) * 1.2));
    const x0 = Math.max(1, Math.ceil(px - R)), x1 = Math.min(nx - 2, Math.floor(px + R));
    const y0 = Math.max(0, Math.ceil(py - R)), y1 = Math.min(ny - 2, Math.floor(py + R));
    const z0 = Math.max(1, Math.ceil(pz - R)), z1 = Math.min(nz - 2, Math.floor(pz + R));
    if (x0 > x1 || y0 > y1 || z0 > z1) continue;
    inside++;
    // a bigger point pours more (about its volume, held to 0.4..2 so one huge point does not flood the box)
    const power = Math.min(2, Math.max(0.4, (s / cell) * 0.7)) * fade * alpha * stride;
    const r2 = R * R;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      let o = x0 + nx * (y + ny * z);
      for (let x = x0; x <= x1; x++, o++) {
        const q = ((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / r2;
        if (q >= 1) continue;
        const k = (1 - q) * (1 - q) * power * 0.5;
        data[o * 4] += k;
        heat[o] += k * bright;
      }
    }
  }
  for (let o = 0; o < heat.length; o++) {
    const w = data[o * 4];
    if (w > 0) {
      data[o * 4 + 1] = Math.min(1, heat[o] / w);
      data[o * 4] = Math.min(MAX_STRENGTH, w);
    }
  }
  return { data, inside };
}
