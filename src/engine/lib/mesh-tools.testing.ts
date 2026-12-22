/** Shared checks for the mesh tool tests: what every op's result must satisfy. */
import { expect } from 'vitest';
import { edgeKey, faceArea, validMesh, type EditMesh, type V3 } from './mesh-edit';

export const edgeUse = (m: EditMesh): Map<string, number> => {
  const c = new Map<string, number>();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const k = edgeKey(f[i], f[(i + 1) % f.length]);
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return c;
};
export const isClosed = (m: EditMesh): boolean => m.f.length > 0 && [...edgeUse(m).values()].every((n) => n === 2);

/** Signed volume, positive when the faces of a closed shape look outward (engine space winding is mirrored). */
export function volume(m: EditMesh): number {
  let v = 0;
  const p = (i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
  for (const f of m.f) for (let i = 1; i + 1 < f.length; i++) {
    const a = p(f[0]);
    const b = p(f[i]);
    const c = p(f[i + 1]);
    v -= (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
}

export function checkMesh(m: EditMesh): void {
  expect(validMesh(m)).toEqual(m);
  const used = new Set(m.f.flat());
  expect(used.size, 'unused points').toBe(m.v.length / 3);
  for (let fi = 0; fi < m.f.length; fi++) expect(faceArea(m, fi), `area of face ${fi}`).toBeGreaterThan(1e-9);
  const directed = new Set<string>();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const k = `${f[i]}>${f[(i + 1) % f.length]}`;
    expect(directed.has(k), `edge ${k} used twice the same way`).toBe(false);
    directed.add(k);
  }
  for (const [k, n] of edgeUse(m)) expect(n, `edge ${k}`).toBeLessThanOrEqual(2);
}

/** A rounded point list, sorted, to compare positions exactly. */
export const points = (m: EditMesh): string[] =>
  Array.from({ length: m.v.length / 3 }, (_, i) => [0, 1, 2].map((k) => Number(m.v[i * 3 + k].toFixed(4)) || 0).join(',')).sort();
