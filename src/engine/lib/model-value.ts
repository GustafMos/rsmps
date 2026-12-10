import { rgba } from './gen-common';
import type { ParsedModel } from './gen-model';
import { modelPlacement, type ModelPlaceParams } from './model-render';
import type { MaterialValue, ModelPart, ModelValue, TimeInfo } from '../types';

/**
 * The 3D Model wire (docs/ENGINE.md "3D Model wire"): builders for nodes that output a `model`.
 *
 * `modelPart` places a mesh with `modelPlacement` (lib/model-render.ts), the same function the node's own picture is drawn with, so
 * a part drawn by the 3D Scene lines up with the node's picture (same Fit to view, Move, scale, rotation, spin and pivot).
 */

export interface ModelPartParams extends ModelPlaceParams {
  shading?: string;
  colorMode?: string;
  baseColor?: readonly number[];
}

/** One part: `mesh` placed as the node's params place it. `time` is only read when the node spins. */
export function modelPart(mesh: ParsedModel, p: ModelPartParams, time: Pick<TimeInfo, 'phase'>, material?: MaterialValue | null): ModelPart {
  const place = modelPlacement(mesh.bounds, p, time);
  const mode = p.colorMode === 'tint' || p.colorMode === 'override' ? p.colorMode : 'model';
  const shading = p.shading === 'flat' || p.shading === 'unlit' ? p.shading : 'smooth';
  const c = rgba(p.baseColor ?? [1, 1, 1, 1]);
  return { mesh, matrix: place.modelM, shading, tint: { mode, color: [c[0], c[1], c[2], c[3]] }, ...(material ? { material } : {}) };
}

/** A 3D Model wire value (no parts = nothing to draw). */
export const modelValue = (parts: ModelPart[]): ModelValue => ({ kind: 'model', parts });

/** A mesh with no triangles: what a part that carries something else (a liquid) holds in `mesh`. */
export function emptyMesh(): ParsedModel {
  return {
    positions: new Float32Array(0), normals: new Float32Array(0), uvs: new Float32Array(0), colors: new Uint8Array(0), indices: new Uint32Array(0),
    groups: [], materials: [], bounds: { min: [0, 0, 0], max: [0, 0, 0] }, vertexCount: 0, triangleCount: 0, hasUVs: false, hasColors: false, notes: [],
  };
}

/** A part that is a liquid (see `ModelPart.liquid`), placed by a move. */
export function liquidPart(liquid: NonNullable<ModelPart['liquid']>, move: [number, number, number]): ModelPart {
  return { mesh: emptyMesh(), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, move[0], move[1], move[2], 1], liquid };
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A part that is a gas (see `ModelPart.volume`): `box` is the box it fills, in the scene's own space. */
export function gasPart(gas: NonNullable<NonNullable<ModelPart['volume']>['gas']>): ModelPart {
  const mesh = emptyMesh();
  mesh.bounds = { min: [...gas.lo], max: [...gas.hi] };
  return { mesh, matrix: [...IDENTITY], volume: { gas } };
}

/** A part that is a fog (see `ModelPart.volume`). It fills no box, so it never changes how a scene is framed. */
export function fogPart(fog: NonNullable<NonNullable<ModelPart['volume']>['fog']>): ModelPart {
  return { mesh: emptyMesh(), matrix: [...IDENTITY], volume: { fog } };
}
