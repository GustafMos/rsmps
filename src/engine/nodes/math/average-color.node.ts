import { defineNode } from '../../define';
import { reduceColor } from '../../convert-run';

/**
 * One color from a whole picture. The editor puts it on a picture wire that ends in a setting which takes one color (and cannot read the
 * picture pixel by pixel), so the averaging is visible in the graph instead of hidden in the wire.
 */
const hex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

export default defineNode({
  id: 'average-color',
  title: 'Average Color',
  category: 'math',
  description: 'The one average color of a whole picture (or mask), as a color you can wire into any color setting.',
  keywords: ['average', 'mean color', 'dominant color', 'sample', 'picture to color', 'eyedropper', 'pick color', 'colour', 'one color', 'ambient'],
  guide: {
    does: 'Turns a whole picture into its one average color, to drive a color setting.',
    steps: ['Wire a picture (or a mask) into Image.', 'Wire Color into any color setting, such as Color A on Color Mix.'],
    needs: [{ input: 'image', hint: 'Wire a picture into Image.' }],
    seeAlso: ['color', 'mix-color', 'separate-color'],
  },
  inputs: { image: { type: 'image', label: 'Image' } },
  outputs: { color: { type: 'color', label: 'Color' } },
  params: {},
  summary: (_p, wired) => (wired?.has('image') ? 'one color of the picture' : 'Wire a picture into Image'),
  async render(ctx) {
    const image = ctx.in.image;
    if (!image) return { color: [0, 0, 0, 0] as [number, number, number, number] };
    const c = (await reduceColor(ctx.gpu, image)) as [number, number, number, number];
    ctx.note(`#${hex(c[0])}${hex(c[1])}${hex(c[2])}${c[3] < 0.996 ? hex(c[3]) : ''}`);
    return { color: c };
  },
});
