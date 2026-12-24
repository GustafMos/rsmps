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
    const out = await t.run('page-input', {});
    expect([out.section, out.progress, out.position, out.speed, out.pointerX, out.pointerY, out.press]).toEqual([5, 0.25, 5.25, -0.5, 0.3, -0.2, 1]);
  });
});
