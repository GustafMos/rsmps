import { defineNode } from '../../define';
import { pullFrames } from '../../lib/fx-video';
import { loopFrame } from '../../lib/fx-util';
import { liveDelayParam } from '../../lib/live-delay';

export default defineNode({
  id: 'interlace',
  title: 'Interlace',
  category: 'filter',
  description:
    'Makes video look like old interlaced TV footage. Every other band of lines shows a slightly earlier moment, so anything that moves gets comb-like tearing on its edges. A still picture stays clean apart from the optional darker lines.',
  keywords: ['interlaced', 'fields', 'combing', 'tearing', 'tv', 'video', 'broadcast', 'retro', 'deinterlace', 'scan lines', 'vhs'],
  guide: {
    does: 'Gives moving things the comb-like tearing of old interlaced TV video.',
    steps: [
      'Wire a video or anything that moves into Image.',
      'Moving edges get the comb of lines; still parts stay sharp.',
      'Make Line thickness bigger to see the lines on a small screen, and Field offset bigger for stronger tearing.',
      'Turn up Darken old lines for a scanline look.',
    ],
    needs: [{ input: 'image', hint: 'Wire a video or anything that moves.' }],
    seeAlso: ['scanlines', 'crt-display', 'analog-video'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    thickness: { type: 'number', default: 2, min: 1, max: 16, softMax: 8, step: 1, integer: true, unit: 'px', label: 'Line thickness', hint: 'Height of each band of lines. 1 is true to real video; bigger is easier to see on a phone.' },
    gap: { type: 'number', perFrame: 'count', default: 1, min: 1, max: 30, softMax: 6, step: 1, integer: true, label: 'Field offset', aka: ['Time between lines'], hint: 'How much earlier the in-between lines are. Bigger means wider tearing on movement.' },
    darken: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Darken old lines' },
    order: {
      aka: ['Top lines newest', 'Bottom lines newest'],
      type: 'enum',
      default: 'top',
      label: 'Line order',
      group: 'More',
      hint: 'Which set of lines shows the current moment.',
      options: [
        { value: 'top', label: 'Upper field first' },
        { value: 'bottom', label: 'Lower field first' },
      ],
    },
    flicker: { type: 'bool', default: false, label: 'Swap every frame', group: 'More', hint: 'Swap which lines are newest on each frame, like a TV showing one half at a time. Animates.' },
    liveDelay: liveDelayParam,
  },
  summary: (p) => `${p.thickness} px lines · ${p.gap} ${p.gap === 1 ? 'frame' : 'frames'} apart · ${Math.round(p.darken * 100)}% darker`,
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const gap = Math.max(1, Math.round(p.gap));
    const old = (await pullFrames(ctx as never, 'image', -gap, p.liveDelay)) ?? src;
    const swap = (p.order === 'bottom' ? 1 : 0) ^ (p.flicker ? loopFrame(ctx.time) % 2 : 0);
    const image = ctx.gpu.pass({
      label: 'interlace',
      size: src,
      textures: { cur: src, prev: old },
      uniforms: { thick: Math.max(1, Math.round(p.thickness)), swap, keep: 1 - p.darken },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let band = i32(floor(px.y / u.thick));
  let isOld = ((band + i32(u.swap)) & 1) == 1;
  if (!isOld) { return textureSampleLevel(cur, smpNearest, uv, 0.0); }
  let c = textureSampleLevel(prev, smpNearest, uv, 0.0);
  return vec4f(c.rgb * u.keep, c.a);
}`,
    });
    return { image };
  },
});
