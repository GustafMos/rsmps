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

// ---- picture stops on the stop rows: a wire is all it takes (no flag), any number of them ----

it('picture stops: six pictures and two colors each land on their own stop (no picture flag needed)', async () => {
  const t = await H();
  const wide = { width: 160, height: 16 };
  const cols: [number, number, number][] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 128, 0], [128, 0, 255]];
  // stops 3 and 6 stay plain colors (white and black), the other six come from wires
  const colors = [[0, 0, 0], [0, 0, 0], [1, 1, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  colors[5] = [0, 0, 0];
  const inputs: Record<string, never> = {};
  const wired = [0, 1, 3, 4, 6, 7];
  for (const i of wired) inputs[`stop${i + 1}`] = t.solid(8, 8, [...cols[i], 255]) as never;
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors }, inputs, { project: wide });
  const px = await t.pixels(out.image as never);
  const at = (i: number) => px.at(Math.min(159, Math.round((i / 7) * 160 - 0.5)), 8);
  for (const i of wired) {
    const got = at(i);
    for (let c = 0; c < 3; c++) expect(Math.abs(got[c] - cols[i][c]), `stop ${i + 1} channel ${c}: ${got}`).toBeLessThan(40);
  }
  expect(at(2).slice(0, 3).every((v) => v > 200)).toBe(true); // the plain white stop
  expect(at(5).slice(0, 3).every((v) => v < 40)).toBe(true); // the plain black stop (stop 6): no wire, so its own color
});

it('picture stops: 20 pictures at once (past the old limit of 4 and a plain 16-texture pass)', async () => {
  const t = await H();
  const n = 20;
  const wide = { width: 200, height: 8 };
  const colors = Array.from({ length: n }, () => [0, 0, 0]);
  const inputs: Record<string, never> = {};
  for (let i = 0; i < n; i++) inputs[`stop${i + 1}`] = t.solid(4, 4, [10 * i + 5, 0, 0, 255]) as never;
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors }, inputs, { project: wide });
  const px = await t.pixels(out.image as never);
  for (let i = 0; i < n; i++) {
    const x = Math.min(199, Math.max(0, Math.round((i / (n - 1)) * 200 - 0.5)));
    expect(Math.abs(px.at(x, 4)[0] - (10 * i + 5)), `stop ${i + 1}`).toBeLessThan(12);
  }
});

it('picture stops: a picture of another size is resampled to the output size', async () => {
  const t = await H();
  const small = t.fromFn(2, 2, () => [0, 0, 255, 255]);
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors: [[1, 0, 0], [0, 0, 0]] }, { stop2: small }, { project: proj });
  const px = await t.pixels(out.image as never);
  expect(px.at(1, 32)[0]).toBeGreaterThan(235);
  expect(px.at(62, 32)[2]).toBeGreaterThan(235);
  expect(px.at(62, 32)[0]).toBeLessThan(20);
});

it('old files: stops carrying the picture flag render exactly as before (flag ignored, wire decides)', async () => {
  const t = await H();
  const red = t.solid(8, 8, [255, 0, 0, 255]);
  const run = async (colors: number[][], inputs: Record<string, never>) => (await t.pixels((await t.run('gradient', { kind: 'linear', angle: 0, colors }, inputs, { project: proj })).image as never)).data;
  const flagged = await run([[0, 0, 0, 1, 1], [0, 1, 0, 1, 0], [0, 0, 1, 1, 1]], { stop1: red as never });
  const plainShape = await run([[0, 0, 0], [0, 1, 0], [0, 0, 1]], { stop1: red as never });
  expect(Array.from(flagged)).toEqual(Array.from(plainShape));
  // a flagged stop with nothing wired is its own color, like before
  const unwired = await run([[0, 0, 0, 1, 1], [0, 1, 0, 1, 0], [0, 0, 1, 1, 1]], {});
  const plain = await run([[0, 0, 0], [0, 1, 0], [0, 0, 1]], {});
  expect(Array.from(unwired)).toEqual(Array.from(plain));
});

it('the summary counts picture stops and names the limit when the list is longer than it', async () => {
  const { stopSummaryNote, STOP_PICTURE_MAX } = await import('../../lib/stop-pictures');
  expect(stopSummaryNote([[0, 0, 0], [1, 1, 1]], new Set(['stop2']))).toBe('1 picture');
  expect(stopSummaryNote([[0, 0, 0], [1, 1, 1]], new Set())).toBe('');
  const long = Array.from({ length: STOP_PICTURE_MAX + 1 }, () => [0, 0, 0]);
  expect(stopSummaryNote(long, new Set())).toContain(`first ${STOP_PICTURE_MAX}`);
});

it('picture fit: stretch bends, fill crops, fit inside leaves see-through borders (not the stop color)', async () => {
  const t = await H();
  // a wide 64x16 picture in a 64x64 frame: red left half, blue right half
  const wide = t.fromFn(64, 16, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const colors = [[0, 1, 0], [0, 1, 0]]; // plain stops are green: green must never show where the picture is
  const run = async (pictureFit?: string) => t.pixels((await t.run('gradient', { kind: 'linear', angle: 0, colors, ...(pictureFit ? { pictureFit } : {}) }, { stop1: wide, stop2: wide }, { project: proj, quality: 'final' })).image as never);
  const stretch = await run();
  expect(stretch.at(10, 2)[3]).toBe(255);
  expect(stretch.at(10, 2)[0]).toBeGreaterThan(235);
  expect(stretch.at(10, 60)[0]).toBeGreaterThan(235);
  const fill = await run('fill');
  expect(fill.at(10, 2)[0]).toBeGreaterThan(235);
  expect(fill.at(10, 60)[3]).toBe(255);
  expect(fill.at(10, 32)[1]).toBeLessThan(20);
  const fit = await run('fit');
  expect(fit.at(10, 32)[0]).toBeGreaterThan(235); // the picture sits in the middle band (y 24..40), still the picture
  expect(fit.at(54, 32)[2]).toBeGreaterThan(235);
  expect(fit.at(10, 2)[3]).toBe(0); // above the picture: transparent, not green
  expect(fit.at(10, 60)[3]).toBe(0);
});

it('picture stops of other shapes show the picture, never the stop color, in final (export) quality', async () => {
  const t = await H();
  const pics = [t.solid(64, 32, [255, 0, 0, 255]), t.solid(32, 64, [0, 255, 0, 255]), t.solid(10, 90, [0, 0, 255, 255])];
  const out = await t.run('gradient', { kind: 'linear', angle: 0, colors: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] }, { stop1: pics[0], stop2: pics[1], stop3: pics[2] }, { project: { width: 80, height: 48 }, quality: 'final' });
  const px = await t.pixels(out.image as never);
  expect(px.at(1, 20)[0]).toBeGreaterThan(235);
  expect(px.at(40, 20)[1]).toBeGreaterThan(235);
  expect(px.at(px.width - 2, 20)[2]).toBeGreaterThan(235);
});
