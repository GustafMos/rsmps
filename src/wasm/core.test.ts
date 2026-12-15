import { afterEach, describe, expect, it } from 'vitest';
import { coreAvailable, getCore, setCoreAllocFails, setCoreEnabled } from './core';
import { primitiveMesh } from '../engine/lib/primitive-mesh';
import { scatterOnSurface, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles } from '../engine/lib/scatter-surface';
import { Cloth, particleIndex } from '../engine/lib/cloth/solver';
import { clothSettings } from '../engine/lib/cloth/presets';
import type { ClothFrame } from '../engine/lib/cloth/types';
import { labelComponentsEx, labelComponentsExJs } from '../engine/lib/track-core';

afterEach(() => {
  setCoreEnabled(true);
  setCoreAllocFails(false);
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function field(w: number, h: number, f: (x: number, y: number, r: () => number) => number, seed = 1): Uint8Array {
  const r = rng(seed);
  const a = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = f(x, y, r);
      const i = (y * w + x) * 4;
      a[i] = v;
      a[i + 1] = 255 - v;
      a[i + 2] = 7;
      a[i + 3] = 255;
    }
  return a;
}

const cases: [string, number, number, Uint8Array][] = [
  ['1x1 on', 1, 1, field(1, 1, () => 255)],
  ['1x1 off', 1, 1, field(1, 1, () => 0)],
  ['all on', 17, 11, field(17, 11, () => 255)],
  ['all off', 17, 11, field(17, 11, () => 0)],
  ['checkerboard', 33, 21, field(33, 21, (x, y) => ((x + y) & 1 ? 255 : 0))],
  ['single column', 1, 40, field(1, 40, (_x, y) => (y % 3 ? 200 : 10))],
  ['single row', 40, 1, field(40, 1, (x) => (x % 3 ? 200 : 10))],
  ['seeded random', 64, 48, field(64, 48, (_x, _y, r) => Math.floor(r() * 256), 7)],
  ['blobby', 256, 144, field(256, 144, (x, y) => 128 + 127 * Math.sin(x * 0.11) * Math.cos(y * 0.13), 3)],
  // white noise: thousands of one-pixel specks, well past the 1500-component cap
  ['speckle over cap', 256, 256, field(256, 256, (x, y) => ((x % 2 === 0 && y % 2 === 0) ? 255 : 0))],
  ['noise 256x256', 256, 256, field(256, 256, (_x, _y, r) => (r() < 0.3 ? 255 : 0), 11)],
];

describe('Rust core: label components', () => {
  it('core loads here', () => {
    expect(coreAvailable()).toBe(true);
    expect(getCore()!.rs_abi_version()).toBe(1);
  });
  for (const [name, w, h, px] of cases) {
    for (const thr of [128, 1, 255, 127.5]) {
      it(`${name} thr=${thr} is identical to JS`, () => {
        const js = labelComponentsExJs(px, w, h, thr);
        const rs = labelComponentsEx(px, w, h, thr);
        expect(Array.from(rs.labels)).toEqual(Array.from(js.labels));
        expect(rs.comps).toEqual(js.comps);
      });
    }
  }
  it('over the cap really exceeds it', () => {
    const [, w, h, px] = cases.find((c) => c[0] === 'speckle over cap')!;
    expect(labelComponentsExJs(px, w, h).comps.length).toBe(1500);
  });
  it('setCoreEnabled(false) uses JS and gives the same answer', () => {
    const [, w, h, px] = cases.find((c) => c[0] === 'seeded random')!;
    const a = labelComponentsEx(px, w, h);
    setCoreEnabled(false);
    expect(coreAvailable()).toBe(false);
    const b = labelComponentsEx(px, w, h);
    expect(b).toEqual(a);
  });
});

describe('Rust core: surface triangles (scatter)', () => {
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const turned = [0.8, 0.6, 0, 0, -0.6, 0.8, 0, 0, 0, 0, 1, 0, 1.5, -2, 0.25, 1];
  const squashed = [2, 0, 0, 0, 0, 0.3, 0, 0, 0, 0, -1.4, 0, 0, 0, 0, 1];
  const flat = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // singular: the normal matrix falls back
  const mesh = (s: string) => primitiveMesh(s)!;
  const sets: [string, { mesh: ReturnType<typeof mesh>; matrix: number[] }[]][] = [
    ['torus', [{ mesh: mesh('torus'), matrix: I }]],
    ['several parts, turned, squashed, mirrored', [{ mesh: mesh('sphere'), matrix: turned }, { mesh: mesh('cube'), matrix: squashed }, { mesh: mesh('cone'), matrix: I }]],
    ['singular matrix', [{ mesh: mesh('capsule'), matrix: flat }]],
    ['short matrix (identity assumed)', [{ mesh: mesh('pyramid'), matrix: [] }]],
  ];
  for (const [name, parts] of sets) {
    it(`${name}: identical to JS`, () => {
      setCoreEnabled(false);
      const js = surfaceTriangles(parts);
      setCoreEnabled(true);
      const rs = surfaceTriangles(parts);
      expect(Array.from(rs.pos)).toEqual(Array.from(js.pos));
      expect(Array.from(rs.nrm)).toEqual(Array.from(js.nrm));
      expect(Array.from(rs.cum)).toEqual(Array.from(js.cum));
      expect(rs.total).toBe(js.total);
      expect(rs.min).toEqual(js.min);
      expect(rs.max).toEqual(js.max);
      expect(rs.count).toBe(js.count);
    });
  }
  it('no parts and an index past the vertices still work (JS handles them)', () => {
    expect(surfaceTriangles([]).count).toBe(0);
    const m = mesh('cube');
    const bad = { ...m, indices: Uint32Array.from(m.indices, (v, i) => (i === 4 ? m.vertexCount + 5 : v)) };
    setCoreEnabled(false);
    const js = surfaceTriangles([{ mesh: bad, matrix: I }]);
    setCoreEnabled(true);
    const rs = surfaceTriangles([{ mesh: bad, matrix: I }]);
    expect(Array.from(rs.cum)).toEqual(Array.from(js.cum));
  });
  it('a whole scatter on the core gives the same model as on JS', () => {
    const parts = [{ mesh: mesh('torus'), matrix: I }];
    for (const lie of ['flat', 'stand', 'any'] as const) {
      setCoreEnabled(false);
      const a = scatterOnSurface(surfaceTriangles(parts), sprinkleThing(), null, { ...SCATTER_DEFAULTS, count: 200, seed: 5, lie, spacing: 0.3 }).model!;
      setCoreEnabled(true);
      const b = scatterOnSurface(surfaceTriangles(parts), sprinkleThing(), null, { ...SCATTER_DEFAULTS, count: 200, seed: 5, lie, spacing: 0.3 }).model!;
      expect(Array.from(b.positions)).toEqual(Array.from(a.positions));
      expect(Array.from(b.normals)).toEqual(Array.from(a.normals));
    }
  });
});

describe('Rust core: cloth frame', () => {
  const FPS = 24;
  type Scene = { name: string; make: (big: boolean) => { cloth: Cloth; frame: (f: number) => ClothFrame } };
  const base = (big: boolean, o: { w: number; h: number; pins: (nx: number, ny: number) => number[]; fabric?: 'silk' | 'cotton' | 'canvas' | 'heavy' }) => {
    const probe = clothSettings({ width: o.w, height: o.h, fabric: o.fabric ?? 'cotton', quality: 'normal', fps: FPS, pins: [] });
    const nx = big ? probe.nx * 2 : probe.nx, ny = big ? probe.ny * 2 : probe.ny; // twice across and down = 4x the particles
    return new Cloth({ ...probe, nx, ny, pins: o.pins(nx, ny) });
  };
  const scenes: Scene[] = [
    {
      name: 'flag in a gusty wind',
      make: (big) => {
        const cloth = base(big, { w: 1.5, h: 1, pins: (nx, ny) => Array.from({ length: ny }, (_, j) => particleIndex(nx, 0, j)) });
        cloth.reset(cloth.flatPose());
        const wind = { velocity: [7, 0.4, 1.2], gust: 0.5, turbulence: 0.6 } as const;
        return { cloth, frame: () => ({ wind }) };
      },
    },
    {
      name: 'cloth dropped over a sphere, a capsule, a tilted moving box and a floor',
      make: (big) => {
        const cloth = base(big, { w: 1.2, h: 1.2, pins: () => [], fabric: 'silk' });
        const pos = new Float64Array(cloth.count * 3);
        for (let j = 0; j < cloth.ny; j++) for (let i = 0; i < cloth.nx; i++) {
          const k = (j * cloth.nx + i) * 3;
          pos[k] = (i / (cloth.nx - 1) - 0.5) * 1.2; pos[k + 1] = 0.7; pos[k + 2] = (j / (cloth.ny - 1) - 0.5) * 1.2;
        }
        cloth.reset(pos);
        return {
          cloth,
          frame: (f) => ({
            colliders: [
              { kind: 'sphere', center: [0.1, 0.1 + 0.002 * f, 0], radius: 0.25 },
              { kind: 'capsule', a: [-0.5, 0.15, 0.2], b: [0.4, 0.2, -0.2 + 0.003 * f], radius: 0.1 },
              { kind: 'box', center: [-0.3, 0.05, -0.3], half: [0.15, 0.1, 0.15], rot: [0, Math.sin(0.4 + 0.01 * f), 0, Math.cos(0.4 + 0.01 * f)] },
              { kind: 'plane', normal: [0, 1, 0], offset: -0.2 },
            ],
          }),
        };
      },
    },
    {
      name: 'cape pinned along the top, shoulders moving, in a breeze',
      make: (big) => {
        const cloth = base(big, { w: 0.6, h: 0.9, pins: (nx) => Array.from({ length: nx }, (_, i) => particleIndex(nx, i, 0)), fabric: 'heavy' });
        cloth.reset(cloth.flatPose());
        return {
          cloth,
          frame: (f) => {
            const pins: number[] = [];
            for (let i = 0; i < cloth.nx; i++) pins.push((i / (cloth.nx - 1) - 0.5) * 0.6 + 0.01 * f, 0.9 + 0.1 * Math.sin(f * 0.2), 0.02 * f);
            return {
              pins,
              wind: { velocity: [0, 0, -3], gust: 0.3, turbulence: 0.3 },
              colliders: [{ kind: 'capsule', a: [0.01 * f, 0.9, -0.1 + 0.02 * f], b: [0.01 * f, 0.2, -0.1 + 0.02 * f], radius: 0.15 }],
            };
          },
        };
      },
    },
  ];
  for (const sc of scenes) {
    for (const big of [false, true]) {
      it(`${sc.name}${big ? ' (4x grid)' : ''}: 60 frames identical to JS, bit for bit`, () => {
        const run = (core: boolean) => {
          setCoreEnabled(core);
          const { cloth, frame } = sc.make(big);
          for (let f = 0; f < 60; f++) cloth.step(frame(f));
          return { pos: Array.from(cloth.pos), vel: Array.from(cloth.vel) };
        };
        const js = run(false);
        const rs = run(true);
        expect(rs.pos).toEqual(js.pos);
        expect(rs.vel).toEqual(js.vel);
        expect(js.pos.every(Number.isFinite)).toBe(true);
      });
    }
  }
  it('wind noise agrees for an odd seed and cloth far from the origin (negative and huge coordinates)', () => {
    const run = (core: boolean) => {
      setCoreEnabled(core);
      const probe = clothSettings({ width: 1.5, height: 1, fabric: 'silk', quality: 'phone', fps: FPS, pins: [] });
      const cloth = new Cloth({ ...probe, seed: -3.7 });
      cloth.reset(cloth.flatPose([-5e5, -7.5, 3e9]));
      for (let f = 0; f < 30; f++) cloth.step({ wind: { velocity: [-4, 2, 5], gust: 1.2, turbulence: 1 } });
      return Array.from(cloth.pos).concat(Array.from(cloth.vel));
    };
    const js = run(false);
    expect(run(true)).toEqual(js);
  });
  it('the core really runs the frame (not silently the JS fallback)', () => {
    const { cloth } = scenes[0].make(false);
    const run = (cloth as unknown as { stepOnCore(sub: number, dt: number, wd: null, wt: number): boolean }).stepOnCore.bind(cloth);
    setCoreEnabled(true);
    expect(run(8, 1 / 24 / 8, null, 0.02)).toBe(true);
    setCoreEnabled(false);
    expect(run(8, 1 / 24 / 8, null, 0.02)).toBe(false);
  });
});

describe('Rust core: out of memory', () => {
  it('every kernel falls back to JavaScript, with the same answer, when the core cannot give memory', () => {
    const [, w, h, px] = cases.find((c) => c[0] === 'seeded random')!;
    const parts = [{ mesh: primitiveMesh('torus')!, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }];
    const flag = (core: boolean) => {
      setCoreEnabled(core);
      const probe = clothSettings({ width: 1, height: 1, fabric: 'cotton', quality: 'normal', fps: 24, pins: [] });
      const cloth = new Cloth({ ...probe, pins: Array.from({ length: probe.ny }, (_, j) => particleIndex(probe.nx, 0, j)) });
      cloth.reset(cloth.flatPose());
      for (let f = 0; f < 5; f++) cloth.step({ wind: { velocity: [5, 0, 1], gust: 0.4, turbulence: 0.4 } });
      return { pos: Array.from(cloth.pos), vel: Array.from(cloth.vel) };
    };
    setCoreEnabled(false);
    const jsLabels = labelComponentsExJs(px, w, h);
    const jsSurface = surfaceTriangles(parts);
    const jsCloth = flag(false);
    setCoreEnabled(true);

    setCoreAllocFails(true);
    const labels = labelComponentsEx(px, w, h);
    expect(Array.from(labels.labels)).toEqual(Array.from(jsLabels.labels));
    expect(labels.comps).toEqual(jsLabels.comps);
    const surf = surfaceTriangles(parts);
    expect(Array.from(surf.pos)).toEqual(Array.from(jsSurface.pos));
    expect(Array.from(surf.cum)).toEqual(Array.from(jsSurface.cum));
    expect(surf.total).toBe(jsSurface.total);
    expect(flag(true)).toEqual(jsCloth);

    // memory is back: the core works again (and nothing was left half-registered)
    setCoreAllocFails(false);
    expect(labelComponentsEx(px, w, h).comps).toEqual(jsLabels.comps);
    expect(flag(true)).toEqual(jsCloth);
  });
});
