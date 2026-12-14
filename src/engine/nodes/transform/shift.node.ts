import { defineNode } from '../../define';

const EDGE = { wrap: 2, stretch: 1, empty: 0 } as const;

export default defineNode({
  id: 'shift',
  title: 'Shift',
  category: 'transform',
  description:
    'Move the picture sideways or up and down by a number of pixels. Wire a gray picture into Map and every row, block or pixel moves by its own amount (mid gray stays, white goes one way, black the other): wire Bands for tearing rows. Use "Only affect" to move just one color, for a color split.',
  guide: {
    does: 'Move the picture sideways or up and down by a number of pixels. With a picture in Map, every part of it moves by its own amount.',
    steps: [
      'Wire a picture into Image. It moves 40 px to the right straight away.',
      'Change Move right and Move down to move it further, or by a negative number the other way.',
      'To split the colors: open "Only affect" and untick Green and Blue, so only red moves. Add a second Shift for blue, the other way.',
      'To tear rows: wire a Bands picture into Map. Gray stays, lighter rows go right, darker rows go left.',
      'Use "Edge shows" to choose what fills the gap the move leaves.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['scroll', 'displace-map', 'bands'],
  },
  keywords: ['move', 'offset', 'nudge', 'slide', 'translate', 'color split', 'rgb split', 'tear', 'glitch', 'displace'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    map: { type: 'image', label: 'Map', hint: 'Optional gray picture: each part moves by Move times (brightness minus half) times two. Mid gray = no move.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['shiftX', 'shiftY'],
  params: {
    shiftX: { type: 'number', default: 40, min: -4000, max: 4000, softMax: 300, step: 1, unit: 'px', label: 'Move right', hint: 'Pixels to the right. Negative = left. With a Map: the most any part moves.' },
    shiftY: { type: 'number', default: 0, min: -4000, max: 4000, softMax: 300, step: 1, unit: 'px', label: 'Move down', hint: 'Pixels down. Negative = up.' },
    edge: {
      type: 'enum',
      default: 'wrap',
      label: 'Edge shows',
      hint: 'The gap the move leaves: the other side of the picture, the stretched edge, or nothing.',
      options: [
        { value: 'wrap', label: 'The other side' },
        { value: 'stretch', label: 'Stretch the edge' },
        { value: 'empty', label: 'Nothing' },
      ],
    },
  },
  summary: (p, wired) => {
    const dir = (n: number, pos: string, neg: string) => (n === 0 ? '' : `${Math.abs(n)} px ${n > 0 ? pos : neg}`);
    const how = [dir(p.shiftX, 'right', 'left'), dir(p.shiftY, 'down', 'up')].filter(Boolean).join(', ') || 'not moving';
    const edge = p.edge === 'wrap' ? 'wrap' : p.edge === 'stretch' ? 'stretch' : 'empty';
    return wired?.has('map') ? `follows the map · up to ${how}` : `${how} · ${edge}`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const map = ctx.in.map ?? null;
    if (!map && p.shiftX === 0 && p.shiftY === 0) return { image: src };
    const image = ctx.gpu.pass({
      label: 'shift',
      size: src,
      textures: { src, mp: map ?? src },
      uniforms: { amount: [p.shiftX, p.shiftY], edge: EDGE[p.edge as keyof typeof EDGE] ?? 2, hasMap: map ? 1 : 0 },
      wgsl: /* wgsl */ `
fn fetchAt(q: vec2f) -> vec4f {
  let d = vec2f(textureDimensions(src));
  let e = i32(u.edge + 0.5);
  var s = q;
  if (e == 2) {
    s = q - d * floor(q / d);
  } else if (e == 1) {
    s = clamp(q, vec2f(0.5), d - vec2f(0.5));
  } else if (q.x < 0.0 || q.y < 0.0 || q.x >= d.x || q.y >= d.y) {
    return vec4f(0.0);
  }
  return textureLoad(src, vec2i(floor(s)), 0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var k = vec2f(1.0);
  if (u.hasMap > 0.5) {
    let m = unpremul(textureSampleLevel(mp, smp, uv, 0.0)).rgb;
    k = vec2f((luma(m) - 0.5) * 2.0);
  }
  // whole texels only: a shift is a pure copy, so a color split stays crisp
  let off = round(u.amount * k);
  return fetchAt(floor(px) - off + vec2f(0.5));
}`,
    });
    return { image };
  },
});
