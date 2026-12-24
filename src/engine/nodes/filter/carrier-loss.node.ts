import { defineNode } from '../../define';
import { pullFrames } from '../../lib/fx-video';
import { carrierLoss } from '../../lib/carrier-loss';
import { liveDelayParam } from '../../lib/live-delay';
import type { ImageValue } from '../../types';

/**
 * Carrier Loss: the picture as a failing decoder shows it (the damage itself is in lib/carrier-loss.ts). Moving things pull earlier
 * frames so their colours arrive late. The damage changes "rate" times a second; in a looping project that number is rounded to a whole
 * number of changes per loop, so the loop closes exactly. At rate 0 the clock is never read, so a still picture stays still and cached.
 */
export default defineNode({
  id: 'carrier-loss',
  title: 'Carrier Loss',
  category: 'filter',
  description:
    'Shows the picture as a broken video signal: colours drag up and down into streaks, blue light leaks over the dark, half tones shred and lines tear, while light areas stay clean. Things that move leave late coloured edges.',
  guide: {
    does: 'Shows the picture as a broken video signal: vertical streaks, leaking blue light and torn lines.',
    steps: [
      'Wire a picture into Image. A face or shape with soft shading on a dark background works best.',
      'Raise Damage and Vertical Smear for longer streaks, Blue Bleed for more glow.',
      'With moving footage, Motion Trail sets how late the colours arrive.',
      'Set Changes per second to 0 to hold the damage still.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['generation-loss', 'analog-video', 'pal-decode', 'rgb-delay'],
  },
  keywords: ['glitch', 'vhs', 'tape', 'broken tv', 'analog', 'datamosh', 'streaks', 'blue glow', 'decay', 'corrupt', 'broadcast', 'lofi', 'static', 'signal', 'interference', 'smear'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    damage: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Damage', hint: 'How badly the signal breaks up.' },
    smear: { type: 'number', default: 6, min: 0, max: 30, step: 0.1, label: 'Vertical Smear', hint: 'How far colours are dragged up and down.' },
    bleed: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Blue Bleed', hint: 'How much blue light leaks over the dark.' },
    trail: { type: 'number', perFrame: 'count', default: 3, min: 0, max: 12, step: 1, integer: true, label: 'Motion Trail', hint: 'For moving pictures: how many frames late the colours arrive. 0 turns it off.' },
    tears: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Torn Lines', hint: 'Sideways breaks across the picture.' },
    color: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Source Color', hint: 'How much of the picture\'s own colour is kept.' },
    shadow: { type: 'color', default: [0.12, 0.11, 0.19, 1], label: 'Shadow Color', hint: 'The colour of the dark parts.' },
    light: { type: 'color', default: [0.95, 0.82, 0.83, 1], label: 'Light Color', hint: 'The colour of the light parts.' },
    lines: { type: 'number', default: 360, min: 120, max: 1080, softMax: 720, step: 1, integer: true, label: 'Signal Lines', advanced: true, hint: 'Detail of the signal, counted on the short side. Fewer lines = coarser damage.' },
    passes: { type: 'number', default: 9, min: 1, max: 20, step: 1, integer: true, label: 'Generations', advanced: true, hint: 'How many times the picture is copied. More costs more time.' },
    rate: { type: 'number', default: 15, min: 0, max: 60, step: 1, label: 'Changes per second', advanced: true, hint: 'How often the damage changes. 0 = it stands still. It repeats with the loop.' },
    seed: { type: 'number', default: 3, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true },
    liveDelay: liveDelayParam,
  },
  summary: (p) => `Damage ${Number(p.damage).toFixed(2)} · smear ${Number(p.smear).toFixed(0)}${p.rate > 0 ? '' : ' · still'}`,
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const trail = Math.max(0, Math.round(p.trail));
    let frames: ImageValue[] = [src];
    if (trail > 0 && ctx.inputVaries('image')) {
      const earlier: ImageValue[] = [];
      for (const back of [2 * trail, trail]) {
        const f = await pullFrames(ctx as never, 'image', -back, p.liveDelay);
        earlier.push(f && f.width === src.width && f.height === src.height ? f : src);
      }
      frames = [...earlier, src];
    }
    let tick = 0;
    if (p.rate > 0) {
      const t = ctx.time;
      if (t.loop) {
        const ticks = Math.max(1, Math.round(t.loopSeconds * p.rate));
        tick = Math.floor(t.phase * ticks + 1e-4) % ticks;
      } else tick = Math.floor(t.seconds * p.rate + 1e-4);
    }
    const image = carrierLoss(ctx.gpu, frames, {
      passes: p.passes, lines: p.lines, damage: p.damage, smear: p.smear, bleed: p.bleed, tears: p.tears, color: p.color,
      // both kept small: the shader's noise gets coarse with huge numbers
      shadow: p.shadow, light: p.light, seed: p.seed % 997, tick: tick % 997,
    });
    return { image };
  },
});
