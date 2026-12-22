import { stretchOf } from './gen-3d';
import { rgba, rotationZYX } from './gen-common';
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
export function modelPart(mesh: ParsedModel, p: ModelPartParams, time: Pick<TimeInfo, 'phase'>, material?: MaterialValue | null, bounds: ParsedModel['bounds'] = mesh.bounds): ModelPart {
  // `bounds`: the box Fit to view and the pivot go by (a piece of a split file is placed by the whole file's box)
  const place = modelPlacement(bounds, p, time);
  const mode = p.colorMode === 'tint' || p.colorMode === 'override' ? p.colorMode : 'model';
  const shading = p.shading === 'flat' || p.shading === 'unlit' ? p.shading : 'smooth';
  const c = rgba(p.baseColor ?? [1, 1, 1, 1]);
  return { mesh, matrix: place.modelM, shading, tint: { mode, color: [c[0], c[1], c[2], c[3]] }, ...(material ? { material } : {}) };
}

/** The name of each part of a model as the user sees it: the part's own name, else "Part N". */
export const partNames = (model: ModelValue): string[] => model.parts.map((q, i) => (q.name?.trim() ? q.name.trim() : `Part ${i + 1}`));

/** `part` with a name for the lists (display only; parts are still addressed by number). */
export const namedPart = (part: ModelPart, name: string): ModelPart => ({ ...part, name });

/** The file name of an asset without its extension ('' when unknown). */
export const assetBaseName = (name: string | undefined): string => name?.replace(/\.[^.]*$/, '').trim() ?? '';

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

/** A part that is only a light (see `ModelPart.light`): no triangles, its box is a point. */
export function lightPart(light: NonNullable<ModelPart['light']>, matrix: number[]): ModelPart {
  return { name: 'Light', mesh: emptyMesh(), matrix, light };
}

/* ------------------------------ Model Part: pop one part out of a model ------------------------------ */

const mul4 = (a: readonly number[], b: readonly number[]): number[] => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};

/** Where a part stands in the scene: the middle of its box (the box's 8 corners, placed by `matrix`, averaged). Parts with no triangles use their matrix's move. */
export function partCentre(part: ModelPart): [number, number, number] {
  const { min, max } = part.mesh.bounds;
  const m = part.matrix;
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  return [0, 1, 2].map((r) => m[r] * c[0] + m[4 + r] * c[1] + m[8 + r] * c[2] + m[12 + r]) as [number, number, number];
}

/** The middle of all the parts together (for the handles on a popped part). */
export function modelCentre(model: ModelValue): [number, number, number] {
  const parts = model.parts.filter((p) => p.mesh.triangleCount > 0);
  if (!parts.length) return [0, 0, 0];
  const sum = [0, 0, 0];
  for (const p of parts) partCentre(p).forEach((v, i) => (sum[i] += v));
  return sum.map((v) => v / parts.length) as [number, number, number];
}

export interface PartOffset {
  posX: number; posY: number; posZ: number;
  rotX: number; rotY: number; rotZ: number;
  objectScale: number;
  /** Scale X / Y / Z (absent = 1), along the scene's axes, before this part's turn. */
  stretchX?: number; stretchY?: number; stretchZ?: number;
}

/** Turn and size about `centre`, then move by `pos`: world' = centre + pos + R * s * (world - centre). Column-major 4x4. */
export function partOffsetMatrix(centre: readonly number[], o: PartOffset): number[] {
  const R = rotationZYX(o.rotX, o.rotY, o.rotZ);
  const s = o.objectScale;
  const k = stretchOf(o);
  const rows = [0, 1, 2].map((r) => [R[r * 3] * (s * k[0]), R[r * 3 + 1] * (s * k[1]), R[r * 3 + 2] * (s * k[2])]);
  const t = [0, 1, 2].map((r) => centre[r] + [o.posX, o.posY, o.posZ][r] - (rows[r][0] * centre[0] + rows[r][1] * centre[1] + rows[r][2] * centre[2]));
  return [rows[0][0], rows[1][0], rows[2][0], 0, rows[0][1], rows[1][1], rows[2][1], 0, rows[0][2], rows[1][2], rows[2][2], 0, t[0], t[1], t[2], 1];
}

const NO_OFFSET: PartOffset = { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, objectScale: 1 };

/** The part the Part setting (1-based) points at, kept in range (null = the model has no parts). */
export const partIndex = (n: number, part: number): number => (n <= 0 ? -1 : Math.min(n, Math.max(1, Math.round(part) || 1)) - 1);

/** What a part is called: its own name, else "Part N" (1-based). */
export const partName = (part: ModelPart, index: number): string => part.name?.trim() || `Part ${index + 1}`;

/** Splits one part out: `part` has just that one part (placed by the offset), `rest` all the others, untouched. Same part objects, so nothing is copied. */
export function splitModel(model: ModelValue, part: number, offset: Partial<PartOffset> = {}): { part: ModelValue; rest: ModelValue; index: number } {
  const i = partIndex(model.parts.length, part);
  if (i < 0) return { part: modelValue([]), rest: modelValue([]), index: -1 };
  const o = { ...NO_OFFSET, ...offset };
  const src = model.parts[i];
  const moved = o.posX === 0 && o.posY === 0 && o.posZ === 0 && o.rotX === 0 && o.rotY === 0 && o.rotZ === 0 && o.objectScale === 1 && stretchOf(o).every((v) => v === 1)
    ? src
    : { ...src, matrix: mul4(partOffsetMatrix(partCentre(src), o), src.matrix) };
  return { part: modelValue([moved]), rest: modelValue(model.parts.filter((_, k) => k !== i)), index: i };
}
