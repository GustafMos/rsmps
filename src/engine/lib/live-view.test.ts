import { describe, expect, it } from 'vitest';
import type { CameraValue } from '../types';
import { LIVE_VIEWS_MAX, liveViews, publishView, reaim } from './live-view';

const cam: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 3, position: [0, 0, -6], target: [0, 0, -5], roll: 0, shift: [0, 0] };

describe('live view', () => {
  it('re-aim keeps position and direction and puts the target at the depth of the thing', () => {
    const r = reaim(cam, [2, 1, 0]);
    expect(r.position).toEqual([0, 0, -6]);
    expect(r.target).toEqual([0, 0, 0]);
    expect(r.orthoSize).toBe(3);
  });
  it('leaves the camera alone when the thing is behind it or right at it', () => {
    expect(reaim(cam, [0, 0, -9])).toBe(cam);
    expect(reaim(cam, [0, 0, -5.99])).toBe(cam);
  });
  it('a wired draw keeps the earlier own camera, and only a few paths are kept', () => {
    liveViews.clear();
    publishView('a', cam, [0, 0, 0]);
    publishView('a', null, [1, 0, 0]);
    expect(liveViews.get('a')).toEqual({ camera: cam, centre: [1, 0, 0] });
    for (let i = 0; i < LIVE_VIEWS_MAX + 5; i++) publishView(`p${i}`, cam, [0, 0, 0]);
    expect(liveViews.size).toBe(LIVE_VIEWS_MAX);
    expect(liveViews.has('a')).toBe(false);
  });
});
