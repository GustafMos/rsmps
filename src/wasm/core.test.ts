import { afterEach, describe, expect, it } from 'vitest';
import { coreAvailable, getCore, setCoreAllocFails, setCoreEnabled } from './core';
import { primitiveMesh } from '../engine/lib/primitive-mesh';
import { scatterOnSurface, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles } from '../engine/lib/scatter-surface';
import { Cloth, particleIndex } from '../engine/lib/cloth/solver';
import { clothSettings } from '../engine/lib/cloth/presets';
import type { ClothFrame } from '../engine/lib/cloth/types';
import { labelComponentsEx, labelComponentsExJs } from '../engine/lib/track-core';
import { beginGif, lzwEncode, lzwEncodeCore, lzwEncodeJs, type GifOptions } from '../io/encoders/gif';
import { snappyEncode, snappyEncodeCore, snappyEncodeJs, snappyDecode } from '../io/encoders/snappy';
import { estimateMotion, findCorners, findCornersCore, findCornersJs, followCornersCore, pyramid, type Grey, type Sim } from '../engine/lib/stabilize';
import { render } from '../engine/lib/stabilize-testkit';
import { compressDxt, compressDxtCore, compressDxtJs, dxtFrameBytes, type DxtFormat } from '../io/encoders/dxt';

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

/** A synthetic RGBA picture: smooth colour sweeps (many colours), a hard-edged shape and, optionally, see-through corners. */
function picture(w: number, h: number, t: number, kind: 'sweep' | 'flat' | 'seethrough' | 'noise'): Uint8Array {
  const r = rng(w * 31 + h + t);
  const a = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (kind === 'flat') {
        const on = (x + t * 2) % 11 < 5;
        a[i] = on ? 250 : 10; a[i + 1] = on ? 30 : 200; a[i + 2] = 90; a[i + 3] = 255;
      } else if (kind === 'noise') {
        a[i] = r() * 256; a[i + 1] = r() * 256; a[i + 2] = r() * 256; a[i + 3] = 255;
      } else {
        a[i] = 128 + 127 * Math.sin(x * 0.07 + t * 0.4 + y * 0.03);
        a[i + 1] = (x * 255) / Math.max(1, w - 1);
        a[i + 2] = (y * 255) / Math.max(1, h - 1);
        a[i + 3] = kind === 'seethrough' && (x - w / 2) ** 2 + (y - h / 2) ** 2 > (Math.min(w, h) / 2.3) ** 2 ? (x % 5 === 0 ? 127 : 0) : 255;
      }
    }
  return a;
}

async function gifBytes(core: boolean, o: GifOptions, frames: Uint8Array[]): Promise<Uint8Array> {
  setCoreEnabled(core);
  const s = beginGif(o);
  for (const f of frames) s.addFrame(f);
  const parts = await s.finish();
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

describe('Rust core: GIF encoder', () => {
  const kinds = ['sweep', 'flat', 'seethrough', 'noise'] as const;
  for (const kind of kinds)
    for (const dither of ['none', 'ordered', 'floyd'] as const)
      for (const palette of ['local', 'global'] as const) {
        it(`${kind}, dither ${dither}, ${palette} palette: the file is byte for byte the JavaScript one`, async () => {
          const frames = [0, 1, 2].map((t) => picture(53, 37, t, kind));
          const o: GifOptions = { width: 53, height: 37, fps: 12, dither, palette, colors: kind === 'noise' ? 64 : 256 };
          const js = await gifBytes(false, o, frames);
          const rs = await gifBytes(true, o, frames);
          expect(rs.length).toBe(js.length);
          expect(Buffer.compare(Buffer.from(rs), Buffer.from(js))).toBe(0);
        });
      }
  it('few colours, no frame differencing, 1x1 and a tight alpha threshold', async () => {
    for (const [w, h] of [[1, 1], [2, 3], [64, 1], [1, 64]]) {
      for (const o of [{ colors: 2 }, { colors: 5, diff: false }, { colors: 16, alphaThreshold: 255, dither: 'floyd' as const }, { colors: 200, alphaThreshold: 0, dither: 'ordered' as const }]) {
        const frames = [picture(w, h, 0, 'seethrough'), picture(w, h, 1, 'sweep')];
        const opts: GifOptions = { width: w, height: h, fps: 7, ...o };
        const js = await gifBytes(false, opts, frames);
        const rs = await gifBytes(true, opts, frames);
        expect(Buffer.compare(Buffer.from(rs), Buffer.from(js))).toBe(0);
      }
    }
  });
  it('LZW: same code stream for random, flat, long and one-byte inputs, with dictionary resets', () => {
    const r = rng(9);
    const inputs: [Uint8Array, number][] = [
      [new Uint8Array(0), 2],
      [new Uint8Array([1]), 2],
      [new Uint8Array(5000).fill(3), 2],
      [Uint8Array.from({ length: 70000 }, () => Math.floor(r() * 256)), 8],
      [Uint8Array.from({ length: 70000 }, () => Math.floor(r() * 4)), 2],
      [Uint8Array.from({ length: 30000 }, (_, i) => (i >> 4) & 15), 4],
      [Uint8Array.from({ length: 300000 }, (_, i) => (i * 7 + (i >> 9)) & 255), 8],
    ];
    setCoreEnabled(true);
    for (const [src, min] of inputs) {
      const rs = lzwEncodeCore(src, min);
      expect(rs).not.toBeNull(); // the core really ran it
      expect(Array.from(rs!)).toEqual(Array.from(lzwEncodeJs(src, min)));
    }
  });
  it('LZW falls back to JavaScript for a code size it does not handle', () => {
    expect(lzwEncodeCore(new Uint8Array(10), 9)).toBeNull();
    expect(lzwEncodeCore(new Uint8Array(10), 1)).toBeNull();
    expect(lzwEncode(new Uint8Array([1, 2, 3, 1, 2, 3]), 2).length).toBeGreaterThan(0);
  });
});

describe('Rust core: Snappy encoder', () => {
  const r = rng(21);
  const inputs: [string, Uint8Array][] = [
    ['empty', new Uint8Array(0)],
    ['1 byte', new Uint8Array([7])],
    ['3 bytes', new Uint8Array([1, 2, 3])],
    ['4 bytes', new Uint8Array([1, 1, 1, 1])],
    ['all zero 100k', new Uint8Array(100000)],
    ['random 70k', Uint8Array.from({ length: 70000 }, () => Math.floor(r() * 256))],
    ['repeating text', new TextEncoder().encode('the quick brown fox '.repeat(4000))],
    ['picture bytes', picture(120, 90, 3, 'sweep')],
    ['flat picture', picture(120, 90, 3, 'flat')],
    ['literal run past 64k and 16M boundaries of the tag sizes', Uint8Array.from({ length: 140000 }, () => Math.floor(r() * 256))],
    ['far repeats (offsets near the 64k window)', (() => { const b = Uint8Array.from({ length: 200000 }, () => Math.floor(r() * 256)); b.copyWithin(65000, 0, 3000); b.copyWithin(130000, 70000, 72000); return b; })()],
  ];
  for (const [name, src] of inputs) {
    it(`${name}: identical bytes, and they decode back`, () => {
      setCoreEnabled(true);
      const rs = snappyEncodeCore(src);
      expect(rs).not.toBeNull();
      const js = snappyEncodeJs(src);
      expect(Array.from(rs!)).toEqual(Array.from(js));
      expect(Array.from(snappyDecode(rs!))).toEqual(Array.from(src));
    });
  }
});

describe('Rust core: DXT block compressor (HAP)', () => {
  for (const fmt of ['Hap1', 'Hap5', 'HapY'] as DxtFormat[])
    for (const [w, h] of [[1, 1], [3, 5], [4, 4], [17, 9], [64, 48], [101, 67]])
      for (const kind of ['sweep', 'flat', 'seethrough', 'noise'] as const) {
        it(`${fmt} ${w}x${h} ${kind}: identical blocks for refine 0, 1 and 2`, () => {
          const px = picture(w, h, 2, kind);
          for (const refine of [0, 1, 2, 4]) {
            const a = new Uint8Array(dxtFrameBytes(w, h, fmt));
            const b = new Uint8Array(a.length);
            setCoreEnabled(true);
            expect(compressDxtCore(px, w, h, fmt, a, refine)).toBe(true);
            compressDxtJs(px, w, h, fmt, b, { refine });
            expect(Array.from(a)).toEqual(Array.from(b));
          }
        });
      }
  it('a bigger output buffer keeps the bytes after the frame untouched', () => {
    const px = picture(8, 8, 0, 'sweep');
    const out = new Uint8Array(dxtFrameBytes(8, 8, 'Hap1') + 6).fill(77);
    setCoreEnabled(true);
    compressDxt(px, 8, 8, 'Hap1', out);
    expect(Array.from(out.subarray(-6))).toEqual([77, 77, 77, 77, 77, 77]);
  });
});

describe('Rust core: Stabilize analysis', () => {
  const moves: [string, Sim][] = [
    ['no move', { ls: 0, rot: 0, x: 0, y: 0 }],
    ['small shift', { ls: 0, rot: 0, x: 0.013, y: -0.021 }],
    ['big shift', { ls: 0, rot: 0, x: 0.12, y: 0.07 }],
    ['turn and zoom', { ls: 0.04, rot: 0.03, x: 0.01, y: 0.005 }],
  ];
  for (const [name, t] of moves)
    for (const [w, h] of [[256, 144], [96, 96], [64, 40]]) {
      it(`${name} at ${w}x${h}: corners, offsets and scores are identical to JS`, () => {
        const a = render(w, h, { ls: 0, rot: 0, x: 0, y: 0 }, 3);
        const b = render(w, h, t, 3, (x, y, v) => (Math.abs(x - 0.1) < 0.05 && Math.abs(y) < 0.05 ? 255 - v : v));
        const pa = pyramid(a);
        const pb = pyramid(b);
        setCoreEnabled(true);
        const cs = findCornersCore(pa[0]);
        expect(cs).not.toBeNull();
        expect(cs).toEqual(findCornersJs(pa[0]));
        const rs = estimateMotion(pa, pb);
        setCoreEnabled(false);
        const js = estimateMotion(pa, pb);
        expect(rs).toEqual(js);
        if (w === 256) expect(js.matches).toBeGreaterThan(10); // real matches, not an empty comparison
      });
    }
  it('the matching really runs on the core, with the same offsets as the loop in JS', () => {
    const w = 256, h = 144;
    const pa = pyramid(render(w, h, { ls: 0, rot: 0, x: 0, y: 0 }, 5));
    const pb = pyramid(render(w, h, { ls: 0, rot: 0, x: 0.02, y: -0.01 }, 5));
    const corners = findCornersJs(pa[0]);
    setCoreEnabled(true);
    const found = followCornersCore(pa, pb, corners, pa.length - 2, 1, -1, 2);
    expect(found).not.toBeNull();
    expect(found!.length).toBe(corners.length * 3);
    expect(found!.some((v, i) => i % 3 === 0 && v === 1)).toBe(true);
  });
  it('findCorners gives JS answers for other options and tiny pictures', () => {
    const g: Grey = render(80, 60, { ls: 0, rot: 0, x: 0, y: 0 }, 9);
    setCoreEnabled(true);
    for (const o of [{ cell: 7, border: 3, min: 5 }, { cell: 30 }, { border: 0, min: 0 }, { min: 1e9 }]) expect(findCorners(g, o)).toEqual(findCornersJs(g, o));
    const tiny: Grey = { w: 5, h: 5, d: new Float32Array(25).map((_, i) => i * 3) };
    expect(findCorners(tiny)).toEqual(findCornersJs(tiny));
    expect(findCornersCore(g, { cell: 2.5 })).toBeNull(); // not a whole number: JavaScript does it
  });
  it('out of memory: the JavaScript loop gives the same motion', () => {
    const pa = pyramid(render(128, 72, { ls: 0, rot: 0, x: 0, y: 0 }, 4));
    const pb = pyramid(render(128, 72, { ls: 0.01, rot: 0.01, x: 0.01, y: 0.01 }, 4));
    setCoreEnabled(false);
    const js = estimateMotion(pa, pb);
    setCoreEnabled(true);
    setCoreAllocFails(true);
    expect(estimateMotion(pa, pb)).toEqual(js);
    setCoreAllocFails(false);
    expect(estimateMotion(pa, pb)).toEqual(js);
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

describe('Rust core: export encoders out of memory', () => {
  it('GIF, Snappy and DXT give the JavaScript bytes when the core cannot give memory', async () => {
    const frames = [picture(40, 30, 0, 'sweep'), picture(40, 30, 1, 'sweep')];
    const o: GifOptions = { width: 40, height: 30, fps: 10, dither: 'floyd' };
    const src = picture(64, 32, 1, 'sweep');
    const dxtJs = new Uint8Array(dxtFrameBytes(64, 32, 'HapY'));
    const dxtRs = new Uint8Array(dxtJs.length);
    const jsGif = await gifBytes(false, o, frames);
    setCoreEnabled(false);
    compressDxt(src, 64, 32, 'HapY', dxtJs);
    const jsSnappy = snappyEncode(src);
    setCoreEnabled(true);
    setCoreAllocFails(true);
    expect(Array.from(await gifBytes(true, o, frames))).toEqual(Array.from(jsGif));
    expect(snappyEncodeCore(src)).toBeNull();
    expect(Array.from(snappyEncode(src))).toEqual(Array.from(jsSnappy));
    compressDxt(src, 64, 32, 'HapY', dxtRs);
    expect(Array.from(dxtRs)).toEqual(Array.from(dxtJs));
    setCoreAllocFails(false);
    expect(Array.from(await gifBytes(true, o, frames))).toEqual(Array.from(jsGif));
  });
});
