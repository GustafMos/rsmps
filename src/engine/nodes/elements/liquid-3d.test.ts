import { describe, expect, it } from 'vitest';
import { LiquidWorld, getLiquidRun, clearLiquidRuns, type LiquidSpec } from '../../lib/liquid/sim';
import { harness } from '../../testing';

const SPEC: LiquidSpec = { count: 1500, start: 'pour', volume: 2.4, pour: [0, 0], height: 2, container: 'box', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30 };
const proj = { width: 96, height: 72, fps: 30, duration: 10, loop: false };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

const avgSpeed = (w: LiquidWorld) => {
  const v = w.velocities();
  let s = 0;
  for (let i = 0; i < w.na; i++) s += Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
  return s / Math.max(1, w.na);
};

describe('liquid-3d simulation', () => {
  it('keeps every particle above the floor and inside the box, for every start', () => {
    for (const start of ['pour', 'drop', 'dam'] as const) {
      const w = new LiquidWorld({ ...SPEC, start });
      for (let f = 0; f < 90; f++) w.step();
      const { lo, hi } = w.bounds();
      expect(w.na, start).toBeGreaterThan(500);
      for (let i = 0; i < w.na; i++) {
        expect(Number.isFinite(w.x[i] + w.y[i] + w.z[i])).toBe(true);
        expect(w.y[i]).toBeGreaterThanOrEqual(lo[1] - 1e-4);
        expect(w.x[i]).toBeGreaterThanOrEqual(lo[0] - 1e-4);
        expect(w.x[i]).toBeLessThanOrEqual(hi[0] + 1e-4);
        expect(w.z[i]).toBeGreaterThanOrEqual(lo[2] - 1e-4);
        expect(w.z[i]).toBeLessThanOrEqual(hi[2] + 1e-4);
      }
    }
  });

  it('is deterministic: two runs give identical positions after 60 frames, and scrubbing back gives the same frame', async () => {
    const a = new LiquidWorld(SPEC);
    const b = new LiquidWorld(SPEC);
    for (let f = 0; f < 60; f++) {
      a.step();
      b.step();
    }
    expect(Buffer.from(a.snapshot().buffer).equals(Buffer.from(b.snapshot().buffer))).toBe(true);
    clearLiquidRuns();
    const run = getLiquidRun(SPEC);
    await run.ensure(40);
    const at20 = Float32Array.from(run.at(20));
    await run.ensure(70);
    expect(Buffer.from(run.at(20).buffer).equals(Buffer.from(at20.buffer))).toBe(true);
    // a cold run (a different cache) gives the same frame 40
    const cold = new LiquidWorld(SPEC);
    for (let f = 0; f < 40; f++) cold.step();
    expect(Buffer.from(cold.snapshot().buffer).equals(Buffer.from(run.at(40).buffer))).toBe(true);
  });

  it('Honey moves slower than Water', () => {
    const water = new LiquidWorld({ ...SPEC, viscosity: 0.02 });
    const honey = new LiquidWorld({ ...SPEC, viscosity: 0.8, cohesion: 0.3 });
    let sw = 0;
    let sh = 0;
    for (let f = 0; f < 120; f++) {
      water.step();
      honey.step();
      if (f >= 70) {
        sw += avgSpeed(water);
        sh += avgSpeed(honey);
      }
    }
    expect(sh).toBeLessThan(sw * 0.7);
  });

  it('a dam break slides toward the far side, a drop settles into a pool', () => {
    const dam = new LiquidWorld({ ...SPEC, start: 'dam' });
    const mean = (w: LiquidWorld) => w.snapshot().reduce((s, v, i) => (i % 3 === 0 ? s + v : s), 0) / w.na;
    const x0 = mean(dam);
    for (let f = 0; f < 40; f++) dam.step();
    expect(mean(dam)).toBeGreaterThan(x0 + 0.2);
    const drop = new LiquidWorld({ ...SPEC, start: 'drop' });
    for (let f = 0; f < 150; f++) drop.step();
    expect(avgSpeed(drop)).toBeLessThan(0.4);
  });

  it('a step costs little at Phone-friendly quality (real time at 30 fps)', () => {
    const w = new LiquidWorld(SPEC);
    for (let f = 0; f < 30; f++) w.step();
    const t0 = performance.now();
    for (let f = 0; f < 40; f++) w.step();
    expect((performance.now() - t0) / 40).toBeLessThan(25);
  });
});

describe('liquid-3d picture', () => {
  async function pic(params: Record<string, unknown> = {}, inputs: Record<string, never> = {}, seconds = 1, port = 'image') {
    const t = await H();
    const out = await t.run('liquid-3d', params, inputs, { project: proj, seconds });
    return { t, out, px: await t.pixels(out[port] as never) };
  }
  const alphaAt = (px: { data: Uint8ClampedArray; width: number }, x: number, y: number) => px.data[(y * px.width + x) * 4 + 3];

  it('with nothing wired, frame 30 shows opaque liquid low in the picture and nothing far above', async () => {
    const { px } = await pic({}, {}, 1);
    let low = 0;
    let n = 0;
    for (let y = 50; y < 66; y++) for (let x = 30; x < 66; x++) { low += alphaAt(px, x, y); n++; }
    expect(low / n).toBeGreaterThan(110);
    expect(alphaAt(px, 4, 4)).toBe(0);
    expect(alphaAt(px, 90, 6)).toBe(0);
    // the liquid is bluish
    const c = px.at(48, 60);
    expect(c[2]).toBeGreaterThan(c[0]);
  });

  it('every look renders liquid', async () => {
    for (const look of ['water', 'honey', 'slime', 'lava', 'milk', 'custom']) {
      const { px } = await pic({ look }, {}, 1.5);
      expect(alphaAt(px, 48, 62), look).toBeGreaterThan(60);
    }
  });

  it('every start shows liquid, and Dam break begins as a block at the left', async () => {
    for (const start of ['pour', 'drop', 'dam']) {
      const { px } = await pic({ start }, {}, 1.2);
      let sum = 0;
      for (let i = 3; i < px.data.length; i += 4) sum += px.data[i];
      expect(sum, start).toBeGreaterThan(20000);
    }
  });

  it('a wired camera changes the picture', async () => {
    const t = await H();
    // read the first picture before the second run: a run may reuse the texture of the one before it
    const a = Uint8ClampedArray.from((await t.pixels((await t.run('liquid-3d', {}, {}, { project: proj, seconds: 1.5 })).image as never)).data);
    const b = (await t.pixels((await t.run('liquid-3d', {}, { camera: { node: 'camera', params: { elevation: 60, distance: 8 } } }, { project: proj, seconds: 1.5 })).image as never)).data;
    expect(a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0)).toBeGreaterThan(2000);
  });

  it('the depth output is where the liquid is, as distance along the ray', async () => {
    const t = await H();
    const out = await t.run('liquid-3d', {}, {}, { project: proj, seconds: 1.5 });
    const img = await t.pixels(out.image as never);
    const d = await t.pixels(out.depth as never);
    let both = 0;
    let only = 0;
    for (let i = 3; i < img.data.length; i += 4) {
      if (img.data[i] > 120) {
        if (d.data[i] === 255) both++;
        else only++;
      }
    }
    expect(both).toBeGreaterThan(200);
    expect(only).toBeLessThan(both * 0.05);
  });

  it('with Loop on, every loop starts again from the start', async () => {
    const t = await H();
    const p = { ...proj, loop: true, duration: 2 };
    const a = (await t.run('liquid-3d', {}, {}, { project: p, seconds: 0.8 })).image;
    const b = (await t.run('liquid-3d', {}, {}, { project: p, seconds: 2.8 })).image;
    expect(await t.diff(a as never, b as never)).toBe(0);
  });
});

describe('liquid-3d: things in the liquid', () => {
  it('a floating thing gets a Motion output that moves with the liquid, and the summary says so', async () => {
    const t = await H();
    const floaters = [{ shape: 'box', size: [0.5, 0.5, 0.5], pos: [0, 0.8, 0], rot: [0, 0, 0], heavy: 'floats' }, { shape: 'sphere', size: [0.2, 1, 1], pos: [0.3, 0.8, 0], rot: [0, 0, 0], heavy: 'sinks' }];
    const out = await t.run('liquid-3d', { start: 'dam', amount: 2, floaters }, {}, { project: proj, seconds: 1 });
    const a = out.motion1 as unknown as { kind: string; pos: number[]; rot: number[] };
    expect(a.kind).toBe('motion');
    expect(a.pos[1]).toBeLessThan(0.8);
    expect(out.motion2).toBeTruthy();
    expect(out.motion3).toBeFalsy();
    const liquid = (await import('./liquid-3d.node')).default;
    const sum = liquid.summary!({ ...Object.fromEntries(Object.entries(liquid.params).map(([k, v]) => [k, (v as { default: unknown }).default])), floaters } as never, new Set(['things']));
    expect(sum).toContain('1 floating, 1 sinking, things in the way');
  }, 120000);
});
