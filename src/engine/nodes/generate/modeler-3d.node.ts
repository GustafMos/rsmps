import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import { SPIN_AROUND_PARAM, spunRotation } from '../../lib/gen-common';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, PIVOT_PARAMS, STRETCH_PARAMS, stretchOf, pivotedPos } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import type { ParsedModel } from '../../lib/gen-model';
import { EXAMPLES, loadBooleans, recipeState } from '../../lib/recipe';
import { modelerShape } from '../../lib/recipe/node';
import { startMesh, toParsedModel, type CreaseBy, type EditMesh } from '../../lib/mesh-edit';
import { modelPart, modelValue, namedPart } from '../../lib/model-value';
import { renderModelData, type ModelDrawParams } from '../../lib/model-render';
import type { CameraValue } from '../../types';

/**
 * 3D Modeler: a mesh you build yourself (the hidden `mesh` param, an `EditMesh` of lib/mesh-edit.ts) drawn by the same
 * rasteriser, cameras and lights as the 3D Object node (lib/model-render.ts). The node only DRAWS `mesh`; the editing happens
 * in the viewer, which writes a new `mesh` value (see lib/mesh-edit.ts: every edit returns a new mesh) with one setParams call.
 * "Start from" is only used by the viewer's Start over button, which writes `startMesh(startShape)` into `mesh`, except for
 * Recipe: while the shape has not been edited by hand the node builds it from the `recipe` text (lib/recipe/node.ts).
 *
 * COORDINATES. Mesh coordinates are LITERAL (no automatic fitting): a mesh point p is drawn at world = pos + R * objectScale * p,
 * exactly what `modelerWorldMatrix` returns, so the viewer can put handles on vertices precisely. The default cube is 1 wide,
 * Object scale 1.1 makes it the same size as the 3D Object node's cube.
 *
 * CAMERA for projecting points: the wired camera when there is one, else
 *   simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width, height })
 * with the size of the picture this node draws (`modelerCamera` below does exactly that).
 */

/** Params the drawing needs (the node's params as the render function sees them). */
export interface ModelerParams extends ModelDrawParams {
  mesh: unknown;
  startShape: string;
  smooth: number;
  crease: number;
  smoothCrease: number;
  smoothSharp: number;
  baseColor: readonly number[];
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  spinAround?: unknown;
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  stretchX?: number;
  stretchY?: number;
  stretchZ?: number;
}

/** The 16 numbers (column-major 4x4) that place a mesh point in the world: world = pos + R * (objectScale * Scale XYZ) * point, with the pivot applied. Same matrix the renderer uses. `phase` = the project's loop phase 0..1 (only matters when a Spin is on). */
export function modelerWorldMatrix(p: ModelerParams, phase: number): number[] {
  const spinning = p.spinX !== 0 || p.spinY !== 0 || p.spinZ !== 0;
  const R = spunRotation(p, spinning ? phase : 0);
  const pe = pivotedPos(p, R);
  const s = p.objectScale;
  const k = stretchOf(p);
  // rows of [R * s | t], returned column by column
  const rows = [0, 1, 2].map((r) => [R[r * 3] * (s * k[0]), R[r * 3 + 1] * (s * k[1]), R[r * 3 + 2] * (s * k[2]), pe[r]]);
  const out: number[] = [];
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 3; r++) out.push(rows[r][c]);
    out.push(c === 3 ? 1 : 0);
  }
  return out;
}

/** The camera the node draws with: the wired one, else its built-in camera, for a picture of `width` x `height`. */
export function modelerCamera(p: Pick<ModelerParams, 'cameraType' | 'fov' | 'scale' | 'x' | 'y'>, wired: CameraValue | null, width: number, height: number): CameraValue {
  return wired ?? simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width, height });
}

/** Does the mesh draw flat (one normal per face)? Auto = flat until Smooth is turned up. */
export const modelerFlat = (p: { shading: string; smooth: number }): boolean => (p.shading === 'flat' ? true : p.shading === 'smooth' || p.shading === 'angle' ? false : Math.round(p.smooth) <= 0);

/** Built models by content (derived, immutable data: same mesh + settings, same result). The key object stands for the content in the renderer's GPU cache. */
const built = new Map<string, { model: ParsedModel; key: object }>();
const MAX_BUILT = 4;

function modelFor(mesh: EditMesh, smooth: number, flat: boolean, crease?: number, keep?: CreaseBy): { model: ParsedModel; key: object } {
  const id = `${smooth}|${flat}|${crease}|${keep?.angle}|${keep?.sharp}|${JSON.stringify(mesh)}`;
  let hit = built.get(id);
  if (hit) {
    built.delete(id);
  } else {
    hit = { model: toParsedModel(mesh, { smooth, flat, keep, ...(crease === undefined ? {} : { crease }) }), key: {} };
  }
  built.set(id, hit);
  while (built.size > MAX_BUILT) built.delete(built.keys().next().value as string);
  return hit;
}

const facesOf = (mesh: unknown): number => {
  const f = (mesh as { f?: unknown } | null)?.f;
  return Array.isArray(f) ? f.length : 0;
};

export default defineNode({
  id: 'modeler-3d',
  title: '3D Modeler',
  category: 'generate',
  description:
    'Build your own 3D shape: start from a cube, pick faces or edges on the picture and pull them out, bevel them or cut them up. Smooth rounds it off. Save it as a .glb or .obj file to use elsewhere. Transparent background.',
  guide: {
    does: 'Build your own 3D shape: start from a cube, pick faces or edges on the picture and pull them out, bevel them or cut them up. Smooth rounds it off.',
    steps: [
      'Select the node. The picture shows its edges and points. Tap a face to pick it (tap again to unpick; tap an empty spot to pick nothing). Points, Edges and Faces at the top change what a tap picks.',
      'With faces picked, drag the yellow arrow to pull them out, or press Extrude, Inset (a smaller face inside), Bevel (soften edges) or Loop Cut; More tools has Mirror, Spin, Solidify, Bridge and others. Set the numbers, then Done. Move drags what you picked (X, Y, Z lock the direction); Delete removes it.',
      'On a computer, hover the picture and use G (move), R (turn), S (size), E (extrude), I (inset), Ctrl+B (bevel), Ctrl+R (loop cut), Alt+click an edge (its whole loop), A (all), O (Proportional: nearby points follow), 1 2 3 (points, edges, faces), Delete and Tab. Type a number, Enter keeps it, Esc cancels. Move whole object (or Tab) shows the handles for the whole shape.',
      'Turn Smooth up to round the shape off; Save as .glb or .obj in the inspector; 3D Model (or Put in a 3D Scene) shares a picture with other models. Or choose Start from: Recipe and write the shape in a few lines (tick Advanced settings).',
    ],
    seeAlso: ['object-3d', 'camera'],
  },
  keywords: ['model', 'modeling', 'modelling', 'mesh', 'polygon', 'low poly', 'extrude', 'inset', 'bevel', 'chamfer', 'loop cut', 'mirror', 'spin', 'lathe', 'solidify', 'bridge', 'merge', 'weld', 'subdivide', 'vertex', 'face', 'edge', 'box modeling', '3d', 'sculpt', 'glb', 'obj', 'cube', 'Modeler', 'recipe', 'text to 3d', 'boolean', 'cut a hole', 'parametric', '3d text', 'letters', 'terrain', 'landscape', 'cliffs', 'rocks', 'organic shape', 'bend', 'twist', 'taper'],
  inputs: { size: { type: 'image', label: 'Size from' }, camera: { type: 'camera', label: 'Camera' }, material: { type: 'material', label: 'Material' } },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  // a shape that only feeds a group or a 3D Scene draws no picture of its own (a project can have dozens of them)
  skippableOutputs: ['image'],
  params: {
    mesh: { type: 'json', default: startMesh('cube'), label: 'Shape', visibleIf: () => false },
    startShape: {
      type: 'enum',
      default: 'cube',
      label: 'Start from',
      options: [
        { value: 'cube', label: 'Cube' },
        { value: 'plane', label: 'Plane' },
        { value: 'cylinder', label: 'Cylinder' },
        { value: 'sphere', label: 'Sphere' },
        { value: 'recipe', label: 'Recipe' },
      ],
    },
    recipe: {
      type: 'string',
      kind: 'code',
      default: 'box 1 1 1 | bevel sharp 0.08 2',
      label: 'Recipe',
      advanced: true,
      editorTitle: 'Recipe',
      examples: EXAMPLES.slice(0, 1).map((e) => ({ label: 'Mug', code: e.text })),
      hint: 'The shape written as text, for example box 1 1 1 | cut (cyl 0.3 2). Used when Start from is Recipe, until you edit the shape by hand. Start over goes back to it.',
      problem: (text) => recipeState(text).error ?? null,
    },
    smooth: { type: 'number', default: 0, min: 0, max: 3, step: 1, integer: true, label: 'Smooth', hint: 'Rounds the shape off. Your edits are kept; set it back to 0 to see the blocky shape.' },
    smoothCrease: { type: 'number', default: 180, min: 0, max: 180, step: 1, unit: 'deg', label: 'Smooth crease', hint: 'With Smooth up: edges sharper than this stay crisp. 180 rounds everything.', visibleIf: (p) => Number(p.smooth) > 0 },
    smoothSharp: { type: 'number', default: 5, min: 0, max: 5, step: 0.1, label: 'Crease sharpness', hint: 'How many Smooth steps those edges stay sharp for. Lower gives a softer, rounder rim.', visibleIf: (p) => Number(p.smooth) > 0 && Number(p.smoothCrease) < 180 },
    shading: {
      type: 'enum',
      default: 'auto',
      label: 'Shading',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'flat', label: 'Flat' },
        { value: 'smooth', label: 'Smooth' },
        { value: 'angle', label: 'Auto smooth' },
      ],
      hint: 'Auto is flat (crisp facets) while Smooth is 0 and soft once Smooth is turned up. Auto smooth rounds curved sides and keeps real edges crisp.',
    },
    crease: { type: 'number', default: 35, min: 0, max: 180, step: 1, unit: 'deg', label: 'Crease angle', hint: 'Faces that meet at more than this keep a crisp edge.', visibleIf: (p) => p.shading === 'angle' },
    baseColor: { type: 'color', default: [0.35, 0.6, 0.95, 1], label: 'Color', perPixel: true, hint: 'Wire a picture here to wrap it around the shape, like a Material color map. Not used while a Material is wired in.' },
    wireframe: { type: 'bool', default: false, label: 'Show edges', hint: 'Draws the edges of every face on top of the shape.' },
    wireColor: { type: 'color', default: [0, 0, 0, 0.6], label: 'Edge color', visibleIf: (p) => p.wireframe === true },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Object', hint: 'Scene units. Wire a number here to move it.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', hint: 'Up is positive.', group: 'Object' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', hint: 'Away from the camera is positive.', group: 'Object' },
    objectScale: { type: 'number', default: 1.1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Object scale', group: 'Object', hint: 'The starting cube is 1 wide; 1.1 makes it the same size as the 3D Object cube.' },
    ...STRETCH_PARAMS,
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', hint: 'Position in the frame (built-in camera only).', group: 'Built-in camera' },
    scale: { type: 'number', default: 0.6, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'Fraction of the frame’s shorter side. Ignored when a Camera is wired in.' },
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', hint: 'Higher = camera closer, stronger perspective.', visibleIf: (p) => p.cameraType === 'perspective' },
    rotX: { type: 'number', default: 25, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate X', hint: 'Tilt.', group: 'Rotation' },
    rotY: { type: 'number', default: 35, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Y', hint: 'Turn.', group: 'Rotation' },
    rotZ: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Z', hint: 'Roll.', group: 'Rotation' },
    spinX: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin X', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinY: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Y', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinZ: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Z', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinAround: SPIN_AROUND_PARAM,
    ...PIVOT_PARAMS,
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', hint: 'Left to right.', group: 'Lighting' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Lighting' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', group: 'Lighting' },
    specular: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Shininess', group: 'Lighting' },
    gloss: { type: 'number', default: 32, min: 2, max: 256, step: 1, label: 'Highlight focus', group: 'Lighting' },
    cel: { type: 'bool', default: false, label: 'Cel shading', group: 'Lighting', hint: 'Posterises the light into a few flat bands. Great for pixel art.' },
    celSteps: { type: 'number', default: 3, min: 2, max: 8, step: 1, integer: true, label: 'Shading bands', group: 'Lighting', visibleIf: (p) => p.cel === true },
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
    partName: { type: 'string', default: '', label: 'Part name', advanced: true, hint: 'Names this shape on the 3D Model wire, so that Color choices in Model Array can pick it, for example walls.' },
  },
  summary: (p) => {
    const shape = p.startShape === 'recipe' ? modelerShape(p) : null;
    if (shape?.error) return `Recipe: ${shape.error}`;
    // nothing redraws the node's face when the boolean engine arrives, so no "loading" that would stay there
    if (shape?.pending) return `from recipe · smooth ${p.smooth}`;
    const n = facesOf(shape?.fromRecipe ? shape.mesh : p.mesh);
    return `${n === 0 ? 'no faces' : n === 1 ? '1 face' : `${n} faces`} · smooth ${p.smooth}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    let shape = modelerShape(p);
    if (shape.pending) {
      await loadBooleans();
      shape = modelerShape(p);
    }
    const mesh = shape.mesh;
    if (!mesh) throw new Error('This node’s shape could not be read (the saved data is damaged). Pick a shape in Start from and press Start over.');
    const smooth = Math.min(3, Math.max(0, Math.round(p.smooth)));
    const src = modelFor(mesh, smooth, !(shape.soft && p.shading === 'auto') && modelerFlat({ shading: p.shading, smooth }), p.shading === 'angle' ? p.crease : undefined, smooth && p.smoothCrease < 180 ? { angle: p.smoothCrease, sharp: p.smoothSharp } : undefined);
    const pic = ctx.colorMaps?.baseColor;
    const mat = withPictureColor(ctx.in.material, pic);
    // vertex normals do the shading (flat shapes have their own vertices per face); the Color param colours the whole mesh
    const draw: ModelDrawParams = { ...p, autoFit: false, shading: 'smooth', colorMode: 'override', nearestTexture: false, backFaces: false, baseColor: mat ? [1, 1, 1, p.baseColor[3] ?? 1] : p.baseColor };
    const image = ctx.wants('image') ? await renderModelData(ctx, draw, size, ctx.in.camera, src, null, null, mat) : null;
    // 3D Model: the same mesh (Smooth applied), placed as the picture places it (literal coordinates, no fitting)
    const model = ctx.wants('model') ? modelValue(src.model.triangleCount ? [namedPart(modelPart(src.model, draw, ctx.time, mat), String(p.partName ?? '').trim() || 'Model')] : []) : null;
    return { image, model };
  },
});
