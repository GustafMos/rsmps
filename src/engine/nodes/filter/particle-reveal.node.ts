import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { rateClock, rateTurns } from '../../lib/rate-clock';
import { drawParticleReveal, fillScale } from '../../lib/particle-reveal';
import type { ImageValue, NodeGpu } from '../../types';

/** The From picture as it sits at Amount 0: filled into the picture's size, the way Morph / Transition fits B. */
function fitted(gpu: NodeGpu, to: ImageValue, from: ImageValue): ImageValue {
  if (from.width === to.width && from.height === to.height) return from;
  const bscale = fillScale(to, from);
  return gpu.pass({
    label: 'particle-reveal from',
    size: to,
    textures: { tb: from },
    uniforms: { bscale, btpp: [(from.width * bscale[0]) / to.width, (from.height * bscale[1]) / to.height] },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return sampleCrisp(tb, (uv - 0.5) * u.bscale + 0.5, u.btpp);
}`,
  });
}

export default defineNode({
  id: 'particle-reveal',
  title: 'Particle Reveal',
  category: 'filter',
  description:
    'A picture gathers out of drifting particles or soft cloud and dissolves again. Amount 0 is nothing (or the From picture), 1 is exactly the picture. Wire a Depth map so near parts arrive first. Animate Amount with an LFO or Keyframes.',
  keywords: ['form', 'appear', 'dissolve', 'dust', 'smoke', 'cloud', 'dream', 'disperse', 'assemble', 'morph', 'transition', 'dots', 'intro', 'reveal', 'particles'],
  guide: {
    does: 'Makes a picture gather out of drifting particles or soft cloud, and come apart again.',
    steps: [
      'Wire your picture into Picture. It is shown half gathered.',
      'Drag Amount: 0 is nothing, 1 is exactly your picture. Look switches between Cloud and Discs.',
      'To change one picture into another, wire the first one into From picture.',
      'To animate, wire an LFO or Keyframes into Amount, or right-click the picture and use Set up in one step, then Form from particles.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture that should gather.' }],
    seeAlso: ['transition', 'pixel-reveal', 'animate', 'keyframes'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Picture' },
    from: { type: 'image', label: 'From picture' },
    depth: { type: 'image', label: 'Depth map' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['amount', 'look'],
  params: {
    amount: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.001, label: 'Amount', hint: '0 = nothing (or the From picture), 1 = exactly the picture. Wire a number or keyframes here to animate it.' },
    look: {
      type: 'enum',
      default: 'cloud',
      label: 'Look',
      options: [
        { value: 'cloud', label: 'Cloud' },
        { value: 'discs', label: 'Discs' },
      ],
      optionHints: { cloud: 'Soft wispy puffs, like smoke.', discs: 'Small round lit beads.' },
    },
    size: { type: 'number', default: 1, min: 0.25, max: 6, softMax: 3, step: 0.05, label: 'Particle size', hint: '1 = a 220th of the long side. Very small sizes are limited so the particle count stays manageable.' },
    spread: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Scatter', hint: 'How far the particles fly apart.' },
    swirl: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Swirl', hint: 'How much they curl on the way.' },
    nearFirst: { type: 'number', default: 0.5, min: -1, max: 1, step: 0.01, label: 'Near parts first', showWhenWired: 'depth', hint: 'Above 0 the near (bright) parts of the depth map arrive first, below 0 the far parts.' },
    drift: { type: 'number', default: 1, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Drift', hint: 'How often the loose particles circle: per loop (whole, so it loops exactly) or per second. 0 = still.' },
    order: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Uneven arrival', hint: '0 = all particles move together. Higher = they arrive one after another.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another seed gives another arrangement.' },
  },
  summary: (p) => `${p.look === 'discs' ? 'Discs' : 'Cloud'} · ${Math.round(p.amount * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    const to = ctx.in.image;
    const from = ctx.in.from ?? null;
    // a curve can end a hair off its key: that still means exactly nothing, or exactly the picture
    let amount = Math.min(1, Math.max(0, Number(p.amount) || 0));
    if (amount < 1e-6) amount = 0;
    else if (amount > 1 - 1e-6) amount = 1;
    if (amount >= 1) return { image: to };
    if (amount <= 0) {
      if (from) return { image: fitted(ctx.gpu, to, from) };
      return { image: ctx.gpu.pass({ label: 'particle-reveal empty', size: to, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) };
    }
    const turns = p.drift > 0 ? rateTurns(rateClock(ctx.time, p, 'drift')) : 0;
    const image = drawParticleReveal(ctx.gpu, to, from, ctx.in.depth ?? null, {
      amount,
      look: p.look === 'discs' ? 'discs' : 'cloud',
      size: p.size,
      spread: p.spread,
      swirl: p.swirl,
      nearFirst: p.nearFirst,
      order: p.order,
      seed: Math.round(p.seed),
      turns,
      light: lightDevice(),
    });
    return { image };
  },
});
