import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

const project = { fps: 10, duration: 2, loop: true, width: 64, height: 64 };
const grab = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, frame = 0, port: 'image' | 'mask' = 'image') => {
  const out = await t.run('cells', params, {}, { seconds: frame / 10, project });
  const px = await t.pixels(out[port] as never);
  const cells: number[] = [];
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) cells.push(px.at(cx * 16 + 5, cy * 16 + 5)[0]);
  return { cells, px };
};

describe('cells', () => {
  it('lights about the share asked for, black elsewhere, whole blocks', async () => {
    const t = await harness();
    const { cells, px } = await grab(t, { block: 16, lit: 0.5 });
    expect(cells.every((v) => v === 0 || v === 255)).toBe(true);
    expect(cells.some((v) => v === 255)).toBe(true);
    expect(cells.some((v) => v === 0)).toBe(true);
    expect(px.at(0, 0)[0]).toBe(px.at(15, 15)[0]); // one block is one value
  });
  it('lit 0 is black and lit 1 is white', async () => {
    const t = await harness();
    expect((await grab(t, { lit: 0 })).cells.every((v) => v === 0)).toBe(true);
    expect((await grab(t, { lit: 1 })).cells.every((v) => v === 255)).toBe(true);
  });
  it('random gray gives different strengths', async () => {
    const t = await harness();
    const { cells } = await grab(t, { lit: 1, gray: true });
    expect(new Set(cells).size).toBeGreaterThan(3);
  });
  it('re-rolls only every N frames, is repeatable, and the mask output matches', async () => {
    const t = await harness();
    const a = (await grab(t, { lit: 0.5, reroll: 3 }, 0)).cells;
    expect((await grab(t, { lit: 0.5, reroll: 3 }, 2)).cells).toEqual(a);
    expect((await grab(t, { lit: 0.5, reroll: 3 }, 3)).cells).not.toEqual(a);
    expect((await grab(t, { lit: 0.5, reroll: 3 }, 0)).cells).toEqual(a);
    expect((await grab(t, { lit: 0.5, reroll: 0 }, 9)).cells).toEqual((await grab(t, { lit: 0.5, reroll: 0 }, 0)).cells);
    expect((await grab(t, { lit: 0.5, reroll: 3 }, 0, 'mask')).cells).toEqual(a);
  });
});
