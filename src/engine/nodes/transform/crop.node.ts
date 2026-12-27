import { defineNode } from '../../define';
import { fitShape, shapeOutputSize, shapeRatio } from '../../lib/crop-shape';

export default defineNode({
  id: 'crop',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Crop',
  category: 'transform',
  description: 'Cut the image down to a rectangle, free or in a fixed shape such as vertical 9:16. A free cut keeps its pixels; a fixed shape comes out 1080 px on its short side.',
  guide: {
    does: 'Cut the image down to a rectangle, free or in a fixed shape such as vertical 9:16. A free cut keeps its pixels; a fixed shape comes out 1080 px on its short side.',
    steps: [
      'Wire a picture into Image.',
      'Select the Crop node and view it: drag the corners or sides of the frame on the picture.',
      'For a vertical video put Crop right after the camera or clip, pick Shape 9:16 and drag the frame: it comes out 1080 × 1920, and the effects after it work at that size.',
      'Press Edit crop again to see the result; exact numbers are in the panel.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['pad'],
  },
  keywords: ['cut', 'trim', 'rectangle', 'margin', 'region', 'frame', 'cut out', 'reframe', 'vertical', 'portrait', '9:16', 'aspect ratio', 'square'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    mode: {
      type: 'enum',
      default: 'rect',
      options: [
        { value: 'rect', label: 'Rectangle' },
        { value: 'margins', label: 'Trim edges' },
      ],
      label: 'Crop by',
    },
    shape: {
      type: 'enum',
      default: 'free',
      options: [
        { value: 'free', label: 'Free' },
        { value: '9:16', label: '9:16 vertical' },
        { value: '4:5', label: '4:5' },
        { value: '1:1', label: '1:1 square' },
        { value: '16:9', label: '16:9 wide' },
      ],
      label: 'Shape',
      hint: 'Keep the frame at this aspect ratio while you move and size it on the picture.',
      visibleIf: (p) => p.mode === 'rect',
    },
    outSize: {
      type: 'enum',
      default: '1080',
      options: [
        { value: '1080', label: '1080 px' },
        { value: 'cut', label: 'As cut' },
      ],
      label: 'Output size',
      hint: '1080 px: the short side of the result is 1080, so 9:16 is 1080 × 1920, and effects after this work as on a picture of that size. As cut: keep the pixels of the slice.',
      visibleIf: (p) => p.mode === 'rect' && p.shape !== 'free',
    },
    position: { type: 'vec2', default: [0, 0], unit: 'norm', min: 0, max: 1, step: 0.005, label: 'Top-left', visibleIf: (p) => p.mode === 'rect' },
    size: { type: 'vec2', default: [1, 1], unit: 'norm', min: 0, max: 1, step: 0.005, label: 'Size', visibleIf: (p) => p.mode === 'rect' },
    left: { type: 'number', default: 0, min: 0, max: 8000, unit: 'px', label: 'Trim left', visibleIf: (p) => p.mode === 'margins' },
    right: { type: 'number', default: 0, min: 0, max: 8000, unit: 'px', label: 'Trim right', visibleIf: (p) => p.mode === 'margins' },
    top: { type: 'number', default: 0, min: 0, max: 8000, unit: 'px', label: 'Trim top', visibleIf: (p) => p.mode === 'margins' },
    bottom: { type: 'number', default: 0, min: 0, max: 8000, unit: 'px', label: 'Trim bottom', visibleIf: (p) => p.mode === 'margins' },
  },
  summary: (p) => (p.mode === 'rect' ? shapeRatio(p.shape) ? String(p.shape) : `${Math.round(p.size[0] * 100)}% × ${Math.round(p.size[1] * 100)}%` : `trim ${p.left}/${p.top}/${p.right}/${p.bottom}`),
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    let x0: number;
    let y0: number;
    let x1: number;
    let y1: number;
    if (p.mode === 'rect') {
      x0 = Math.round(p.position[0] * src.width);
      y0 = Math.round(p.position[1] * src.height);
      x1 = Math.round((p.position[0] + p.size[0]) * src.width);
      y1 = Math.round((p.position[1] + p.size[1]) * src.height);
    } else {
      x0 = Math.round(p.left);
      y0 = Math.round(p.top);
      x1 = src.width - Math.round(p.right);
      y1 = src.height - Math.round(p.bottom);
    }
    x0 = Math.min(Math.max(0, x0), src.width - 1);
    y0 = Math.min(Math.max(0, y0), src.height - 1);
    x1 = Math.min(Math.max(x0 + 1, x1), src.width);
    y1 = Math.min(Math.max(y0 + 1, y1), src.height);
    const ratio = p.mode === 'rect' ? shapeRatio(p.shape) : null;
    if (ratio) ({ x0, y0, x1, y1 } = fitShape({ x0, y0, x1, y1 }, ratio));
    const w = x1 - x0;
    const h = y1 - y0;
    if (ratio && p.outSize !== 'cut') {
      const full = shapeOutputSize(ratio);
      const width = Math.max(1, Math.round(full.width * ctx.proxy));
      const height = Math.max(1, Math.round(full.height * ctx.proxy));
      if (width !== w || height !== h) {
        const image = ctx.gpu.pass({
          label: 'crop-resize',
          // the unit of a picture of this size, so effects after it behave as on a real vertical clip
          size: { width, height, unit: ctx.unitFor(width, height) },
          textures: { src },
          uniforms: { off: [x0, y0], cut: [w, h] },
          wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let at = u.off + clamp(uv * u.cut, vec2f(0.5), u.cut - vec2f(0.5));
  return textureSampleLevel(src, smp, at / vec2f(textureDimensions(src)), 0.0);
}`,
        });
        return { image };
      }
    }
    if (w === src.width && h === src.height) return { image: src };
    const image = ctx.gpu.pass({
      label: 'crop',
      size: { width: w, height: h, unit: src.unit },
      textures: { src },
      uniforms: { off: [x0, y0] },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return textureLoad(src, vec2i(floor(px + u.off)), 0);
}`,
    });
    return { image };
  },
});
