import { expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 64, height: 64, fps: 10, duration: 2, loop: false };
type Px = { data: Uint8ClampedArray; width: number };
const at = (px: Px, x: number, y: number) => Array.from(px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 4));

it('with nothing wired: soft mist over the floor on a clear background', async () => {
  const t = await H();
  const out = await t.run('fog-3d', {}, {}, { project: proj });
  const px = await t.pixels(out.image as never);
  const low = at(px, 32, 36); // the floor, just below the horizon
  const sky = at(px, 32, 4); // high above the horizon: nearly clear
  expect(low[3]).toBeGreaterThan(20);
  expect(low[3]).toBeGreaterThan(sky[3]);
  expect(sky[3]).toBeLessThan(low[3] * 0.5);
});

it('density 0 is no fog: transparent alone, the picture itself with one wired', async () => {
  const t = await H();
  const empty = await t.pixels((await t.run('fog-3d', { density: 0 }, {}, { project: proj })).image as never);
  expect(Math.max(...Array.from(empty.data))).toBe(0);
  const pic = t.solid(64, 64, [200, 40, 40, 255]);
  const src = t.source(pic);
  const out = await t.run('fog-3d', { density: 0 }, { picture: { node: src } }, { project: proj });
  expect(await t.diff(out.image as never, pic as never)).toBe(0);
});

it('far things fog more than near ones (real 3D Object picture and Depth)', async () => {
  const t = await H();
  const run = async (distance: number) => {
    const camera = { node: 'camera', params: { distance } };
    const o = await t.run('object-3d', { shape: 'sphere', baseColor: [0.9, 0.1, 0.1, 1] }, { camera }, { project: proj });
    expect(o.depth).toBeTruthy();
    const out = await t.run('fog-3d', { look: 'thick', lightAzimuth: 0 }, { picture: o.image as never, depth: o.depth as never, camera }, { project: proj });
    return at(await t.pixels(out.image as never), 32, 32);
  };
  const near = await run(4);
  const far = await run(12);
  console.log('near', near, 'far', far);
  // the red sphere fades toward the grey fog when it is far
  expect(far[0] - far[2]).toBeLessThan(near[0] - near[2] - 15);
});

it('a Picture without Depth is fogged evenly', async () => {
  const t = await H();
  const pic = t.solid(64, 64, [200, 40, 40, 255]);
  const out = await t.run('fog-3d', {}, { picture: { node: t.source(pic) } }, { project: proj });
  const px = at(await t.pixels(out.image as never), 32, 10);
  expect(px[3]).toBe(255);
  expect(px[1]).toBeGreaterThan(60); // drifted toward the pale fog
});

it('the drift loops exactly and moves', async () => {
  const t = await H();
  for (const params of [{}, { look: 'spooky', windStrength: 2, windDirection: 60 }]) {
    const r = await t.loopCheck('fog-3d', params, {}, { exact: true });
    expect(r.seam, r.text).toBeLessThan(LOOP_SEAM_OK);
    expect(r.motion).toBeGreaterThan(0);
    expect(r.exactDiff).toBeLessThan(2);
  }
});
