import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';

it('alone: a transparent picture with a frame at the margin and nothing in the middle', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('screen-frame', { margin: 20, glow: 0, cross: 'none', labelTop: '', labelBottom: '', thickness: 2 }, {})).image as never);
  expect(px.width).toBeGreaterThan(100);
  const w = px.width;
  const h = px.height;
  expect(px.at(Math.round(w / 2), Math.round(h / 2))[3]).toBe(0);
  // corner bracket is solid where the margin lines cross
  expect(px.at(20, 20)[3]).toBeGreaterThan(200);
  expect(px.at(w - 21, h - 21)[3]).toBeGreaterThan(200);
  expect(px.at(2, 2)[3]).toBe(0);
});

it('over a picture: the picture stays, the frame color is on top', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('screen-frame', { margin: 10, glow: 0, color: [1, 0, 0, 1], cross: 'none', labelTop: '', labelBottom: '' }, { image: t.solid(200, 120, [0, 0, 255, 255]) })).image as never);
  expect(px.at(100, 60)).toEqual([0, 0, 255, 255]);
  expect(px.at(10, 10)[0]).toBeGreaterThan(200);
  expect(px.at(10, 10)[2]).toBeLessThan(60);
});

it('labels draw letters (more lit pixels with text than without) and glow spreads light', async () => {
  const t = await harness();
  const lit = async (o: Record<string, unknown>) => {
    const px = await t.pixels((await t.run('screen-frame', { margin: 10, cross: 'none', edge: 'none', ticks: false, cornerLength: 0, glow: 0, ...o }, { image: t.solid(240, 140, [0, 0, 0, 255]) })).image as never);
    let n = 0;
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i] > 100) n++;
    return n;
  };
  expect(await lit({ labelTop: '', labelBottom: '' })).toBe(0);
  expect(await lit({ labelTop: 'HELLO', labelBottom: 'WORLD' })).toBeGreaterThan(100);
  const withGlow = await t.pixels((await t.run('screen-frame', { margin: 10, glow: 2, cross: 'one', labelTop: '', labelBottom: '' }, { image: t.solid(240, 140, [0, 0, 0, 255]) })).image as never);
  const near = withGlow.at(120 + 8, 70 + 8);
  expect(near[0] + near[1] + near[2]).toBeGreaterThan(0);
});

it('frame size follows resolution', async () => {
  const t = await harness();
  expect(await resolutionDiff(t, 'screen-frame', { margin: 20, labelTop: 'AB', labelBottom: 'CD' }, () => () => [30, 30, 30, 255])).toBeLessThan(40);
});

it('a picture wired into Line color paints the lines pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('screen-frame', { labelTop: '', labelBottom: '', margin: 4, thickness: 3, edge: 'solid', glow: 0, cross: 'none', ticks: false, cornerLength: 0 }, { image: t.solid(64, 64, [0, 0, 0, 255]), color: pic });
  const px = await t.pixels(out.image as never);
  expect(px.at(10, 4)[0]).toBeGreaterThan(200);
  expect(px.at(10, 4)[2]).toBeLessThan(40);
  expect(px.at(54, 4)[2]).toBeGreaterThan(200);
  expect(px.at(54, 4)[0]).toBeLessThan(40);
});
