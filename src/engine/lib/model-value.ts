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
