import { renderModelParts, type ModelRenderCtx, type PartsDrawParams } from './model-render';
import type { CameraValue, ImageValue, ModelPart, ModelValue } from '../types';

/** The wires of the nodes that change a 3D Model: one Model in, the changed Model out, plus a picture of it. */
export const MODEL_TOOL_INPUTS = { model: { type: 'model', required: true, label: '3D Model' } } as const;
export const MODEL_TOOL_OUTPUTS = { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } } as const;
export const NEEDS_MODEL = 'Wire a 3D Model in';

/** The default look (like a fresh 3D Scene), so a node of this kind shows its result as soon as it is added. */
const LOOK: PartsDrawParams = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

export const drawModelParts = (ctx: ModelRenderCtx & { canvas: { width: number; height: number; unit?: number } }, parts: ModelPart[], camera: CameraValue | null = null, size: { width: number; height: number; unit?: number } = ctx.canvas): Promise<ImageValue> =>
  renderModelParts(ctx, LOOK, size, camera, parts);

export const partsOf = (v: ModelValue | null | undefined): ModelPart[] => (v && v.kind === 'model' ? v.parts : []);
