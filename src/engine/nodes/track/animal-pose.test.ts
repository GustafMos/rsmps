import { afterEach, describe, expect, it } from 'vitest';
import { setAnimalPoseService, type AnimalFound, type AnimalPoseOptions } from '../../lib/animal-pose-bridge';
import { harness } from '../../testing';
import type { RegionsValue } from '../../types';
import node from './animal-pose.node';

/** A cat seen from the side, filling the middle of the picture. */
function cat(): AnimalFound {
  const P: [number, number][] = [
    [0.8, 0.3], [0.82, 0.3], [0.85, 0.36], [0.72, 0.4], [0.2, 0.4],
    [0.68, 0.5], [0.68, 0.65], [0.68, 0.8],
    [0.72, 0.5], [0.72, 0.65], [0.72, 0.8],
    [0.25, 0.5], [0.25, 0.65], [0.25, 0.8],
    [0.29, 0.5], [0.29, 0.65], [0.29, 0.8],
  ];
  return { label: 'cat', score: 0.9, box: [0.15, 0.25, 0.9, 0.85], points: P, pointScores: Array(17).fill(0.9) };
}

afterEach(() => setAnimalPoseService(null));

describe('animal-pose', () => {
  it('outputs the animals as regions with 17 points and draws the skeleton', async () => {
    const calls: AnimalPoseOptions[] = [];
    setAnimalPoseService({ open: async () => ({ provider: 'fake', detect: async (_r, _w, _h, _t, _k, o) => (calls.push(o), [cat()]) }) });
    const t = await harness();
    const out = await t.run('animal-pose', { animal: 'cat', count: 1, smoothing: 0, draw: true, minConfidence: 0.4 }, { image: t.solid(200, 100, [10, 10, 10, 255]) });
    const r = out.regions as RegionsValue;
    expect(r.kind).toBe('regions');
    expect(r.items).toHaveLength(1);
    expect(r.items[0].label).toBe('cat');
    expect(r.items[0].points).toHaveLength(17);
    expect(r.items[0].pointScores).toHaveLength(17);
    expect(calls[0]).toMatchObject({ kind: 'cat', max: 1, minConfidence: 0.4 });
    const { data: img, width: W, height: H } = await t.pixels(out.image as never);
    const at = (x: number, y: number) => {
      const i = (Math.round(y * (H - 1)) * W + Math.round(x * (W - 1))) * 4;
      return [img[i], img[i + 1], img[i + 2]];
    };
    expect(Math.max(...at(0.5, 0.4))).toBeGreaterThan(100); // on the spine, neck to tail
    expect(Math.max(...at(0.05, 0.9))).toBeLessThan(30); // far from the cat
  });

  it('gives lines only on transparent in the drawing output', async () => {
    setAnimalPoseService({ open: async () => ({ provider: 'fake', detect: async () => [cat()] }) });
    const t = await harness();
    const out = await t.run('animal-pose', { animal: 'all', count: 1, smoothing: 0, draw: true, minConfidence: 0.4, lineColor: [1, 1, 1, 1] }, { image: t.solid(200, 100, [200, 10, 10, 255]) });
    const d = await t.pixels(out.drawing as never);
    expect(d.at(2, 95)[3]).toBe(0); // away from the cat: nothing, not the red picture
    let lines = 0;
    for (let i = 3; i < d.data.length; i += 4) if (d.data[i] > 200) lines++;
    expect(lines).toBeGreaterThan(50);
    const pic = await t.pixels(out.image as never);
    expect(pic.at(2, 95)[3]).toBe(255);
  });

  it('with Draw skeleton off the picture is left alone', async () => {
    setAnimalPoseService({ open: async () => ({ provider: 'fake', detect: async () => [cat()] }) });
    const t = await harness();
    const out = await t.run('animal-pose', { animal: 'all', count: 1, smoothing: 0, draw: false, minConfidence: 0.4 }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((out.regions as RegionsValue).items).toHaveLength(1);
    const { data } = await t.pixels(out.image as never);
    expect(Math.max(data[0], data[1], data[2])).toBeLessThan(30);
  });

  it('outputs no animals when none is found, and says when there is no finder', async () => {
    setAnimalPoseService(null);
    expect(node.summary!({ animal: 'all', count: 1 } as never, new Set(['image']))).toMatch(/only runs in the app/);
    setAnimalPoseService({ open: async () => ({ provider: 'fake', detect: async () => [] }) });
    const t = await harness();
    const out = await t.run('animal-pose', { animal: 'all', count: 1, smoothing: 0, draw: true, minConfidence: 0.4 }, { image: t.solid(32, 32, [10, 10, 10, 255]) });
    expect((out.regions as RegionsValue).items).toHaveLength(0);
    expect(node.summary!({ animal: 'all', count: 1 } as never, new Set(['image']))).toBe('Looks for one animal');
  });

  it('with no service outputs no animals', async () => {
    const t = await harness();
    const out = await t.run('animal-pose', { animal: 'all', count: 1, smoothing: 0, draw: true, minConfidence: 0.4 }, { image: t.solid(32, 32, [10, 10, 10, 255]) });
    expect((out.regions as RegionsValue).items).toHaveLength(0);
  });
});
