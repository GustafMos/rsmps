import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { cloudMotion, PERIOD } from './clouds';

describe('cloud motion maths', () => {
  const clock = (seconds: number, loop: boolean) => ({ seconds, phase: (seconds / 4) % 1, loop, duration: 4 });
  it('no wind: nothing moves and the clock is not needed', () => {
    expect(cloudMotion(0, null)).toEqual({ travel: 0, morph: 0 });
  });
  it('loop on: travel over one loop is a whole number of periods; the morph returns to its start', () => {
    const start = cloudMotion(1.3, clock(0, true));
    const wrap = cloudMotion(1.3, { seconds: 4, phase: 1, loop: true, duration: 4 });
    expect((wrap.travel - start.travel) / PERIOD).toBe(Math.round((wrap.travel - start.travel) / PERIOD));
    expect(wrap.travel).toBeGreaterThan(0);
    expect(wrap.morph - start.morph).toBe(1);
  });
});

describe('clouds node', () => {
  const size = { width: 64, height: 48 };
  it('same settings and frame give the same picture', async () => {
    const t = await harness();
    const a = await t.pixels((await t.run('clouds', {}, { size: t.solid(64, 48, [0, 0, 0, 255]) }, { seconds: 0.5 })).image as never);
    const b = await t.pixels((await t.run('clouds', {}, { size: t.solid(64, 48, [0, 0, 0, 255]) }, { seconds: 0.5 })).image as never);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(a.width).toBe(size.width);
  });
  it('a different seed gives a different sky', async () => {
    const t = await harness();
    const src = t.solid(64, 48, [0, 0, 0, 255]);
    const a = (await t.run('clouds', { seed: 1 }, { size: src })).image as never;
    const b = (await t.run('clouds', { seed: 2 }, { size: src })).image as never;
    expect(await t.diff(a, b)).toBeGreaterThan(1);
  });
  it('see-through background is empty where there is no cloud, and a clear sky is empty everywhere', async () => {
    const t = await harness();
    const src = t.solid(64, 48, [0, 0, 0, 255]);
    const clear = await t.pixels((await t.run('clouds', { background: 'clear', cover: 0 }, { size: src })).image as never);
    for (let i = 3; i < clear.data.length; i += 4) expect(clear.data[i]).toBe(0);
    const some = await t.pixels((await t.run('clouds', { background: 'clear', cover: 0.5 }, { size: src })).image as never);
    let empty = 0, solid = 0;
    for (let i = 3; i < some.data.length; i += 4) { if (some.data[i] === 0) empty++; if (some.data[i] > 200) solid++; }
    expect(empty).toBeGreaterThan(0);
    expect(solid).toBeGreaterThan(0);
  });
  it('the default is an opaque blue sky', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('clouds', { cover: 0 }, { size: t.solid(32, 32, [0, 0, 0, 255]) })).image as never);
    const [r, , b, a] = px.at(16, 2);
    expect(a).toBe(255);
    expect(b).toBeGreaterThan(r);
  });
  it('the mask shows more cloud with more cover', async () => {
    const t = await harness();
    const src = t.solid(64, 48, [0, 0, 0, 255]);
    const mean = async (cover: number) => {
      const m = await t.pixels((await t.run('clouds', { cover }, { size: src })).mask as never);
      let s = 0;
      for (let i = 0; i < m.data.length; i += 4) s += m.data[i];
      return s / (m.data.length / 4);
    };
    expect(await mean(0.8)).toBeGreaterThan(await mean(0.2) + 10);
  });
  it('bands cut the shading into flat steps', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('clouds', { bands: 2, background: 'clear', cover: 0.7 }, { size: t.solid(64, 48, [0, 0, 0, 255]) })).image as never);
    const seen = new Set<string>();
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i + 3] === 255) seen.add(`${px.data[i]},${px.data[i + 1]},${px.data[i + 2]}`);
    expect(seen.size).toBeLessThanOrEqual(2);
  });
  it('loops: no jump at the seam, and it really moves', async () => {
    const t = await harness();
    const r = await t.loopCheck('clouds', { wind: 2 }, {}, { exact: true });
    expect(r.motion, r.text).toBeGreaterThan(0);
    expect(r.seam, r.text).toBeLessThanOrEqual(1.25);
    expect(r.exactDiff, r.text).toBeLessThan(2);
  });
  it('wind 0 is a still picture', async () => {
    const t = await harness();
    const r = await t.loopCheck('clouds', { wind: 0 }, {});
    expect(r.motion).toBe(0);
  });
});

describe('clouds seen by a camera', () => {
  it('a turned camera sees another part of the same sky, and there is a 360 picture', async () => {
    const t = await harness();
    const cam = (x: number) => ({ kind: 'camera', projection: 'perspective', fov: 60, orthoSize: 2, position: [0, 0, 0], target: [x, 0.4, 1], roll: 0, shift: [0, 0] }) as never;
    const src = t.solid(64, 48, [0, 0, 0, 255]);
    const run = async (x: number) => {
      const out = await t.run('clouds', {}, { size: src, camera: cam(x) }, { seconds: 0 });
      return { image: await t.pixels(out.image as never), panorama: out.panorama as unknown as { width: number; height: number } };
    };
    const a = await run(0);
    const b = await run(1);
    expect(Array.from(a.image.data)).not.toEqual(Array.from(b.image.data));
    expect(Array.from((await run(0)).image.data)).toEqual(Array.from(a.image.data));
    expect([a.panorama.width, a.panorama.height]).toEqual([1024, 512]);
  });
});
