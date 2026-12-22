import { describe, expect, it } from 'vitest';
import { cameraProjector, cameraRays, spinCamera } from '../../engine/lib/node-camera';
import type { CameraValue } from '../../engine/types';
import { DEFAULT_WORK_CAMERA, lookBy, orbitBy, orbitOf, viewControls, zoomBy, zoomLens } from './orbitView';

const cam: CameraValue = { ...DEFAULT_WORK_CAMERA, position: [1, 2, -5], target: [0.5, 0, 0], roll: 12, shift: [0.1, -0.2] };
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe('node camera', () => {
  for (const projection of ['perspective', 'orthographic'] as const)
    it(`rays and projector agree (${projection}, lens shift and roll)`, () => {
      const c = { ...cam, projection };
      const rays = cameraRays(c, 90, 160);
      const project = cameraProjector(c, 90, 160);
      for (const [sx, sy] of [[0, 0], [1, 1], [-0.5, 0.25]]) {
        const side = rays.right.map((v, i) => v * sx + rays.up[i] * sy);
        const p = rays.origin.map((v, i) => v + (rays.ortho ? side[i] + rays.forward[i] * 3 : (rays.forward[i] + side[i]) * 3)) as [number, number, number];
        const at = project(p);
        expect(at.x).toBeCloseTo((sx * 90) / 2 / 160, 6);
        expect(at.y).toBeCloseTo(-sy / 2, 6);
        expect(at.depth).toBeGreaterThan(0);
      }
    });

  it('a lens that is neither perspective nor orthographic is said to be so', () => {
    expect(cameraRays({ ...cam, projection: 'fisheye', fov: 300 }, 16, 9).other).toBe(true);
    expect(cameraRays(cam, 16, 9).other).toBe(false);
  });

  it('spin changes the height about the target, then turns position and target about the upright axis', () => {
    expect(spinCamera(cam, 0, 0)).toEqual(cam);
    expect(spinCamera(cam, 720, 0)).toEqual(cam);
    const up = spinCamera(cam, 0, 10);
    expect(up.target).toEqual(cam.target);
    expect(orbitOf(up).elevation).toBeCloseTo(orbitOf(cam).elevation + 10, 6);
    const turned = spinCamera(cam, 90, 0);
    close(turned.target, [0, 0, 0.5]);
    close(turned.position, [5, 2, 1]);
    // about a camera that looks at the origin it is the same as orbiting
    const front = { ...DEFAULT_WORK_CAMERA };
    close(spinCamera(front, 30, 5).position, orbitBy(front, 30, 5).position);
  });
});

describe('looking around from inside', () => {
  const inside: CameraValue = { ...DEFAULT_WORK_CAMERA, position: [0, 0, 0], target: [0, 0, 1], fov: 60 };

  it('lookBy turns about the camera', () => {
    const right = lookBy(inside, 90, 0);
    expect(right.position).toEqual(inside.position);
    close(right.target, [1, 0, 0]);
    close(lookBy(inside, 0, 45).target, [0, Math.SQRT1_2, Math.SQRT1_2]);
    expect(lookBy(inside, 0, 200).target[1]).toBeCloseTo(Math.sin((87 * Math.PI) / 180), 6);
  });

  it('looking straight up or down, a sideways drag turns the picture and a drag toward the horizon leaves the pole', () => {
    for (const s of [1, -1]) {
      const pole: CameraValue = { ...inside, target: [0, s, 0] };
      const turned = lookBy(pole, 30, 0);
      expect(turned.target[1]).toBeCloseTo(s, 6);
      expect(turned.roll).toBeCloseTo(s * 30, 6);
      const off = lookBy(turned, 0, -s * 10);
      expect(off.roll).toBe(0);
      // and the heading is the one that was turned to
      expect((Math.atan2(off.target[0], off.target[2]) * 180) / Math.PI).toBeCloseTo(30, 4);
    }
  });

  it('zoomLens narrows and widens the lens, within 5 to 150 degrees, without moving', () => {
    expect(zoomLens(inside, 2).fov).toBeCloseTo((2 * Math.atan(Math.tan(Math.PI / 6) / 2) * 180) / Math.PI, 6);
    expect(zoomLens(inside, 2).position).toEqual(inside.position);
    expect(zoomLens(inside, 100).fov).toBeGreaterThanOrEqual(5);
    expect(zoomLens(inside, 0.001).fov).toBeLessThanOrEqual(150);
  });

  it('the chooser gives orbit, pan and dolly outside, turning and lens inside', () => {
    const out = viewControls(false);
    expect(out.drag(cam, 10, 0, false, 500)).toEqual(orbitBy(cam, -3.5, 0));
    expect(out.drag(cam, 10, 0, true, 500).target).not.toEqual(cam.target);
    expect(out.zoom(cam, 2)).toEqual(zoomBy(cam, 2));
    const in_ = viewControls(true);
    expect(in_.drag(inside, 10, 0, false, 500).target[0]).toBeLessThan(0); // drag right: look left, so the picture moves right
    expect(in_.drag(inside, 0, 10, false, 500).target[1]).toBeGreaterThan(0); // drag down: look up
    expect(in_.zoom(inside, 2)).toEqual(zoomLens(inside, 2));
  });
});
