import { describe, expect, it } from 'vitest';
import { IDENTITY, modelFrame, partsKey } from './model-frame';
import { primitiveMesh } from './primitive-mesh';
import type { ModelPart } from '../types';

const rotX = (a: number) => [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1];
const rotZ = (a: number) => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const scale = (x: number, y: number, z: number) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const move = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const part = (matrix: number[]): ModelPart => ({ mesh: primitiveMesh('torus')!, matrix });
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

describe('modelFrame', () => {
  it('a turned, moved, evenly scaled part: the frame takes it all, the local matrix is exactly the identity', () => {
    const m = mul4(move(1, 2, 3), mul4(rotZ(0.7), mul4(rotX(2.1), scale(2, 2, 2))));
    const r = modelFrame([part(m)]);
    close(r.frame, m);
    expect(r.local[0].matrix).toEqual(IDENTITY);
  });
  it('frame times local gives back every matrix, also mirrored, unevenly scaled and offset parts', () => {
    const turn = mul4(rotZ(0.4), rotX(1.2));
    const parts = [part(mul4(turn, scale(2, 3, 0.5))), part(mul4(move(4, 0, 1), mul4(turn, scale(1, 1, -1))))];
    const r = modelFrame(parts);
    r.local.forEach((p, i) => close(mul4(r.frame, p.matrix), parts[i].matrix));
    const f = r.frame;
    expect(Math.hypot(f[0], f[1], f[2])).toBeCloseTo(3, 9); // even scale: the length of the Y column
    const det = f[0] * (f[5] * f[10] - f[9] * f[6]) - f[4] * (f[1] * f[10] - f[9] * f[2]) + f[8] * (f[1] * f[6] - f[5] * f[2]);
    expect(det).toBeGreaterThan(0);
  });
  it('a mirrored part keeps the mirroring in the local matrix', () => {
    const r = modelFrame([part(mul4(rotX(0.5), scale(-1, 1, 1)))]);
    const m = r.local[0].matrix;
    expect(m[0] * m[5] * m[10]).toBeLessThan(0);
  });
  it('differently turned, broken or missing parts give the identity and the parts as they are', () => {
    for (const parts of [[part(IDENTITY), part(rotX(0.1))], [part(scale(1, 0, 1))], [part([1, 2, 3])], []]) {
      const r = modelFrame(parts);
      expect(r.frame).toEqual(IDENTITY);
      expect(r.local).toBe(parts);
    }
  });
  it('the key of the local parts stays the same when the model turns', () => {
    const a = partsKey(modelFrame([part(rotX(0.3))]).local), b = partsKey(modelFrame([part(mul4(move(0, 1, 0), rotZ(2)))]).local);
    expect(a.key).toBe(b.key);
    expect(a.mesh).toBe(b.mesh);
  });
});

/** Column-major 4x4 a * b. */
function mul4(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[i - (i % 4) + k], 0));
}
