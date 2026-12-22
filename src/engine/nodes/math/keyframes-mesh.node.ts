import { defineNode } from '../../define';
import { LOOP_MODES } from './keyframes.node';
import { cageAt, cageToPoints, keysAre3d, meshAt, meshToPoints, validCageKeys, validMeshKeys, type MeshEase } from '../../lib/mesh-keys';

const hidden = () => false;

/** Animates the grid of a Mesh Warp: a few shapes of the mesh at places in the loop, flowing from one to the next. */
export default defineNode({
  id: 'keyframes-mesh',
  title: 'Mesh Keyframes',
  category: 'math',
  description: 'Animate the grid of a Mesh Warp (or the cage of a Mesh Warp 3D) over the loop: keep a few shapes of the mesh at different times and it flows from one to the next.',
  guide: {
    does: 'Holds several shapes of a Mesh Warp grid at different times in the loop and flows between them, so the picture bends and morphs over time.',
    steps: [
      'On a Mesh Warp, press Key. This node appears, wired into its Mesh input, with the shape you have now at the play-head time.',
      'Move the play-head, drag the points to a new shape, and the new shape is saved as a key there. Press Key to add a key without moving anything.',
      'Use Ease for how it moves between keys. By default the last key flows back to the first, so the loop has no jump.',
    ],
    seeAlso: ['mesh-warp', 'mesh-warp-3d', 'keyframes', 'keyframes-xy'],
  },
  keywords: ['animate', 'warp over time', 'morph', 'keyframe', 'mesh', 'grid', 'bend', 'points over time'],
  inputs: {},
  outputs: { points: { type: 'points', label: 'Mesh' } },
  params: {
    cols: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Columns', hint: 'Points across. Kept in step with the Mesh Warp it feeds.', visibleIf: hidden },
    rows: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Rows', hint: 'Points down. Kept in step with the Mesh Warp it feeds.', visibleIf: hidden },
    layers: { type: 'number', default: 1, min: 1, max: 6, step: 1, integer: true, label: 'Layers', hint: 'Points front to back of a Mesh Warp 3D cage (1 for a picture). Kept in step with the Mesh Warp 3D it feeds.', visibleIf: hidden },
    aspect: { type: 'number', default: 1, min: 0.05, max: 20, step: 0.001, label: 'Picture shape', hint: 'Height divided by width of the picture the mesh is for. Set for you.', visibleIf: hidden },
    keys: { type: 'json', default: [], label: 'Keys', hint: 'Each key: a place in the loop (0 to 1) and rows of [x, y] points (a Mesh Warp), or layers of rows of [x, y, z] points in scene units (a Mesh Warp 3D). Made by dragging points.', visibleIf: hidden },
    ease: {
      type: 'enum',
      default: 'smooth',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'linear', label: 'Linear' },
        { value: 'hold', label: 'Hold' },
      ],
      label: 'Ease',
      hint: 'How the mesh moves from one key to the next: Smooth eases in and out, Linear moves at an even pace, Hold stays on a key until the next one.',
    },
    loop: { type: 'enum', default: 'project', options: LOOP_MODES, label: 'At the end', hint: 'When looping, the last key flows back into the first, so the loop has no jump.' },
  },
  summary: (p) => {
    const n = Array.isArray(p.keys) ? p.keys.length : 0;
    return n ? `${n} key${n === 1 ? '' : 's'}` : 'No keys yet';
  },
  render(ctx) {
    const p = ctx.params;
    const cols = Math.max(2, Math.min(12, Math.round(p.cols)));
    const rows = Math.max(2, Math.min(12, Math.round(p.rows)));
    const wrap = p.loop === 'always' || (p.loop === 'project' && ctx.time.loop);
    if (keysAre3d(p.keys)) {
      // 3D cage keys: the points go out as they are, in scene units
      const layers = Math.max(1, Math.min(6, Math.round(p.layers)));
      const cage = cageAt(validCageKeys(p.keys, cols, rows, layers), ctx.time.phase, p.ease as MeshEase, wrap);
      if (cage) return { points: cageToPoints(cage) };
    }
    const keys = validMeshKeys(p.keys, cols, rows);
    const mesh = meshAt(keys, cols, rows, ctx.time.phase, p.ease as MeshEase, wrap);
    return { points: meshToPoints(mesh, p.aspect) };
  },
});
