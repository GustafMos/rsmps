import { defineNode } from '../../define';
import { crossfadePass } from '../../lib/loop-blend';
import { mod } from '../../lib/util-time';

export type LoopSyncFit = 'stretch' | 'fade' | 'bounce';

/** Fraction 0..1 of the way through the current round (the loop cut into `times` equal rounds). A hair of slack so exact boundaries land on 0. */
export function roundPosition(seconds: number, loopSeconds: number, times: number): number {
  const x = (mod(seconds, loopSeconds) / loopSeconds) * times;
  const r = x - Math.floor(x + 1e-9);
  return r < 0 ? 0 : r;
}

/** The fade length that really fits: the footage after the end of a round has to exist (clip longer than a round + the fade). */
export function fadeLength(blend: number, clip: number, round: number): number {
  return Math.max(0, Math.min(blend, round, clip - round));
}

/**
 * The moment (seconds) inside the wired clip for project time `seconds`. Pure: the node and its tests share it.
 *  - stretch: the whole clip once per round, sped up or slowed down to fit.
 *  - bounce: forward to the end and back to the start, once per round (never past the last frame, `frame` = one frame in seconds).
 *  - fade: normal speed, starts over every round (the cross-fade is done by the node, see `fadeLength`).
 */
export function loopSyncTime(seconds: number, p: { loopSeconds: number; clip: number; times: number; fit: LoopSyncFit; frame: number }): number {
  const L = Math.max(1e-6, p.loopSeconds);
  const n = Math.max(1, Math.round(p.times));
  const clip = Math.max(0.1, p.clip);
  const r = roundPosition(seconds, L, n);
  if (p.fit === 'bounce') {
    const top = Math.max(0, clip - Math.max(0, p.frame));
    return (1 - Math.abs(2 * r - 1)) * top;
  }
  if (p.fit === 'fade') return r * (L / n);
  return r * clip;
}

/** How fast the clip plays compared to normal (stretch: clip * times / loop; bounce is twice that). */
export function loopSyncSpeed(p: { loopSeconds: number; clip: number; times: number; fit: LoopSyncFit }): number {
  const base = (Math.max(0.1, p.clip) * Math.max(1, Math.round(p.times))) / Math.max(1e-6, p.loopSeconds);
  if (p.fit === 'fade') return 1;
  return p.fit === 'bounce' ? base * 2 : base;
}

const num = (v: number): string => String(Math.round(v * 100) / 100);

export default defineNode({
  id: 'loop-sync',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Loop Sync',
  category: 'time',
  description: 'Makes a clip or animation fit the project loop: it plays a whole number of times per loop and is back at its first frame exactly when the loop starts over. Repeat gives something its own loop; Loop Sync makes it follow the project loop.',
  keywords: ['loop', 'sync', 'fit', 'footage', 'video', 'clip', 'length', 'seamless', 'plays per loop', 'change its speed', 'fade the ends', 'there and back', 'ping pong', 'fit to the loop', 'match the loop length'],
  inputs: { image: { type: 'image', required: true, lazy: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    clip: {
      type: 'number',
      default: 4,
      min: 0.1,
      max: 3600,
      step: 0.1,
      unit: 's',
      label: 'Clip length',
      hint: 'How long the clip or animation lasts on its own. A node only knows what is wired to it, so type it here, or use "Fit to the loop" on the video, which fills it in.',
    },
    times: { type: 'number', default: 1, min: 1, max: 64, step: 1, unit: 'cycles', rate: false, label: 'Cycles', aka: ['Plays per loop'], hint: 'How many times it plays in each project loop. Whole numbers only.' },
    fit: {
      type: 'enum',
      default: 'stretch',
      options: [
        { value: 'stretch', label: 'Stretch' },
        { value: 'fade', label: 'Crossfade' },
        { value: 'bounce', label: 'Ping-pong' },
      ],
      label: 'Fit', aka: ['How to fit'],
      hint: 'Stretch: changes its speed so the whole clip always fits the loop. Crossfade: it keeps its speed, and the start of each round fades in from the footage after the end. Ping-pong: it plays forward, then backwards.',
    },
    blend: {
      type: 'number',
      default: 0.5,
      min: 0,
      max: 30,
      step: 0.05,
      unit: 's',
      label: 'Crossfade', aka: ['Fade length'],
      hint: 'Seconds at the start of each round that fade in from the footage after its end. Shortened when the clip is not long enough.',
      visibleIf: (p) => p.fit === 'fade',
    },
  },
  summary: (p, wired, clock) => {
    if (wired && !wired.has('image')) return 'Wire a clip or animation into Image';
    const times = Math.max(1, Math.round(p.times));
    const count = times === 1 ? 'once' : `${times}×`;
    if (p.fit === 'bounce') return `Ping-pong, ${times}× per loop`;
    if (p.fit === 'fade') {
      const loopS = clock && clock.fps > 0 ? clock.frames / clock.fps : 0;
      if (loopS > 0 && p.clip < loopS / times) return `Clip is shorter than a round (${num(loopS / times)} s): it repeats on its own`;
      if (loopS > 0 && fadeLength(p.blend, p.clip, loopS / times) < Math.min(p.blend, loopS / times) - 1e-9) {
        return `Plays ${count} per loop · normal speed · fade shortened to ${num(fadeLength(p.blend, p.clip, loopS / times))} s`;
      }
      return `Plays ${count} per loop · normal speed · ${num(p.blend)} s fade`;
    }
    const loopS = clock && clock.fps > 0 ? clock.frames / clock.fps : 0;
    if (!(loopS > 0)) return `Plays ${count} per loop`;
    const speed = loopSyncSpeed({ loopSeconds: loopS, clip: p.clip, times, fit: 'stretch' });
    const speedText = Math.abs(speed - 1) < 0.005 ? 'normal speed' : `${num(speed)}× ${speed > 1 ? 'faster' : 'slower'}`;
    return `Plays ${count} per loop · ${speedText}`;
  },
  guide: {
    does: 'Makes a clip or animation fit the project loop, so it plays a whole number of times per loop and comes back to its first frame exactly when the loop starts over.',
    steps: [
      'Easiest: select the video and press "Fit to the loop". It adds this node, wires it and fills in the clip length for you.',
      'By hand: wire the clip or animation into Image and type its length in Clip length.',
      'Choose Cycles, and Fit: Stretch (changes its speed), Crossfade (keeps its speed and fades the ends) or Ping-pong (forward, then back).',
      'Repeat gives something its own loop. Loop Sync makes it follow the project loop.',
    ],
    needs: [{ input: 'image', hint: 'The clip or animation to fit to the loop.' }],
    seeAlso: ['repeat', 'loop', 'retime'],
  },
  async render(ctx) {
    const p = ctx.params;
    const { loopSeconds, fps, seconds } = ctx.time;
    const times = Math.max(1, Math.round(p.times));
    const clip = Math.max(0.1, p.clip);
    const frame = 1 / Math.max(1, fps);
    // What is wired in sees a "project" as long as the clip, like behind a Repeat.
    const at = (s: number) => ctx.pull('image', { seconds: s, duration: clip, loop: true });
    const t = loopSyncTime(seconds, { loopSeconds, clip, times, fit: p.fit, frame });
    if (p.fit !== 'fade') return { image: await at(t) };
    const round = loopSeconds / times;
    const blend = fadeLength(p.blend, clip, round);
    const current = await at(t);
    if (!current || blend <= 0 || t >= blend) return { image: current };
    const head = await at(t + round);
    if (!head) return { image: current };
    const k = t / blend;
    return { image: crossfadePass(ctx.gpu, current, head, k * k * (3 - 2 * k)) };
  },
});
