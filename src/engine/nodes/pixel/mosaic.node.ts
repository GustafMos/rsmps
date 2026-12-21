import { defineNode } from '../../define';
import { withArtGrid } from '../../lib/art-grid';

/** Flat blocks painted on the full-resolution image (no art grid, size unchanged). For a real art-resolution image, or a masked art grid that Dither can follow, use Pixelate. */
/** The colour of block `cell` (a WGSL expression in block counts) of the source. */
const blockColour = (cell: string): string => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let cell = ${cell};
  let lo = cell * u.block;
  let hi = min(lo + vec2f(u.block), dims);
  if (u.center > 0.5) {
    return textureSampleLevel(src, smp, (lo + hi) * 0.5 / dims, 0.0);
  }
  let n = i32(clamp(ceil(u.block), 1.0, 12.0));
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let p = lo + (vec2f(f32(i), f32(j)) + 0.5) / f32(n) * (hi - lo);
      acc += textureSampleLevel(src, smp, p / dims, 0.0);
    }
  }
  return acc / f32(n * n);
}`;

export default defineNode({
  id: 'mosaic',
  title: 'Mosaic',
  category: 'pixel',
  description: 'Paints flat blocks on the image and keeps its size and resolution (no art grid; use Pixelate for a real low-resolution pixel-art image). Each block becomes one flat color.',
  keywords: ['pixelate', 'blocks', 'tiles', 'censor'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' }, pixelSize: { type: 'number', label: 'Pixel size' } },
  guide: {
    does: 'Paints the picture as flat colored blocks, like a censor mosaic. The picture keeps its size.',
    steps: [
      'Wire a picture or clip into Image. Change Block size to make the blocks bigger or smaller.',
      'To make other pixel effects (Pixelate, Halftone, Dot Screen, Dither...) use exactly the same size, pick this node under "Same pixel size as..." in their settings, or wire this node\'s Pixel size output into their Pixel size.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to cover with blocks.' }],
    seeAlso: ['pixelate', 'halftone', 'dot-screen'],
  },
  maskable: true,
  params: {
    block: {
      type: 'number',
      default: 8,
      min: 1,
      max: 256,
      step: 1,
      unit: 'px',
      label: 'Block size',
      hint: 'Size of one block. Scales with the media. Wire another node\'s Pixel size in, or pick it under Same pixel size as..., to make them match. With On the pixel grid off it is rounded to whole texels.',
      artPixel: { set: { align: true } },
    },
    align: {
      type: 'bool',
      default: false,
      label: 'On the pixel grid',
      hint: 'On: the block size is used exactly, even with a fraction, so the blocks sit edge to edge on the same pixel grid as Pixelate. Off: rounded to whole texels, as before.',
    },
    mode: {
      type: 'enum',
      default: 'average',
      label: 'Color',
      options: [
        { value: 'average', label: 'Average of block' },
        { value: 'center', label: 'Center sample' },
      ],
    },
  },
  summary: (p) => `${p.block} px`,
  render(ctx) {
    const input = ctx.in.image;
    const align = ctx.params.align;
    let effective = 1;
    // A block is a whole number of texels, never smaller than one (coarse render grids give sub-texel lengths).
    const image = withArtGrid(ctx.gpu, input, 0, (src, grid) => {
      const wanted = grid.toArt(ctx.params.block);
      const block = align ? Math.max(1, wanted) : Math.max(1, Math.round(wanted));
      effective = block * grid.cell;
      const uniforms = { block, center: ctx.params.mode === 'center' };
      // Every pixel of a block has the same colour, so it is worked out once per block (in a picture with one texel per block) and then copied.
      // Blocks under 2 texels would make that picture nearly as large as the source: they are worked out per pixel.
      if (block < 2) return ctx.gpu.pass({ label: 'mosaic', size: src, textures: { src }, uniforms, wgsl: blockColour('floor(px / u.block)') });
      const cells = (texels: number) => Math.floor(texels / block) + 2;
      const colours = ctx.gpu.pass({
        label: 'mosaic-blocks',
        size: { width: cells(src.width), height: cells(src.height), unit: src.unit },
        textures: { src },
        uniforms,
        wgsl: blockColour('floor(px)'),
      });
      const painted = ctx.gpu.pass({
        label: 'mosaic',
        size: src,
        textures: { blocks: colours },
        uniforms: { block },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return textureLoad(blocks, vec2i(floor(px / u.block)), 0);
}`,
      });
      ctx.gpu.recycle(colours);
      return painted;
    });
    return { image, pixelSize: effective / input.unit };
  },
});
