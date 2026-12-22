import { defineNode } from '../../define';
import { loopFrame } from '../../lib/fx-util';

/**
 * Random gray stripes. A pure function of (seed, stripe number, re-roll step), so it is repeatable and the loop closes.
 * Stripe edges are the whole numbers 0..count, each nudged by less than half a stripe (so they never cross): variety 0 = equal stripes.
 */
export default defineNode({
  id: 'bands',
  title: 'Bands',
  category: 'generate',
  description:
    'A gray picture of stripes, each stripe a random gray that changes every few frames. Wire it into the Map of a Shift to tear the picture row by row: gray rows stay, lighter ones slide one way and darker ones the other. Unlit stripes stay mid gray, which means "no move".',
  guide: {
    does: 'A gray picture of stripes, each a random gray that changes every few frames. It is the pattern behind tearing rows.',
    steps: [
      'Add it: you already see the stripes. It needs no wires.',
      'Wire its Image output into the Map socket of a Shift node: every row now slides by its own amount.',
      'Use Count for more or fewer rows, and Thick and thin for stripes of different heights.',
      'Lower Stripes lit so only some rows move. Set Change every to 0 to keep the same stripes.',
    ],
    seeAlso: ['shift', 'cells', 'random-bursts'],
  },
  keywords: ['stripes', 'rows', 'lines', 'tear', 'scanlines', 'glitch', 'random', 'noise', 'map'],
  inputs: { size: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    direction: {
      type: 'enum',
      default: 'rows',
      label: 'Direction',
      options: [
        { value: 'rows', label: 'Rows' },
        { value: 'columns', label: 'Columns' },
      ],
    },
    count: { type: 'number', default: 40, min: 1, max: 400, step: 1, integer: true, label: 'Count', hint: 'How many stripes.' },
    variety: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Thick and thin', hint: '0 = all stripes the same size. 1 = a mix of thin and thick ones.' },
    reroll: { type: 'number', perFrame: 'count', perFrameKeep: [1], default: 3, min: 0, max: 240, step: 1, integer: true, label: 'Change every', hint: 'Frames between new random grays. 0 = never change.' },
    lit: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Stripes lit', hint: 'The share of stripes that get a random gray. The rest stay mid gray (no move in a Shift).' },
    seed: { type: 'number', default: 1, min: 0, max: 99999, integer: true, label: 'Seed', hint: 'Change it for another pattern.' },
  },
  summary: (p) => `${p.count} ${p.direction === 'rows' ? 'rows' : 'columns'}${p.reroll > 0 ? ` · new every ${p.reroll} frames` : ' · still'}${p.lit < 1 ? ` · ${Math.round(p.lit * 100)}% lit` : ''}`,
  render(ctx) {
    const p = ctx.params;
    const size = ctx.in.size ?? ctx.canvas;
    const step = p.reroll > 0 ? Math.floor((loopFrame(ctx.time, p.reroll) + 1e-6) / Math.max(1, Math.round(p.reroll))) : 0; // touch the clock only when it changes
    const image = ctx.gpu.pass({
      label: 'bands',
      size,
      uniforms: { count: p.count, variety: p.variety, lit: p.lit, seed: p.seed, step, vertical: p.direction === 'columns' ? 1 : 0 },
      wgsl: /* wgsl */ `
fn h3(a: u32, b: u32, c: u32) -> f32 {
  var x = a * 747796405u + b * 2891336453u + c * 1013904223u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x >> 8u) / 16777216.0;
}
fn edgeAt(k: i32, n: i32) -> f32 {
  if (k <= 0) { return 0.0; }
  if (k >= n) { return f32(n); }
  return f32(k) + (h3(u32(u.seed), u32(k), 77u) - 0.5) * 0.9 * u.variety;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.count);
  var t = uv.y;
  if (u.vertical > 0.5) { t = uv.x; }
  let x = t * f32(n);
  var k = i32(floor(x));
  if (x < edgeAt(k, n)) { k = k - 1; }
  else if (x >= edgeAt(k + 1, n)) { k = k + 1; }
  k = clamp(k, 0, n - 1);
  let lit = h3(u32(u.seed), u32(k), 5u + u32(u.step) * 2u) < u.lit;
  var g = 0.5;
  if (lit) { g = h3(u32(u.seed), u32(k), 6u + u32(u.step) * 2u); }
  return vec4f(g, g, g, 1.0);
}`,
    });
    return { image };
  },
});
