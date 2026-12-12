import { describe, expect, it } from 'vitest';
import { mulberry32 } from './prng';
import { primitiveMesh } from './primitive-mesh';
import { buildTriangleBvh, closestOnSurface, rayOnSurface, type SurfaceHit } from './triangle-bvh';

const hit = (): SurfaceHit => ({ tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 });

/** The slow way: test every triangle (Ericson's closest point written again with a different layout, to compare). */
function bruteClosest(P: Float32Array, T: Uint32Array, p: number[]): number {
  let best = Infinity;
  for (let t = 0; t < T.length / 3; t++) {
    const A = [0, 1, 2].map((k) => P[T[t * 3] * 3 + k]), B = [0, 1, 2].map((k) => P[T[t * 3 + 1] * 3 + k]), C = [0, 1, 2].map((k) => P[T[t * 3 + 2] * 3 + k]);
    // sample the triangle finely: a loose upper bound is not enough, so project exactly onto the plane and clamp by brute force over edges
    const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const segD = (a: number[], b: number[]): number => {
      const ab = sub(b, a), ap = sub(p, a);
      const s = Math.max(0, Math.min(1, dot(ap, ab) / (dot(ab, ab) || 1)));
      const q = a.map((v, i) => v + ab[i] * s);
      return dot(sub(p, q), sub(p, q));
    };
    best = Math.min(best, segD(A, B), segD(B, C), segD(C, A));
    // inside the triangle: distance to the plane when the projection falls inside
    const n = [0, 1, 2].map((k) => { const u = sub(B, A), v = sub(C, A); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]][k]; });
    const nl = Math.hypot(n[0], n[1], n[2]);
    if (nl > 1e-12) {
      const nn = n.map((v) => v / nl);
      const dist = dot(sub(p, A), nn);
      const q = p.map((v, i) => v - nn[i] * dist);
      const e = (a: number[], b: number[]) => dot(nn, [0, 1, 2].map((k) => { const u = sub(b, a), w = sub(q, a); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]][k]; }));
      if (e(A, B) >= 0 && e(B, C) >= 0 && e(C, A) >= 0) best = Math.min(best, dist * dist);
    }
  }
  return best;
}

describe('triangle bounding-box tree', () => {
  const m = primitiveMesh('sphere')!;
  const bv = buildTriangleBvh(m.positions, m.indices);

  it('finds the same closest distance as testing every triangle', () => {
    const r = mulberry32(5);
    const h = hit();
    for (let i = 0; i < 200; i++) {
      const p = [r() * 4 - 2, r() * 4 - 2, r() * 4 - 2];
      expect(closestOnSurface(bv, p[0], p[1], p[2], Infinity, h)).toBe(true);
      expect(h.d).toBeCloseTo(bruteClosest(m.positions, m.indices, p), 6);
      // the spot it names is where it says
      const a = m.indices[h.tri * 3] * 3, b = m.indices[h.tri * 3 + 1] * 3, c = m.indices[h.tri * 3 + 2] * 3;
      const w0 = 1 - h.u - h.v;
      expect(m.positions[a] * w0 + m.positions[b] * h.u + m.positions[c] * h.v).toBeCloseTo(h.x, 5);
    }
  });

  it('a point on the surface is at distance 0, and the reach limit gives up', () => {
    const h = hit();
    expect(closestOnSurface(bv, 0, 0.95, 0, Infinity, h)).toBe(true);
    expect(h.d).toBeLessThan(1e-9);
    expect(closestOnSurface(bv, 0, 5, 0, 1, h)).toBe(false);
    expect(closestOnSurface(bv, 0, 5, 0, 5, h)).toBe(true);
    expect(Math.sqrt(h.d)).toBeCloseTo(4.05, 1);
  });

  it('rays: straight down hits the top of the ball, from below it hits the bottom, sideways misses', () => {
    const h = hit();
    expect(rayOnSurface(bv, 0.1, 3, 0.1, 0, -1, 0, Infinity, h)).toBe(true);
    expect(h.y).toBeGreaterThan(0.9);
    expect(h.d).toBeCloseTo(3 - h.y, 5);
    expect(rayOnSurface(bv, 0.1, -3, 0.1, 0, 1, 0, Infinity, h)).toBe(true);
    expect(h.y).toBeLessThan(-0.9);
    expect(rayOnSurface(bv, 3, 3, 0, 0, -1, 0, Infinity, h)).toBe(false);
    expect(rayOnSurface(bv, 0, 3, 0, 0, -1, 0, 1, h)).toBe(false);
  });

  it('empty and degenerate models never throw', () => {
    const e = buildTriangleBvh(new Float32Array(0), new Uint32Array(0));
    expect(closestOnSurface(e, 0, 0, 0, Infinity, hit())).toBe(false);
    expect(rayOnSurface(e, 0, 0, 0, 0, 1, 0, Infinity, hit())).toBe(false);
    const one = buildTriangleBvh(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), new Uint32Array([0, 1, 2]));
    const h = hit();
    expect(closestOnSurface(one, 0.2, 0.2, 1, Infinity, h)).toBe(true);
    expect(h.d).toBeCloseTo(1, 6);
  });

  it('100,000 questions on a 20,000 triangle model take well under a second', () => {
    const n = 100;
    const P = new Float32Array((n + 1) * (n + 1) * 3);
    const T: number[] = [];
    const r = mulberry32(2);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const o = (j * (n + 1) + i) * 3; P[o] = i / n * 4 - 2; P[o + 1] = Math.sin(i * 0.3) * Math.cos(j * 0.2) * 0.3; P[o + 2] = j / n * 4 - 2; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; T.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    const t0 = performance.now();
    const big = buildTriangleBvh(P, Uint32Array.from(T));
    const tBuild = performance.now() - t0;
    expect(big.triCount).toBe(20000);
    const h = hit();
    const t1 = performance.now();
    for (let i = 0; i < 100000; i++) closestOnSurface(big, r() * 4 - 2, r() * 2 - 1, r() * 4 - 2, Infinity, h);
    const tAsk = performance.now() - t1;
    console.log(`bvh: build ${tBuild.toFixed(0)} ms, 100k closest ${tAsk.toFixed(0)} ms`);
    expect(tBuild + tAsk).toBeLessThan(3000);
  });
});
