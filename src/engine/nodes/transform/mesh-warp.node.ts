import { defineNode } from '../../define';
import { drawMesh } from '../../lib/warp-gpu';
import { FALLOFF_SHAPES } from '../../lib/falloff';
import { isRegularMesh, meshFor, meshKey, meshLines, tessellate, type Mesh } from '../../lib/warp';
import { pointsAspect, pointsToMesh } from '../../lib/mesh-keys';

const cache = new Map<string, { tri: Float32Array; lines: Float32Array }>();
const CACHE_MAX = 8;

/** The triangles and guide lines for a mesh, kept for the last few meshes so a still picture costs no maths. */
function surface(mesh: Mesh, smooth: boolean): { tri: Float32Array; lines: Float32Array } {
  const sub = smooth ? 8 : 4;
  const key = meshKey(mesh, smooth, sub);
  let hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  hit = { tri: tessellate(mesh, smooth, sub), lines: meshLines(mesh, smooth, sub) };
  cache.set(key, hit);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return hit;
}

/** Bends a picture on a grid of points you drag on the picture: curved screens, domes, columns, soft warps. */
export default defineNode({
  id: 'mesh-warp',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Mesh Warp',
  category: 'transform',
  description: 'Lay a grid of points over the picture and drag them to bend it: a curved screen, a dome, a column, a wavy flag.',
  keywords: ['grid warp', 'bezier warp', 'curved screen', 'bend', 'dome', 'column', 'projection mapping', 'distort', 'animate', 'morph', 'proportional edit', 'soft pull', 'soft', 'falloff', 'magnet'],
  guide: {
    does: 'Bends a picture by moving the points of a grid laid over it. The picture follows the grid smoothly.',
    steps: [
      'Wire a picture into Image and select this node. Drag any point of the grid to bend the picture; arrow keys nudge it.',
      'Use Columns and Rows for more or fewer points. Show Guides draws the grid into the picture while you line it up on a real surface.',
      'Switch on Proportional Edit (or press O) so a dragged point softly pulls the points near it. Falloff Radius sets how far it reaches. Pull past a neighbour and it is pushed along.',
      'Press Key to animate the grid: it adds a Mesh Keyframes node wired into Mesh. Move the play-head and drag points to add more keys.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to bend here.' }],
    seeAlso: ['corner-pin', 'transform'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    points: { type: 'points', label: 'Mesh', visibleIf: () => false }, // shown once a wire is on it (the Key button, or drag a wire in)
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    cols: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Columns', hint: 'Points across the picture.' },
    rows: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Rows', hint: 'Points down the picture.' },
    mesh: {
      type: 'json',
      default: [],
      label: 'Mesh',
      hint: 'Rows of [x, y] points from 0 to 1 of the frame. Empty means a regular grid. Drag the points on the picture instead of typing. Points stop before the picture would fold over itself.',
      visibleIf: () => false, // owned by the viewer's handles (Reset puts it back), like the Mesh Warp 3D's cage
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
    soft: {
      type: 'bool',
      default: false,
      label: 'Proportional Edit',
      aka: ['Soft pull', 'Falloff', 'Magnet', 'Soft selection'],
      hint: 'Dragging a point softly pulls the points near it along, and a hard pull pushes them out of the way instead of stopping. An editing aid only: it does not change the picture by itself.',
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
      default: 0.6,
      min: 0.05,
      max: 1.5,
      step: 0.01,
      label: 'Falloff Radius',
      hint: 'How far the soft pull reaches, as a fraction of the picture width. The mouse wheel (or a two-finger pinch) changes it while you drag.',
      visibleIf: (p) => !!p.soft,
    },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws the mesh lines into the picture, so you see them on the wall while lining up.' },
  },
  summary: (p, wired) => {
    if (wired?.has('points')) return 'Mesh comes from the wire';
    const cols = Math.round(p.cols);
    const rows = Math.round(p.rows);
    const mesh = meshFor(p.mesh, cols, rows);
    if (isRegularMesh(mesh)) return 'Drag the points on the picture';
    return `${cols} × ${rows} mesh · ${p.smooth === 'linear' ? 'linear' : 'smooth'}`;
  },
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    const smooth = p.smooth !== 'linear';
    const cols = Math.round(p.cols);
    const rows = Math.round(p.rows);
    let mesh = meshFor(p.mesh, cols, rows);
    const pts = ctx.in.points;
    if (pts) {
      // a points wire replaces the Mesh setting: point k = row floor(k / cols), column k % cols, same picture <-> points mapping as To Points
      const m = pointsToMesh(pts, cols, rows, pointsAspect(pts) ?? src.height / src.width);
      if (m) mesh = m;
      else ctx.note(`Mesh input has ${pts.count} points, needs ${cols} × ${rows}`);
    }
    if (isRegularMesh(mesh) && !p.guides) return { image: src };
    const s = surface(mesh, smooth);
    return { image: drawMesh(ctx.gpu, src, s.tri, p.guides ? s.lines : null) };
  },
});
