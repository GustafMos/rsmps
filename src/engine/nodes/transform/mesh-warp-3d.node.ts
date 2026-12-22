import { defineNode } from '../../define';
import { FALLOFF_SHAPES } from '../../lib/falloff';
import { computeBounds, type ParsedModel } from '../../lib/gen-model';
import { applyCameraLight } from '../../lib/gen-3d';
import { modelValue } from '../../lib/model-value';
import { renderModelPartsFull } from '../../lib/model-render';
import { defaultFrontCamera, drawEdges, Sketch } from '../../lib/projector-guides';
import { PICTURE_WIDTH } from '../../lib/points';
import {
  anyCage, bendPositions, cageFor, cageFromPoints, cageKey, cageLines, isRegularCage, isRestCage, rebuildNormals, restBox, restSheet, sheetMesh, weldGroups,
  CAGE_MIN, LAYERS_MAX, MODEL_MAX, SHEET_MAX, type Cage, type SheetMesh,
} from '../../lib/warp3d';
import { drawSheet, sheetCamera } from '../../lib/warp3d-gpu';
import type { CameraValue, ImageValue, MeshWarp3dHandles, ModelPart, ModelValue } from '../../types';

/* ------------------------------ caches ------------------------------ */

const LRU = 8;
function remember<V>(map: Map<string, V>, key: string, make: () => V): V {
  const hit = map.get(key);
  if (hit !== undefined) {
    map.delete(key);
    map.set(key, hit);
    return hit;
  }
  const v = make();
  map.set(key, v);
  while (map.size > LRU) map.delete(map.keys().next().value as string);
  return v;
}

const sheetCache = new Map<string, SheetMesh & { lines: Float32Array }>();
/** The mesh of a sheet seen as a model: kept per picture so the same picture + cage gives the same mesh object (a 3D Scene keeps its GPU copy). */
const sheetModels = new WeakMap<ImageValue, Map<string, ModelValue>>();
const welds = new WeakMap<ParsedModel, Uint32Array>();
const bent = new WeakMap<ParsedModel, Map<string, ParsedModel>>();
const bentModels = new WeakMap<ModelValue, Map<string, ModelValue>>();
const boxes = new WeakMap<ModelValue, { min: [number, number, number]; max: [number, number, number] } | null>();

/* ------------------------------ model helpers ------------------------------ */

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const hasTriangles = (q: ModelPart) => q.mesh.triangleCount > 0 && q.mesh.positions.length > 0;

/** The box of all the parts' triangles in the scene (each part's own box corners placed by its matrix), or null when there is nothing to bend. */
function sceneBox(model: ModelValue): { min: [number, number, number]; max: [number, number, number] } | null {
  if (boxes.has(model)) return boxes.get(model)!;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const q of model.parts) {
    if (!hasTriangles(q)) continue;
    const { min: lo, max: hi } = q.mesh.bounds;
    const m = q.matrix;
    for (let c = 0; c < 8; c++) {
      const x = c & 1 ? hi[0] : lo[0], y = c & 2 ? hi[1] : lo[1], z = c & 4 ? hi[2] : lo[2];
      for (let r = 0; r < 3; r++) {
        const v = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
        if (v < min[r]) min[r] = v;
        if (v > max[r]) max[r] = v;
      }
    }
  }
  const box = Number.isFinite(min[0]) ? { min, max } : null;
  boxes.set(model, box);
  return box;
}

/** One mesh moved to the scene by `matrix` and bent by the cage. Everything the mesh no longer is (bones, morphs, live key) is dropped; normals are rebuilt. */
function bentMesh(mesh: ParsedModel, matrix: readonly number[], rest: Cage, cage: Cage, smooth: boolean, key: string): ParsedModel {
  let perMesh = bent.get(mesh);
  if (!perMesh) bent.set(mesh, (perMesh = new Map()));
  return remember(perMesh, `${key}|${matrix.join(',')}`, () => {
    const src = mesh.positions;
    const placed = new Float32Array(src.length);
    const m = matrix;
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      placed[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
      placed[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      placed[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    const positions = bendPositions(placed, rest, cage, smooth);
    let weld = welds.get(mesh);
    if (!weld) welds.set(mesh, (weld = weldGroups(src, mesh.normals)));
    const normals = rebuildNormals(positions, mesh.indices, weld);
    // a mirroring matrix turns the triangles inside out
    const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
    if (det < 0) for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { rig, skin, clips, morph, liveKey, liveColors, ...keep } = mesh;
    return { ...keep, positions, normals, bounds: computeBounds(positions) };
  });
}

/** The model with every part bent by the cage (new parts at the identity: their vertices are already in the scene). The input is never changed. */
function bentModel(model: ModelValue, rest: Cage, cage: Cage, smooth: boolean): ModelValue {
  const key = `${cageKey(cage, smooth)}|${cageKey(rest, smooth)}`;
  let per = bentModels.get(model);
  if (!per) bentModels.set(model, (per = new Map()));
  return remember(per, key, () =>
    modelValue(
      model.parts.map((q) => {
        if (!hasTriangles(q)) return q; // liquids, gases and fogs carry something else
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { lod, body, mesh, matrix, ...rest2 } = q;
        return { ...rest2, mesh: bentMesh(mesh, matrix, rest, cage, smooth, key), matrix: [...IDENTITY] };
      }),
    ),
  );
}

/** A sheet as a model: one part whose mesh carries the picture as its colour (two-sided, cut out where the picture is clear). */
function sheetAsModel(image: ImageValue, mesh: SheetMesh, key: string, lit: boolean): ModelValue {
  let per = sheetModels.get(image);
  if (!per) sheetModels.set(image, (per = new Map()));
  return remember(per, `${key}|${lit}`, () => {
    const n = mesh.positions.length / 3;
    const positions = mesh.positions;
    const parsed: ParsedModel = {
      positions,
      normals: mesh.normals,
      uvs: mesh.uvs,
      colors: new Uint8Array(n * 4).fill(255),
      indices: mesh.indices,
      groups: [{ start: 0, count: mesh.indices.length, material: 0 }],
      materials: [{ baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode: 'mask', alphaCutoff: 0.5, texture: { data: new ArrayBuffer(0), mime: 'image/png', image } }],
      bounds: computeBounds(positions),
      vertexCount: n,
      triangleCount: mesh.indices.length / 3,
      hasUVs: true,
      hasColors: false,
      notes: [],
    };
    return modelValue([{ name: 'Sheet', mesh: parsed, matrix: [...IDENTITY], shading: lit ? 'smooth' : 'unlit', tint: { mode: 'model', color: [1, 1, 1, 1] } }]);
  });
}

const LOOK = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.2, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', x: 0.5, y: 0.5, scale: 0.8 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** The sizes in use: a picture takes the columns and rows as set (2..12, one layer); a model takes them 2..6 with Layers 2..6. */
function sizes(p: { cols: number; rows: number; layers: number }, model: boolean): { cols: number; rows: number; layers: number } {
  return model
    ? { cols: clamp(p.cols, CAGE_MIN, MODEL_MAX), rows: clamp(p.rows, CAGE_MIN, MODEL_MAX), layers: clamp(p.layers, CAGE_MIN, LAYERS_MAX) }
    : { cols: clamp(p.cols, CAGE_MIN, SHEET_MAX), rows: clamp(p.rows, CAGE_MIN, SHEET_MAX), layers: 1 };
}

/** Draws the cage lines over a model picture (the sheet draws its own on the card). */
function overlayLines(ctx: { gpu: import('../../types').NodeGpu }, image: ImageValue, camera: CameraValue, lines: Float32Array): ImageValue {
  const sk = new Sketch(image.width, image.height);
  drawEdges(sk, camera, lines, [1, 0.82, 0.29], 0.95);
  const over = ctx.gpu.upload(sk.toBytes(), image.width, image.height, image.unit, false);
  return ctx.gpu.pass({
    label: 'mesh-warp-3d guides',
    size: image,
    textures: { A: image, B: over },
    wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let a = textureSampleLevel(A, smp, uv, 0.0); let b = textureSampleLevel(B, smp, uv, 0.0); return b + a * (1.0 - b.a); }',
  });
}

/**
 * Mesh Warp 3D: a cage of points bends a picture (as a sheet in 3D) or a 3D model.
 *
 * Picture: the picture is a flat sheet, `restSheet` (PICTURE_WIDTH wide, z = 0). It is drawn by lib/warp3d-gpu.ts (the Mesh Warp pipeline with a
 * depth buffer added: the same sampling and alpha, so an untouched sheet is the picture itself) through the built-in camera `sheetCamera`
 * (the sheet exactly fills the frame) or the wired Camera. Model: free-form deformation of every part (lib/warp3d.ts), drawn by the model renderer.
 */
export default defineNode({
  id: 'mesh-warp-3d',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Mesh Warp 3D',
  category: 'transform',
  description: 'Bend a picture or a 3D model with a cage of points you drag in 3D: wrap a picture over itself, fold it, or bend a model.',
  keywords: ['lattice', 'cage', 'free-form deformation', 'ffd', 'bend', 'fold', 'wrap', '3d warp', 'deform', 'sheet', 'cloth-like', 'mesh warp', 'proportional edit', 'soft pull', 'falloff', 'magnet'],
  guide: {
    does: 'Puts a grid of points on a picture (as a flat sheet in 3D) or around a 3D model. Moving the points in 3D bends it: the picture can fold over itself.',
    steps: [
      'Wire a picture into Image (or a 3D model into 3D Model), or press Continue in 3D on a Mesh Warp. The picture shows at once, with a grid of points.',
      'Drag a point to move it. Switch on Depth and drag a point up or down to push or pull it, or turn on Orbit view, look from the side and drag again.',
      'Switch on Proportional Edit so a dragged point softly pulls its neighbours along. Press Key to animate: move the play-head, drag the points, and each new shape is saved as a key.',
      'Wire the 3D Model output into a 3D Scene to place the bent result, or wire a Camera in to look from somewhere else.',
    ],
    seeAlso: ['mesh-warp', 'scene-3d', 'corner-pin', 'camera', 'keyframes-mesh'],
  },
  inputs: {
    image: { type: 'image', label: 'Image' },
    model: { type: 'model', label: '3D Model' },
    camera: { type: 'camera', label: 'Camera' },
    points: { type: 'points', label: 'Cage', visibleIf: () => false }, // shown once a wire is on it
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    model: { type: 'model', label: '3D Model' },
    handles: { type: 'image', label: 'Handles', hint: 'For the viewer: the cage in use and the camera the picture is drawn with.', visibleIf: () => false },
  },
  optionalOutputs: ['model', 'handles'],
  previewOutput: 'image',
  params: {
    cols: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Columns', hint: 'Points across. A picture takes 2 to 12; a 3D model takes 2 to 6 (more is held at 6).' },
    rows: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Rows', hint: 'Points down. A picture takes 2 to 12; a 3D model takes 2 to 6 (more is held at 6).' },
    layers: { type: 'number', default: 3, min: 2, max: 6, step: 1, integer: true, label: 'Layers', advanced: true, hint: 'Points front to back. Only a 3D model uses it; a picture is one layer.' },
    cage: {
      type: 'json',
      default: [],
      label: 'Cage',
      hint: 'Layers of rows of [x, y, z] points in scene units. Empty means a regular cage. Drag the points in the viewer instead of typing.',
      visibleIf: () => false, // owned by the viewer's handles (Reset puts it back), like the Mesh Warp's mesh
    },
    smooth: {
      type: 'enum',
      default: 'smooth',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'linear', label: 'Linear' },
      ],
      label: 'Curve',
      hint: 'Smooth rounds the surface through the points. Linear joins them with straight patches.',
    },
    shading: {
      type: 'enum',
      default: 'unlit',
      options: [
        { value: 'unlit', label: 'Unlit' },
        { value: 'lit', label: 'Lit' },
      ],
      label: 'Shading',
      hint: 'Unlit shows the picture\'s own colours on both sides. Lit adds soft light so folds show their shape. A 3D model is always lit.',
    },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws the cage lines into the picture, so you see them while lining up.' },
    soft: {
      type: 'bool',
      default: false,
      label: 'Proportional Edit',
      aka: ['Soft pull', 'Falloff', 'Magnet', 'Soft selection'],
      hint: 'Dragging a point softly pulls the points near it along. An editing aid only: it does not change the picture by itself.',
    },
    softShape: {
      type: 'enum',
      default: 'smooth',
      options: FALLOFF_SHAPES,
      label: 'Falloff',
      hint: 'How the pull fades with distance: Smooth (soft hill), Sphere (round, strong near the point), Root (long tail), Sharp (tight peak), Linear, Constant (all the same), Random (each point by its own random amount).',
      visibleIf: (p) => !!p.soft,
    },
    softRadius: {
      type: 'number',
      default: 1.5,
      min: 0.1,
      max: 6,
      step: 0.01,
      label: 'Falloff Radius',
      hint: 'How far the soft pull reaches, in scene units (a picture is 4 wide). The mouse wheel (or a two-finger pinch) changes it while you drag.',
      visibleIf: (p) => !!p.soft,
    },
    fov: { type: 'number', default: 35, min: 10, max: 90, step: 1, unit: 'deg', label: 'FOV', advanced: true, hint: 'Lens angle of the built-in camera. Ignored when a Camera is wired in.' },
  },
  summary: (p, wired) => {
    const model = !!wired?.has('model');
    if (!model && !wired?.has('image')) return 'Wire a picture or a 3D model';
    if (wired?.has('points')) return 'Cage comes from the wire';
    const s = sizes({ cols: p.cols, rows: p.rows, layers: p.layers }, model);
    const own = anyCage(p.cage);
    if (!own || isRegularCage(own)) return model ? 'Drag the points on the model' : 'Drag the points on the picture';
    const curve = p.smooth === 'linear' ? 'linear' : 'smooth';
    return model ? `${s.cols} × ${s.rows} × ${s.layers} cage · ${curve}` : `${s.cols} × ${s.rows} sheet · ${curve}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const model = ctx.in.model as ModelValue | null;
    const picture = ctx.in.image as ImageValue | null;
    const smooth = p.smooth !== 'linear';
    const lit = p.shading === 'lit';
    const wired = (ctx.in.camera as CameraValue | null) ?? null;
    if (!model && !picture) return { image: null, model: null, handles: null };
    if (model && picture) ctx.note('The picture is ignored while a 3D model is wired');
    if (wired && wired.projection !== 'perspective' && wired.projection !== 'orthographic') ctx.note('Only perspective and orthographic cameras are drawn here: this one is drawn as perspective');

    const isModel = !!model;
    const s = sizes({ cols: p.cols, rows: p.rows, layers: p.layers }, isModel);
    const box = isModel ? sceneBox(model!) : null;
    const aspect = picture ? picture.height / Math.max(1, picture.width) : 1;
    const rest: Cage = isModel
      ? restBox(box ? box.min : [-1, -1, -1], box ? box.max : [1, 1, 1], s.cols, s.rows, s.layers)
      : restSheet(s.cols, s.rows, aspect);
    let cage = cageFor(p.cage, s.cols, s.rows, s.layers, rest);
    const pts = ctx.in.points;
    if (pts) {
      const c = cageFromPoints(pts.P, pts.count, s.cols, s.rows, s.layers);
      if (c) cage = c;
      else ctx.note(`Cage input has ${pts.count} points, needs ${s.cols} × ${s.rows} × ${s.layers}`);
    }

    let image: ImageValue;
    let camera: CameraValue;
    let outModel: ModelValue | null = null;

    if (isModel) {
      const m = model!;
      outModel = isRestCage(cage, rest) || !box ? m : bentModel(m, rest, cage, smooth);
      const size = ctx.canvas;
      const corner = (i: number): [number, number, number] => [rest.p[i], rest.p[i + 1], rest.p[i + 2]];
      const a = corner(0);
      const b = corner(rest.p.length - 3);
      const lo: [number, number, number] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
      const hi: [number, number, number] = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
      camera = wired ?? defaultFrontCamera(lo, hi, p.fov, size.width, size.height);
      const draw = applyCameraLight({ ...LOOK, fov: p.fov }, wired);
      image = (await renderModelPartsFull(ctx, draw, size, camera, outModel.parts)).image;
      if (p.guides) image = overlayLines(ctx, image, camera, cageLines(cage, smooth, smooth ? 6 : 2));
    } else {
      const pic = picture!;
      const sub = smooth ? 8 : 4;
      const key = `${cageKey(cage, smooth)}|${sub}`;
      const mesh = remember(sheetCache, key, () => ({ ...sheetMesh(cage, smooth, sub), lines: cageLines(cage, smooth, sub) }));
      camera = wired ?? sheetCamera(PICTURE_WIDTH, PICTURE_WIDTH * aspect, p.fov);
      image = drawSheet(ctx.gpu, { width: pic.width, height: pic.height, unit: pic.unit }, camera, { src: pic, ...mesh }, { lit, lines: p.guides ? mesh.lines : null });
      if (ctx.wants('model')) outModel = sheetAsModel(pic, mesh, key, lit);
    }

    const out: { image: ImageValue; model: ModelValue | null; handles?: ImageValue } = { image, model: ctx.wants('model') ? outModel : null };
    if (ctx.wants('handles')) {
      const handles: MeshWarp3dHandles = {
        cage: { cols: cage.cols, rows: cage.rows, layers: cage.layers, p: cage.p },
        rest: { cols: rest.cols, rows: rest.rows, layers: rest.layers, p: rest.p },
        camera,
        width: image.width,
        height: image.height,
        mode: isModel ? 'model' : 'sheet',
      };
      out.handles = { ...image, warp3d: handles };
    }
    return out;
  },
});
