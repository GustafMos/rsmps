import { defineNode } from '../../define';
import { loopFrame } from '../../lib/fx-util';

export default defineNode({
  id: 'cells',
  title: 'Cells',
  category: 'generate',
  description:
    'A black picture with a few white blocks scattered over it, in a grid. Which blocks are lit changes every few frames. Wire the Mask output into the Mask socket of any effect (for example Pixelate) and only the lit blocks get the effect.',
  guide: {
    does: 'A grid of blocks where a few are lit and the rest are dark, re-rolled every few frames. It picks random patches of the picture.',
    steps: [
      'Add it: you already see a few white blocks on black. It needs no wires.',
      'Wire its Mask output into the Mask socket of an effect (open "Only affect" on the effect): only the lit blocks are changed.',
      'Use Block size for bigger or smaller blocks and Lit for how many are on.',
      'Tick Random gray to light blocks to different strengths. Set Change every to 0 to keep the same blocks.',
    ],
    seeAlso: ['bands', 'shift', 'pixelate', 'random-bursts'],
  },
  keywords: ['blocks', 'squares', 'grid', 'patches', 'macroblock', 'glitch', 'random', 'mask', 'noise'],
  inputs: { size: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Mask' } },
  previewOutput: 'image',
  params: {
    block: { type: 'number', default: 16, min: 2, max: 512, softMax: 128, step: 1, integer: true, unit: 'px', label: 'Block size' },
    lit: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Lit', hint: 'The share of blocks that are on. 0.1 = one block in ten.' },
    gray: { type: 'bool', default: false, label: 'Random gray', hint: 'Lit blocks get different grays instead of all being white.' },
    reroll: { type: 'number', perFrame: 'count', perFrameKeep: [1], default: 3, min: 0, max: 240, step: 1, integer: true, label: 'Change every', hint: 'Frames between new random blocks. 0 = never change.' },
    seed: { type: 'number', default: 1, min: 0, max: 99999, integer: true, label: 'Seed', hint: 'Change it for another pattern.' },
  },
  summary: (p) => `${Math.round(p.lit * 100)}% lit · ${p.block} px blocks${p.reroll > 0 ? '' : ' · still'}`,
  render(ctx) {
    const p = ctx.params;
    const size = ctx.in.size ?? ctx.canvas;
    const step = p.reroll > 0 ? Math.floor((loopFrame(ctx.time, p.reroll) + 1e-6) / Math.max(1, Math.round(p.reroll))) : 0;
    const image = ctx.gpu.pass({
      label: 'cells',
      size,
      uniforms: { block: Math.max(1, p.block), lit: p.lit, seed: p.seed, step, gray: p.gray ? 1 : 0 },
      wgsl: /* wgsl */ `
fn h3(a: u32, b: u32, c: u32) -> f32 {
  var x = a * 747796405u + b * 2891336453u + c * 1013904223u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x >> 8u) / 16777216.0;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = vec2u(floor(px / u.block));
  let key = (c.x * 73856093u) ^ (c.y * 19349663u);
  let s = u32(u.seed) + u32(u.step) * 2654435u;
  var g = 0.0;
  if (h3(s, key, 11u) < u.lit) {
    g = 1.0;
    if (u.gray > 0.5) { g = 0.25 + 0.75 * h3(s, key, 12u); }
  }
  return vec4f(g, g, g, 1.0);
}`,
    });
    return { image, mask: { ...image, kind: 'mask' as const } };
  },
});
