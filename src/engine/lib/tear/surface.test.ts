import { describe, expect, it } from 'vitest';
import { surfaceNets } from './surface';

function field(n: number, f: (x: number, y: number, z: number) => number): Float32Array {
  const v = new Float32Array(n * n * n);
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[i + n * (j + n * k)] = f(i, j, k);
  return v;
}
/** Every edge of a closed surface is shared by exactly two triangles, once each way. */
function closed(idx: Uint32Array): boolean {
  const e = new Map<string, number>();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + ((k + 1) % 3)];
    const key = `${a}_${b}`;
    e.set(key, (e.get(key) ?? 0) + 1);
  }
  for (const [key, c] of e) {
    const [a, b] = key.split('_');
    if (c !== 1 || e.get(`${b}_${a}`) !== 1) return false;
  }
  return true;
}

describe('surface nets', () => {
  it('a ball becomes a closed surface at the right radius, normals and winding pointing out', () => {
    const n = 24, c = 11.6, r = 7;
    const m = surfaceNets(field(n, (x, y, z) => r - Math.hypot(x - c, y - c, z - c)), n, n, n)!;
    expect(m).toBeTruthy();
    expect(m.indices.length / 3).toBeGreaterThan(400);
    expect(closed(m.indices)).toBe(true);
    let worst = 0, outward = 0;
    for (let q = 0; q < m.positions.length / 3; q++) {
      const dx = m.positions[q * 3] - c, dy = m.positions[q * 3 + 1] - c, dz = m.positions[q * 3 + 2] - c;
      worst = Math.max(worst, Math.abs(Math.hypot(dx, dy, dz) - r));
      if ((dx * m.normals[q * 3] + dy * m.normals[q * 3 + 1] + dz * m.normals[q * 3 + 2]) / Math.hypot(dx, dy, dz) > 0.95) outward++;
    }
    expect(worst).toBeLessThan(0.5);
    expect(outward / (m.positions.length / 3)).toBeGreaterThan(0.95);
    // triangles are wound counter-clockwise seen from outside
    let ccw = 0;
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, d] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]].map((i) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * (a[0] - c) + ny * (a[1] - c) + nz * (a[2] - c) > 0) ccw++;
    }
    expect(ccw / (m.indices.length / 3)).toBeGreaterThan(0.98);
  });

  it('a thin strand about one cell wide stays one connected tube', () => {
    const n = 40;
    const m = surfaceNets(field(n, (x, y, z) => 0.8 - Math.hypot(y - 19.7, z - 20.3) + 0 * x), n, n, n)!;
    expect(m).toBeTruthy();
    // the tube runs the whole length of the grid
    let lo = Infinity, hi = -Infinity;
    for (let q = 0; q < m.positions.length / 3; q++) { lo = Math.min(lo, m.positions[q * 3]); hi = Math.max(hi, m.positions[q * 3]); }
    expect(lo).toBeLessThan(1);
    expect(hi).toBeGreaterThan(n - 3);
    // one piece: all points connect
    const parent = Array.from({ length: m.positions.length / 3 }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let t = 0; t < m.indices.length; t += 3) { parent[find(m.indices[t])] = find(m.indices[t + 1]); parent[find(m.indices[t + 1])] = find(m.indices[t + 2]); }
    expect(new Set(parent.map((_, i) => find(i))).size).toBe(1);
  });

  it('an empty or all-inside field gives nothing', () => {
    expect(surfaceNets(new Float32Array(27).fill(-1), 3, 3, 3)).toBeNull();
    expect(surfaceNets(new Float32Array(27).fill(1), 3, 3, 3)).toBeNull();
  });
});
