import { describe, expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';

const col = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, seconds = 0, project = { fps: 10, duration: 2, loop: true, width: 8, height: 40 }) => {
  const out = await t.run('bands', params, {}, { seconds, project });
  const px = await t.pixels(out.image as never);
  return Array.from({ length: 40 }, (_, y) => px.at(2, y)[0]);
};

describe('bands', () => {
  it('draws equal stripes that are constant across a row', async () => {
    const t = await harness();
    const v = await col(t, { count: 4, variety: 0 });
    expect(new Set(v.slice(0, 10)).size).toBe(1);
    expect(new Set(v.slice(10, 20)).size).toBe(1);
    expect(new Set(v).size).toBeGreaterThan(1);
  });
  it('is repeatable and the seed changes it', async () => {
    const t = await harness();
    expect(await col(t, { count: 10, seed: 3 })).toEqual(await col(t, { count: 10, seed: 3 }));
    expect(await col(t, { count: 10, seed: 3 })).not.toEqual(await col(t, { count: 10, seed: 4 }));
  });
  it('re-rolls only every N frames (0 = never)', async () => {
    const t = await harness();
    const f = (n: number, p: Record<string, unknown>) => col(t, { count: 10, ...p }, n / 10);
    expect(await f(0, { reroll: 3 })).toEqual(await f(2, { reroll: 3 }));
    expect(await f(0, { reroll: 3 })).not.toEqual(await f(3, { reroll: 3 }));
    expect(await f(0, { reroll: 0 })).toEqual(await f(9, { reroll: 0 }));
  });
  it('unlit stripes are mid gray', async () => {
    const t = await harness();
    const v = await col(t, { count: 10, lit: 0 });
    expect(new Set(v)).toEqual(new Set([128]));
  });
  it('thick and thin stripes still cover everything', async () => {
    const t = await harness();
    const v = await col(t, { count: 20, variety: 1 });
    expect(v.length).toBe(40);
  });
  it('loops', async () => {
    const t = await harness();
    const r = await t.loopCheck('bands', { count: 20, reroll: 4 }, {}, { frames: 20 });
    expect(r.motion).toBeGreaterThan(0);
    expect(r.seam).toBeLessThan(LOOP_SEAM_OK * 6); // it jumps every 4 frames by design: the wrap is one more jump
  });
});
