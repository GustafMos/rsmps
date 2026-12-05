import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { buildPath } from '../../lib/path';
import type { CameraValue, Vec3 } from '../../types';

const ring = buildPath(Array.from({ length: 48 }, (_, i) => [3 * Math.cos((i / 48) * 2 * Math.PI), 0, 3 * Math.sin((i / 48) * 2 * Math.PI)] as Vec3), true, 'sharp');
const rail = buildPath([[0, 0, -4], [0, 0, 4]], false, 'sharp');
const project = { duration: 4, fps: 24, loop: true };
const cam = async (params: Record<string, unknown>, path: typeof ring, seconds: number) => {
  const t = await harness();
  return (await t.run('path-camera', params, { path: path as never }, { seconds, project })).camera as unknown as CameraValue;
};

describe('path-camera', () => {
  it('sits on the path (lifted by Height) and looks ahead along it', async () => {
    const c = await cam({ height: 0.5 }, ring, 0);
    expect(c.kind).toBe('camera');
    expect(c.projection).toBe('perspective');
    expect(c.position[0]).toBeCloseTo(3, 1);
    expect(c.position[1]).toBeCloseTo(0.5, 5);
    // at (3,0,0) the ring heads towards +z: the look-at point is ahead of it, at the same height
    expect(c.target[2]).toBeGreaterThan(c.position[2]);
    expect(c.target[1]).toBeCloseTo(0.5, 5);
  });

  it('can look at a fixed point instead; fov is passed on', async () => {
    const c = await cam({ look: 'point', lookX: 1, lookY: 2, lookZ: 3, fov: 70 }, ring, 1);
    expect(c.target).toEqual([1, 2, 3]);
    expect(c.fov).toBe(70);
  });

  it('flies along an open path and at its end still looks forward', async () => {
    const mid = await cam({ mode: 'once' }, rail, 2);
    expect(mid.position[2]).toBeCloseTo(0, 1);
    expect(mid.target[2]).toBeGreaterThan(mid.position[2]);
    const end = await cam({ mode: 'once', start: 1 }, rail, 0);
    expect(end.position[2]).toBeCloseTo(4, 1);
    expect(end.target[2]).toBeGreaterThan(end.position[2] - 1e-9);
    expect(Math.hypot(...end.target.map((v, i) => v - end.position[i]))).toBeGreaterThan(0.01);
  });

  it('looks back along the rail on the way back of a there-and-back trip', async () => {
    const c = await cam({}, rail, 3); // 3 s of 4: on the way back
    expect(c.target[2]).toBeLessThan(c.position[2]);
  });

  it('loops exactly with whole laps', async () => {
    const a = await cam({ laps: 3 }, ring, 0);
    const b = await cam({ laps: 3 }, ring, 4 - 1e-9);
    a.position.forEach((v, i) => expect(b.position[i]).toBeCloseTo(v, 2));
  });

  it('a wired Look at overrides Looks and aims at the object', async () => {
    const t = await harness();
    const c = (await t.run('path-camera', { look: 'point', lookX: 1 }, { path: ring as never, lookAt: { kind: 'motion', pos: [0, 2, 1], rot: [0, 0, 0] } as never }, { seconds: 1, project })).camera as unknown as CameraValue;
    expect(c.target).toEqual([0, 2, 1]);
  });
});
