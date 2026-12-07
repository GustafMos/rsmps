import { expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';

// one harness per file: creating many exhausts the headless GPU
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

const proj = { width: 64, height: 64 };

it('linear gradient runs through its stops left to right', async () => {
  const t = await H();
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors: [[0, 0, 0], [1, 1, 1]] }, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  expect(px.at(1, 32)[0]).toBeLessThan(10);
  expect(px.at(62, 32)[0]).toBeGreaterThan(245);
  expect(Math.abs(px.at(32, 10)[0] - 128)).toBeLessThan(10);
  expect(px.at(32, 10)[3]).toBe(255);
});

it('three stops: the middle pixel has the middle colour', async () => {
  const t = await H();
  const out = await t.run('gradient', { angle: 0, colors: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  const [r, g, b] = px.at(32, 32);
  expect(g).toBeGreaterThan(220);
  expect(r + b).toBeLessThan(60);
});

it('radial is symmetric around the centre; angular and diamond work', async () => {
  const t = await H();
  const radial = await t.pixels((await t.run('gradient', { kind: 'radial', colors: [[1, 1, 1], [0, 0, 0]] }, {}, { project: proj })).image as never);
  expect(radial.at(32, 32)[0]).toBeGreaterThan(240);
  expect(Math.abs(radial.at(10, 32)[0] - radial.at(53, 32)[0])).toBeLessThan(6);
  const ang = await t.pixels((await t.run('gradient', { kind: 'angular', angle: 0, colors: [[0, 0, 0], [1, 1, 1]] }, {}, { project: proj })).image as never);
  expect(ang.at(60, 33)[0]).toBeLessThan(40);
  expect(ang.at(60, 30)[0]).toBeGreaterThan(215);
  const dia = await t.pixels((await t.run('gradient', { kind: 'diamond', colors: [[1, 1, 1], [0, 0, 0]] }, {}, { project: proj })).image as never);
  expect(dia.at(32, 32)[0]).toBeGreaterThan(240);
});

it('scroll and rotate loop exactly and move', async () => {
  const t = await H();
  for (const animate of ['scroll', 'rotate']) {
    for (const kind of ['linear', 'angular', 'radial']) {
      const r = await t.loopCheck('gradient', { animate, kind, cycles: 2, repeat: 'repeat' });
      expect(r.seam, `${animate}/${kind}`).toBeLessThan(LOOP_SEAM_OK);
    }
  }
  const m = await t.loopCheck('gradient', { animate: 'scroll', cycles: 1, repeat: 'mirror' });
  expect(m.seam).toBeLessThan(LOOP_SEAM_OK);
  const s = await t.loopCheck('gradient', { animate: 'scroll', cycles: 1, repeat: 'repeat' });
  expect(s.motion).toBeGreaterThan(0.5);
  const r = await t.loopCheck('gradient', { animate: 'rotate', cycles: 1 });
  expect(r.motion).toBeGreaterThan(0.5);
});

it('a stop can have opacity: red to fully clear ramps alpha 1 -> 0 and keeps red', async () => {
  const t = await H();
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors: [[1, 0, 0, 1], [1, 0, 0, 0]] }, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  expect(px.at(1, 32)[3]).toBeGreaterThan(245);
  expect(px.at(62, 32)[3]).toBeLessThan(10);
  expect(Math.abs(px.at(32, 32)[3] - 128)).toBeLessThan(12);
  expect(px.at(10, 32)[0]).toBeGreaterThan(245); // still red where it is visible
  expect(px.at(10, 32)[1]).toBeLessThan(10);
});

it('picture stops: two pictures and a color each fill their own region', async () => {
  const t = await H();
  const red = t.solid(64, 64, [255, 0, 0, 255]);
  const blue = t.solid(64, 64, [0, 0, 255, 255]);
  // stops: picture (red), color green, picture (blue); linear left to right, hard ends of the ramp land on the stops
  const out = await t.run(
    'gradient',
    { kind: 'linear', angle: 0, colors: [[0, 0, 0, 1, 1], [0, 1, 0, 1, 0], [0, 0, 0, 1, 1]] },
    { stop1: red, stop3: blue },
    { project: proj },
  );
  const px = await t.pixels(out.image as never);
  const l = px.at(1, 32);
  const m = px.at(32, 32);
  const r = px.at(62, 32);
  expect(l[0]).toBeGreaterThan(235);
  expect(l[2]).toBeLessThan(20);
  expect(m[1]).toBeGreaterThan(235);
  expect(m[0] + m[2]).toBeLessThan(30);
  expect(r[2]).toBeGreaterThan(235);
  expect(r[0]).toBeLessThan(20);
  // between a picture and the color it is a blend of both
  const q = px.at(16, 32);
  expect(q[0]).toBeGreaterThan(60);
  expect(q[1]).toBeGreaterThan(60);
});

it('a picture stop with no wire uses its own color; the grainy dissolve scatters dots and is stable', async () => {
  const t = await H();
  const colors = [[1, 0, 0, 1, 1], [0, 0, 1, 1, 0]];
  const plain = await t.pixels((await t.run('gradient', { angle: 0, colors }, {}, { project: proj })).image as never);
  expect(plain.at(1, 32)[0]).toBeGreaterThan(235);
  const g1 = await t.pixels((await t.run('gradient', { angle: 0, blend: 'grain', colors }, {}, { project: proj })).image as never);
  const g2 = await t.pixels((await t.run('gradient', { angle: 0, blend: 'grain', colors }, {}, { project: proj })).image as never);
  const mid = (px: typeof g1) => Array.from({ length: 64 }, (_, y) => px.at(32, y)[0]);
  const a = mid(g1);
  expect(a).toEqual(mid(g2));
  expect(a.some((v) => v > 200) && a.some((v) => v < 60)).toBe(true); // a mix of the two colors, not a smooth in-between
});

it('Blend through hue goes around the color wheel (not through gray)', async () => {
  const t = await H();
  const out = await t.run('gradient', { angle: 0, blend: 'hue', colors: [[1, 0, 0], [0, 0, 1]] }, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  const [r, g, b] = px.at(32, 32);
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(150); // stays saturated, a mix would be 128,0,128
  expect(g).toBeLessThan(40); // red to blue the short way round the wheel passes through magenta
  expect(Math.min(r, b)).toBeGreaterThan(150);
});
