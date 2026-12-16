import { describe, expect, it } from 'vitest';
import { boundsOf, edgeSegments, errorPx, fitOrbit, frameOf, markerAt, newPointId, orbitBy, panBy, pickOnModel, toScreen, worstPoint, zoomBy, SNAP_MOUSE } from './projectorView';
import { defaultFrontCamera } from '../../engine/lib/projector-guides';

// a unit cube
const V: number[] = [];
for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) V.push(x, y, z);
const E = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1]);
const picks = { edges: E, vertices: new Float32Array(V) };
const W = 800;
const H = 600;
const cam = fitOrbit([0, 0, 0], [1, 1, 1], W / H);

describe('projector pick view', () => {
  it('bounds and fit show the whole model', () => {
    expect(boundsOf(V)).toEqual({ min: [0, 0, 0], max: [1, 1, 1] });
    expect(boundsOf([])).toBeNull();
    for (let i = 0; i < V.length; i += 3) {
      const s = toScreen(cam, [V[i], V[i + 1], V[i + 2]], W, H)!;
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(W);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(H);
    }
  });

  it('the target sits in the middle of the picture; behind the camera is null', () => {
    const s = toScreen(cam, cam.target, W, H)!;
    expect(s.x).toBeCloseTo(W / 2, 3);
    expect(s.y).toBeCloseTo(H / 2, 3);
    expect(toScreen({ ...cam, dist: 1 }, [0.5, 0.5, 100], W, H)).toBeNull();
  });

  it('orbit, zoom and pan move the view; pitch is limited', () => {
    expect(orbitBy(cam, 100, 0, H).yaw).toBeLessThan(cam.yaw);
    expect(orbitBy(cam, 0, 1e6, H).pitch).toBeLessThan(Math.PI / 2);
    expect(zoomBy(cam, 0.5).dist).toBeCloseTo(cam.dist / 2, 6);
    const p = panBy(cam, 50, 0, H);
    const a = toScreen(p, cam.target, W, H)!;
    expect(a.x).toBeGreaterThan(W / 2 + 1); // the model follows the finger
  });

  it('a tap near a corner snaps to it, and prefers the nearer corner when two are about as close', () => {
    const c: [number, number, number] = [1, 1, 1];
    const s = toScreen(cam, c, W, H)!;
    const hit = pickOnModel(cam, picks, W, H, s.x + 3, s.y - 2, true, SNAP_MOUSE)!;
    expect(hit.kind).toBe('vertex');
    expect(hit.p).toEqual(c);
    expect(pickOnModel(cam, picks, W, H, 2, 2, true, SNAP_MOUSE)).toBeNull();
    // looking straight along z: the front and back corners of one column land on the same spot: the front one wins
    const straight = { yaw: 0, pitch: 0, dist: 6, target: [0.5, 0.5, 0.5] as [number, number, number] };
    const front = toScreen(straight, [1, 1, 1], W, H)!;
    const h2 = pickOnModel(straight, picks, W, H, front.x, front.y, true, SNAP_MOUSE)!;
    expect(h2.p).toEqual([1, 1, 1]);
  });

  it('without snap a tap lands on the nearest point of an edge, along the 3D edge', () => {
    const a = toScreen(cam, [0, 0, 0], W, H)!;
    const b = toScreen(cam, [1, 0, 0], W, H)!;
    const hit = pickOnModel(cam, picks, W, H, (a.x + b.x) / 2, (a.y + b.y) / 2, false, SNAP_MOUSE)!;
    expect(hit.kind).toBe('edge');
    // it must project back onto the tapped spot (perspective-correct)
    const back = toScreen(cam, hit.p, W, H)!;
    expect(back.x).toBeCloseTo((a.x + b.x) / 2, 0);
    expect(back.y).toBeCloseTo((a.y + b.y) / 2, 0);
  });

  it('edge segments are drawn for what is in front of the camera', () => {
    expect(edgeSegments(cam, E, W, H).length).toBe(16);
    expect(edgeSegments({ ...cam, dist: 0.001, yaw: 0, pitch: 0, target: [0.5, 0.5, 5] }, E, W, H).length).toBeLessThanOrEqual(16);
  });

  it('a new point starts where the projector camera puts it, inside the frame', () => {
    const front = defaultFrontCamera([0, 0, 0], [1, 1, 1], 30, 1920, 1080);
    const f = frameOf(front, [0.5, 0.5, 0.5], 1920, 1080);
    expect(f[0]).toBeGreaterThan(0.3);
    expect(f[0]).toBeLessThan(0.7);
    const far = frameOf(front, [500, 500, 0], 1920, 1080);
    expect(far[0]).toBeLessThanOrEqual(1);
    expect(far[1]).toBeGreaterThanOrEqual(0);
  });

  it('ids, markers, worst point and error scale', () => {
    expect(newPointId([])).toBe('p1');
    expect(newPointId(['p1', 'p3'])).toBe('p4');
    expect(markerAt([{ x: 10, y: 10 }, null, { x: 100, y: 100 }], 98, 101, 20)).toBe(2);
    expect(markerAt([{ x: 10, y: 10 }], 98, 101, 20)).toBe(-1);
    expect(worstPoint(true, 5, [1, 9, 2])).toBe(1);
    expect(worstPoint(true, 2, [1, 9, 2])).toBe(-1);
    expect(worstPoint(false, 9, [1, 9, 2])).toBe(-1);
    expect(errorPx(2, 960)).toBe(4);
  });
});
