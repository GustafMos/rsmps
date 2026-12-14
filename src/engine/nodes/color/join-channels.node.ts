import { defineNode } from '../../define';
import { CHANNEL_LABELS, CHANNEL_MODES } from '../../lib/channel-modes';

const PORTS = ['red', 'green', 'blue', 'alpha'] as const;

export default defineNode({
  id: 'join-channels',
  title: 'Join Channels',
  category: 'color',
  description: 'Puts gray pictures back together into one picture: one for red, green, blue and alpha (or brightness and two color differences).',
  guide: {
    does: 'Builds one picture from separate channel pictures. A channel with nothing wired comes from the Base picture.',
    steps: [
      'Wire a picture into Base (optional): every channel you leave empty comes from it.',
      'Wire a gray picture into Red, Green, Blue or Alpha to replace that channel.',
      'Use Split Channels to get the gray pictures from a picture, and change them on the way.',
    ],
    seeAlso: ['split-channels', 'channels'],
  },
  keywords: ['rgb', 'split', 'separate', 'combine', 'merge', 'channel', 'ycbcr', 'luma', 'chroma', 'join', 'red', 'green', 'blue', 'alpha'],
  inputs: {
    red: { type: 'image', label: 'Red' },
    green: { type: 'image', label: 'Green' },
    blue: { type: 'image', label: 'Blue' },
    alpha: { type: 'image', label: 'Alpha' },
    base: { type: 'image', label: 'Base' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    mode: {
      type: 'enum',
      default: 'rgb',
      label: 'Join from',
      options: CHANNEL_MODES,
      optionHints: {
        rgb: 'The pictures are red, green, blue and alpha.',
        ycc: 'The pictures are brightness, blue difference, red difference and alpha (what Split Channels gives in its Brightness and color mode).',
      },
    },
  },
  portLabel: (dir, port, p) => {
    if (dir !== 'in') return null;
    const i = PORTS.indexOf(port as (typeof PORTS)[number]);
    return i < 0 ? null : CHANNEL_LABELS[String(p.mode)]?.[i] ?? null;
  },
  summary: (p, wired) => {
    if (!wired || !['red', 'green', 'blue', 'alpha', 'base'].some((k) => wired.has(k))) return 'Wire at least one channel or a Base picture';
    const n = PORTS.filter((k) => wired.has(k)).length;
    return wired.has('base') ? `${n} of 4 channels replaced` : `${n} of 4 channels wired`;
  },
  render(ctx) {
    const inp = ctx.in as Record<string, import('../../types').ImageValue | null>;
    const have = PORTS.filter((k) => inp[k]);
    const first = inp.base ?? inp[have[0]];
    if (!first) return { image: null };
    const textures: Record<string, import('../../types').ImageValue> = {};
    for (const k of have) textures[k] = inp[k]!;
    if (inp.base) textures.base = inp.base;
    const get = (k: (typeof PORTS)[number]) => (inp[k] ? `unpremul(textureSampleLevel(${k}, smp, uv, 0.0)).r` : '');
    // the channel values (straight colour): from the wired picture, else from Base, else black / opaque
    const wgsl = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${inp.base ? 'let bs = unpremul(textureSampleLevel(base, smp, uv, 0.0));' : 'let bs = vec4f(0.0, 0.0, 0.0, 1.0);'}
  let by = dot(bs.rgb, vec3f(0.2126, 0.7152, 0.0722));
  var c0 = select(bs.r, by, u.ycc > 0.5);
  var c1 = select(bs.g, (bs.b - by) / 1.8556 + 0.5, u.ycc > 0.5);
  var c2 = select(bs.b, (bs.r - by) / 1.5748 + 0.5, u.ycc > 0.5);
  var ca = bs.a;
  ${inp.red ? `c0 = ${get('red')};` : ''}
  ${inp.green ? `c1 = ${get('green')};` : ''}
  ${inp.blue ? `c2 = ${get('blue')};` : ''}
  ${inp.alpha ? `ca = ${get('alpha')};` : ''}
  var rgb = vec3f(c0, c1, c2);
  if (u.ycc > 0.5) {
    let b = c0 + (c1 - 0.5) * 1.8556;
    let r = c0 + (c2 - 0.5) * 1.5748;
    rgb = vec3f(r, (c0 - 0.2126 * r - 0.0722 * b) / 0.7152, b);
  }
  return premul(vec4f(rgb, ca));
}`;
    const image = ctx.gpu.pass({ label: 'join-channels', size: first, textures, uniforms: { ycc: ctx.params.mode === 'ycc' ? 1 : 0 }, wgsl });
    return { image };
  },
});
