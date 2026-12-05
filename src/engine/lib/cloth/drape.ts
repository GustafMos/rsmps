/**
 * A square sheet that falls and drapes over things: the layout, the start pose, the pins and the ground of the Cloth node.
 * Everything is in SCENE units (the units of the 3D Model wire). The sheet starts flat, above the highest of the things it drapes over
 * (or hanging from a rod, for a curtain) and falls from frame 0; the ground is the lowest point of those things.
 */
import { clothSettings, type Fabric, type Quality } from './presets';
import { particleIndex } from './solver';
import type { ClothCollider, ClothSettings, ClothWind, V3 } from './types';
import { windSpeed } from './flag';

export type HoldBy = 'none' | 'corners' | 'edge' | 'four';
export const holdOf = (v: unknown): HoldBy => (v === 'corners' || v === 'edge' || v === 'four' ? v : 'none');

export interface DrapeSpec {
  /** Side of the square sheet, scene units. */
  size: number;
  hold: HoldBy;
  /** How far above the highest thing the sheet starts (or the rod hangs). */
  drop: number;
  fabric: Fabric;
  quality: Quality;
  fps: number;
}

export function drapeSettings(spec: DrapeSpec): ClothSettings {
  const size = Math.min(20, Math.max(0.2, spec.size));
  const s = clothSettings({ width: size, height: size, fabric: spec.fabric, quality: spec.quality, fps: spec.fps, pins: [] });
  s.thickness = 0.012 * Math.max(1, Math.min(2, size));
  // a sheet over a small round thing (a head) must stay on it: contact grips hard, or the weight of the hanging cloth pulls it off
  s.friction = 2;
  const { nx, ny } = s;
  const top = Array.from({ length: nx }, (_, i) => particleIndex(nx, i, 0));
  s.pins =
    spec.hold === 'edge' ? top
    : spec.hold === 'corners' ? [top[0], top[nx - 1]]
    : spec.hold === 'four' ? [top[0], top[nx - 1], particleIndex(nx, 0, ny - 1), particleIndex(nx, nx - 1, ny - 1)]
    : [];
  return s;
}

/** What the sheet is placed from: the box of the things it drapes over. */
export interface Under {
  min: V3;
  max: V3;
}

export interface DrapeStart {
  start: Float64Array;
  pinTargets: Float64Array;
  /** y of the ground. */
  ground: number;
}

/**
 * The first pose. No hold, "Four corners": flat and level above the things. "Top edge" / "Top corners": a curtain, hanging in a plane
 * just behind them (away from the camera), top at the same height.
 */
export function drapeStart(settings: ClothSettings, spec: DrapeSpec, under: Under): DrapeStart {
  const { nx, ny } = settings;
  const size = settings.width;
  const cx = (under.min[0] + under.max[0]) / 2, cz = (under.min[2] + under.max[2]) / 2;
  const top = under.max[1] + Math.max(0, spec.drop);
  const start = new Float64Array(nx * ny * 3);
  const vertical = spec.hold === 'edge' || spec.hold === 'corners';
  const zBack = under.max[2] + 0.2;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const u = i / (nx - 1) - 0.5, v = j / (ny - 1) - 0.5;
      const k = (j * nx + i) * 3;
      if (vertical) {
        start[k] = cx + u * size;
        start[k + 1] = top - (j / (ny - 1)) * size;
        start[k + 2] = zBack;
      } else {
        // a tiny fixed ripple so a perfectly flat sheet never lands in a perfectly flat heap
        start[k] = cx + u * size;
        start[k + 1] = top + 0.004 * size * Math.sin(u * 9 + v * 7);
        start[k + 2] = cz + v * size;
      }
    }
  }
  const pinTargets = new Float64Array(settings.pins.length * 3);
  settings.pins.forEach((p, n) => pinTargets.set([start[p * 3], start[p * 3 + 1], start[p * 3 + 2]], n * 3));
  return { start, pinTargets, ground: under.min[1] };
}

/** The things and the floor as colliders (same order every frame: the things, then the floor). */
export const drapeColliders = (things: readonly ClothCollider[], ground: number): ClothCollider[] => [...things, { kind: 'plane', normal: [0, 1, 0], offset: ground }];

/** Steady wind, blowing toward `windDir` degrees (0 = to the right, 90 = away from the camera). */
export function drapeWind(wind: number, windDir: number): ClothWind {
  const th = (windDir * Math.PI) / 180;
  const sp = windSpeed(wind);
  return { velocity: [Math.cos(th) * sp, 0, Math.sin(th) * sp], gust: 0.3, turbulence: sp > 0 ? 0.3 : 0 };
}

/** The shape under the cloth when nothing is wired: a ball or a box standing on the ground (y = 0), scene units. */
export const SHAPES = {
  ball: { radius: 0.5, centre: [0, 0.5, 0] as V3 },
  box: { half: [0.5, 0.4, 0.5] as V3, centre: [0, 0.4, 0] as V3 },
} as const;
