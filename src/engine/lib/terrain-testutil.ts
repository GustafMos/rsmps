/** Test helpers for the Terrain nodes: read a terrain's heights back to the CPU. */
import type { Harness } from '../testing';
import type { TerrainValue } from '../types';

/** Half-float bits to a number. */
export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

export interface Heights {
  size: number;
  at(x: number, y: number): number;
  min: number;
  max: number;
  mean: number;
}

/** The heights of a terrain (`.r + .g`), with min / max / mean. */
export async function readHeights(t: Harness, v: TerrainValue): Promise<Heights> {
  const raw = await t.gpu.readFloat({ texture: v.texture, width: v.size, height: v.size });
  const n = v.size;
  const hs = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let i = 0; i < n * n; i++) {
    const h = halfToFloat(raw[i * 4]) + halfToFloat(raw[i * 4 + 1]);
    hs[i] = h;
    min = Math.min(min, h);
    max = Math.max(max, h);
    sum += h;
  }
  return { size: n, at: (x, y) => hs[Math.min(n - 1, Math.max(0, Math.round(y))) * n + Math.min(n - 1, Math.max(0, Math.round(x)))], min, max, mean: sum / (n * n) };
}
