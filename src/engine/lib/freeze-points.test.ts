import { describe, expect, it } from 'vitest';
import type { CameraValue } from '../types';
import { capturePoints, fitInverseDepth, keepSamples, packCatch, pixelRay, roomToPixel, sampleStep, undoLens, unpackCatch, type CaptureInput, type DepthMap } from './freeze-points';
import { mulberry32 } from './prng';
import { viewSetup } from './splat-math';

const W = 320;
const H = 240;
const cam = (o: Partial<CameraValue> = {}): CameraValue => ({
  kind: 'camera', projection: 'perspective', fov: 50, orthoSize: 2, position: [0.7, 1.5, -4], target: [0, 0.9, 0], roll: 4, shift: [0.03, -0.02], ...o,
});

type V = [number, number, number];
const dist = (a: ArrayLike<number>, i: number, b: V) => Math.hypot(a[i * 3] - b[0], a[i * 3 + 1] - b[1], a[i * 3 + 2] - b[2]);

/** A grid of sample pixels over the middle of the frame, each with its ray (through the same maths the capture uses). */
function grid(camera: CameraValue, step = 4) {
  const view = viewSetup(camera, W, H);
  const k = camera.lensK ?? 0;
  const px: number[] = [];
  const py: number[] = [];
  for (let y = 70; y < 200; y += step) for (let x = 100; x < 220; x += step) { px.push(x + 0.5); py.push(y + 0.5); }
  const rays = px.map((x, i) => pixelRay(view, k, x, py[i]));
  return { view, k, px: Float32Array.from(px), py: Float32Array.from(py), rays, n: px.length };
}
const colours = (n: number) => Float32Array.from({ length: n * 4 }, (_, i) => ((i * 37) % 255) / 255);

function base(camera: CameraValue, g: ReturnType<typeof grid>, over: Partial<CaptureInput>): CaptureInput {
  return { camera, width: W, height: H, px: g.px, py: g.py, color: colours(g.n), step: 4, depth: null, ...over };
}
/** Largest error of the points against the truth, as a share of the distance from the camera. */
function worst(P: Float32Array, truth: V[], g: ReturnType<typeof grid>): number {
  let w = 0;
  for (let i = 0; i < truth.length; i++) w = Math.max(w, dist(P, i, truth[i]) / Math.hypot(truth[i][0] - g.view.pos[0], truth[i][1] - g.view.pos[1], truth[i][2] - g.view.pos[2]));
  return w;
}
/** The truth: a lumpy surface, each sample's distance along its ray chosen by `t`. */
const lumpy = (i: number, n: number) => 3.6 + 0.5 * Math.sin(i * 0.37) + 0.3 * Math.cos((i * 7) % n * 0.2);
const at = (g: ReturnType<typeof grid>, i: number, t: number): V => [g.rays[i].o[0] + t * g.rays[i].dir[0], g.rays[i].o[1] + t * g.rays[i].dir[1], g.rays[i].o[2] + t * g.rays[i].dir[2]];

describe('rays', () => {
  it('a pixel goes to a ray and a room point back to the same pixel, with and without lens bend', () => {
    for (const lensK of [undefined, -0.08, 0.05]) {
      const c = cam({ lensK });
      const g = grid(c, 10);
      for (let i = 0; i < g.n; i++) {
        const p = at(g, i, 3.3);
        const back = roomToPixel(g.view, g.k, p)!;
        expect(Math.abs(back.px - g.px[i])).toBeLessThan(0.01);
        expect(Math.abs(back.py - g.py[i])).toBeLessThan(0.01);
        expect(back.dist).toBeCloseTo(3.3, 4);
      }
    }
  });
  it('undoes the lens bend', () => {
    const [x, y] = undoLens(0.3 * (1 - 0.1 * 0.13), 0.2 * (1 - 0.1 * 0.13), -0.1);
    expect(Math.hypot(x - 0.3, y - 0.2)).toBeLessThan(2e-4);
  });
  it('the centre pixel looks along the camera axis (no shift)', () => {
    const c = cam({ roll: 0, shift: [0, 0] });
    const r = pixelRay(viewSetup(c, W, H), 0, W / 2, H / 2);
    const f = viewSetup(c, W, H).fwd;
    expect(r.dir[0]).toBeCloseTo(f[0], 6);
    expect(r.dir[2]).toBeCloseTo(f[2], 6);
  });
});

describe('capture: where the points land', () => {
  it('A: depth in room units is exact (also through a bent lens)', () => {
    for (const lensK of [undefined, -0.1]) {
      const c = cam({ lensK });
      const g = grid(c);
      const t = Array.from({ length: g.n }, (_, i) => lumpy(i, g.n));
      const out = capturePoints(base(c, g, { depth: Float32Array.from(t), depthKind: 'room', trim: 0 }));
      expect(out.how).toBe('room-depth');
      expect(out.count).toBe(g.n);
      expect(worst(out.P, t.map((v, i) => at(g, i, v)), g)).toBeLessThan(0.01);
    }
  });

  it('B1: relative depth plus spots the camera saw: the line 1/t = a d + b puts points on the truth', () => {
    const c = cam({ lensK: -0.05 });
    const g = grid(c);
    const a = 0.35, b = 0.08;
    const t = Array.from({ length: g.n }, (_, i) => 3.2 + 1.6 * ((i * 13) % g.n) / g.n);
    // white = near: d = (1/t - b) / a
    const depth = Float32Array.from(t, (v) => (1 / v - b) / a);
    // the whole depth picture: depth at every pixel of the 64x48 read-back, from a smooth room of known distances
    const map: DepthMap = { width: 64, height: 48, data: new Float32Array(64 * 48) };
    const view = viewSetup(c, W, H);
    const known: number[] = [];
    const rnd = mulberry32(5);
    for (let j = 0; j < 48; j++) for (let i = 0; i < 64; i++) {
      const r = pixelRay(view, c.lensK ?? 0, ((i + 0.5) / 64) * W, ((j + 0.5) / 48) * H);
      const tt = 5 + 2 * Math.sin(i * 0.2) * Math.cos(j * 0.15);
      map.data[j * 48 * 0 + j * 64 + i] = (1 / tt - b) / a;
      if (rnd() < 0.2) known.push(r.o[0] + tt * r.dir[0], r.o[1] + tt * r.dir[1], r.o[2] + tt * r.dir[2]);
    }
    const out = capturePoints(base(c, g, { depth, depthMap: map, known: Float32Array.from(known), trim: 0 }));
    expect(out.how).toBe('known-spots');
    expect(out.fit!.a).toBeCloseTo(a, 2);
    expect(out.fit!.b).toBeCloseTo(b, 2);
    expect(worst(out.P, t.map((v, i) => at(g, i, v)), g)).toBeLessThan(0.01);
  });

  it('B2: with the floor known, the thing stands where its lowest rows meet the floor (zero relief, 1% of truth)', () => {
    const c = cam({ ground: 0, lensK: undefined });
    const g = grid(c);
    // flat depth: every sample at the contact distance t0 (the median of the lowest rows' floor hits)
    const out = capturePoints(base(c, g, { depth: new Float32Array(g.n).fill(0.5), trim: 0 }));
    expect(out.how).toBe('floor');
    // all points on one sphere around the camera, and the lowest ones touch the floor
    const r0 = dist(out.P, 0, g.view.pos as V);
    let lowest = Infinity;
    for (let i = 0; i < out.count; i++) {
      expect(Math.abs(dist(out.P, i, g.view.pos as V) - r0) / r0).toBeLessThan(0.001);
      lowest = Math.min(lowest, out.P[i * 3 + 1]);
    }
    expect(Math.abs(lowest)).toBeLessThan(0.05);
  });

  it('B2: nearer depth values come out nearer to the camera', () => {
    const c = cam({ ground: 0 });
    const g = grid(c);
    const d = Float32Array.from({ length: g.n }, (_, i) => (i % 2 ? 0.7 : 0.4));
    const out = capturePoints(base(c, g, { depth: d, trim: 0 }));
    const near: number[] = [], far: number[] = [];
    for (let i = 0; i < out.count; i++) (d[i] > 0.5 ? near : far).push(dist(out.P, i, g.view.pos as V));
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(avg(near)).toBeLessThan(avg(far));
  });

  it('B3: nothing known: the thing sits `distance` away along the rays', () => {
    const c = cam();
    const g = grid(c);
    const out = capturePoints(base(c, g, { depth: new Float32Array(g.n).fill(0.5), distance: 5, trim: 0 }));
    expect(out.how).toBe('distance');
    expect(worst(out.P, Array.from({ length: g.n }, (_, i) => at(g, i, 5)), g)).toBeLessThan(0.001);
  });

  it('C: no depth: a flat cut-out facing the camera (one distance along the view axis)', () => {
    const c = cam({ roll: 0 });
    const g = grid(c);
    const out = capturePoints(base(c, g, { distance: 4.5 }));
    expect(out.flat).toBe(true);
    const v = g.view;
    for (let i = 0; i < out.count; i++) {
      const z = (out.P[i * 3] - v.pos[0]) * v.fwd[0] + (out.P[i * 3 + 1] - v.pos[1]) * v.fwd[1] + (out.P[i * 3 + 2] - v.pos[2]) * v.fwd[2];
      expect(Math.abs(z - 4.5) / 4.5).toBeLessThan(0.001);
    }
  });

  it('C: with the floor known the flat cut-out stands where it touches the floor', () => {
    const c = cam({ ground: 0 });
    const g = grid(c);
    const out = capturePoints(base(c, g, {}));
    expect(out.how).toBe('floor');
    let lowest = Infinity;
    for (let i = 0; i < out.count; i++) lowest = Math.min(lowest, out.P[i * 3 + 1]);
    expect(Math.abs(lowest)).toBeLessThan(0.05);
  });

  it('an orthographic camera gives parallel rays', () => {
    const c = cam({ projection: 'orthographic', orthoSize: 4, roll: 0, shift: [0, 0], position: [0, 1, -6], target: [0, 1, 0] });
    const g = grid(c);
    const t = Array.from({ length: g.n }, () => 5);
    const out = capturePoints(base(c, g, { depth: Float32Array.from(t), depthKind: 'room', trim: 0 }));
    for (let i = 0; i < out.count; i++) expect(out.P[i * 3 + 2]).toBeCloseTo(-1, 4);
    // the picture spans orthoSize in height: pixel to room is linear
    expect(Math.abs(out.P[1] - out.P[3 * 300 + 1])).toBeGreaterThan(0.1);
  });

  it('cube size is the gap to the neighbour at that distance', () => {
    const c = cam({ roll: 0, shift: [0, 0] });
    const g = grid(c);
    const out = capturePoints(base(c, g, { depth: new Float32Array(g.n).fill(4), depthKind: 'room', trim: 0 }));
    // two neighbours in a row are `size` apart (within the lens-free perspective: close to the sample step at that distance)
    const gap = Math.hypot(out.P[0] - out.P[3], out.P[1] - out.P[4], out.P[2] - out.P[5]);
    expect(Math.abs(gap - out.size[0]) / out.size[0]).toBeLessThan(0.1);
  });
});

describe('trim', () => {
  it('drops samples far behind the thing and keeps the rest; more trim drops more', () => {
    const c = cam();
    const g = grid(c);
    const t = Array.from({ length: g.n }, (_, i) => (i % 25 === 0 ? 9 : 3.5 + 0.1 * Math.sin(i)));
    const run = (trim: number) => capturePoints(base(c, g, { depth: Float32Array.from(t), depthKind: 'room', trim })).count;
    const strays = t.filter((v) => v === 9).length;
    expect(run(0.5)).toBeLessThanOrEqual(g.n - strays);
    expect(run(0.5)).toBeGreaterThan(g.n - strays - 30);
    expect(run(0)).toBe(g.n); // trim 0 = off
    expect(run(1)).toBeLessThanOrEqual(run(0.5));
    expect(run(0.1)).toBeGreaterThanOrEqual(run(0.5));
  });
});

describe('trim keeps a far arm', () => {
  it('samples at a different depth but within half the width of the thing survive trim', () => {
    const c = cam();
    const g = grid(c);
    // a tight core at 3.5 and a quarter of the samples 0.35 closer: a reaching arm, inside half the thing's width
    const t = Array.from({ length: g.n }, (_, i) => (i % 4 === 0 ? 3.15 : 3.5 + 0.005 * Math.sin(i)));
    const out = capturePoints(base(c, g, { depth: Float32Array.from(t), depthKind: 'room', trim: 1 }));
    expect(out.count).toBeGreaterThan(g.n * 0.95);
  });
});

describe('robust fit', () => {
  it('finds the line when 30 % of the spots are wrong', () => {
    const rnd = mulberry32(9);
    const a = 0.4, b = 0.05;
    const d: number[] = [], inv: number[] = [];
    for (let i = 0; i < 300; i++) {
      const x = rnd();
      d.push(x);
      inv.push(i % 10 < 3 ? 0.05 + rnd() * 0.5 : a * x + b + (rnd() - 0.5) * 0.002);
    }
    const f = fitInverseDepth(d, inv)!;
    expect(f).not.toBeNull();
    expect(f.a).toBeCloseTo(a, 1);
    expect(Math.abs(f.a - a) / a).toBeLessThan(0.03);
    expect(Math.abs(f.b - b)).toBeLessThan(0.01);
    expect(f.inliers).toBeGreaterThan(190);
  });
  it('gives up with too few agreeing spots or a falling line', () => {
    const rnd = mulberry32(2);
    expect(fitInverseDepth([0.1, 0.5, 0.9], [0.2, 0.3, 0.4])).toBeNull();
    const d = Array.from({ length: 40 }, () => rnd());
    expect(fitInverseDepth(d, d.map((x) => 0.5 - 0.3 * x))).toBeNull();
    expect(fitInverseDepth(d, d.map(() => rnd()))).toBeNull();
  });
});

describe('choosing samples', () => {
  it('the step makes about `detail` samples', () => {
    expect(Math.round(10000 / sampleStep(10000, 2500) ** 2)).toBe(2500);
    expect(sampleStep(100, 20000)).toBe(1);
  });
  it('erodes the mask by one sample', () => {
    const m = new Float32Array(25).fill(0);
    for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) m[y * 5 + x] = 1;
    const k = keepSamples(m, 5, 5);
    expect(Array.from(k).reduce((x, y) => x + y, 0)).toBe(1);
    expect(k[12]).toBe(1);
  });
});

describe('a catch on disk', () => {
  it('round-trips within one 16-bit step, colours within one 8-bit step, 10 bytes a point', () => {
    const c = cam({ lensK: -0.04 });
    const g = grid(c);
    const t = Array.from({ length: g.n }, (_, i) => lumpy(i, g.n));
    const out = capturePoints(base(c, g, { depth: Float32Array.from(t), depthKind: 'room', trim: 0 }));
    const bytes = packCatch(out);
    expect(bytes.length).toBe(48 + out.count * 10);
    const back = unpackCatch(bytes)!;
    expect(back.count).toBe(out.count);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < out.count; i++) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], out.P[i * 3 + a]); max[a] = Math.max(max[a], out.P[i * 3 + a]); }
    for (let i = 0; i < out.count; i++) {
      for (let a = 0; a < 3; a++) expect(Math.abs(back.P[i * 3 + a] - out.P[i * 3 + a])).toBeLessThanOrEqual((max[a] - min[a]) / 65535 + 1e-6);
      for (let k = 0; k < 4; k++) expect(Math.abs(back.Cd[i * 4 + k] - out.Cd[i * 4 + k])).toBeLessThanOrEqual(1 / 255 + 1e-6);
      expect(Math.abs(back.size[i] - out.size[i]) / out.size[i]).toBeLessThan(0.001);
    }
    expect(back.cameraPosition).toEqual(out.cameraPosition.map((v) => Math.fround(v)));
  });
  it('refuses bytes that are not a catch, and keeps an empty one', () => {
    expect(unpackCatch(new Uint8Array(10))).toBeNull();
    expect(unpackCatch(new Uint8Array(64))).toBeNull();
    const e = capturePoints({ camera: cam(), width: W, height: H, px: new Float32Array(0), py: new Float32Array(0), color: new Float32Array(0), step: 4, depth: null });
    expect(unpackCatch(packCatch(e))!.count).toBe(0);
  });
});

describe('known height', () => {
  const H_TRUE = 1.8;
  const D = 5;
  type Scene = { camera: CameraValue; input: (over?: Partial<CaptureInput>) => CaptureInput; view: ReturnType<typeof viewSetup> };
  /**
   * A person of height H_TRUE: an upright oval standing `D` away (horizontally) from the camera, `side` metres off its middle, rasterised on
   * the sample grid through the camera and eroded like the node's mask. `relief` adds a bulge towards the camera to a relative depth.
   */
  function person(camera: CameraValue, side = 0, relief = 0): Scene {
    const view = viewSetup(camera, W, H);
    const k = camera.lensK ?? 0;
    const flat = Math.hypot(view.fwd[0], view.fwd[2]);
    const f: V = [view.fwd[0] / flat, 0, view.fwd[2] / flat];
    const r: V = [-f[2], 0, f[0]];
    const mid: V = [view.pos[0] + D * f[0] + side * r[0], view.pos[1] + D * view.fwd[1] / flat, view.pos[2] + D * f[2] + side * r[2]];
    const step = 1;
    const mask = new Float32Array(W * H);
    const bulge = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ray = pixelRay(view, k, x + 0.5, y + 0.5);
      const den = ray.dir[0] * f[0] + ray.dir[2] * f[2];
      const t = (D - 0) / den;
      const u = (ray.o[0] + t * ray.dir[0] - mid[0]) * r[0] + (ray.o[2] + t * ray.dir[2] - mid[2]) * r[2];
      const v = ray.o[1] + t * ray.dir[1] - mid[1];
      const q = (u / 0.35) ** 2 + (v / (H_TRUE / 2)) ** 2;
      if (q <= 1) { mask[y * W + x] = 1; bulge[y * W + x] = 0.5 + relief * Math.sqrt(1 - q); }
    }
    const keep = keepSamples(mask, W, H);
    const px: number[] = [], py: number[] = [], d: number[] = [];
    for (let i = 0; i < W * H; i++) if (keep[i]) { px.push((i % W) + 0.5); py.push(Math.floor(i / W) + 0.5); d.push(bulge[i]); }
    return {
      camera,
      view,
      input: (over = {}) => ({ camera, width: W, height: H, px: Float32Array.from(px), py: Float32Array.from(py), color: colours(px.length), step, depth: relief ? Float32Array.from(d) : null, placeBy: 'size', knownHeight: H_TRUE, ...over }),
    };
  }
  /** Height (world y) and horizontal distance from the camera of the middle of the cloud. */
  function measure(P: Float32Array, n: number, view: ReturnType<typeof viewSetup>) {
    let lo = Infinity, hi = -Infinity;
    const ds: number[] = [];
    const flat = Math.hypot(view.fwd[0], view.fwd[2]);
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, P[i * 3 + 1]);
      hi = Math.max(hi, P[i * 3 + 1]);
      ds.push(((P[i * 3] - view.pos[0]) * view.fwd[0] + (P[i * 3 + 2] - view.pos[2]) * view.fwd[2]) / flat);
    }
    ds.sort((a, b) => a - b);
    return { height: hi - lo, distance: ds[n >> 1] };
  }
  const level = cam({ position: [0, 1, -4], target: [0, 1, 0], roll: 0, shift: [0, 0] });
  const tilted = cam({ position: [0, 3, -4], target: [0, 3 - 4 * Math.tan((20 * Math.PI) / 180), 0], roll: 0, shift: [0, 0] });
  const cases: [string, CameraValue, number][] = [['level', level, 0], ['tilted 20 degrees', tilted, 0], ['off centre', level, 1.1], ['tilted and off centre', tilted, -1]];

  for (const [name, camera, side] of cases) {
    it(`puts a person at the true height and distance: ${name}, flat mask`, () => {
      const s = person(camera, side);
      const out = capturePoints(s.input({ distance: 4.5 }));
      expect(out.how).toBe('size');
      const got = measure(out.P, out.count, s.view);
      // the cloud is one sample short at each end of the thing (the mask erode): padded back in
      const sample = out.angle * D;
      expect(Math.abs(got.height + 3 * sample - H_TRUE) / H_TRUE).toBeLessThan(0.02);
      expect(Math.abs(got.distance - D) / D).toBeLessThan(0.04);
      for (let i = 0; i < out.count; i += 97) expect(Math.abs(out.size[i] - out.angle * dist(out.P, i, s.view.pos as V)) / out.size[i]).toBeLessThan(0.001);
    });
    it(`puts a person at the true height and distance: ${name}, relative depth`, () => {
      const s = person(camera, side, 0.3);
      const out = capturePoints(s.input({ depthAmount: 0.5 }));
      expect(out.how).toBe('size');
      const got = measure(out.P, out.count, s.view);
      expect(Math.abs(got.height + 3 * out.angle * D - H_TRUE) / H_TRUE).toBeLessThan(0.02);
      expect(Math.abs(got.distance - D) / D).toBeLessThan(0.06);
    });
  }

  it('does not depend on the Distance setting', () => {
    const s = person(level, 0, 0.3);
    const a = capturePoints(s.input({ distance: 2 }));
    const b = capturePoints(s.input({ distance: 9 }));
    expect(b.count).toBe(a.count);
    for (let i = 0; i < a.count * 3; i += 101) expect(b.P[i]).toBeCloseTo(a.P[i], 3);
  });

  it('looking straight down measures along the camera up axis', () => {
    const down = cam({ position: [0, 5, -0.01], target: [0, 0, 0], roll: 0, shift: [0, 0] });
    const g = grid(down);
    const out = capturePoints(base(down, g, { placeBy: 'size', knownHeight: 2 }));
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < out.count; i++) {
      const u = out.P[i * 3] * g.view.up[0] + out.P[i * 3 + 1] * g.view.up[1] + out.P[i * 3 + 2] * g.view.up[2];
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
    }
    expect(Math.abs(hi - lo + 3 * out.angle * dist(out.P, 0, g.view.pos as V) - 2) / 2).toBeLessThan(0.02);
  });

  it('leaves depth in room units and an orthographic camera alone', () => {
    const c = cam();
    const g = grid(c);
    const t = Float32Array.from({ length: g.n }, (_, i) => lumpy(i, g.n));
    const room = { depth: t, depthKind: 'room' as const };
    expect(capturePoints(base(c, g, { ...room, placeBy: 'size', knownHeight: 9 }))).toEqual(capturePoints(base(c, g, room)));
    const o = cam({ projection: 'orthographic', orthoSize: 4, roll: 0, shift: [0, 0], position: [0, 1, -6], target: [0, 1, 0], ground: 0 });
    const go = grid(o);
    expect(capturePoints(base(o, go, { placeBy: 'size', knownHeight: 9 }))).toEqual(capturePoints(base(o, go, {})));
  });

  it('a zero or broken height falls back to the distance rule', () => {
    const c = cam({ ground: 0 });
    const g = grid(c);
    const want = capturePoints(base(c, g, { placeBy: 'distance' }));
    for (const knownHeight of [0, NaN, -1]) {
      const out = capturePoints(base(c, g, { placeBy: 'size', knownHeight }));
      expect(out.how).toBe('distance');
      expect(out.count).toBe(want.count);
      expect(worst(out.P, Array.from({ length: g.n }, (_, i) => [want.P[i * 3], want.P[i * 3 + 1], want.P[i * 3 + 2]] as V), g)).toBeLessThan(0.01);
    }
  });
});
