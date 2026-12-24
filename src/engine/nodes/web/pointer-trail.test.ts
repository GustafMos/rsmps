import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { madeUpTrail, trailBytes } from '../../lib/fall/trail';

const o = { radius: 0.11, strength: 1, speed: 0.3, aspect: 1.6 };

describe('Pointer Trail', () => {
  it('the made-up stroke is the same every time and repeats with the loop', () => {
    const a = trailBytes(madeUpTrail(0.3, 4, o));
    expect(trailBytes(madeUpTrail(0.3, 4, o))).toEqual(a);
    expect(trailBytes(madeUpTrail(1.3, 4, o))).toEqual(a);
    expect(a.some((v, i) => i % 4 === 0 && v > 40)).toBe(true);
    expect(trailBytes(madeUpTrail(0.6, 4, o))).not.toEqual(a);
  });

  it('gives a 72 by 72 map with rest velocity away from the stroke', async () => {
    const t = await harness();
    const out = await t.run('pointer-trail');
    const px = await t.pixels(out.map as never);
    expect([px.width, px.height]).toEqual([72, 72]);
    expect(px.at(0, 0)).toEqual([0, 128, 128, 255]);
  });
});
