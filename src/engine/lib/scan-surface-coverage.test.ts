import { describe, expect, it } from 'vitest';
import type { Vec3 } from './motion-math';
import { lookAtQuat } from './scan-coverage';
import { intrinsicsFromProjection, type ScanShot, type ScanSurface } from './scan-data';
import { SurfaceCoverage, buildSurfaceMesh, cellsOf, seesCell, surfaceAdvice } from './scan-surface-coverage';
import { projectionMatrix } from './xr-math';

const LENS: [number, number, number, number] = [1.9, 1.07, 0, 0];
const W = 1080;
const H = 1920;
const K = intrinsicsFromProjection(projectionMatrix(LENS), W, H);

/** A photo taken at `pos` looking at `target`. */
const shot = (pos: Vec3, target: Vec3): ScanShot => ({ asset: 'a', t: 0, pos, quat: lookAtQuat(pos, target), w: W, h: H, ...K, sharp: 1 });

/** A wall at x = 3 facing the middle of the room, 3 m wide and 2.5 m high. */
const WALL: ScanSurface = { kind: 'wall', n: [-1, 0, 0], d: -3, c: [3, 0, 0], u: [0, 0, 1], v: [0, 1, 0], ext: [-1.5, 1.5, 0, 2.5], source: 'depth', support: 500 };
const FLOOR: ScanSurface = { kind: 'floor', n: [0, 1, 0], d: 0, c: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], ext: [-2, 2, -2, 2], source: 'depth', support: 500 };

const cov = (surfaces: ScanSurface[], shots: ScanShot[] = []) => {
  const c = new SurfaceCoverage();
  c.setSurfaces(surfaces, shots);
  return c;
};
const seen = (c: SurfaceCoverage, kind = 'wall') => c.cells.filter((x) => x.kind === kind && x.state > 0).length;

describe('cells of a surface', () => {
  it('a 3 x 2.5 m wall is cut into cells of about 45 cm', () => {
    const cells = cellsOf([WALL]);
    expect(cells.length).toBe(7 * 6); // 3 / 0.45 = 6.7 -> 7 across, 2.5 / 0.45 = 5.6 -> 6 up
    for (const c of cells) {
      expect(c.c[0]).toBeCloseTo(3, 6); // on the wall
      expect(c.state).toBe(0);
    }
  });
  it('a floor with a list of cells has exactly those cells', () => {
    const floor: ScanSurface = { ...FLOOR, cells: [0, 0, 1, 0, 0, 1] };
    const cells = cellsOf([floor]);
    expect(cells.length).toBe(3);
    expect(cells[0].c[0]).toBeCloseTo(0.225, 6);
    expect(cells[1].c[0]).toBeCloseTo(0.675, 6);
  });
});

describe('what a photo has seen', () => {
  it('a wall cell in view of one photo is seen once', () => {
    const c = cov([WALL], [shot([0, 1.4, 0], [3, 1.2, 0])]);
    expect(seen(c)).toBeGreaterThan(8);
    expect(c.cells.every((x) => x.state <= 1)).toBe(true);
    expect(c.cells.some((x) => x.state === 1)).toBe(true);
  });

  it('from a second spot at least half a metre away it is done; from the same spot again it stays seen once', () => {
    const c = cov([WALL], [shot([0, 1.4, 0], [3, 1.2, 0])]);
    const once = c.cells.filter((x) => x.state === 1).length;
    c.addShot(shot([0.2, 1.4, 0.1], [3, 1.2, 0])); // a step of 22 cm: the same spot
    expect(c.cells.filter((x) => x.state === 2).length).toBe(0);
    expect(c.cells.filter((x) => x.state === 1).length).toBe(once);
    c.addShot(shot([0, 1.4, 1.0], [3, 1.2, 0.5]));
    expect(c.cells.filter((x) => x.state === 2).length).toBeGreaterThan(4);
  });

  it('a wall behind the phone is not seen', () => {
    const c = cov([WALL], [shot([0, 1.4, 0], [-3, 1.4, 0])]);
    expect(seen(c)).toBe(0);
  });

  it('a very flat angle shows nothing useful: looking along a wall from beside it is not seen', () => {
    const c = cov([WALL], [shot([2.9, 1.4, -3.2], [2.9, 1.4, 3])]);
    expect(c.cells.filter((x) => x.state > 0).length).toBe(0);
    expect(seesCell(shot([2.9, 1.4, -3.2], [3, 1.4, 0]), { c: [3, 1.4, 0], n: [-1, 0, 0] })).toBe(false);
  });

  it('too close (under 40 cm) or too far (over 6.5 m) is not seen', () => {
    const near = shot([2.7, 1.4, 0], [3, 1.4, 0]);
    expect(seesCell(near, { c: [3, 1.4, 0], n: [-1, 0, 0] })).toBe(false);
    const far = shot([-4, 1.4, 0], [3, 1.4, 0]);
    expect(seesCell(far, { c: [3, 1.4, 0], n: [-1, 0, 0] })).toBe(false);
    expect(seesCell(shot([0, 1.4, 0], [3, 1.4, 0]), { c: [3, 1.4, 0], n: [-1, 0, 0] })).toBe(true);
  });

  it('a floor cell is seen by a photo tilted down at it, not by one tilted up at the ceiling', () => {
    const down = cov([FLOOR], [shot([0, 1.4, 0], [0.5, 0, 0.8])]);
    const up = cov([FLOOR], [shot([0, 1.4, 0], [0.5, 4, 0.8])]);
    expect(seen(down, 'floor')).toBeGreaterThan(2);
    expect(seen(up, 'floor')).toBe(0);
  });

  it('sets of surfaces can change under the photos: the same photos are replayed on the new cells', () => {
    const shots = [shot([0, 1.4, 0], [3, 1.2, 0])];
    const c = cov([WALL], shots);
    const n = seen(c);
    c.setSurfaces([{ ...WALL, ext: [-1.5, 2.5, 0, 2.5] }], shots);
    expect(seen(c)).toBeGreaterThanOrEqual(n);
  });
});

describe('the readout line and the advice', () => {
  const room = (): SurfaceCoverage => cov([WALL, { ...WALL, n: [1, 0, 0], c: [-3, 0, 0], d: -3 }, FLOOR]);

  it('says only what was found, in plain words', () => {
    expect(cov([]).line()).toBe('');
    const c = cov([WALL, FLOOR], [shot([0, 1.4, 0], [3, 1.2, 0])]);
    expect(c.line()).toMatch(/^Walls \d+% · Floor \d+% seen$/);
    expect(c.line()).not.toMatch(/Ceiling/);
    const all = cov([WALL, FLOOR, { ...FLOOR, kind: 'ceiling', n: [0, -1, 0], c: [0, 2.6, 0] }]);
    expect(all.line()).toBe('Walls 0% · Floor 0% · Ceiling 0% seen');
  });

  it('names the part that is still red, by where it is round the phone', () => {
    const c = room();
    // looking along +x: the wall at x = 3 is ahead, the one at x = -3 is behind
    const look = (target: Vec3) => surfaceAdvice(c, [0, 1.4, 0], lookAtQuat([0, 1.4, 0], target));
    // everything is unseen: the biggest part is the floor (4 x 4 m)
    expect(look([3, 1.4, 0])).toMatch(/floor is still red/);
    const c2 = cov([WALL, { ...WALL, n: [1, 0, 0], c: [-3, 0, 0], d: -3 }]);
    expect(surfaceAdvice(c2, [0, 1.4, 0], lookAtQuat([0, 1.4, 0], [3, 1.4, 0]))).toMatch(/wall (ahead|behind you)/);
    // looking along +z: the wall at x = 3 is on the right (turning right from -z... heading east), the other on the left
    const q = lookAtQuat([0, 1.4, 0], [0, 1.4, 3]);
    const a = surfaceAdvice(cov([WALL], []), [0, 1.4, 0], q);
    expect(a).toMatch(/on your (left|right)/);
  });

  it('says the wall on the left when the red wall is on the left', () => {
    // facing north (-z): east (+x) is on the right, west (-x) on the left
    const west: ScanSurface = { ...WALL, n: [1, 0, 0], c: [-3, 0, 0], d: -3 };
    expect(surfaceAdvice(cov([west]), [0, 1.4, 0], lookAtQuat([0, 1.4, 0], [0, 1.4, -3]))).toMatch(/on your left/);
    expect(surfaceAdvice(cov([WALL]), [0, 1.4, 0], lookAtQuat([0, 1.4, 0], [0, 1.4, -3]))).toMatch(/on your right/);
  });

  it('says nothing when almost everything is seen', () => {
    const c = cov([WALL], [shot([0, 1.4, 0], [3, 1.2, 0]), shot([0, 1.4, 1.2], [3, 1.2, 0.6]), shot([0, 1.4, -1.2], [3, 1.2, -0.6])]);
    expect(c.unseenShare()).toBeLessThan(0.12);
    expect(surfaceAdvice(c, [0, 1.4, 0], lookAtQuat([0, 1.4, 0], [3, 1.2, 0]))).toBeNull();
  });

  it('counts the unseen cells in the current view (for an automatic photo)', () => {
    const c = cov([WALL]);
    const pose = { p: [0, 1.4, 0] as Vec3, q: lookAtQuat([0, 1.4, 0], [3, 1.2, 0]) };
    const v = c.inView(pose, LENS);
    expect(v.total).toBeGreaterThan(8);
    expect(v.unseen).toBe(v.total);
    c.addShot(shot([0, 1.4, 0], [3, 1.2, 0]));
    expect(c.inView(pose, LENS).unseen).toBeLessThan(2);
    expect(c.inView({ p: [0, 1.4, 0], q: lookAtQuat([0, 1.4, 0], [-3, 1.4, 0]) }, LENS).total).toBe(0);
  });
});

describe('the picture in the room', () => {
  it('red for not seen, amber once, only a green edge when done; a white band round the surface', () => {
    const wide: ScanSurface = { ...WALL, ext: [-4, 4, 0, 2.5] };
    const c = cov([wide], [shot([0, 1.4, 0], [3, 1.2, 0]), shot([0, 1.4, 1.0], [3, 1.2, 0.5])]);
    const m = buildSurfaceMesh(c);
    expect(m.tris.length % 21).toBe(0);
    expect(m.lines.length % 14).toBe(0);
    const cols = (a: Float32Array) => {
      const set = new Set<string>();
      for (let i = 0; i < a.length; i += 7) set.add([a[i + 3], a[i + 4], a[i + 5], a[i + 6]].map((x) => x.toFixed(2)).join(','));
      return set;
    };
    expect(cols(m.tris).size).toBeGreaterThanOrEqual(3); // red, amber, white band
    expect(cols(m.lines).size).toBeGreaterThanOrEqual(3); // red, amber, green edges
    // premultiplied: no channel above its alpha
    for (let i = 0; i < m.tris.length; i += 7) expect(Math.max(m.tris[i + 3], m.tris[i + 4], m.tris[i + 5])).toBeLessThanOrEqual(m.tris[i + 6] + 1e-6);
    // every vertex is on the room side of the wall, a hair off it
    for (let i = 0; i < m.tris.length; i += 7) expect(m.tris[i]).toBeCloseTo(3 - 0.015, 2);
  });
});
