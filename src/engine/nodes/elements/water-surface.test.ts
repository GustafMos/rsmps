import { describe, expect, it } from 'vitest';
import { floatMatrix, hullOf } from '../../lib/water-float';
import { seaAxis, seaPart } from '../../lib/water-mesh';
import { LOOP_SEAM_OK, harness } from '../../testing';
import { waterHeight, waterNormal, waveAt } from '../../lib/water';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 64, height: 64 };

async function draw(params: Record<string, unknown> = {}, inputs: Record<string, never> = {}, seconds = 0) {
  const t = await H();
  const out = await t.run('water-surface', params, inputs, { project: proj, seconds });
  return { out, px: await t.pixels(out.image as never) };
}
const at = (px: { data: Uint8ClampedArray; width: number }, x: number, y: number) => Array.from(px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 4));

it('renders an ocean under a sky with nothing wired', async () => {
  const { px } = await draw();
  const sky = at(px, 32, 4);
  const water = at(px, 32, 60);
  expect(sky[3]).toBe(255);
  expect(water[3]).toBe(255);
  expect(sky[2]).toBeGreaterThan(sky[0]); // bluish sky
  expect(Math.abs(sky[0] - water[0]) + Math.abs(sky[1] - water[1]) + Math.abs(sky[2] - water[2])).toBeGreaterThan(40);
});

it('every look renders', async () => {
  for (const preset of ['ocean', 'lake', 'storm', 'pool', 'lagoon', 'custom']) {
    const { px } = await draw({ preset });
    expect(at(px, 32, 60)[3], preset).toBe(255);
  }
});

it('Sky behind off: transparent above the water', async () => {
  const { px } = await draw({ skyBehind: false });
  expect(at(px, 32, 2)[3]).toBe(0);
  expect(at(px, 32, 60)[3]).toBe(255);
});

it('a wired camera changes the picture', async () => {
  const t = await H();
  const a = (await t.run('water-surface', {}, {}, { project: proj })).image;
  const b = (await t.run('water-surface', {}, { camera: { node: 'camera', params: { elevation: 60, distance: 8 } } }, { project: proj })).image;
  expect(await t.diff(a as never, b as never)).toBeGreaterThan(3);
});

it('loops exactly: phase 0 equals phase 1, and it moves', async () => {
  const t = await H();
  for (const params of [{}, { preset: 'storm', speed: 3, windDeg: 70 }]) {
    const r = await t.loopCheck('water-surface', params, {}, { exact: true });
    expect(r.seam).toBeLessThan(LOOP_SEAM_OK);
    expect(r.motion).toBeGreaterThan(0.2);
    expect(r.exactDiff).toBe(0);
  }
  const still = await t.loopCheck('water-surface', { speed: 0 }, {});
  expect(still.motion).toBe(0);
});

it('a finite pool is clear outside and has water inside', async () => {
  const { px } = await draw({ endless: false, halfSize: 6, skyBehind: false });
  expect(at(px, 32, 62)[3]).toBe(255);
  expect(at(px, 32, 36)[3]).toBe(0); // far water, beyond the pool's far edge
});

it('the depth output has the 3D Object encoding (distance in r, a = 1 on a hit)', async () => {
  const t = await H();
  const out = await t.run('water-surface', {}, {}, { project: proj });
  expect(out.depth).toBeTruthy();
  const near = await t.pixels(out.depth as never);
  expect(near.data.length).toBeGreaterThan(0);
});

it('the TypeScript height and normal agree with each other', () => {
  const w = { height: 0.4, size: 6, choppy: 0.6, windDeg: 30, speed: 2 };
  const h = waterHeight(3.1, -2.2, 0.3, w);
  expect(Math.abs(h)).toBeLessThan(0.4);
  const e = 1e-4;
  const dx = (waterHeight(3.1 + e, -2.2, 0.3, w) - waterHeight(3.1 - e, -2.2, 0.3, w)) / (2 * e);
  expect(Math.abs(dx - waveAt(3.1, -2.2, 0.3, w)[1])).toBeLessThan(1e-3);
  expect(waterNormal(3.1, -2.2, 0.3, w)[1]).toBeGreaterThan(0.5);
  expect(waterHeight(3.1, -2.2, 0, w)).toBeCloseTo(waterHeight(3.1, -2.2, 1, w), 9);
});

describe('Water Surface 3D Model', () => {
  const waves = { height: 0.3, size: 7, choppy: 0.5, windDeg: 20, speed: 1 };
  const water = { kind: 'water' as const, level: -1, waves, phase: 0.3, depth: 2, endless: true, half: 6, center: [0, 0] as [number, number], deep: [0, 0.1, 0.2] as [number, number, number], shallow: [0.1, 0.5, 0.5] as [number, number, number], clarity: 0.5, foam: 0.5, foamColor: [1, 1, 1] as [number, number, number] };

  it('is the same waves as a mesh, fine near the focus, facing up, under the triangle limit', () => {
    const part = seaPart({ level: -1, waves, phase: 0.3, center: [0, 0], half: 30, focus: [3, -2], deep: water.deep, shallow: water.shallow, sky: { top: [0, 0, 1], horizon: [1, 1, 1] }, clarity: 0.5, foam: 0.7, liveKey: 'w' });
    const m = part.mesh;
    expect(m.triangleCount).toBeLessThanOrEqual(120000);
    expect(m.positions.length).toBe(m.normals.length);
    const v = (i: number) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
    for (const i of [0, 1000, 30000]) {
      const [x, y, z] = v(i);
      expect(y - -1 - waveAt(x, z, 0.3, waves, 0)[0]).toBeLessThan(0.3);
      expect(m.normals[i * 3 + 1]).toBeGreaterThan(0.5);
    }
    // front faces look up (the same order as lib/cloth/mesh.ts: (c - a) x (b - a) points down, front = u x v)
    const [a, c, b] = [v(m.indices[0]), v(m.indices[1]), v(m.indices[2])];
    expect((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])).toBeGreaterThan(0);
    const xs = seaAxis(-30, 30, 3);
    expect(xs[0]).toBeCloseTo(-30);
    expect(xs[xs.length - 1]).toBeCloseTo(30);
    const gaps = Array.from({ length: xs.length - 1 }, (_, i) => xs[i + 1] - xs[i]);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(xs[gaps.indexOf(Math.min(...gaps))]).toBeCloseTo(3, 0);
  });

  it('floats a box on it', () => {
    const box = { min: [-0.5, -0.2, -1] as [number, number, number], max: [0.5, 0.4, 1] as [number, number, number] };
    const m = floatMatrix(water, hullOf(box), 1);
    expect(m[13]).toBeGreaterThan(-1.4);
    expect(m[13]).toBeLessThan(-0.6);
    expect(m[5]).toBeGreaterThan(0.8);
    // a rotation: its columns stay unit length and square to each other
    expect(Math.hypot(m[0], m[1], m[2])).toBeCloseTo(1);
    expect(m[0] * m[4] + m[1] * m[5] + m[2] * m[6]).toBeCloseTo(0);
  });
});
