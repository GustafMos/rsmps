import { describe, expect, it } from 'vitest';
import { eventLength, glitchAt, type GlitchTimelineParams } from '../../lib/glitch-timeline';
import { harness } from '../../testing';
import { burstAt } from './random-bursts.node';

const tp = (over: Partial<GlitchTimelineParams> = {}): GlitchTimelineParams => ({ seed: 1, rate: 4, burst: 0.65, hold: 1, calm: 1, intensity: 1, kinds: [], fps: 30, ...over });

describe('random-bursts', () => {
  it('starts exactly where the glitch timeline starts events, and lasts the set length', () => {
    const total = 300;
    const p = tp();
    const starts = Array.from({ length: total }, (_, f) => f).filter((f) => eventLength(f, total, p) > 0);
    expect(starts.length).toBeGreaterThan(10);
    for (let f = 0; f < total; f++) {
      const expected = starts.some((s) => (((f - s) % total) + total) % total < 3);
      expect(burstAt(f, total, p, 3)).toBe(expected);
    }
  });
  it('agrees with glitchAt about where events begin', () => {
    const total = 300;
    const p = tp({ hold: 3, kinds: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
    for (let f = 0; f < total; f++) {
      if (eventLength(f, total, p) > 0) expect(glitchAt(f, total, p, { allowAlt: true })).not.toBeNull();
    }
  });
  it('wraps: a burst near the end carries on into the first frames', () => {
    const total = 60;
    const p = tp({ rate: 10 });
    const s = Array.from({ length: total }, (_, f) => f).filter((f) => eventLength(f, total, p) > 0 && f >= total - 2);
    for (const f of s) expect(burstAt(0, total, p, 4)).toBe(true);
  });
  it('outputs only 0 or 1, is repeatable, and 0 per second is always 0', async () => {
    const t = await harness();
    const project = { fps: 30, duration: 4, loop: true, width: 4, height: 4 };
    const seen = new Set<number>();
    for (let f = 0; f < 120; f++) {
      const a = (await t.run('random-bursts', {}, {}, { seconds: f / 30, project })).value as number;
      const b = (await t.run('random-bursts', {}, {}, { seconds: f / 30, project })).value as number;
      expect(a).toBe(b);
      seen.add(a);
    }
    expect([...seen].sort()).toEqual([0, 1]);
    expect(((await t.run('random-bursts', { rate: 0 }, {}, { seconds: 0.5, project })).value as number)).toBe(0);
  });
});
