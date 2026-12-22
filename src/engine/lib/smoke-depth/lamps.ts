/**
 * Depth Smoke lit by Light nodes: where the smoke stands in the lamps' world, and which lamp casts the smoke's self-shadow.
 *
 * The smoke's own space is picture heights (sim.ts). Lamps live in the 3D world of the 3D Scene and Relight, so with no camera wired a point of
 * the smoke is put where Relight would put that point of the depth map: the picture fills the built-in camera's view (RELIGHT_CAMERA), depth 0.5
 * stands at its target and a lamp dragged behind the subject on the picture is behind the smoke too.
 */
import type { CameraValue } from '../../types';
import { orbitPosition } from '../gen-camera';
import type { LightSpec } from '../lights';
import { RELIGHT_CAMERA } from '../relight';

const DIST = -RELIGHT_CAMERA.position[2];
const TAN = Math.tan((RELIGHT_CAMERA.fov * Math.PI) / 360);

export interface LampSpace {
  /** World units per picture height at the camera's target. */
  height: number;
  /** World z of the smoke's z = 0 (the middle of the depth range). */
  z: number;
  /** Distance of the built-in camera from its target; 0 with a wired camera. */
  dist: number;
  /** World units per scene unit with a wired camera; 0 with the built-in one. */
  scale: number;
}

export function lampSpace(near: number, far: number, relief: number, wiredUnit: number | null): LampSpace {
  if (wiredUnit !== null) return { height: wiredUnit, z: 0, dist: 0, scale: wiredUnit };
  const height = 2 * DIST * TAN;
  return { height, z: (0.5 - (near + far) / 2) * relief * height, dist: DIST, scale: 0 };
}

/** A point of the smoke (picture heights) in the lamps' world. `eye` = the smoke camera's distance (sim.ts EYE). The same as `lampPoint` in WGSL. */
export function lampPoint(s: LampSpace, p: readonly number[], eye: number): [number, number, number] {
  if (s.scale > 0) return [p[0] * s.scale, p[1] * s.scale, p[2] * s.scale];
  const z = p[2] * s.height + s.z;
  const k = ((eye / Math.max(eye + p[2], 0.2)) * s.height * Math.max(s.dist + z, 0.05)) / s.dist;
  return [p[0] * k, p[1] * k, z];
}

/** The built-in camera walked round like the smoke's own, for the lamp handles on the picture. */
export function smokeLampCamera(space: LampSpace, turn: number, tilt: number, zoom: number): CameraValue {
  if (!turn && !tilt && zoom === 1) return RELIGHT_CAMERA;
  const target: [number, number, number] = [0, 0, space.z];
  return { ...RELIGHT_CAMERA, fov: (2 * Math.atan(TAN / zoom) * 180) / Math.PI, target, position: orbitPosition(target, DIST + space.z, turn, tilt) };
}

/**
 * The lamp that lights this world point the most, and the direction toward it: the smoke's self-shadow is built for that one alone.
 * An area light is taken as a point at its middle here (the choice only, not the shading).
 */
export function strongestLamp(lamps: readonly LightSpec[], at: readonly number[]): { index: number; toward: [number, number, number] } {
  let best = -1;
  let index = 0;
  let toward: [number, number, number] = [0, 0, -1];
  lamps.forEach((l, i) => {
    const sun = l.kind === 'sun';
    const to = sun ? [-l.dir[0], -l.dir[1], -l.dir[2]] : [l.pos[0] - at[0], l.pos[1] - at[1], l.pos[2] - at[2]];
    const d = Math.hypot(to[0], to[1], to[2]) || 1e-6;
    const L: [number, number, number] = [to[0] / d, to[1] / d, to[2] / d];
    let k = 1;
    if (!sun) {
      const size = l.kind === 'area' ? Math.sqrt((l.width * l.height) / 4) : Math.max(l.size, 0.02);
      const q = (d * d) / (l.reach * l.reach);
      const cut = Math.min(1, Math.max(0, 1 - q * q));
      k = (cut * cut) / (d * d + size * size);
      const c = -(L[0] * l.dir[0] + L[1] * l.dir[1] + L[2] * l.dir[2]);
      if (l.kind === 'spot') k *= Math.min(1, Math.max(0, (c - l.coneCos[1]) / Math.max(l.coneCos[0] - l.coneCos[1], 1e-4)));
      if (l.kind === 'area') k *= Math.max(0, c);
    }
    const power = k * (0.2126 * l.color[0] + 0.7152 * l.color[1] + 0.0722 * l.color[2]);
    if (power > best) [best, index, toward] = [power, i, L];
  });
  return { index, toward };
}

/** Smoke is drawn in display values, where a lamp's linear colour would look far more saturated than picked: keep its strength, give back its hue. */
export const displayHue = (l: LightSpec): LightSpec => {
  const m = Math.max(l.color[0], l.color[1], l.color[2]);
  return m > 0 ? { ...l, color: [0, 1, 2].map((i) => Math.pow(l.color[i] / m, 1 / 2.2) * m) as [number, number, number] } : l;
};
