import { describe, expect, it } from 'vitest';
import { harness as createTestHarness } from '../../testing';
import type { TextSpec } from '../../types';

/** Every word is a solid block as wide as its letters: enough to see which word stands where. */
const block = (spec: TextSpec) => {
  const lines = spec.text.split('\n');
  const width = Math.round(Math.max(...lines.map((l) => l.length)) * spec.sizePx * 0.5) + 2 * (Math.ceil(spec.sizePx * 0.15) + 2);
  const height = Math.round(lines.length * spec.sizePx) + 2 * (Math.ceil(spec.sizePx * 0.15) + 2);
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
};

const project = { width: 200, height: 100, lengthMode: 'absolute' as const };
const host = { assetInfo: () => null, assetFrame: async () => null, rasterizeText: block } as never;

/** The first and last lit column of a picture. */
const span = (px: { data: Uint8Array | Uint8ClampedArray }) => {
  let lo = 200;
  let hi = -1;
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 200; x++) {
      if (px.data[(y * 200 + x) * 4 + 3] < 128) continue;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  }
  return hi - lo;
};

describe('Text: one word per line, fitted', () => {
  it('shows the line its number says, and shrinks a long one to the width', async () => {
    const t = await createTestHarness([], host);
    const width = async (params: Record<string, unknown>) => {
      const out = await t.run('text', { text: 'AA\nAAAAAA', perLine: true, fontSize: 20, ...params }, {}, { project });
      return span(await t.pixels(out.image as never));
    };
    const first = await width({ index: 0 });
    const second = await width({ index: 1 });
    expect(second).toBeGreaterThan(first * 2);
    // half a turn is never both at once, and the lines go round
    expect(await width({ index: 2 })).toBe(first);
    expect(await width({ index: 1, fitWidth: 0.2 })).toBeLessThanOrEqual(46);
  });
});
