import { isPerSecond } from '../../lib/rate-clock';
import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { drawTunnel } from '../../lib/fall/tunnel';
import { clamp01 } from '../../lib/fall/gpu';
import { pageSignal } from '../../lib/fall/page-signal';

export default defineNode({
  id: 'cloud-tunnel',
  title: 'Cloud Tunnel',
  category: 'generate',
  description:
    'A sky you fall through: cloud streaming past a soft moon, your picture over it, and lit smoke drifting in front. Smoke stays behind what a depth map says is near and can be pushed. Falling moves with the Fall number.',
  keywords: ['sky', 'clouds', 'fog', 'smoke', 'mist', 'tunnel', 'falling', 'moon', 'atmosphere', 'dream', 'background', 'web'],
  guide: {
    does: 'Draws a sky of cloud you fall through, with smoke in front of your picture.',
    steps: [
      'Add it. It shows a drifting sky with smoke by itself.',
      'Wire Depth Flight Image into Behind and its Depth into Depth.',
      'Wire Page Input Position into Fall, so scrolling makes the clouds stream.',
      'Wire a picture into Take colors from to give the air its colours.',
    ],
    seeAlso: ['depth-flight', 'page-input', 'pointer-trail', 'light-shafts'],
  },
  inputs: {
    behind: { type: 'image', label: 'Behind' },
    depth: { type: 'image', label: 'Depth' },
    push: { type: 'image', label: 'Push map' },
    colors: { type: 'image', label: 'Take colors from' },
    nextColors: { type: 'image', label: 'Next colors', visibleIf: (p) => p.__advanced === true || p.__expanded === true },
  },
  outputs: { image: { type: 'image', label: 'Image' }, lightAt: { type: 'vector', label: 'Light position' } },
  optionalOutputs: ['lightAt'],
  defaultPins: ['fall', 'amount'],
  params: {
    fall: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 6, step: 0.01, label: 'Fall', hint: 'How far has been fallen, in sections.' },
    light: { type: 'color', default: [0.865, 0.838, 0.868, 1], label: 'Light color', hint: 'Not used while colours come from a picture.' },
    shade: { type: 'color', default: [0.55, 0.52, 0.645, 1], label: 'Shade color' },
    amount: { type: 'number', default: 0.6, min: 0, max: 1.5, step: 0.01, label: 'Amount', hint: 'How much smoke is in front.' },
    moonAt: { type: 'vec2', default: [0.74, 0.16], min: 0, max: 1, step: 0.01, label: 'Light position', hint: 'Where the soft moon stands (from the left, from the top).' },
    tallMoonAt: { advanced: true, type: 'vec2', default: [0.74, 0.16], min: 0, max: 1, step: 0.005, label: 'Tall: light place', hint: 'On a tall picture, such as a phone. Left as it is, Light position counts there too.' },
    moonWander: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Light wander', hint: '0 = it barely moves, 1 = it wanders slowly across the sky.' },
    moonSoft: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Light softness', hint: '0 = a clear disc, 1 = only a glow.' },
    moonLight: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.01, label: 'Light' },
    deep: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Deep colors', showWhenWired: 'colors', hint: '0 = pale air, 1 = the deep colours of the picture.' },
    blend: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Blend to next', showWhenWired: 'nextColors' },
    skyDrift: { advanced: true, type: 'number', default: 0, min: 0, max: 0.1, step: 0.0005, label: 'Sky drift', hint: 'How fast the far cloud drifts, in pictures of cloud per second, apart from the smoke. 0 = with the smoke.' },
    drift: { advanced: true, type: 'number', default: 1, min: 0, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Drift', hint: 'How often the cloud passes by itself in one loop.' },
    repeat: { advanced: true, type: 'number', default: 3, min: 1, max: 1000, softMax: 30, step: 1, integer: true, label: 'Repeats after', hint: 'Sections after which the sky is the same again. Set it to Page Input Sections and the preview loops without a jump.' },
  },
  summary: (p) => `smoke ${Math.round(p.amount * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    const num = (v: number, d: number) => (Number.isFinite(v) ? v : d);
    // per second: one passing cloud is one whole turn, whatever the Loop
    const drift = isPerSecond(p, 'drift') ? { drift: 1, phase: (((ctx.time.seconds * p.drift) % 1) + 1) % 1 } : { drift: Math.round(p.drift), phase: ctx.time.phase };
    const read = pageSignal(ctx.host, ctx.time.seconds);
    const live = read('present') > 0.5;
    // seconds the visitor has been here: a live page's slow movements never come round with the loop
    const clock = read('clock') || ctx.time.seconds;
    const ph = ctx.time.phase * Math.PI * 2;
    // (in the editor the sky makes whole turns, at least one, so the loop closes)
    const sky = p.skyDrift > 0 ? (((live ? clock * p.skyDrift : ctx.time.phase * Math.max(1, Math.round(p.skyDrift * ctx.time.loopSeconds))) % 1) + 1) % 1 : undefined;
    const tall = ctx.canvas.width / ctx.canvas.height < 0.85;
    const own = p.tallMoonAt[0] !== 0.74 || p.tallMoonAt[1] !== 0.16;
    const place = (tall && own ? p.tallMoonAt : p.moonAt) as [number, number];
    const w = clamp01(num(p.moonWander, 0));
    const moonNow: [number, number] = [
      place[0] + (1 - w) * Math.sin(ph) * 0.02 + w * Math.sin(live ? clock * 0.07 : ph) * 0.08,
      place[1] - (1 - w) * Math.cos(ph) * 0.015 - w * Math.cos(live ? clock * 0.05 : ph) * 0.04,
    ];
    const image = drawTunnel(
      ctx.gpu,
      { width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit },
      {
        colors: ctx.in.colors ?? null,
        nextColors: ctx.in.nextColors ?? null,
        keyColors: ctx.inputKey?.('colors') ?? '',
        keyNext: ctx.inputKey?.('nextColors') ?? '',
        behind: ctx.in.behind ?? null,
        depth: ctx.in.depth ?? null,
        push: ctx.in.push ?? null,
      },
      {
        light: p.light,
        shade: p.shade,
        amount: Math.max(0, num(p.amount, 0.6)),
        moonAt: place,
        moonNow,
        sky,
        moonSoft: clamp01(num(p.moonSoft, 0)),
        moonLight: p.moonLight,
        deep: clamp01(num(p.deep, 0)),
        blend: clamp01(num(p.blend, 0)),
        fall: num(p.fall, 0),
        repeat: Math.max(1, Math.round(p.repeat)),
        ...drift,
        lightDevice: lightDevice(),
      },
    );
    return { image, lightAt: [moonNow[0], moonNow[1], 0] };
  },
});
