import { afterEach, describe, expect, it } from 'vitest';
import { coreAvailable, getCore, setCoreEnabled } from './core';
import { simulateCrowd } from '../engine/lib/rearrange-crowd';
import { labelComponentsEx, labelComponentsExJs } from '../engine/lib/track-core';

afterEach(() => setCoreEnabled(true));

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

function shuffled(n: number, seed: number): Int32Array {
  const r = rng(seed);
  const a = Int32Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

describe('Rust core: crowd motion', () => {
  for (const [cols, rows, pushing] of [[1, 1, 0.5], [2, 3, 0.5], [24, 20, 0.5], [24, 20, 0], [40, 30, 1], [64, 48, 0.2]] as const) {
    it(`${cols}x${rows} pushing ${pushing}: every keyframe is identical to JS`, () => {
      const dest = shuffled(cols * rows, cols * 31 + rows);
      setCoreEnabled(false);
      const js = simulateCrowd({ cols, rows, dest, pushing });
      setCoreEnabled(true);
      const rs = simulateCrowd({ cols, rows, dest, pushing });
      expect(rs.keyframes.length).toBe(js.keyframes.length);
      for (let k = 0; k < js.keyframes.length; k++) expect(Array.from(rs.keyframes[k])).toEqual(Array.from(js.keyframes[k]));
    });
  }
  it('a tight crowd with full pushing agrees closely', () => {
    const cols = 8;
    const rows = 8;
    const dest = shuffled(cols * rows, 3);
    setCoreEnabled(false);
    const js = simulateCrowd({ cols, rows, dest, pushing: 1 });
    setCoreEnabled(true);
    const rs = simulateCrowd({ cols, rows, dest, pushing: 1 });
    const a = js.keyframes[js.keyframes.length - 1];
    const b = rs.keyframes[rs.keyframes.length - 1];
    for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(1e-4);
  });
});
