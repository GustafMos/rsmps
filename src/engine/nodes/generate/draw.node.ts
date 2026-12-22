import { defineNode } from '../../define';
import { readItems, sampleItems, type Item, type Matrix } from '../../lib/drawing/model';
import { buildMesh, flatten, type Mesh } from '../../lib/drawing/outline';
import { renderMesh } from '../../lib/drawing/render';
import { pathFromFrame } from '../../lib/path';

/** The triangles of a drawing, kept until the drawing, the picture size or its placement changes. */
const built = new WeakMap<object, { key: string; items: Item[]; mesh: Mesh }>();

/** Freehand and simple shapes kept as vectors (`items`, see lib/drawing/model.ts), so they are sharp at any size. */
export default defineNode({
  id: 'draw',
  title: 'Draw',
  category: 'generate',
  description: 'Freehand drawing and simple shapes, kept as vectors so they stay sharp at any size. Gives a picture on a see-through background, and the first line as a Path.',
  keywords: ['pencil', 'pen', 'brush', 'sketch', 'doodle', 'vector', 'freehand', 'handwriting', 'signature', 'annotate', 'paint', 'lines', 'shapes', 'svg', 'import', 'logo'],
  defaultPins: ['drawn'],
  guide: {
    does: 'Draws your lines and shapes on a see-through background, sharp at any size. A new node shows a sample drawing.',
    steps: [
      'Wire your picture into Size from, so the drawing has the same size.',
      'Press Draw on the picture and draw with a finger, pen or mouse: Pen, Eraser, Line, Rectangle, Ellipse; Move drags, sizes and turns it all, or just a stroke you tap. Your first stroke replaces the sample.',
      'Wire Image over your picture with Merge. Animate Drawn from 0 to 1 and the drawing draws itself.',
      'A logo as a file? Press Import SVG in the Inspector, then place it with Move. Save SVG saves your drawing as a file.',
    ],
    seeAlso: ['draw-path', 'shape', 'merge'],
  },
  inputs: { reference: { type: 'image', label: 'Size from' } },
  outputs: {
    image: { type: 'image', label: 'Image' },
    path: { type: 'path', label: 'Path' },
  },
  params: {
    items: { type: 'json', default: null, label: 'Drawing', hint: 'The strokes and shapes. Empty (null) shows the sample drawing.' },
    drawn: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Drawn', hint: 'How much of the drawing is there, in the order it was made. Animate it from 0 to 1 and it draws itself.' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position X', group: 'Placement' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position Y', group: 'Placement' },
    scale: { type: 'number', default: 1, min: 0, max: 10, softMax: 3, step: 0.01, label: 'Size', group: 'Placement', hint: '1 = as drawn. Line widths grow with it.' },
    rotation: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Rotation', group: 'Placement' },
  },
  summary: (p) => {
    if (p.items === null || p.items === undefined) return 'Sample drawing: draw on the picture';
    const n = Array.isArray(p.items) ? p.items.length : 0;
    return n ? `${n} stroke${n === 1 ? '' : 's'}` : 'Blank: draw on the picture';
  },
  render(ctx) {
    const p = ctx.params;
    const ref = ctx.in.reference ?? ctx.canvas;
    const { width, height } = ref;
    // drawing units -> pixels. A positive Rotation turns anticlockwise, like Shape.
    const k = Math.min(width, height) * p.scale;
    const a = (-p.rotation * Math.PI) / 180;
    const m: Matrix = [Math.cos(a) * k, Math.sin(a) * k, -Math.sin(a) * k, Math.cos(a) * k, p.x * width, p.y * height];
    const key = `${width}x${height}|${p.drawn}|${m.join()}`;
    const raw = (p.items ?? null) as object | null;
    let hit = raw ? built.get(raw) : undefined;
    if (hit?.key !== key) {
      const items = hit?.items ?? (raw ? readItems(raw) : sampleItems());
      hit = { key, items, mesh: buildMesh(items, m, p.drawn) };
      if (raw) built.set(raw, hit);
    }
    const image = renderMesh(ctx.gpu, { width, height, unit: ref.unit }, hit.mesh);

    // Path: the first line that is not an eraser's, whole, whatever Drawn says
    const first = hit.items.find((i) => !i.erase);
    const line = first ? flatten(first.subs[0], !!first.smooth, m) : null;
    const points: [number, number][] = (line?.r ?? []).map((_, i) => [line!.p[i * 2] / width, line!.p[i * 2 + 1] / height]);
    return { image, path: pathFromFrame(points, !!line?.closed, 'sharp') };
  },
});
