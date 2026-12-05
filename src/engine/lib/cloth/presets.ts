import type { ClothSettings } from './types';

/** How fine the cloth is: particles along the longer side, and small steps per frame. */
export const QUALITY = {
  phone: { long: 20, substeps: 5 },
  normal: { long: 36, substeps: 8 },
  high: { long: 60, substeps: 12 },
} as const;
export type Quality = keyof typeof QUALITY;
export const qualityOf = (v: unknown): Quality => (v === 'phone' || v === 'high' ? v : 'normal');

/** Cloth kinds: weight (kg per square metre), link stiffness per small step, air drag and damping. */
export const FABRICS = {
  silk: { density: 0.07, stretch: 1, shear: 0.5, bend: 0.002, damping: 0.25, airDrag: 1.0, airLift: 0.6 },
  cotton: { density: 0.18, stretch: 1, shear: 0.6, bend: 0.01, damping: 0.4, airDrag: 1.0, airLift: 0.5 },
  canvas: { density: 0.4, stretch: 1, shear: 0.8, bend: 0.05, damping: 0.5, airDrag: 1.0, airLift: 0.4 },
  heavy: { density: 0.9, stretch: 1, shear: 0.9, bend: 0.15, damping: 0.7, airDrag: 1.0, airLift: 0.3 },
} as const;
export type Fabric = keyof typeof FABRICS;
export const fabricOf = (v: unknown): Fabric => (v === 'silk' || v === 'canvas' || v === 'heavy' ? v : 'cotton');

/** Particles across and down for a sheet of this size, with the finer side at the quality's particle count (square cells). */
export function gridFor(width: number, height: number, q: Quality): { nx: number; ny: number } {
  const long = QUALITY[q].long;
  const a = width / Math.max(1e-6, height);
  return a >= 1 ? { nx: long, ny: Math.max(4, Math.round(long / a)) } : { nx: Math.max(4, Math.round(long * a)), ny: long };
}

/** Settings of a sheet of cloth from a fabric and a quality; the caller adds `pins`, gravity tweaks and so on. */
export function clothSettings(o: { width: number; height: number; fabric: Fabric; quality: Quality; fps: number; pins: readonly number[]; seed?: number }): ClothSettings {
  const { nx, ny } = gridFor(o.width, o.height, o.quality);
  const f = FABRICS[o.fabric];
  return {
    nx, ny, width: o.width, height: o.height,
    fps: o.fps, substeps: QUALITY[o.quality].substeps,
    ...f,
    gravity: [0, -9.81, 0],
    thickness: 0.012 * Math.max(1, Math.min(2, o.width)),
    friction: 0.4,
    seed: o.seed ?? 1,
    pins: o.pins,
  };
}
