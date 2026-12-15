/**
 * Shared parts of the single-purpose 3D shape tools (Transform 3D, Twist 3D, Bend 3D, Mirror 3D, Repeat 3D, Bevel 3D, Hollow 3D,
 * Displace 3D). Each takes a Solid and gives back a Solid with ONE change made; the picture of the result is drawn with the same default
 * look as a plain 3D Boolean, so a freshly added tool shows the object right away. The tool's settings are only its own operation.
 */
import { renderSdf, type SdfRenderParams } from './sdf-render';
import { SDF_SCENE_EXTRA_INPUTS, SDF_SCENE_PARAMS } from './sdf-scene-params';
import type { CameraValue, MaterialValue, NodeGpu, ParamDef, SdfValue } from '../types';

/** The wire the tools need: one Solid in. */
export const SOLID_IN = { type: 'sdf', required: true, label: 'Solid' } as const;

/** Inputs of every tool: the Solid, plus the optional camera / material / size of the picture. */
export const SHAPE_TOOL_INPUTS = { solid: SOLID_IN, ...SDF_SCENE_EXTRA_INPUTS } as const;

/** Outputs of every tool: the changed Solid first, then the picture (only drawn when something uses it). */
export const SHAPE_TOOL_OUTPUTS = { solid: { type: 'sdf', label: 'Solid' }, image: { type: 'image', label: 'Image' } } as const;

/** The default look of 3D Boolean (not exposed as settings here). */
const { shape2dFrom: _from, shape2dThreshold: _thr, ...RENDER_PARAMS } = SDF_SCENE_PARAMS;
void _from;
void _thr;
let looks: SdfRenderParams | null = null;
const defaultLook = (): SdfRenderParams => {
  if (!looks) {
    const defs: Record<string, ParamDef> = { ...RENDER_PARAMS, ao: { ...RENDER_PARAMS.ao, default: 0 } };
    const d: Record<string, unknown> = {};
    for (const [k, def] of Object.entries(defs)) d[k] = structuredClone(def.default);
    looks = d as unknown as SdfRenderParams;
  }
  return looks;
};

/** The "needs" text for the Solid input, used in every tool's guide. */
export const SOLID_NEEDS = [{ input: 'solid', hint: 'Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.' }];

/** Summary line start for an unwired Solid. */
export const NEEDS_SOLID = 'Wire a Solid here: the Solid output of a 3D Object or 3D Boolean';

interface ToolCtx {
  gpu: NodeGpu;
  in: { solid: SdfValue; camera?: CameraValue | null; material?: MaterialValue | null; size?: { width: number; height: number; unit?: number } | null };
  canvas: { width: number; height: number; unit?: number };
  quality: string;
  proxy: number;
  time: { phase: number };
  wants(output: string): boolean;
}

/** The two outputs of a tool: the Solid and (only when wanted) its picture. `phase` is the clock phase for a spinning tool, else 0. */
export function shapeToolOutputs(ctx: ToolCtx, solid: SdfValue, phase = 0) {
  const image = ctx.wants('image')
    ? renderSdf(ctx.gpu, {
        value: solid,
        p: defaultLook(),
        size: ctx.in.size ?? ctx.canvas,
        camera: ctx.in.camera ?? null,
        material: ctx.in.material ?? null,
        phase,
        wantDepth: false,
        fullQuality: ctx.quality === 'final' && ctx.proxy >= 1,
      }).image
    : null;
  return { solid, image };
}

/** The guide ("How to use") of a tool: what it does, the steps, and the one thing it needs. */
export function shapeToolGuide(does: string, steps: string[], seeAlso: string[] = []) {
  return {
    does,
    steps: ['Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.', ...steps, 'The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.'],
    needs: SOLID_NEEDS,
    seeAlso: ['object-3d', 'boolean-3d', ...seeAlso],
  };
}

/** A tool's summary line: what it is missing, else the text of what it does. */
export const shapeToolSummary = (wired: ReadonlySet<string> | undefined, doing: string): string => (wired && !wired.has('solid') ? NEEDS_SOLID : doing);
