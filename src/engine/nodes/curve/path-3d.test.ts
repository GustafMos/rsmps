import { describe, expect, it } from 'vitest';
import { harness } from '../../lib/mask-test';
import { pathFromFrame } from '../../lib/path';
import type { PathValue } from '../../types';

const lit = (px: { at(x: number, y: number): number[] }, w: number, h: number) => {
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px.at(x, y)[3] > 128) n++;
  return n;
};

describe('path-3d', () => {
  it('a circle of size 3 is a closed loop of radius 1.5 around the origin, starting in front', async () => {
    const t = await harness();
    const out = await t.run('path-3d', { shape: 'circle', size: 3 }, {});
    const p = out.path as unknown as PathValue;
    expect(p.closed).toBe(true);
    expect(p.length).toBeCloseTo(2 * Math.PI * 1.5, 1);
    expect(p.pts.every((q) => Math.abs(Math.hypot(q[0], q[2]) - 1.5) < 0.01 && q[1] === 0)).toBe(true);
    expect(p.pts[0][2]).toBeCloseTo(-1.5, 2); // nearest the default camera
  });

  it('every shape makes a path; spiral climbs by Height, wave is open, square is closed, lift and tilt move it', async () => {
    const t = await harness();
    // only the path is looked at, so the preview it also draws is kept small: at the default project size each of the nine runs
    // draws a full size picture, which is seconds on a software GPU
    const get = async (params: Record<string, unknown>) => (await t.run('path-3d', params, {}, { project: { width: 64, height: 64 } })).path as unknown as PathValue;
    const spiral = await get({ shape: 'spiral', size: 2, height: 3, turns: 2 });
    expect(spiral.closed).toBe(false);
    expect(spiral.pts[0][1]).toBeCloseTo(0);
    expect(spiral.pts[spiral.pts.length - 1][1]).toBeCloseTo(3, 3);
    const wave = await get({ shape: 'wave', size: 4, height: 1, turns: 2 });
    expect(Math.max(...wave.pts.map((q) => q[1]))).toBeCloseTo(1, 1);
    const sq = await get({ shape: 'square', size: 2 });
    expect(sq.closed).toBe(true);
    expect(sq.length).toBeGreaterThan(5);
    expect(sq.length).toBeLessThan(8);
    expect(Math.max(...sq.pts.map((q) => Math.max(Math.abs(q[0]), Math.abs(q[2]))))).toBeCloseTo(1, 1);
    for (const shape of ['oval', 'eight', 'line']) expect((await get({ shape })).pts.length).toBeGreaterThan(10);
    const up = await get({ shape: 'circle', lift: 2 });
    expect(up.pts.every((q) => Math.abs(q[1] - 2) < 1e-6)).toBe(true);
    const tilted = await get({ shape: 'circle', tilt: 90 });
    expect(tilted.pts.every((q) => Math.abs(q[2]) < 1e-6)).toBe(true); // stood up on its edge
  });

  it('the preview shows the curve at once, with the start marker', async () => {
    const t = await harness();
    const out = await t.run('path-3d', {}, { reference: t.solid(96, 96, [0, 0, 0, 255]) });
    const px = await t.pixels(out.image as never);
    expect(lit(px, 96, 96)).toBeGreaterThan(300);
    expect(px.at(0, 0)[3]).toBe(0); // corners clear
    // the green start dot exists somewhere
    let green = 0;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) { const c = px.at(x, y); if (c[1] > c[0] + 40 && c[3] > 200) green++; }
    expect(green).toBeGreaterThan(5);
  });

  it('lifts a drawn path: scaled by size / 4 and raised', async () => {
    const t = await harness();
    const drawn = pathFromFrame([[0.25, 0.5], [0.75, 0.5]], false, 'sharp'); // 2 units long on the ground
    const out = await t.run('path-3d', { size: 8, lift: 1 }, { path: drawn as never, reference: t.solid(32, 32, [0, 0, 0, 255]) });
    const p = out.path as unknown as PathValue;
    expect(p.length).toBeCloseTo(4, 3);
    expect(p.pts[0][0]).toBeCloseTo(-2, 3);
    expect(p.pts[0][1]).toBeCloseTo(1, 3);
  });

  it('a wired camera changes the view', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const cam = { kind: 'camera', projection: 'orthographic', fov: 40, orthoSize: 5, position: [0, 10, 0], target: [0, 0, 0], roll: 0, shift: [0, 0] };
    const top = await t.pixels((await t.run('path-3d', {}, { reference: ref, camera: cam as never })).image as never);
    // seen from straight above a circle is round: left, right, top and bottom of the ring are all lit
    const row = (y: number) => { for (let x = 0; x < 64; x++) if (top.at(x, y)[3] > 128) return true; return false; };
    expect(row(32)).toBe(true);
    expect(lit(top, 64, 64)).toBeGreaterThan(100);
  });
});
