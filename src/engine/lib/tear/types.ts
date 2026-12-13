/**
 * Tear Apart: shared types. A "sheet" is what gets torn (particles + triangles + colours, standing upright, facing the front camera);
 * the "settings" are the numbers the solver needs. Pure data, no graphics card here.
 */

export type TearMaterial = 'paper' | 'goo';
export type TearHow = 'pulled' | 'rip' | 'hang' | 'burst';

export interface TearSettings {
  material: TearMaterial;
  how: TearHow;
  /** Pull speed, scene units per second (each side). */
  pullSpeed: number;
  /** 0.2..3: how hard it is to tear (1 = a normal sheet). */
  toughness: number;
  /** 0..1: Paper, how uneven the rip line is. */
  raggedness: number;
  /** 1.5..12: Goo, how many times its length a strand stretches before it snaps. */
  stretchiness: number;
  /** 0..3: gravity (1 = normal). */
  sag: number;
  seed: number;
  /** Small steps per frame. */
  substeps: number;
  /** Relaxation passes per small step. */
  iterations: number;
  /** Seconds before the pull starts. */
  delay: number;
  fps: number;
}

export interface TearSheet {
  count: number;
  /** Rest positions, xyz per particle, scene units. */
  P: Float32Array;
  tris: Uint32Array;
  /** Straight sRGB rgba per particle. */
  color: Float32Array;
  /** 1 = the particle is part of the sheet (a picture's clear pixels are 0 and take no part). */
  present: Uint8Array;
  /** Bounds of the sheet: x0 y0 z0 x1 y1 z1. */
  box: [number, number, number, number, number, number];
  /** Typical distance between neighbours. */
  spacing: number;
  /** Set for a regular grid (cols x rows, row 0 at the top). */
  grid?: { cols: number; rows: number };
  /** Draw every link as a thin strand (a cloud of points that could not be joined into triangles). */
  linksOnly?: boolean;
}

/** The "Tear here" drawing: one number 0..1 per pixel, row 0 at the top, covering the sheet's x / y box. */
export interface TearMask {
  width: number;
  height: number;
  data: Float32Array;
}

export const DEFAULT_SETTINGS: TearSettings = {
  material: 'paper',
  how: 'pulled',
  pullSpeed: 0.7,
  toughness: 1,
  raggedness: 0.5,
  stretchiness: 3.2,
  sag: 1,
  seed: 1,
  substeps: 6,
  iterations: 2,
  delay: 0.3,
  fps: 30,
};
