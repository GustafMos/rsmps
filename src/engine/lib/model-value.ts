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

const FAR = new WeakMap<ParsedModel, { key: string; r: number }>();
/** Distance from `c` to the farthest vertex of `mesh` (cached per mesh and point). */
function farthest(mesh: ParsedModel, c: readonly number[]): number {
  const key = `${c[0]},${c[1]},${c[2]}`;
  const hit = FAR.get(mesh);
  if (hit && hit.key === key) return hit.r;
  const a = mesh.positions;
  let m = 0;
  for (let i = 0; i + 2 < a.length; i += 3) {
    const d = (a[i] - c[0]) ** 2 + (a[i + 1] - c[1]) ** 2 + (a[i + 2] - c[2]) ** 2;
    if (d > m) m = d;
  }
  const r = Math.sqrt(m);
  FAR.set(mesh, { key, r });
  return r;
}

/** One part: `mesh` placed as the node's params place it. `time` is only read when the node spins. */
export function modelPart(mesh: ParsedModel, p: ModelPartParams, time: Pick<TimeInfo, 'phase'>, material?: MaterialValue | null): ModelPart {
  const place = modelPlacement(mesh.bounds, p, time);
  const mode = p.colorMode === 'tint' || p.colorMode === 'override' ? p.colorMode : 'model';
  const shading = p.shading === 'flat' || p.shading === 'unlit' ? p.shading : 'smooth';
  const c = rgba(p.baseColor ?? [1, 1, 1, 1]);
  const frame = { center: [place.pe[0], place.pe[1], place.pe[2]] as [number, number, number], radius: farthest(mesh, place.c) * place.fit * p.objectScale, matrix: place.modelM };
  return { mesh, matrix: place.modelM, frame, shading, tint: { mode, color: [c[0], c[1], c[2], c[3]] }, ...(material ? { material } : {}) };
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
