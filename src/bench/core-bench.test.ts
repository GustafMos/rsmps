/**
 * Rust core against the JavaScript versions, end to end (copying in and out included). Only runs with CORE_BENCH=1:
 *   CORE_BENCH=1 npx vitest run src/bench/core-bench.test.ts
 * Prints a table: kernel, size, JS ms, Rust ms, speedup (median of 30 runs after a warm-up).
 */
import { describe, it } from 'vitest';
import { setCoreEnabled } from '../wasm/core';
import { primitiveMesh } from '../engine/lib/primitive-mesh';
import { scatterOnSurface, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles } from '../engine/lib/scatter-surface';
import { crowdOnCore, simulateCrowd } from '../engine/lib/rearrange-crowd';
import { labelComponentsEx } from '../engine/lib/track-core';

const on = process.env.CORE_BENCH === '1';
const rows: string[] = [];

function median(f: () => void, runs = 30): number {
  for (let i = 0; i < Math.min(5, runs); i++) f();
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const a = performance.now();
    f();
    t.push(performance.now() - a);
  }
  t.sort((a, b) => a - b);
  return t[Math.floor(runs / 2)];
}

function compare(kernel: string, size: string, run: () => void, runs = 30) {
  setCoreEnabled(false);
  const js = median(run, runs);
  setCoreEnabled(true);
  const rs = median(run, runs);
  const row = `| ${kernel} | ${size} | ${js.toFixed(3)} | ${rs.toFixed(3)} | ${(js / rs).toFixed(2)}x |`;
  rows.push(row);
  process.stdout.write(row + '\n'); // shown at once, so a filtered run (-t) still prints its rows
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function grid(w: number, h: number, kind: 'blobby' | 'speckle'): Uint8Array {
  const r = rng(5);
  const a = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const y = (i / w) | 0;
    const v = kind === 'blobby' ? 128 + 127 * (Math.sin(x * 0.09) * Math.cos(y * 0.11) + 0.4 * Math.sin((x + y) * 0.31)) : r() < 0.35 ? 255 : 0;
    a[i * 4] = Math.max(0, Math.min(255, v));
    a[i * 4 + 3] = 255;
  }
  return a;
}

describe.skipIf(!on)('core bench', () => {
  it('label components', () => {
    for (const [w, h] of [[256, 144], [256, 256]]) for (const kind of ['blobby', 'speckle'] as const) {
      const px = grid(w, h, kind);
      compare('labelComponentsEx', `${w}x${h} ${kind}`, () => { labelComponentsEx(px, w, h, 128); });
    }
  });
  it('crowd (all 240 steps and keyframes)', () => {
    crowdOnCore.enabled = true; // off in the app (under 1.3x); on here so the number stays measured
    // default detail is 96 (9216 cells); 10x the count is about 304 x 304
    for (const [cols, runs] of [[96, 30], [304, 5]]) {
      const n = cols * cols;
      const r = rng(9);
      const dest = Int32Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [dest[i], dest[j]] = [dest[j], dest[i]];
      }
      compare('crowd advance', `${cols}x${cols} cells`, () => { simulateCrowd({ cols, rows: cols, dest, pushing: 0.5 }); }, runs);
    }
      crowdOnCore.enabled = false;
  }, 600_000);
  it('scatter: surface triangles', () => {
    const torus = primitiveMesh('torus')!;
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (const parts of [1, 10, 40]) {
      const list = Array.from({ length: parts }, () => ({ mesh: torus, matrix: I }));
      compare('surfaceTriangles', `${list.length * torus.triangleCount} triangles`, () => { surfaceTriangles(list); });
    }
  });
  it('scatter: whole node work (surface + placing copies)', () => {
    const torus = primitiveMesh('torus')!;
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (const [parts, count] of [[1, 400], [10, 4000]]) {
      const list = Array.from({ length: parts }, () => ({ mesh: torus, matrix: I }));
      compare('scatter (surface + copies)', `${parts * torus.triangleCount} tris, ${count} copies`, () => { scatterOnSurface(surfaceTriangles(list), sprinkleThing(), null, { ...SCATTER_DEFAULTS, count }); });
    }
  });
  it('table', () => {
     process.stdout.write('\n| kernel | size | JS ms | Rust ms | speedup |\n|---|---|---|---|---|\n' + rows.join('\n') + '\n');
  });
});
