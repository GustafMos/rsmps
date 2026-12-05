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
    expect((await at(t, { mode: 'once' }, rail, 2)).pos[0]).toBeCloseTo(0, 2);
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
