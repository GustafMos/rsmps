import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { cameraLens, lensFillScale, lensK, lensSource } from './lens-distortion.node';

it('the lens model inverts exactly, and Fill the frame leaves no empty edge', () => {
  for (const amount of [-0.8, -0.3, 0.3, 1]) {
    const k = lensK(amount);
    const d = lensSource(0.4, -0.3, k, false)!;
    const back = lensSource(d[0], d[1], k, true)!;
    expect(back[0]).toBeCloseTo(0.4, 6);
    expect(back[1]).toBeCloseTo(-0.3, 6);
  }
  // barrel reads beyond the frame at the corners, so it has to zoom in; pincushion reads inside
  expect(lensFillScale(lensK(0.5), false, 160, 90)).toBeLessThan(0.95);
  expect(lensFillScale(lensK(-0.5), false, 160, 90)).toBe(1);
  expect(lensFillScale(lensK(0), false, 160, 90)).toBe(1);
});

const checker = (x: number, y: number): [number, number, number, number] => {
  const g = 40 + Math.round((x / 64) * 120) + ((x >> 3) + (y >> 3)) % 2 * 60;
  return [g, Math.round((y / 64) * 200), 90, 255];
};

it('lens distortion bends the picture, and undistort with the same amount gives it back', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, checker);
  expect((await t.run('lens-distortion', { preset: 'custom', amount: 0 }, { image: src })).image).toBe(src);
  const bent = (await t.run('lens-distortion', { preset: 'custom', amount: 0.5, fill: false }, { image: src })).image;
  const bp = await t.pixels(bent as never);
  expect(bp.at(32, 32)[1]).toBeGreaterThan(90); // the centre stays
  expect(bp.at(0, 0)[3]).toBe(0); // barrel: the corners are empty
  const back = await t.pixels((await t.run('lens-distortion', { preset: 'custom', mode: 'undistort', amount: 0.5, fill: false }, { image: bent as never })).image as never);
  const sp = await t.pixels(src as never);
  let diff = 0;
  let n = 0;
  for (let y = 16; y < 48; y += 2)
    for (let x = 16; x < 48; x += 2) {
      diff += Math.abs(back.at(x, y)[1] - sp.at(x, y)[1]);
      n++;
    }
  expect(diff / n).toBeLessThan(6);
});

it('presets set the look: Fisheye bulges the centre and fills the frame', async () => {
  const t = await harness();
  const plain = t.fromFn(64, 64, (x) => [Math.round((x / 63) * 255), 0, 0, 255]);
  const px = await t.pixels((await t.run('lens-distortion', { preset: 'fisheye' }, { image: plain })).image as never);
  // the centre is magnified: a point a little right of the middle shows what was nearer the middle
  expect(px.at(44, 32)[0]).toBeLessThan(170); // was 178
  expect(px.at(0, 0)[3]).toBeGreaterThan(250);
});

it('Fill the frame leaves no transparent pixel', async () => {
  const t = await harness();
  const src = t.solid(48, 32, [200, 100, 50, 255]);
  const px = await t.pixels((await t.run('lens-distortion', { preset: 'custom', amount: 0.7, fill: true }, { image: src })).image as never);
  for (const [x, y] of [[0, 0], [47, 0], [0, 31], [47, 31], [24, 0], [0, 16]]) expect(px.at(x, y)[3]).toBeGreaterThan(250);
});

const cam = (lensK?: number) => ({ kind: 'camera' as const, projection: 'perspective' as const, fov: 60, orthoSize: 2, position: [0, 1, 5] as [number, number, number], target: [0, 1, 0] as [number, number, number], roll: 0, shift: [0, 0] as [number, number], ...(lensK === undefined ? {} : { lensK }) });

it('a Camera wired in gives its lens bend; undo straightens it again; no bend = unchanged', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, checker);
  expect((await t.run('lens-distortion', {}, { image: src, camera: cam() as never })).image).toBe(src);
  const bent = (await t.run('lens-distortion', {}, { image: src, camera: cam(-0.15) as never })).image;
  expect(bent).not.toBe(src);
  expect(await t.diff(bent as never, src)).toBeGreaterThan(1);
  const back = await t.pixels((await t.run('lens-distortion', { cameraBend: 'undo' }, { image: bent as never, camera: cam(-0.15) as never })).image as never);
  const sp = await t.pixels(src as never);
  let diff = 0;
  let n = 0;
  for (let y = 16; y < 48; y += 2)
    for (let x = 16; x < 48; x += 2) {
      diff += Math.abs(back.at(x, y)[1] - sp.at(x, y)[1]);
      n++;
    }
  expect(diff / n).toBeLessThan(8);
});

it('cameraLens converts the focal-length bend to the node units and follows the lens shift', () => {
  const l = cameraLens(cam(-0.1), 100, 100)!;
  const f = 50 / Math.tan((60 * Math.PI) / 360);
  expect(l.k).toBeCloseTo(-0.1 * (70.7107 / f) ** 2, 3);
  expect(l.center).toEqual([0.5, 0.5]);
  expect(cameraLens({ ...cam(-0.1), shift: [0.1, 0.1] }, 100, 100)!.center).toEqual([0.6, 0.4]);
});
