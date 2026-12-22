import { defineNode } from '../../define';
import { runTransition, transitionParams, type TransitionSettings } from '../../lib/fx-transition';

export default defineNode({
  id: 'transition',
  title: 'Morph / Transition',
  category: 'filter',
  description:
    'Changes from picture A to picture B with a chosen style: dither dissolves (ordered, blue-noise, halftone dots, mosaic, pixelate-through), wipes (luma, iris, clock, burn, ripple), warps (zoom, melt, liquid, push, spin) and glitch cuts. Progress 0 is exactly A and 1 is exactly B. Wire an Animate, Keyframes or Envelope Follower node into Progress to drive it. A and B can have different sizes: B is fitted to A.',
  keywords: ['transition', 'morph', 'dissolve', 'wipe', 'dither', 'blend', 'switch', 'cut', 'crossfade', 'mosaic', 'halftone', 'burn', 'glitch', 'iris', 'push', 'luma wipe', 'melt', 'between two clips'],
  inputs: {
    a: { type: 'image', required: true, label: 'A (from)' },
    b: { type: 'image', required: true, label: 'B (to)' },
    map: { type: 'image', label: 'Map (optional)' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  guide: {
    does: 'Fades or morphs from picture A to picture B. Move Progress to change how far it has gone.',
    steps: [
      'Wire the first picture into A and the second into B.',
      'Pick a Style, for example Crossfade for a plain fade.',
      'Press Fader on the viewer, then drag the fader along the bottom of the viewer to fade while you watch or stream.',
    ],
    needs: [
      { input: 'a', hint: 'Wire the picture you fade from into A.' },
      { input: 'b', hint: 'Wire the picture you fade to into B.' },
    ],
    seeAlso: ['switch'],
  },
  maskable: true,
  params: {
    ...transitionParams,
    progress: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.001, label: 'Progress', hint: '0 = picture A, 1 = picture B. Wire a number here to animate it.' },
  },
  summary: (p) => `${p.mode} · ${Math.round(p.progress * 100)}%`,
  render(ctx) {
    const p = ctx.params as unknown as TransitionSettings & { progress: number };
    return { image: runTransition(ctx.gpu, ctx.in.a, ctx.in.b, ctx.in.map, p, p.progress, ctx.colorMaps.edgeColor ?? null) };
  },
});
