import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

const ramp = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(8, 2, (x) => [x * 30, 100, 200, 255]);
const red = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, inputs: Record<string, unknown>) => {
  const out = await t.run('shift', params, inputs as never);
  return t.pixels(out.image as never);
};

describe('shift', () => {
  it('moves right and wraps by default', async () => {
    const t = await harness();
    const o = await red(t, { shiftX: 2 }, { image: ramp(t) });
    expect(o.at(2, 0)[0]).toBe(0);
    expect(o.at(0, 0)[0]).toBe(180); // came in from the other side
    expect(o.at(1, 1)[0]).toBe(210);
  });
  it('moves down and left with negative numbers', async () => {
    const t = await harness();
    const src = t.fromFn(4, 4, (x, y) => [x * 40, y * 40, 0, 255]);
    const o = await red(t, { shiftX: -1, shiftY: 1 }, { image: src });
    expect(o.at(0, 1)[0]).toBe(40);
    expect(o.at(0, 1)[1]).toBe(0);
  });
  it('stretches the edge or leaves it empty', async () => {
    const t = await harness();
    const s = await red(t, { shiftX: 3, edge: 'stretch' }, { image: ramp(t) });
    expect([s.at(0, 0)[0], s.at(2, 0)[0], s.at(3, 0)[0]]).toEqual([0, 0, 0]);
    expect(s.at(7, 0)[0]).toBe(120);
    const e = await red(t, { shiftX: 3, edge: 'empty' }, { image: ramp(t) });
    expect(e.at(1, 0)[3]).toBe(0);
    expect(e.at(3, 0)[3]).toBe(255);
  });
  it('is a no-op at zero', async () => {
    const t = await harness();
    const src = ramp(t);
    expect((await t.run('shift', { shiftX: 0, shiftY: 0 }, { image: src })).image).toBe(src);
  });
  it('a map moves each row by its own amount (mid gray stays)', async () => {
    const t = await harness();
    const src = t.fromFn(8, 3, (x) => [x * 30, 0, 0, 255]);
    const map = t.fromFn(8, 3, (_x, y) => (y === 0 ? [255, 255, 255, 255] : y === 1 ? [128, 128, 128, 255] : [0, 0, 0, 255]));
    const o = await red(t, { shiftX: 2 }, { image: src, map });
    expect(o.at(2, 0)[0]).toBe(0); // white row: +2
    expect(o.at(3, 1)[0]).toBe(90); // gray row: about nothing (128 is half a step off)
    expect(o.at(0, 2)[0]).toBe(60); // black row: -2
  });
  it('Only affect limits the move to one color (color split)', async () => {
    const t = await harness();
    const src = t.fromFn(8, 1, (x) => [x * 30, x * 30, x * 30, 255]);
    const o = await red(t, { shiftX: 2, onlyG: false, onlyB: false }, { image: src });
    expect(o.at(4, 0)[0]).toBe(60);
    expect(o.at(4, 0)[1]).toBe(120);
    expect(o.at(4, 0)[2]).toBe(120);
  });
});
