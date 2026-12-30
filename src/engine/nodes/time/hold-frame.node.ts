import { defineNode } from '../../define';
import { MAX_PULLS, pastFrame } from '../../lib/util-history';

export default defineNode({
  id: 'hold-frame',
  holdsLiveMoments: true,
  title: 'Hold Frame',
  category: 'time',
  description:
    'A stutter: while the Hold number is above 0.5, the picture stops on the frame it had at the moment the number went above 0.5. When the number drops, the picture plays on. Wire Random Bursts into Hold for a glitchy freeze, or tick Hold to freeze it yourself.',
  guide: {
    does: 'Freezes the picture for as long as the Hold number is above 0.5, like a video that stutters.',
    steps: [
      'Wire a picture into Image.',
      'Wire a number into Hold, for example a Random Bursts: the picture freezes every time the number goes up.',
      'Or, with nothing wired into Hold, tick Hold and it stays on one moment (pick it with Hold the frame at).',
      'Longest hold is how long a freeze can last before the picture moves on.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['random-bursts', 'freeze', 'time-offset', 'glitch'],
  },
  keywords: ['stutter', 'freeze', 'hold', 'stop', 'glitch', 'skip', 'stick', 'pause', 'frame', 'Frame Hold'],
  limitable: false, // it picks other frames: no Only affect (see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts)
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    hold: { type: 'number', label: 'Hold', hint: 'Above 0.5 = frozen on the frame from when it went above 0.5.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    holdOn: { type: 'bool', default: false, label: 'Hold', hint: 'Used when nothing is wired into Hold: freeze on the moment below.' },
    at: { type: 'number', moment: true, default: 0, min: 0, max: 36000, step: 0.05, unit: 's', label: 'Hold the frame at', hint: 'Time in seconds of the frame to hold when Hold is ticked.', visibleIf: (p) => p.holdOn === true },
    window: { type: 'number', default: 1, min: 0.1, max: 30, softMax: 5, step: 0.1, unit: 's', label: 'Longest hold', hint: 'A freeze longer than this carries on playing from there.' },
  },
  summary: (p, wired) => (wired?.has('hold') ? 'holds while Hold is above 0.5' : p.holdOn ? `held on ${p.at}s` : 'wire Hold, or tick Hold'),
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const fps = ctx.time.fps;
    const clock = { frame: ctx.time.frame, fps, duration: ctx.time.loopSeconds, loop: ctx.time.loop };
    const cur = ctx.in.hold;
    if (cur === null || cur === undefined) {
      if (!p.holdOn) return { image: src };
      return { image: await ctx.pull('image', { seconds: p.at }) };
    }
    if (!(cur > 0.5)) return { image: src };
    // Walk back to the frame where Hold last went above 0.5 (the same walk as Sample & Hold's trigger), in chunks of pulls.
    const maxBack = Math.min(MAX_PULLS * 4, Math.max(1, Math.ceil(p.window * fps)));
    const wraps = clock.loop;
    const known: number[] = [cur]; // known[k] = Hold k frames ago
    const chunk = 16;
    let found = -1;
    for (let start = 0; start <= maxBack && found < 0; start += chunk) {
      const ks: number[] = [];
      for (let k = known.length; k <= Math.min(maxBack + 1, start + chunk); k++) ks.push(k);
      const vals = await Promise.all(ks.map(async (k) => (await ctx.pull('hold', { seconds: pastFrame(clock, k, true) / fps })) ?? 0));
      known.push(...vals);
      for (let k = start; k <= Math.min(maxBack, start + chunk - 1); k++) {
        const startOfTime = !wraps && clock.frame - k <= 0;
        if (known[k] > 0.5 && (known[k + 1] <= 0.5 || startOfTime)) {
          found = k;
          break;
        }
      }
    }
    const back = found >= 0 ? found : maxBack;
    if (back === 0) return { image: src };
    return { image: await ctx.pull('image', { seconds: pastFrame(clock, back, true) / fps }) };
  },
});
