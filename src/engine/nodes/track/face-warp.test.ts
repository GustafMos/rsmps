import { describe, expect, it } from 'vitest';
import { regionsSource } from '../../lib/track-testutil';
import { harness } from '../../testing';
import { faceWarpSummary, facePoints } from './face-warp.node';
import type { ImageValue, Region } from '../../types';

let list: Region[] = [];
const S = 128;
const face = (id: number, box: [number, number, number, number], points?: [number, number][]): Region => ({ id, label: 'face', score: 1, box, points });
// Two dark dots on grey: each 3 px radius at (50,50) and (78,50).
const dots = (x: number, y: number) => ((x - 50) ** 2 + (y - 50) ** 2 < 9 || (x - 78) ** 2 + (y - 50) ** 2 < 9 || (y > 70 && y < 90 && x % 8 < 4) ? 0 : 128);

async function run(params: Record<string, unknown>) {
  const t = await harness([regionsSource('fw-regions', () => list)]);
  const img = t.fromFn(S, S, (x, y) => [dots(x, y), dots(x, y), dots(x, y), 255]);
  const out = await t.run('face-warp', params, { image: img, regions: { node: 'fw-regions' } } as never);
  return { t, px: await t.pixels(out.image as ImageValue), src: await t.pixels(img) };
}
const dark = (px: { at(x: number, y: number): number[] }, cx: number, cy: number, r: number) => {
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (px.at(x, y)[0] < 64) n++;
  return n;
};

describe('face-warp', () => {
  it('guesses landmarks from the box when there are none', () => {
    const p = facePoints(face(1, [0, 0, 1, 1]));
    expect(p[0]).toEqual([0.3, 0.38]);
    expect(p[2]).toEqual([0.5, 0.55]);
    expect(facePoints(face(1, [0, 0, 1, 1], [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]))[4]).toEqual([5, 5]);
  });

  it('says what it does and what is missing', () => {
    expect(faceWarpSummary({ effect: 'swirl' }, new Set(['image', 'regions']))).toBe('Swirl on every face found');
    expect(faceWarpSummary({ effect: 'eyes' }, new Set(['image']))).toBe('Wire faces from Detect Faces');
  });

  it('zero faces = the picture unchanged', async () => {
    list = [];
    const { px, src } = await run({ effect: 'eyes', strength: 1 });
    expect(Array.from(px.data)).toEqual(Array.from(src.data));
  });

  it('big eyes enlarges what is at the eyes; far pixels stay', async () => {
    list = [face(1, [0.3, 0.25, 0.7, 0.75], [[50 / S, 50 / S], [78 / S, 50 / S], [0.5, 0.6], [0.4, 0.68], [0.6, 0.68]])];
    const { px, src } = await run({ effect: 'eyes', strength: 0.8 });
    expect(dark(px, 50, 50, 12)).toBeGreaterThan(dark(src, 50, 50, 12) * 2);
    expect(dark(px, 78, 50, 12)).toBeGreaterThan(dark(src, 78, 50, 12) * 2);
    for (const [x, y] of [[5, 5], [120, 120], [10, 100], [120, 10]]) expect(Array.from(px.at(x, y))).toEqual(Array.from(src.at(x, y)));
  });

  it('works without landmarks (estimated from the box), and with every effect', async () => {
    // Box chosen so the estimated eyes (30% / 70% across, 38% down) land on the dots.
    const x0 = 50 - 0.3 * ((78 - 50) / 0.4); // width = 28/0.4 = 70
    list = [face(1, [x0 / S, (50 - 0.38 * 70) / S, (x0 + 70) / S, (50 - 0.38 * 70 + 70) / S])];
    const eyes = await run({ effect: 'eyes', strength: 0.8 });
    expect(dark(eyes.px, 50, 50, 12)).toBeGreaterThan(dark(eyes.src, 50, 50, 12) * 2);
    for (const effect of ['mouth', 'tiny', 'head', 'stretch', 'squish', 'swirl']) {
      const r = await run({ effect, strength: 0.7 });
      let diff = 0;
      for (let i = 0; i < r.px.data.length; i++) diff += Math.abs(r.px.data[i] - r.src.data[i]);
      expect(diff, effect).toBeGreaterThan(0);
    }
  });

  it('strength 0 changes nothing, many faces are fine', async () => {
    list = Array.from({ length: 70 }, (_, i) => face(i, [0.1, 0.1, 0.5, 0.5]));
    const a = await run({ effect: 'head', strength: 0 });
    expect(Array.from(a.px.data)).toEqual(Array.from(a.src.data));
    const b = await run({ effect: 'head', strength: 1 });
    expect(b.px.data.length).toBe(S * S * 4);
  });
});
