import { defineNode } from '../../define';
import { CHANNEL_LABELS, CHANNEL_MODES } from '../../lib/channel-modes';

export default defineNode({
  id: 'split-channels',
  title: 'Split Channels',
  category: 'color',
  limitable: false, // no Only affect: the outputs are not the picture itself
  description: 'Takes a picture apart into four gray pictures: red, green, blue and alpha (or brightness and two color differences).',
  guide: {
    does: 'Takes a picture apart into four gray pictures, one for each channel. Work on one of them, then put them back together with Join Channels.',
    steps: [
      'Wire a picture into Image.',
      'Pick what to split into: Red, green, blue, or Brightness and color.',
      'Wire the output you want into an effect, for example a blur on just the red channel.',
      'Wire the four outputs into Join Channels to get one picture again.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to take apart here.' }],
    seeAlso: ['join-channels', 'channels'],
  },
  keywords: ['rgb', 'split', 'separate', 'combine', 'merge', 'channel', 'ycbcr', 'luma', 'chroma', 'extract', 'red', 'green', 'blue', 'alpha'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: {
    red: { type: 'image', label: 'Red' },
    green: { type: 'image', label: 'Green' },
    blue: { type: 'image', label: 'Blue' },
    alpha: { type: 'image', label: 'Alpha' },
  },
  params: {
    mode: {
      type: 'enum',
      default: 'rgb',
      label: 'Split into',
      options: CHANNEL_MODES,
      optionHints: {
        rgb: 'Three gray pictures that say how much red, green and blue each spot has, plus alpha.',
        ycc: 'One gray picture of how bright each spot is, and two that carry only the color (blue and red difference), plus alpha. Good for blurring color without softening detail.',
      },
    },
  },
  portLabel: (dir, port, p) => {
    if (dir !== 'out') return null;
    const i = ['red', 'green', 'blue', 'alpha'].indexOf(port);
    return i < 0 ? null : CHANNEL_LABELS[String(p.mode)]?.[i] ?? null;
  },
  summary: (p) => (p.mode === 'ycc' ? 'Brightness, blue difference, red difference, alpha' : 'Red, green, blue, alpha'),
  render(ctx) {
    const mode = ctx.params.mode === 'ycc' ? 1 : 0;
    const out = (ch: number) =>
      ctx.gpu.pass({
        label: 'split-channels',
        size: ctx.in.image,
        textures: { src: ctx.in.image },
        uniforms: { ch, ycc: mode },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  let y = dot(s.rgb, vec3f(0.2126, 0.7152, 0.0722));
  var v = s.a;
  if (u.ch < 0.5) { v = select(s.r, y, u.ycc > 0.5); }
  else if (u.ch < 1.5) { v = select(s.g, (s.b - y) / 1.8556 + 0.5, u.ycc > 0.5); }
  else if (u.ch < 2.5) { v = select(s.b, (s.r - y) / 1.5748 + 0.5, u.ycc > 0.5); }
  return vec4f(v, v, v, 1.0);
}`,
      });
    return { red: out(0), green: out(1), blue: out(2), alpha: out(3) };
  },
});
