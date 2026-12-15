import { defineNode } from '../../define';
import { pointsOnCpu } from '../../lib/points-gpu';
import { blobsFromPoints, pointsFromSdf, type BlobsResult } from '../../lib/points-shape';
import { renderSdf, type SdfRenderParams } from '../../lib/sdf-render';
import { SDF_SCENE_PARAMS } from '../../lib/sdf-scene-params';
import { sdfBounds, sdfValue } from '../../lib/sdf-scene';
import type { PointsValue } from '../../types';

/**
 * Metaballs: every point becomes a soft ball the size of the point, and the balls melt into one blobby solid shape (an SDF `sdf`
 * wire). The shape is a baked distance grid (lib/sdf-grid.ts), so the SDF Scene draws it like any other shape and SDF Combine, Modify and
 * Transform work on it. At most 20,000 points are used (the rest are thinned out evenly). Made once per value and settings.
 * The picture output is a quick look (the shape lit from the front, framed to fit), made only when it is wanted.
 */
const cache = new WeakMap<object, Map<string, Promise<BlobsResult | null>>>();
function memo(src: PointsValue, key: string, make: () => Promise<BlobsResult | null>): Promise<BlobsResult | null> {
  let byKey = cache.get(src);
  if (!byKey) cache.set(src, (byKey = new Map()));
  let hit = byKey.get(key);
  if (!hit) {
    if (byKey.size > 6) byKey.clear();
    byKey.set(key, (hit = make()));
    hit.catch(() => byKey!.delete(key));
  }
  return hit;
}

const DETAIL = ['Low', 'Normal', 'High', 'Very high'];
const defaults = Object.fromEntries(Object.entries(SDF_SCENE_PARAMS).map(([k, v]) => [k, (v as { default: unknown }).default])) as unknown as SdfRenderParams;

export default defineNode({
  id: 'blobs-from-points',
  title: 'Metaballs',
  category: 'points',
  description: 'Turns points into one soft, blobby solid shape: every point is a ball the size of the point, and the balls melt together. Wire the Shape output into an SDF Scene or SDF Combine like any other shape.',
  keywords: ['blobs', 'metaballs', 'blobby', 'goo', 'surface', 'points to shape', 'sdf', 'solid', 'melt', 'skin', 'mesh', 'Blobs from Points'],
  guide: {
    does: 'Melts points together into one soft, blobby solid shape you can see at once and use like any other shape.',
    steps: [
      'Wire points into Points (for example from To Points). A picture of the blob shows right away.',
      'Smoothness is how much close points melt into each other: low keeps separate balls, high makes one smooth body. Size makes every ball bigger or smaller.',
      'Wire the Shape output into an SDF Scene (or SDF Combine, SDF Modify) to light, move and combine it. Each point\'s Color paints the blob.',
      'Up to 20,000 points are used; with more, every few are skipped. Detail (Show more) sets how fine the blob is.',
    ],
    needs: [{ input: 'points', hint: 'Wire points in, for example from To Points.' }],
    seeAlso: ['to-points', 'liquid-surface', 'sdf-scene', 'sdf-combine'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: {
    sdf: { type: 'sdf', label: 'Shape' },
    image: { type: 'image', label: 'Picture' },
    points: { type: 'points', label: 'Points', hint: 'Points spread through the blob, in its colours (up to 20,000). Handy to fill the melted shape again.' },
  },
  optionalOutputs: ['image', 'points'],
  previewOutput: 'image',
  defaultPins: ['smoothness', 'size'],
  params: {
    smoothness: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Smoothness', hint: 'How much close balls melt into each other. 0 keeps them as separate balls that just touch, 1 melts them into one smooth body.' },
    size: { type: 'number', default: 1, min: 0.1, max: 4, softMax: 3, step: 0.01, label: 'Size', hint: 'Makes every ball bigger or smaller. 1 is a ball that fits the gap between points, so a cloud of points becomes one solid.' },
    detail: {
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      advanced: true,
      hint: 'How fine the blob is (the number of tiny cells across it). Higher is smoother but slower to make.',
      options: [
        { value: 'low', label: DETAIL[0] },
        { value: 'normal', label: DETAIL[1] },
        { value: 'high', label: DETAIL[2] },
        { value: 'max', label: DETAIL[3] },
      ],
    },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points in to melt them into a blob';
    return `Points melted into one blobby shape · smoothness ${Math.round(p.smoothness * 100)}%`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw || raw.count <= 0) return { sdf: sdfValue(null), points: null, image: ctx.wants('image') ? ctx.gpu.alloc(Math.max(1, Math.round(ctx.canvas.width)), Math.max(1, Math.round(ctx.canvas.height)), ctx.canvas.unit) : null };
    const p = ctx.params;
    const detail = ['low', 'normal', 'high', 'max'].indexOf(p.detail);
    const made = await memo(raw, `${p.smoothness}/${p.size}/${detail}`, async () => blobsFromPoints(await pointsOnCpu(ctx.gpu, raw), { size: p.size, smoothness: p.smoothness, detail: Math.max(0, detail) }, ctx.path));
    const value = made?.value ?? sdfValue(null);
    let image = null;
    if (ctx.wants('image')) {
      const root = value.root;
      const b = sdfBounds(root);
      // the quick look: the blob framed to fit (half the cube of cells is its reach), turned a little so it reads as a solid
      const reach = root && root.t === 'shape' && root.grid ? (root.grid.cell * (root.grid.n - 1)) / 2 : b.radius;
      const s = reach > 0 ? 1.1 / reach : 1;
      const c = b.center;
      image = renderSdf(ctx.gpu, {
        value,
        p: { ...defaults, objectScale: s, posX: -c[0] * s, posY: -c[1] * s, posZ: -c[2] * s, rotX: 30, rotY: 25 } as SdfRenderParams,
        size: ctx.canvas,
        camera: null,
        material: null,
        phase: 0,
        wantDepth: false,
      }).image;
    }
    const points = ctx.wants('points') && made ? pointsFromSdf(value, { where: 'inside', count: Math.min(20_000, Math.max(500, raw.count)), seed: 1 }) : null;
    return { sdf: value, image, points };
  },
});
