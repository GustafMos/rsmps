import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { drawFlight, drawNothing, moment } from '../../lib/fall/flight';
import { markBlank } from '../../lib/fall/quiet';
import { prepare } from '../../lib/fall/prepare';
import { clamp01 } from '../../lib/fall/gpu';
import type { ImageValue } from '../../types';
import { VISITOR_HINT } from '../../lib/visitor';

export default defineNode({
  id: 'depth-flight',
  title: 'Depth Flight',
  category: 'filter',
  // it draws a new view through a camera: blending it back over the input would make no sense
  limitable: false,
  description:
    'A picture as a relief of its depth map that you fall through: soft cloud gathers, the shape stands, the picture turns sharp, a second picture melts in, then the camera flies through a point and it blows away. One Progress number plays all of it. Without a depth map a soft bowl is used.',
  keywords: ['parallax', '2.5d', 'relief', 'fly through', 'camera', 'fall', 'dream', 'cloud', 'particles', 'dust', 'scroll', 'depth', 'ken burns', 'transition', 'web'],
  guide: {
    does: 'Turns a picture into a relief you fall through, from cloud to sharp picture to smoke.',
    steps: [
      'Wire your picture into Picture. It is shown while still forming.',
      'Drag Progress: at 0.47 it is exactly your picture, at 1 you have flown through it.',
      'Give it a depth map so near things stand out: Make depth maps on a Media Switcher, or wire in AI Depth.',
      'Wire Page Input Visitor in to fall by scrolling, and Cloud Tunnel after it for the sky.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to fall through.' }],
    seeAlso: ['page-input', 'cloud-tunnel', 'media-pick', 'depth-estimate', 'particle-reveal', 'subject-point'],
  },
  visitor: { progress: 'progress', lookX: 'pointerX', lookY: 'pointerY', open: 'open' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    image: { type: 'image', required: true, label: 'Picture' },
    depth: { type: 'image', label: 'Depth map' },
    second: { type: 'image', label: 'Second picture' },
    secondDepth: { type: 'image', label: 'Second depth', visibleIf: (p) => p.__advanced === true || p.__expanded === true },
    push: { type: 'image', label: 'Push map' },
    behind: { type: 'image', label: 'Behind', visibleIf: (p) => p.__advanced === true || p.__expanded === true },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    depth: { type: 'image', label: 'Depth' },
  },
  optionalOutputs: ['depth'],
  defaultPins: ['progress'],
  params: {
    progress: { type: 'number', default: 0.2, min: -0.4, max: 1, step: 0.001, label: 'Progress', hint: 'Below 0 it gathers far off, 0.47 is the sharp picture, 1 has flown through.' },
    lookX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Look X', hint: 'Wire a pointer here to look around.' },
    lookY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Look Y' },
    point: { type: 'vec2', default: [0.55, 0.45], min: 0, max: 1, step: 0.01, label: 'Fly through', hint: 'The place in the picture the camera passes through (from the left, from the top).' },
    relief: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Relief', hint: '0 is flat.' },
    cloud: { type: 'number', default: 1, min: 0, max: 2.5, step: 0.01, label: 'Cloud size' },
    dust: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Dust' },
    softEdge: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Soft edge', hint: '0 = a straight border.' },
    sway: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Camera sway', hint: 'A slow drift, once per loop. It rests while the picture is sharp.' },
    forms: { advanced: true, type: 'number', default: 0.08, min: -0.2, max: 0.3, step: 0.01, label: 'Formed at' },
    sharp: { advanced: true, type: 'number', default: 0.27, min: 0.1, max: 0.45, step: 0.01, label: 'Sharp at' },
    leaves: { advanced: true, type: 'number', default: 0.77, min: 0.55, max: 0.8, step: 0.01, label: 'Leaves at' },
    gathered: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Gathered', hint: 'Below 1 the shape has not fully formed yet. Ramp it up to make the first picture gather out of particles.' },
    secondBy: {
      advanced: true,
      type: 'enum',
      default: 'progress',
      label: 'Second comes',
      options: [
        { value: 'progress', label: 'With Progress' },
        { value: 'mix', label: 'By Second mix' },
      ],
      optionHints: { progress: 'Melts in just after the sharp moment.', mix: 'Melts in as far as Second mix says, for example after a long rest.' },
    },
    secondMix: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Second mix', hint: 'How much of the second picture has melted in.', visibleIf: (p) => p.secondBy === 'mix' },
    restLife: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Alive at rest', hint: '0 = the sharp picture holds still. 1 = the camera keeps swaying and loose dust stays.' },
    open: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: 'Wire Page Input Open: the world flattens, curves and moves aside while a project is open.' },
    focus: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Tall screen focus', hint: 'On a tall screen: which column of a wide picture stays in view.' },
    whole: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Tall: show whole', hint: 'On a tall screen: 1 makes a wide picture smaller until all of it shows, for lettering and screenshots.' },
  },
  summary: (p) => `progress ${Math.round(p.progress * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    const picture = ctx.in.image;
    const depth = ctx.in.depth ?? null;
    const key = (name: 'image' | 'depth' | 'second' | 'secondDepth') => ctx.inputKey?.(name) ?? '';
    const made = (pic: ImageValue, dep: ImageValue | null, a: string, b: string) => prepare(ctx.gpu, a ? `${a}|${b}` : '', pic, dep);
    const num = (v: number, d: number) => (Number.isFinite(v) ? v : d);
    const size = { width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit };
    const times = { forms: p.forms, sharp: p.sharp, leaves: p.leaves };
    const progress = Math.min(1, Math.max(-0.4, num(p.progress, 0.2)));
    // nothing of it shows (the picture waiting behind the one on screen): nothing is prepared for it
    const seen = moment(progress, times);
    const behind = ctx.in.behind ?? null;
    const open = clamp01(num(p.open, 0));
    // (the picture waiting behind the one on screen leaves as a project opens)
    if (seen.form <= 0 || seen.alpha <= 0 || (progress < 0 && open >= 0.5)) {
      const empty = drawNothing(ctx.gpu, size, ctx.wants('depth'));
      markBlank(empty.image);
      return behind ? { image: behind, depth: empty.depth } : empty;
    }
    const first = made(picture, depth, key('image'), key('depth'));
    const two = ctx.in.second ?? null;
    // a second picture of another shape would be stretched: it is left out
    const fits = two && Math.abs(two.width / two.height - picture.width / picture.height) < 0.2;
    const mixed = p.secondBy === 'mix' ? clamp01(Number.isFinite(p.secondMix) ? p.secondMix : 0) : null;
    const due = mixed === null ? p.progress > 0.4 : mixed > 0;
    const second = fits && due ? made(two, ctx.in.secondDepth ?? null, key('second'), key('secondDepth')) : null;
    const sway = num(p.sway, 1);
    const out = drawFlight(
      ctx.gpu,
      size,
      { first, second, push: ctx.in.push ?? null, behind, aspect: picture.width / picture.height },
      {
        progress,
        lookX: Math.min(1.5, Math.max(-1.5, num(p.lookX, 0))),
        lookY: Math.min(1.5, Math.max(-1.5, num(p.lookY, 0))),
        point: [clamp01(p.point[0]), clamp01(p.point[1])],
        relief: p.relief,
        cloud: p.cloud,
        dust: p.dust,
        softEdge: p.softEdge,
        focus: num(p.focus, 0.5),
        whole: num(p.whole, 0),
        melt: mixed,
        times,
        phase: ctx.time.phase,
        loopSeconds: ctx.time.loopSeconds,
        sway,
        light: lightDevice(),
        gathered: clamp01(num(p.gathered, 1)),
        open,
        restLife: clamp01(num(p.restLife, 0)),
        share: ctx.host.lightness?.() ?? 1,
      },
      ctx.wants('depth'),
    );
    return { image: out.image, depth: out.depth };
  },
});
