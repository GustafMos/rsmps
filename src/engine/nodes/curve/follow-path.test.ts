import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { buildPath } from '../../lib/path';
import type { MotionValue, PathValue, Vec3 } from '../../types';

const ring = buildPath(Array.from({ length: 48 }, (_, i) => [2 * Math.cos((i / 48) * 2 * Math.PI), 0, 2 * Math.sin((i / 48) * 2 * Math.PI)] as Vec3), true, 'sharp');
const rail = buildPath([[-2, 0, 0], [2, 0, 0]], false, 'sharp');
const project = { duration: 4, fps: 24, loop: true };
const at = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, path: PathValue, seconds: number) =>
  (await t.run('follow-path', params, { path: path as never }, { seconds, project })).motion as unknown as MotionValue;

describe('follow-path', () => {
  it('rides a closed path: starts on it, a quarter lap later is a quarter round, and the loop closes exactly', async () => {
    const t = await harness();
    const a = await at(t, {}, ring, 0);
    const q = await at(t, {}, ring, 1);
    const end = await at(t, { laps: 3 }, ring, 4 - 1e-9);
    const first = await at(t, { laps: 3 }, ring, 0);
    expect(a.kind).toBe('motion');
    expect(Math.hypot(a.pos[0], a.pos[2])).toBeCloseTo(2, 1);
    expect(q.pos[0]).toBeCloseTo(0, 1);
    expect(q.pos[2]).toBeCloseTo(2, 1); // a quarter of the way round from (2,0)
    expect(end.pos[0]).toBeCloseTo(first.pos[0], 2);
    expect(end.pos[2]).toBeCloseTo(first.pos[2], 2);
  });

  it('faces where it goes (and not when Face is off)', async () => {
    const t = await harness();
    const m = await at(t, {}, rail, 1.0);
    expect(Math.abs(m.rot[1])).toBeCloseTo(90, 0); // along the rail (x): yaw 90 going out
    expect(m.rot[1]).toBeCloseTo(90, 0);
    expect((await at(t, { face: false }, rail, 1)).rot).toEqual([0, 0, 0]);
  });

  it('an open path goes there and back by default, or once', async () => {
    const t = await harness();
    expect((await at(t, {}, rail, 0)).pos[0]).toBeCloseTo(-2, 2);
    expect((await at(t, {}, rail, 2)).pos[0]).toBeCloseTo(2, 2);
    expect((await at(t, {}, rail, 4 - 1e-9)).pos[0]).toBeCloseTo(-2, 1);
    expect((await at(t, { mode: 'once' }, rail, 2)).pos[0]).toBeCloseTo(0, 1); // a hair past half way: the last frame is the end
  });

  it('start offsets where it begins; position and progress outputs agree', async () => {
    const t = await harness();
    const out = await t.run('follow-path', { start: 0.5 }, { path: ring as never }, { seconds: 0, project });
    const pos = out.position as unknown as number[];
    expect(pos[0]).toBeCloseTo(-2, 1);
    expect(out.progress).toBeCloseTo(0.5);
  });

  it('wired into a 3D Object it moves the object (Motion input)', async () => {
    const t = await harness();
    const g = {
      schema: 'rsmps/graph', version: 2, name: 't', project: { ...project, width: 64, height: 64, fps: 24, loop: true },
      nodes: [
        { id: 'p', type: 'path-3d', x: 0, y: 0, params: {} },
        { id: 'f', type: 'follow-path', x: 0, y: 0, params: {} },
        { id: 'o', type: 'object-3d', x: 0, y: 0, params: { rotX: 0, rotY: 0, spinX: 0, spinY: 0, spinZ: 0 } },
      ],
      edges: [
        { id: 'e1', from: { node: 'p', port: 'path' }, to: { node: 'f', port: 'path' } },
        { id: 'e2', from: { node: 'f', port: 'motion' }, to: { node: 'o', port: 'xform@motion' } },
      ],
    };
    const centre = async (s: number) => {
      const img = (await t.evalGraph(g as never, 'o', { seconds: s })) as never;
      const px = await t.pixels(img);
      let sx = 0, n = 0;
      for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (px.at(x, y)[3] > 128) { sx += x; n++; }
      return n ? sx / n : -1;
    };
    const a = await centre(0);
    const b = await centre(1);
    expect(a).toBeGreaterThan(0);
    expect(Math.abs(a - b)).toBeGreaterThan(3); // it moved across the picture
  });
});

describe('follow-path: Once, Ease and Distance', () => {
  const hill = buildPath([[0, 2, 0], [0, 0, 2], [0, 0, 6]], false, 'sharp');
  const run = async (params: Record<string, unknown>, path: PathValue, seconds: number) => (await (await harness()).run('follow-path', params, { path: path as never }, { seconds, project })) as unknown as { motion: MotionValue; progress: number; distance: number };
  const last = 4 - 1 / 24;

  it('Once ends exactly on the end at the last frame; a saved graph keeps the old stop', async () => {
    expect((await run({ mode: 'once' }, rail, last)).motion.pos[0]).toBeCloseTo(2, 5);
    expect((await run({ mode: 'once', arrive: false }, rail, last)).motion.pos[0]).toBeLessThan(1.97);
    expect((await run({ mode: 'once' }, rail, last)).distance).toBeCloseTo(4, 5);
  });

  it('Distance is signed, and counts on through laps; facing forward it only grows', async () => {
    expect((await run({ laps: 2 }, ring, 3)).distance).toBeCloseTo(1.5 * ring.length, 4);
    expect((await run({ face: false }, rail, 3)).distance).toBeCloseTo(2, 4); // back half way
    expect((await run({}, rail, 3)).distance).toBeCloseTo(6, 4); // 4 out and 2 back
    expect((await run({ start: 0.5, mode: 'once' }, rail, 0)).distance).toBeCloseTo(0, 6);
  });

  it('Ease in starts slow; Gravity speeds up downhill, slows uphill and takes the same time', async () => {
    expect((await run({ mode: 'once', ease: 'in' }, rail, 1)).progress).toBeLessThan(0.1);
    expect((await run({ mode: 'once', ease: 'out' }, rail, 1)).progress).toBeGreaterThan(0.4);
    const step = async (path: PathValue, s: number) => (await run({ mode: 'once', ease: 'gravity' }, path, s + 0.1)).distance - (await run({ mode: 'once', ease: 'gravity' }, path, s)).distance;
    expect(await step(hill, 3)).toBeGreaterThan((await step(hill, 0)) * 1.8);
    const up = buildPath([[0, 0, 0], [0, 0, 4], [0, 2, 6]], false, 'sharp');
    expect(await step(up, 3.7)).toBeLessThan(await step(up, 0));
    expect((await run({ mode: 'once', ease: 'gravity' }, hill, last)).progress).toBeCloseTo(1, 5);
    expect((await run({ mode: 'once', ease: 'gravity' }, rail, 2)).progress).toBeCloseTo((await run({ mode: 'once' }, rail, 2)).progress, 5);
  });
});

describe('follow-path real speed, springs and extra moves', () => {
  const ramp = buildPath([[-2, 1, 0], [0, 0, 0], [3, 0, 0]], false, 'sharp');
  it('real gravity takes real time, then stands at the end; slow motion takes longer', async () => {
    const t = await harness();
    const real = { mode: 'once', ease: 'gravity', timing: 'real' };
    const half = await at(t, real, ramp, 0.5);
    const slow = await at(t, { ...real, speed: 0.5 }, ramp, 1);
    expect(slow.pos[0]).toBeCloseTo(half.pos[0], 6);
    expect((await at(t, real, ramp, 3.5)).pos[0]).toBeCloseTo(3, 2);
    // waits first
    expect((await at(t, { ...real, wait: 1 }, ramp, 1)).pos[0]).toBeCloseTo(-2, 4);
  });

  it('the body moves on springs, the same in any order, and a manual keeps the low wheels down', async () => {
    const t = await harness();
    const body = async (seconds: number, params: Record<string, unknown>) =>
      (await t.run('follow-path', params, { path: ramp as never }, { seconds, project })) as unknown as Record<'motion' | 'body', MotionValue>;
    const p = { mode: 'once', ease: 'gravity', timing: 'real', suspension: 1, wheelbase: 0.3 };
    const late = await body(1.1, p);
    await body(0.2, p);
    const again = await body(1.1, p);
    expect(again.body).toEqual(late.body);
    expect(Math.hypot(...[0, 1, 2].map((i) => late.body.pos[i] - late.motion.pos[i]), ...[0, 2].map((i) => late.body.rot[i] - late.motion.rot[i]))).toBeGreaterThan(0.001);
    const manual = await body(3.5, { ...p, poses: '0 20' });
    expect(manual.motion.pos[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180) * 0.15, 3);
  });
});
