import { describe, expect, it } from 'vitest';
import { LIQUID_MAX_TRIANGLES, liquidSurface, liquidSurfaceCached } from './rt-liquid';

/** A lattice of particles filling a ball (centres within `r` of the origin) with about `n` particles. */
function ball(n: number, r: number, at: [number, number, number] = [0, 0, 0]): { p: Float32Array; spacing: number } {
  const vol = (4 / 3) * Math.PI * r * r * r;
  const s = Math.cbrt(vol / n);
  const out: number[] = [];
  const m = Math.ceil(r / s) + 1;
  for (let k = -m; k <= m; k++) for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
    const x = i * s, y = j * s, z = k * s;
    if (Math.hypot(x, y, z) <= r) out.push(x + at[0], y + at[1], z + at[2]);
  }
  return { p: Float32Array.from(out), spacing: s };
}

function volumeOf(mesh: ReturnType<typeof liquidSurface>): number {
  const P = mesh.positions, I = mesh.indices;
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  return v;
}

function edgesClosed(mesh: ReturnType<typeof liquidSurface>): boolean {
  const cnt = new Map<number, number>();
  const I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = I[t + e], b = I[t + ((e + 1) % 3)];
      const k = Math.min(a, b) * 4_000_000 + Math.max(a, b);
      cnt.set(k, (cnt.get(k) ?? 0) + 1);
    }
  }
  for (const c of cnt.values()) if (c !== 2) return false;
  return true;
}

describe('liquidSurface', () => {
  it('500 particles filling a ball of radius 1 give a closed, round, outward-facing surface of about the ball\'s size', () => {
    // the normal picture draws each particle as a sphere of 1.05 x spacing, so the liquid's skin sits about one spacing outside the
    // outermost centres: fill the ball up to one spacing short of its surface
    let rf = 0.8;
    for (let i = 0; i < 6; i++) rf = 1 - Math.cbrt(((4 / 3) * Math.PI * rf * rf * rf) / 500);
    const { p, spacing } = ball(500, rf);
    const mesh = liquidSurface(p, spacing);
    expect(mesh.triangleCount).toBeGreaterThan(100);
    expect(edgesClosed(mesh)).toBe(true);
    // the surface sits where the liquid is, not far off: radius and volume
    let rmin = Infinity, rmax = 0, worstN = 0;
    for (let i = 0; i < mesh.vertexCount; i++) {
      const x = mesh.positions[i * 3], y = mesh.positions[i * 3 + 1], z = mesh.positions[i * 3 + 2];
      const r = Math.hypot(x, y, z);
      rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
      const dot = (mesh.normals[i * 3] * x + mesh.normals[i * 3 + 1] * y + mesh.normals[i * 3 + 2] * z) / r;
      worstN = Math.max(worstN, Math.acos(Math.min(1, Math.max(-1, dot))) * 180 / Math.PI);
    }
    const vol = volumeOf(mesh);
    const ballVol = (4 / 3) * Math.PI;
    console.log(`ball: spacing ${spacing.toFixed(3)} radius ${rmin.toFixed(3)}..${rmax.toFixed(3)} worst normal ${worstN.toFixed(1)} deg volume ${(vol / ballVol).toFixed(3)} of the ball, ${mesh.triangleCount} triangles`);
    expect(rmin).toBeGreaterThan(1 - 0.25);
    expect(rmax).toBeLessThan(1 + 0.25);
    expect(worstN).toBeLessThan(30);
    // inside-out would be negative: the engine winds so that e1 x e2 points into the model
    expect(Math.abs(-vol / ballVol - 1)).toBeLessThan(0.2);
    expect(vol).toBeLessThan(0);
  });

  it('two separate drops give two separate shells', () => {
    const a = ball(150, 0.5, [-2, 0, 0]);
    const b = ball(150, 0.5, [2, 0, 0]);
    const p = new Float32Array(a.p.length + b.p.length);
    p.set(a.p); p.set(b.p, a.p.length);
    const mesh = liquidSurface(p, a.spacing);
    expect(edgesClosed(mesh)).toBe(true);
    // connected components of the triangle mesh
    const parent = Array.from({ length: mesh.vertexCount }, (_, i) => i);
    const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    for (let t = 0; t < mesh.indices.length; t += 3) {
      parent[find(mesh.indices[t])] = find(mesh.indices[t + 1]);
      parent[find(mesh.indices[t + 1])] = find(mesh.indices[t + 2]);
    }
    const roots = new Set<number>();
    for (let t = 0; t < mesh.indices.length; t++) roots.add(find(mesh.indices[t]));
    expect(roots.size).toBe(2);
  });

  it('the same array twice returns the same object; an empty array gives 0 triangles', () => {
    const { p, spacing } = ball(120, 0.5);
    expect(liquidSurfaceCached(p, spacing)).toBeNull();
    const m = liquidSurface(p, spacing);
    expect(liquidSurface(p, spacing)).toBe(m);
    expect(liquidSurfaceCached(p, spacing)).toBe(m);
    const e = liquidSurface(new Float32Array(0), 0.1);
    expect(e.triangleCount).toBe(0);
    expect(e.vertexCount).toBe(0);
  });

  it('100,000 seeded particles stay under the triangle limit (time printed)', () => {
    let s = 7;
    const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const n = 100_000;
    const p = new Float32Array(n * 3);
    // a pool: a wide flat box, dense
    for (let i = 0; i < n; i++) { p[i * 3] = rnd() * 4; p[i * 3 + 1] = rnd() * 0.8; p[i * 3 + 2] = rnd() * 4; }
    const spacing = Math.cbrt((4 * 0.8 * 4) / n);
    const t0 = performance.now();
    const mesh = liquidSurface(p, spacing);
    const ms = performance.now() - t0;
    console.log(`100k particles: ${mesh.triangleCount} triangles in ${ms.toFixed(0)} ms`);
    expect(mesh.triangleCount).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeLessThanOrEqual(LIQUID_MAX_TRIANGLES);
  });
});
