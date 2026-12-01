import { describe, expect, it } from 'vitest';
import type { Quat, Vec3 } from './motion-math';
import { normalizeScan, emptyScan, type ScanSurface } from './scan-data';
import { SurfacePoints, SurfaceTracker, findSurfaces, mergeSurfaces, surfaceFromPlane, depthToWorld } from './scan-surfaces';

/** A small seeded generator so the "noise" is the same on every run. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}
const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 0.9;

/** Points on the inside of a room whose floor plan is `outline`, from y = 0 to `height`, with `noise` metres of error. */
function roomPoints(outline: [number, number][], height: number, o: { noise?: number; perM2?: number; seed?: number } = {}): SurfacePoints {
  const r = rng(o.seed ?? 3);
  const noise = o.noise ?? 0.015;
  const pts = new SurfacePoints();
  const dens = o.perM2 ?? 220;
  const xs = outline.map((p) => p[0]);
  const zs = outline.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, zi] = outline[i];
      const [xj, zj] = outline[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const n2 = Math.round((x1 - x0) * (z1 - z0) * dens);
  for (let i = 0; i < n2; i++) {
    const x = x0 + r() * (x1 - x0);
    const z = z0 + r() * (z1 - z0);
    if (!inside(x, z)) continue;
    pts.add(x + gauss(r) * noise, 0 + gauss(r) * noise, z + gauss(r) * noise);
    pts.add(x + gauss(r) * noise, height + gauss(r) * noise, z + gauss(r) * noise);
  }
  for (let e = 0; e < outline.length; e++) {
    const [ax, az] = outline[e];
    const [bx, bz] = outline[(e + 1) % outline.length];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.round(len * height * dens);
    for (let i = 0; i < n; i++) {
      const t = r();
      pts.add(ax + (bx - ax) * t + gauss(r) * noise, r() * height, az + (bz - az) * t + gauss(r) * noise);
    }
  }
  // the phone stood in the middle at head height
  for (let i = 0; i < 20; i++) pts.noteViewer([(x0 + x1) / 2 + (r() - 0.5) * 0.4, 1.4 + (r() - 0.5) * 0.1, (z0 + z1) / 2]);
  return pts;
}

const BOX: [number, number][] = [[-2.5, -2], [2.5, -2], [2.5, 2], [-2.5, 2]];
const LROOM: [number, number][] = [[-3, -2], [3, -2], [3, 0.5], [0.5, 0.5], [0.5, 3], [-3, 3]];
const kinds = (s: ScanSurface[]) => s.map((x) => x.kind).sort();

describe('finding floor, walls and ceiling in a cloud of points', () => {
  it('a box room with noise: one floor, one ceiling, four walls, labelled right', () => {
    const s = findSurfaces(roomPoints(BOX, 2.6));
    expect(kinds(s)).toEqual(['ceiling', 'floor', 'wall', 'wall', 'wall', 'wall']);
    const floor = s.find((x) => x.kind === 'floor')!;
    const ceiling = s.find((x) => x.kind === 'ceiling')!;
    expect(floor.c[1]).toBeCloseTo(0, 1);
    expect(floor.n).toEqual([0, 1, 0]);
    expect(ceiling.c[1]).toBeCloseTo(2.6, 1);
    expect(ceiling.n).toEqual([0, -1, 0]);
    // each wall stands on the floor, as high as the ceiling, faces into the room and lies on one of the four sides
    const sides = new Set<string>();
    for (const w of s.filter((x) => x.kind === 'wall')) {
      expect(w.c[1]).toBeCloseTo(0, 1);
      expect(w.ext[3]).toBeGreaterThan(2.3);
      expect(w.ext[3]).toBeLessThan(2.8);
      expect(w.ext[1] - w.ext[0]).toBeGreaterThan(3.5);
      // the middle of the room (0, 0) is on the side the normal points to: n . 0 - d < 0 means d > 0
      expect(w.d).toBeLessThan(0);
      sides.add(`${Math.round(w.n[0])},${Math.round(w.n[2])}`);
    }
    expect([...sides].sort()).toEqual(['-1,0', '0,-1', '0,1', '1,0']);
    // the floor's cells cover the room: 5 x 4 m of 0.45 m cells is about 99
    expect(floor.cells!.length / 2).toBeGreaterThan(80);
    expect(floor.cells!.length / 2).toBeLessThan(130);
  });

  it('an L-shaped room finds more than four walls', () => {
    const s = findSurfaces(roomPoints(LROOM, 2.5, { perM2: 260 }));
    expect(s.filter((x) => x.kind === 'wall').length).toBeGreaterThanOrEqual(5);
    expect(s.filter((x) => x.kind === 'floor').length).toBe(1);
    expect(s.filter((x) => x.kind === 'ceiling').length).toBe(1);
  });

  it('the floor of an L keeps the L: the missing corner has no cells', () => {
    const s = findSurfaces(roomPoints(LROOM, 2.5, { perM2: 260 }));
    const floor = s.find((x) => x.kind === 'floor')!;
    const has = (x: number, z: number) => {
      const ix = Math.floor(x / 0.45);
      const iz = Math.floor(z / 0.45);
      for (let i = 0; i < floor.cells!.length; i += 2) if (floor.cells![i] === ix && floor.cells![i + 1] === iz) return true;
      return false;
    };
    expect(has(-2, 2)).toBe(true);
    expect(has(2, -1)).toBe(true);
    expect(has(2, 2)).toBe(false); // outside the L
  });

  it('too few points find nothing', () => {
    const pts = new SurfacePoints();
    const r = rng(9);
    for (let i = 0; i < 100; i++) pts.add(r() * 2, r() * 2, r() * 2);
    pts.noteViewer([1, 1.4, 1]);
    expect(findSurfaces(pts)).toEqual([]);
  });

  it('a little patch of floor and one short wall is not a room', () => {
    const pts = new SurfacePoints();
    const r = rng(2);
    for (let i = 0; i < 400; i++) pts.add(r() * 0.5, 0, r() * 0.5); // 50 cm of floor
    for (let i = 0; i < 120; i++) pts.add(r() * 0.4, 0.8 + r() * 0.8, -1); // 40 cm of wall
    pts.noteViewer([0, 1.4, 0]);
    expect(findSurfaces(pts).filter((x) => x.kind !== 'floor')).toEqual([]);
  });

  it('a table top below the phone is not the floor once the real floor is there', () => {
    const pts = roomPoints(BOX, 2.6);
    const r = rng(5);
    for (let i = 0; i < 300; i++) pts.add(-1 + r() * 1.2, 0.75, -1 + r() * 1.2); // a table 75 cm high
    const floor = findSurfaces(pts).find((x) => x.kind === 'floor')!;
    expect(floor.c[1]).toBeCloseTo(0, 1);
  });

  it('a sphere of points round the phone (a flat depth reading) does not make a floor or a ceiling', () => {
    const pts = new SurfacePoints();
    const r = rng(4);
    for (let i = 0; i < 3000; i++) {
      const a = r() * 2 * Math.PI;
      const e = (r() - 0.5) * 1.2;
      pts.add(1.2 * Math.cos(a) * Math.cos(e), 1.4 + 1.2 * Math.sin(e), 1.2 * Math.sin(a) * Math.cos(e));
    }
    for (let i = 0; i < 10; i++) pts.noteViewer([0, 1.4, 0]);
    expect(findSurfaces(pts).filter((x) => x.kind !== 'wall')).toEqual([]);
  });

  it('is the same every time for the same cloud (seeded)', () => {
    const a = findSurfaces(roomPoints(BOX, 2.6));
    const b = findSurfaces(roomPoints(BOX, 2.6));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('is fast enough to run a few times a second on a phone (a full room well under 150 ms here)', () => {
    const pts = roomPoints(BOX, 2.6, { perM2: 400 });
    expect(pts.n).toBeGreaterThan(3000);
    findSurfaces(pts); // warm up
    const t = performance.now();
    findSurfaces(pts);
    expect(performance.now() - t).toBeLessThan(150);
  });
});

describe('holding surfaces steady (tracker)', () => {
  const found = () => findSurfaces(roomPoints(BOX, 2.6));
  it('shows a surface only after two matching fits, and drops it after three misses', () => {
    const t = new SurfaceTracker();
    t.update(found());
    expect(t.confirmed()).toEqual([]);
    t.update(found());
    expect(kinds(t.confirmed())).toEqual(['ceiling', 'floor', 'wall', 'wall', 'wall', 'wall']);
    t.update([]);
    t.update([]);
    expect(t.confirmed().length).toBe(6);
    t.update([]);
    expect(t.confirmed()).toEqual([]);
  });
  it('a floor found at another height replaces the old floor at once', () => {
    const t = new SurfaceTracker();
    const a = found();
    t.update(a);
    t.update(a);
    const raised = a.map((s) => (s.kind === 'floor' ? { ...s, d: s.d + 0.5, c: [s.c[0], s.c[1] + 0.5, s.c[2]] as Vec3 } : s));
    t.update(raised);
    expect(t.confirmed().filter((s) => s.kind === 'floor').length).toBe(0); // the new one is not confirmed yet, the old one is gone
    t.update(raised);
    const floors = t.confirmed().filter((s) => s.kind === 'floor');
    expect(floors.length).toBe(1);
    expect(floors[0].c[1]).toBeCloseTo(0.5, 1);
  });
  it('a surface that is never seen twice in a row never shows', () => {
    const t = new SurfaceTracker();
    t.update(found());
    t.update([]);
    t.update(found());
    t.update([]);
    expect(t.confirmed()).toEqual([]);
  });
});

describe("the phone's own planes", () => {
  const ref = { minY: 1.2, maxY: 1.6, cx: 0, cz: 0 };
  const q0: Quat = [0, 0, 0, 1];
  const rect = (hx: number, hz: number): [number, number][] => [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  it('a big horizontal plane well below the phone is the floor, one above it the ceiling, one at table height nothing', () => {
    const floor = surfaceFromPlane({ orientation: 'horizontal', p: [0, 0, 0], q: q0, polygon: rect(2, 1.5) }, ref)!;
    expect(floor.kind).toBe('floor');
    expect(floor.source).toBe('device');
    expect(floor.cells!.length / 2).toBeGreaterThan(30);
    expect(surfaceFromPlane({ orientation: 'horizontal', p: [0, 2.5, 0], q: q0, polygon: rect(2, 1.5) }, ref)!.kind).toBe('ceiling');
    expect(surfaceFromPlane({ orientation: 'horizontal', p: [0, 0.75, 0], q: q0, polygon: rect(0.5, 0.5) }, ref)).toBeNull();
    expect(surfaceFromPlane({ orientation: 'horizontal', label: 'floor', p: [0, 0.9, 0], q: q0, polygon: rect(1, 1) }, ref)!.kind).toBe('floor');
  });
  it('a vertical plane is a wall facing the middle of the room, with the height of its polygon', () => {
    const s = Math.SQRT1_2;
    const q: Quat = [0, 0, -s, s]; // turns the plane's +Y (its normal) to +X: the plane stands on edge
    const w = surfaceFromPlane({ orientation: 'vertical', p: [-2.5, 1.2, 0], q, polygon: rect(1.5, 1.2) }, ref)!;
    expect(w.kind).toBe('wall');
    expect(w.n[0]).toBeGreaterThan(0.9); // faces +X, towards the phone at 0
    expect(w.ext[3]).toBeGreaterThan(2);
    expect(w.ext[1] - w.ext[0]).toBeGreaterThan(2.3);
    expect(w.ext[1] - w.ext[0]).toBeLessThan(2.5);
  });
  it("merging keeps the phone's plane and adds only the fitted surfaces it lacks", () => {
    const fitted = findSurfaces(roomPoints(BOX, 2.6));
    const dev = surfaceFromPlane({ orientation: 'horizontal', label: 'floor', p: [0, 0, 0], q: q0, polygon: rect(2.5, 2) }, ref)!;
    const m = mergeSurfaces([dev], fitted);
    expect(m.filter((x) => x.kind === 'floor').length).toBe(1);
    expect(m.find((x) => x.kind === 'floor')!.source).toBe('device');
    expect(m.length).toBe(fitted.length);
  });
});

describe('depth to points', () => {
  it('a flat 2 m depth picture looking straight ahead gives points on a plane 2 m in front', () => {
    const depth = { width: 4, height: 3, rawValueToMeters: 0.001, normDepthBufferFromNormView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], data: new Uint16Array(12).fill(2000) };
    const pts: Vec3[] = [];
    depthToWorld(depth, { p: [1, 1.4, 0], q: [0, 0, 0, 1] }, [1.9, 1.07, 0, 0], 1, (x, y, z) => pts.push([x, y, z]));
    expect(pts.length).toBe(12);
    for (const p of pts) expect(p[2]).toBeCloseTo(-2, 5);
    expect(Math.max(...pts.map((p) => p[0]))).toBeGreaterThan(1);
    expect(Math.min(...pts.map((p) => p[0]))).toBeLessThan(1);
  });
});

describe('surfaces in the stored scan', () => {
  it('survive normalising; bad ones are dropped', () => {
    const s = findSurfaces(roomPoints(BOX, 2.6));
    const raw = { ...emptyScan(), mode: 'room', surfaces: [...s, { kind: 'roof', n: [0, 1, 0] }, null] };
    const n = normalizeScan(JSON.parse(JSON.stringify(raw)));
    expect(n.surfaces!.length).toBe(s.length);
    expect(kinds(n.surfaces!)).toEqual(kinds(s));
    expect(normalizeScan({ ...emptyScan(), surfaces: [{ kind: 'wall' }] }).surfaces).toBeUndefined();
  });
});
