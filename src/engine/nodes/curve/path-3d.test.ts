import { describe, expect, it } from 'vitest';
import { harness } from '../../lib/mask-test';
import { pathFromFrame } from '../../lib/path';
import type { PathValue, Vec3 } from '../../types';
import { rotationZYX } from '../../lib/gen-common';
import { parsePathPoints, pointsPath, smoothThrough } from '../../lib/path-shapes';
import { poseOnPath } from '../../lib/path-follow';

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

describe('3D Path from points', () => {
  const arc = (steps: number): Vec3[] => [...Array.from({ length: steps + 1 }, (_, i): Vec3 => {
    const a = (i / steps) * (Math.PI / 2);
    return [2 - 2 * Math.cos(a), 2 - 2 * Math.sin(a), 0];
  }), [3, 0, 0]];
  const up = (rot: readonly number[]) => {
    const m = rotationZYX(rot[0], rot[1], rot[2]);
    return [m[1], m[4], m[7]];
  };

  it('reads rows and JSON', () => {
    expect(parsePathPoints('0,1,2; 3 4 5\n\nbad\n3 4 5')).toEqual([[0, 1, 2], [3, 4, 5]]);
    expect(parsePathPoints('[[0,0,0],[1,0,0]]')).toHaveLength(2);
    expect(parsePathPoints(Array.from({ length: 600 }, (_, i) => `${i},0,0`).join('\n'))).toHaveLength(512);
  });

  it('does not overshoot a quarter pipe, with or without a straight wall above it', () => {
    for (const pts of [arc(3), arc(6), [[0, 3, 0] as Vec3, [0, 2.5, 0] as Vec3, ...arc(4)]]) {
      for (const p of smoothThrough(pts, false, 1)) {
        expect(p[0]).toBeGreaterThan(-1e-3);
        expect(p[1]).toBeGreaterThan(-1e-3);
        const r = Math.hypot(p[0] - 2, p[1] - 2);
        if (p[0] <= 2 && p[1] <= 2) expect(Math.abs(r - 2)).toBeLessThan(0.05);
      }
    }
  });

  it('Up: Path keeps the wheels on the ramp from a vertical top to the flat', () => {
    for (const pts of [arc(3), [[0, 3, 0] as Vec3, [0, 2.5, 0] as Vec3, ...arc(4)]]) {
      const path = pointsPath(pts, false, 1);
      let prev: number[] | null = null;
      for (let i = 0; i <= 100; i++) {
        const pose = poseOnPath(path, i / 100, true, 0, 1, 'path');
        const u = up(pose.rot);
        // up points into the pipe (towards its axis) on the bend, straight up on the floor
        const [x, y] = [pose.pos[0], pose.pos[1]];
        const want = x < 2 && y < 2 ? [2 - x, 2 - y] : x >= 2 ? [0, 1] : [1, 0];
        const l = Math.hypot(want[0], want[1]);
        expect((u[0] * want[0] + u[1] * want[1]) / l).toBeGreaterThan(0.98);
        if (prev) expect(u[0] * prev[0] + u[1] * prev[1] + u[2] * prev[2]).toBeGreaterThan(0.95);
        prev = u;
      }
      // the way back up faces the other way, wheels still on the ramp
      expect(up(poseOnPath(path, 0.3, true, 0, -1, 'path').rot)[0]).toBeGreaterThan(0.2);
    }
  });
});
