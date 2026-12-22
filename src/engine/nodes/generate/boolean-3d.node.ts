import { defineNode } from '../../define';
import { isSpinning } from '../../lib/gen-3d';
import { renderSdf, sceneMove, type SdfRenderParams } from '../../lib/sdf-render';
import { SDF_SCENE_EXTRA_INPUTS, SDF_SCENE_PARAMS } from '../../lib/sdf-scene-params';
import { sdfCombine, sdfJoin, sdfValue } from '../../lib/sdf-scene';
import { spinPhase } from '../../lib/gen-common';

/**
 * 3D Boolean: cuts one 3D object out of another, joins them, or keeps only where they overlap. It takes two `sdf` shapes (the Solid
 * output of 3D Objects, or of another 3D Boolean) and draws the result itself, with its own camera / light settings (the same renderer
 * as SDF Scene). Its `sdf` output (Solid) is the combined shape, so results can be chained into more cuts.
 * The shapes keep the place, turn and size their own nodes gave them; the Move / Rotate / Scale here move the finished result as a whole.
 */
const OPS = { cut: 'subtract', join: 'union', overlap: 'intersect' } as const;
const OP_NAME = { cut: 'Cut out', join: 'Join', overlap: 'Keep overlap' } as const;
type Op = keyof typeof OPS;

// Everything the render settings offer except the Picture-shapes ones (no pictures here); the look matches a plain 3D Object
const { shape2dFrom: _from, shape2dThreshold: _thr, ...RENDER_PARAMS } = SDF_SCENE_PARAMS;
void _from;
void _thr;

export default defineNode({
  id: 'boolean-3d',
  title: '3D Boolean',
  category: 'generate',
  description: 'Cuts one 3D object out of another, joins two objects into one, or keeps only the part where they overlap. Wire the Solid output of two 3D Objects into it.',
  keywords: ['boolean', 'cut', 'subtract', 'union', 'intersect', 'join', 'hole', 'csg', '3d', 'carve', 'combine', 'merge', 'overlap'],
  guide: {
    does: 'Cuts one 3D object out of another, joins them into one, or keeps only where they overlap. The result is drawn right here.',
    steps: [
      'Wire a 3D Object\'s Solid into Object (turn Solid on in that object\'s outputs), and the shape to cut with into Cut with / join (its Solid output).',
      'Pick Cut out, Join or Keep overlap. Raise Round the seam to soften where they meet.',
      'To move, turn or spin the whole result as one piece, press Move / spin the result as one (adds a Transform 3D).',
      'The light and camera of the result are set on this node: wire a Camera into it here, not into the objects.',
    ],
    needs: [
      { input: 'a', hint: 'Wire a 3D Object\'s Solid into Object.' },
      { input: 'b', hint: 'Optional: the shape to cut with or join. Without it the object is just drawn as it is.' },
    ],
    seeAlso: ['object-3d', 'transform-3d', 'twist-3d', 'sdf-scene', 'combine-shapes'],
  },
  inputs: {
    a: { type: 'sdf', required: true, label: 'Object' },
    b: { type: 'sdf', label: 'Cut with / join' },
    ...SDF_SCENE_EXTRA_INPUTS,
  },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' }, sdf: { type: 'sdf', label: 'Solid' } },
  optionalOutputs: ['depth', 'sdf'],
  defaultPins: ['op', 'smoothness'],
  params: {
    op: {
      type: 'enum',
      default: 'cut',
      label: 'Operation',
      options: [
        { value: 'cut', label: 'Cut out' },
        { value: 'join', label: 'Join' },
        { value: 'overlap', label: 'Keep overlap' },
      ],
      hint: 'Cut out takes the second shape away from the object. Join makes one object of both. Keep overlap leaves only where they touch.',
    },
    smoothness: { type: 'number', default: 0, min: 0, max: 3, step: 0.01, label: 'Round the seam', hint: '0 = sharp edge where the shapes meet. Higher rounds it off.' },
    ...RENDER_PARAMS,
    // a plain 3D Object has no ambient occlusion; start the same so the picture looks alike
    ao: { ...RENDER_PARAMS.ao, default: 0 },
  },
  titleSuffix: (p) => OP_NAME[p.op as Op] ?? 'Cut out',
  summary: (p, wired) => {
    if (wired && !wired.has('a')) return 'Wire a 3D Object\'s Solid into Object';
    if (wired && !wired.has('b')) return 'Add a shape to cut with or join';
    return `${OP_NAME[p.op as Op] ?? 'Cut out'}${p.smoothness > 0 ? ` · seam ${p.smoothness}` : ''}`;
  },
  render(ctx) {
    const p = ctx.params as unknown as SdfRenderParams & { op: Op; smoothness: number };
    const size = ctx.in.size ?? ctx.canvas;
    const aRoot = ctx.in.a?.root ?? null;
    const bRoot = ctx.in.b?.root ?? null;
    let root = aRoot;
    if (aRoot && bRoot) root = sdfCombine(ctx.path, OPS[p.op] ?? 'subtract', [aRoot, bRoot], p.smoothness);
    else if (!aRoot && bRoot && p.op !== 'cut') root = bRoot; // joining with nothing: the other shape stays
    const value = sdfValue(root, sdfJoin([ctx.in.a, ctx.in.b]).picture); // keep an extruded picture from an SDF Scene
    const phase = isSpinning(p) ? spinPhase(ctx.time, p) : 0;
    const out = renderSdf(ctx.gpu, { value, p, size, camera: ctx.in.camera, material: ctx.in.material, phase, wantDepth: ctx.wants('depth'), fullQuality: ctx.quality === 'final' && ctx.proxy >= 1 });
    return { image: out.image, depth: out.depth, sdf: ctx.wants('sdf') ? sceneMove(ctx.path, value, p, phase) : null };
  },
});
