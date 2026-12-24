import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { Host } from '../../types';
import { previewState } from './page-input.node';

const hostWith = (values: Record<string, number>): Host => ({ assetInfo: () => null, assetFrame: async () => null, signal: (id, name) => (id === 'page.input' ? (values[name] ?? 0) : 0) });

describe('Page Input', () => {
  it('plays a preview that runs through the sections and repeats with the loop', () => {
    const at = (phase: number) => previewState({ preview: 'time', position: 0, start: 0.1, sections: 3, phase, loopSeconds: 12 });
    expect(at(0).position).toBeCloseTo(0.1, 6);
    expect(at(0.5).position).toBeCloseTo(1.6, 6);
    expect(at(1).position).toBeCloseTo(at(0).position, 6);
    expect(at(0).speed).toBeCloseTo(0.25, 6);
  });

  it('holds the set Position by hand', async () => {
    const t = await harness();
    const out = await t.run('page-input', { preview: 'hand', position: 1.42 });
    expect(out.section).toBe(1);
    expect(out.progress as number).toBeCloseTo(0.42, 6);
    expect(out.speed).toBe(0);
  });

  it('gives what the live page says when present is 1', async () => {
    const t = await harness([], hostWith({ present: 1, position: 5.25, speed: -0.5, pointerX: 0.3, pointerY: -0.2, press: 1 }));
    const out = await t.run('page-input', { sections: 8 });
    expect([out.section, out.progress, out.position, out.speed, out.pointerX, out.pointerY, out.press]).toEqual([5, 0.25, 5.25, -0.5, 0.3, -0.2, 1]);
  });

  it('hangs at the rest point in the preview and still repeats with the loop', () => {
    const at = (phase: number) => previewState({ preview: 'time', position: 0, start: 0.1, sections: 3, phase, loopSeconds: 12, restAt: 0.5, rest: 0.75 });
    expect(at(0).position).toBeCloseTo(0.1, 2);
    expect(at(1).position).toBeCloseTo(at(0).position, 6);
    let resting = 0;
    let longest = 0;
    for (let i = 0; i < 300; i++) {
      const s = at(i / 300);
      const ph = s.position % 1;
      if (ph > 0.45 && ph < 0.66) resting++;
      longest = Math.max(longest, s.rest);
    }
    // about a fifth of a section, but well over a third of the time
    expect(resting / 300).toBeGreaterThan(0.36);
    expect(longest).toBeGreaterThan(1);
  });

  it('wraps a live page that has gone round, or holds it at the ends', async () => {
    const t = await harness([], hostWith({ present: 1, position: 3 * 1000 + 1.25, rest: 2 }));
    const round = await t.run('page-input', { sections: 3 });
    expect([round.section, round.progress, round.restTime]).toEqual([1, 0.25, 2]);
    const ends = await t.run('page-input', { sections: 3, loop: false });
    expect(ends.section).toBe(2);
  });

  it('hands on an open project, and plays it by hand in the editor', async () => {
    const live = await (await harness([], hostWith({ present: 1, position: 2.3, open: 0.8, openItem: 2, picture: 5 }))).run('page-input', { sections: 8 });
    expect([live.open, live.openItem, live.picture]).toEqual([0.8, 2, 5]);
    const t = await harness();
    const hand = await t.run('page-input', { preview: 'hand', position: 1.42, open: 0.5, picture: 3 });
    expect([hand.open, hand.openItem, hand.picture]).toEqual([0.5, 1, 3]);
    const auto = await t.run('page-input', { open: 0.5, picture: 3 });
    expect([auto.open, auto.picture]).toEqual([0, 0]);
  });
});
