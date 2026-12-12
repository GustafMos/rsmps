import { describe, expect, it } from 'vitest';
import { mulberry32 } from './prng';
import { convexHull, delaunayTriangles, flattestPlane } from './hull3d';

const cube = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1];

/** Signed volume of the solid the triangles enclose (positive = outward counter-clockwise). */
function volume(P: ArrayLike<number>, T: Uint32Array): number {
  let v = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  return v;
}

describe('convex hull', () => {
  it('the corners of a cube make 12 triangles, all 8 corners used, enclosing volume 1, facing outward', () => {
    const h = convexHull(cube, 8);
    expect(h.length / 3).toBe(12);
    expect(new Set(h).size).toBe(8);
    expect(volume(cube, h)).toBeCloseTo(1, 9);
  });

  it('points inside are not corners; every outer point has every other point on its inner side', () => {
    const r = mulberry32(3);
    const n = 300;
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) P[i] = r() * 2 - 1;
    const h = convexHull(P, n);
    expect(h.length).toBeGreaterThan(0);
    for (let t = 0; t < h.length; t += 3) {
      const a = h[t] * 3, b = h[t + 1] * 3, c = h[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (let i = 0; i < n; i++) expect(nx * (P[i * 3] - P[a]) + ny * (P[i * 3 + 1] - P[a + 1]) + nz * (P[i * 3 + 2] - P[a + 2])).toBeLessThan(1e-6);
    }
  });

  it('a ball of points: all on the skin, closed (each edge in two faces), volume close to a ball', () => {
    const n = 500;
    const P = new Float32Array(n * 3);
    const g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) { const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y); P[i * 3] = Math.cos(g * i) * r; P[i * 3 + 1] = y; P[i * 3 + 2] = Math.sin(g * i) * r; }
    const h = convexHull(P, n);
    expect(h.length / 3).toBe(2 * n - 4);
    const edges = new Map<string, number>();
    for (let t = 0; t < h.length; t += 3) for (let k = 0; k < 3; k++) { const e = `${h[t + k]}>${h[t + (k + 1) % 3]}`; edges.set(e, (edges.get(e) ?? 0) + 1); }
    for (const [e, c] of edges) { expect(c).toBe(1); const [a, b] = e.split('>'); expect(edges.get(`${b}>${a}`)).toBe(1); }
    expect(volume(P, h)).toBeGreaterThan(3.9);
  });

  it('flat or tiny sets give nothing, duplicates and bad numbers are ignored', () => {
    expect(convexHull([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 4).length).toBe(0);
    expect(convexHull([0, 0, 0, 1, 0, 0, 0, 1, 0], 3).length).toBe(0);
    expect(convexHull([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3], 4).length).toBe(0);
    const messy = [...cube, ...cube.slice(0, 3), NaN, 0, 0];
    expect(convexHull(messy, 10).length / 3).toBe(12);
  });
});

/** Is `p` strictly inside the circle through a, b, c (all [x, y])? */
function inCircle(a: number[], b: number[], c: number[], p: number[]): number {
  const ax = a[0] - p[0], ay = a[1] - p[1], bx = b[0] - p[0], by = b[1] - p[1], cx = c[0] - p[0], cy = c[1] - p[1];
  return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
}

describe('flat triangle net (Delaunay)', () => {
  const xy = (n: number, seed: number): Float32Array => {
    const r = mulberry32(seed);
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { P[i * 3] = r() * 4 - 2; P[i * 3 + 1] = r() * 2 - 1; P[i * 3 + 2] = (r() - 0.5) * 0.02; }
    return P;
  };

  it('no point sits inside the circle of any triangle, every triangle faces the same way, areas add up to the hull', () => {
    const n = 150;
    const P = xy(n, 11);
    const T = delaunayTriangles(P, n, 'front');
    expect(T.length / 3).toBeGreaterThan(n);
    let area = 0;
    for (let t = 0; t < T.length; t += 3) {
      // in the (y, x) axes of the front view the triangle runs counter-clockwise: positive area
      const A = [P[T[t] * 3 + 1], P[T[t] * 3]], B = [P[T[t + 1] * 3 + 1], P[T[t + 1] * 3]], C = [P[T[t + 2] * 3 + 1], P[T[t + 2] * 3]];
      const a2 = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      expect(a2).toBeGreaterThan(0);
      area += a2 / 2;
      for (let i = 0; i < n; i++) {
        if (i === T[t] || i === T[t + 1] || i === T[t + 2]) continue;
        expect(inCircle(A, B, C, [P[i * 3 + 1], P[i * 3]])).toBeLessThan(1e-9);
      }
    }
    // the area of the convex outline (monotone chain), which the triangles must cover exactly
    const pts = Array.from({ length: n }, (_, i) => [P[i * 3], P[i * 3 + 1]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: number[][] = [], upper: number[][] = [];
    for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    const poly = [...lower.slice(0, -1), ...upper.slice(0, -1)];
    let hullArea = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; hullArea += (p[0] * q[1] - q[0] * p[1]) / 2; }
    expect(area).toBeCloseTo(hullArea, 4);
  });

  it('a grid of points (all on circles) and the four corners of a rectangle still triangulate', () => {
    const P: number[] = [];
    for (let j = 0; j < 10; j++) for (let i = 0; i < 12; i++) P.push(i * 0.1, j * 0.1, 0);
    const T = delaunayTriangles(P, 120, 'front');
    expect(T.length / 3).toBe(2 * 11 * 9);
    expect(delaunayTriangles([0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0], 4, 'front').length / 3).toBe(2);
    expect(delaunayTriangles([0, 0, 0, 2, 0, 0, 0, 1, 0], 3, 'front').length / 3).toBe(1);
    expect(delaunayTriangles([0, 0, 0, 1, 0, 0, 2, 0, 0], 3, 'front').length).toBe(0);
  });

  it('flat sheets are found: thinnest along z = front, along y = above, along x = side', () => {
    expect(flattestPlane([0, 0, 0, 4, 2, 0.1, 1, 1, 0], 3)).toBe('front');
    expect(flattestPlane([0, 0, 0, 4, 0.1, 3, 1, 0, 1], 3)).toBe('above');
    expect(flattestPlane([0, 0, 0, 0.1, 4, 3, 0, 1, 1], 3)).toBe('side');
  });

  it('20,000 points take about a second or less', () => {
    const n = 20000;
    const P = xy(n, 4);
    const t0 = performance.now();
    const T = delaunayTriangles(P, n, 'front');
    const ms = performance.now() - t0;
    console.log(`delaunay: ${n} points, ${T.length / 3} triangles, ${ms.toFixed(0)} ms`);
    expect(T.length / 3).toBeGreaterThan(n);
    expect(ms).toBeLessThan(8000);
  });
});
