/**
 * Rust core against the JavaScript versions, end to end (copying in and out included). Only runs with CORE_BENCH=1:
 *   CORE_BENCH=1 npx vitest run src/bench/core-bench.test.ts
 * Prints a table: kernel, size, JS ms, Rust ms, speedup (median of 30 runs after a warm-up).
 */
import { describe, it } from 'vitest';
import { setCoreEnabled } from '../wasm/core';
import { primitiveMesh } from '../engine/lib/primitive-mesh';
import { scatterOnSurface, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles } from '../engine/lib/scatter-surface';
import { Cloth, particleIndex } from '../engine/lib/cloth/solver';
import { clothSettings } from '../engine/lib/cloth/presets';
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
  it('cloth: one simulated frame (Normal quality, 8 small steps)', () => {
    for (const big of [false, true]) {
      for (const kind of ['flag', 'drape'] as const) {
        const probe = clothSettings({ width: kind === 'flag' ? 1.5 : 1.2, height: kind === 'flag' ? 1 : 1.2, fabric: 'cotton', quality: 'normal', fps: 24, pins: [] });
        const nx = big ? probe.nx * 2 : probe.nx, ny = big ? probe.ny * 2 : probe.ny; // twice across and down = 4x the particles
        const pins = kind === 'flag' ? Array.from({ length: ny }, (_, j) => particleIndex(nx, 0, j)) : [];
        const cloth = new Cloth({ ...probe, nx, ny, pins });
        const wind = { velocity: [7, 0.4, 1.2] as const, gust: 0.5, turbulence: 0.6 };
        const colliders = [{ kind: 'sphere' as const, center: [0, 0.1, 0] as const, radius: 0.25 }, { kind: 'plane' as const, normal: [0, 1, 0] as const, offset: -0.2 }];
        if (kind === 'flag') cloth.reset(cloth.flatPose());
        else {
          const pos = new Float64Array(cloth.count * 3);
          for (let j = 0; j < cloth.ny; j++) for (let i = 0; i < cloth.nx; i++) {
            const k = (j * cloth.nx + i) * 3;
            pos[k] = (i / (cloth.nx - 1) - 0.5) * 1.2; pos[k + 1] = 0.7; pos[k + 2] = (j / (cloth.ny - 1) - 0.5) * 1.2;
          }
          cloth.reset(pos);
        }
        const frame = kind === 'flag' ? { wind } : { colliders };
        compare(`cloth ${kind} (ms per frame)`, `${cloth.nx}x${cloth.ny} = ${cloth.count} particles`, () => { cloth.step(frame); }, 100);
      }
    }
  });
  it('table', () => {
     process.stdout.write('\n| kernel | size | JS ms | Rust ms | speedup |\n|---|---|---|---|---|\n' + rows.join('\n') + '\n');
  });
});
