import { defineNode } from '../../define';
import { drawMesh } from '../../lib/warp-gpu';
import { isRegularMesh, meshFor, meshKey, meshLines, tessellate, type Mesh } from '../../lib/warp';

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
  keywords: ['grid warp', 'bezier warp', 'curved screen', 'bend', 'dome', 'column', 'projection mapping', 'distort'],
  guide: {
    does: 'Bends a picture by moving the points of a grid laid over it. The picture follows the grid smoothly.',
    steps: [
      'Wire a picture into Image and select this node. A grid of points appears on the picture.',
      'Drag any point to bend the picture. Arrow keys nudge the selected point.',
      'Use Columns and Rows for more or fewer points; the bend you made is kept.',
      'Switch on Show Guides to draw the grid into the picture while you line it up on a real surface.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to bend here.' }],
    seeAlso: ['corner-pin', 'transform'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    cols: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Columns', hint: 'Points across the picture.' },
    rows: { type: 'number', default: 4, min: 2, max: 12, step: 1, integer: true, label: 'Rows', hint: 'Points down the picture.' },
    mesh: {
      type: 'json',
      default: [],
      label: 'Mesh',
      hint: 'Rows of [x, y] points from 0 to 1 of the frame. Empty means a regular grid. Drag the points on the picture instead of typing.',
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
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws the mesh lines into the picture, so you see them on the wall while lining up.' },
  },
  summary: (p) => {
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
    const mesh = meshFor(p.mesh, Math.round(p.cols), Math.round(p.rows));
    if (isRegularMesh(mesh) && !p.guides) return { image: src };
    const s = surface(mesh, smooth);
    return { image: drawMesh(ctx.gpu, src, s.tri, p.guides ? s.lines : null) };
  },
});
