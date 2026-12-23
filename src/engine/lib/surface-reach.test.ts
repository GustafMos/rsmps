/** The shape reading of the surface masks (lib/surface-reach.ts): where each kind of place is, and the finer mesh that shows it. */
import { describe, expect, it } from 'vitest';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { primitiveMesh } from './primitive-mesh';
import { MASK_DEFAULTS, type V3 } from './surface-mask';
import { refineForMask, surfaceReach, type RefineReach, type SurfaceReach } from './surface-reach';
import type { SurfaceMaskTerm } from '../types';

type Face = V3[];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A flat shaded mesh of polygons, each given anticlockwise as seen from outside (fans from the first corner). */
function meshOf(faces: Face[]): ParsedModel {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (const f of faces) {
    const n = unit(cross(sub(f[1], f[0]), sub(f[2], f[0])));
    const at = pos.length / 3;
    for (const p of f) { pos.push(...p); nrm.push(...n); }
    for (let i = 1; i < f.length - 1; i++) idx.push(at, at + i, at + i + 1);
  }
  const positions = new Float32Array(pos), count = pos.length / 3;
  return {
    positions, normals: new Float32Array(nrm), uvs: new Float32Array(count * 2), colors: new Uint8Array(count * 4).fill(255), indices: Uint32Array.from(idx),
    groups: [{ start: 0, count: idx.length, material: 0 }], materials: [DEFAULT_MATERIAL], bounds: computeBounds(positions),
    vertexCount: count, triangleCount: idx.length / 3, hasUVs: false, hasColors: false, notes: [],
  };
}
function box(lo: V3, hi: V3): Face[] {
  const p = (i: number, j: number, k: number): V3 => [i ? hi[0] : lo[0], j ? hi[1] : lo[1], k ? hi[2] : lo[2]];
  return [
    [p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)], [p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)],
    [p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)], [p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)],
    [p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], [p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)],
  ];
}
/** An outline in x, y (anticlockwise) drawn out along z. `caps` = the outline cut into convex pieces. */
function prism(outline: [number, number][], caps: number[][], z0 = -0.5, z1 = 0.5): Face[] {
  const faces: Face[] = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]];
  });
  for (const c of caps) {
    faces.push(c.map((i): V3 => [outline[i][0], outline[i][1], z1]));
    faces.push([...c].reverse().map((i): V3 => [outline[i][0], outline[i][1], z0]));
  }
  return faces;
}

const CUBE = meshOf(box([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]));
const term = (where: SurfaceMaskTerm['where'], width = 0.08): SurfaceMaskTerm => ({ ...MASK_DEFAULTS, where, width });
const UP: V3 = [0, 1, 0], ONE: V3 = [1, 1, 1];
const read = (mesh: ParsedModel, where: SurfaceMaskTerm['where'], width = 0.08, size = ONE, up = UP) => surfaceReach(mesh, size, term(where, width), up);
const at = (r: SurfaceReach, p: V3, n: V3) => r.at(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0);

describe('where the places are', () => {
  it('cube: 1 on the edge, falling to 0 at the width, 0 on the faces, nothing inward', () => {
    const r = read(CUBE, 'edges');
    let last = 2;
    for (let i = 0; i <= 8; i++) {
      const v = at(r, [0.5 - i * 0.01, 0.5, 0.1], UP);
      expect(v).toBeLessThanOrEqual(last + 1e-9);
      last = v;
    }
    expect(at(r, [0.5, 0.5, 0.1], UP)).toBeCloseTo(1, 3);
    expect(at(r, [0.48, 0.5, 0.1], UP)).toBeGreaterThan(0.5);
    expect(last).toBe(0);
    expect(at(r, [0, 0.5, 0], UP)).toBe(0);
    expect(at(read(CUBE, 'corners'), [0.5, 0.5, 0.1], UP)).toBe(0);
  });

  it('cube: the raw number goes above 1 where three edges meet, the reach does not', () => {
    const r = read(CUBE, 'edges');
    const raw = (p: V3) => r.raw!(p[0], p[1], p[2], 0, 1, 0, 0, 0);
    expect(raw([0.5, 0.5, 0.5])).toBeGreaterThan(1.3);
    expect(raw([0.5, 0.5, 0])).toBeCloseTo(1, 3);
    expect(at(r, [0.5, 0.5, 0.5], UP)).toBeCloseTo(1, 6);
  });

  it('cube with a bevel of three steps: worn about as a sharp one', () => {
    const c = 0.02, a = c * (1 - Math.tan((15 * Math.PI) / 180));
    // from the right side up to the top through faces turned 30 and 60 degrees
    const outline: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5 - c], [0.5 - a * 0.6, 0.5 - a * 0.6 + 0.0001], [0.5 - c, 0.5], [-0.5, 0.5]];
    const m = meshOf(prism(outline, [[0, 1, 2, 3, 4, 5]]));
    const r = read(m, 'edges');
    expect(at(r, [outline[3][0], outline[3][1], 0], unit([1, 1, 0]))).toBeGreaterThan(0.95);
    expect(at(r, [0.3, 0.5, 0], UP)).toBe(0);
  });

  /** A cube of side 1 with every face cut into n x n squares, the points pushed in and out by `lumps`. */
  const fineCube = (n: number, lumps = 0): ParsedModel => {
    const faces: Face[] = [];
    for (const f of box([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5])) {
      const p = (i: number, j: number): V3 => {
        const q = [0, 1, 2].map((r) => f[0][r] + ((f[1][r] - f[0][r]) * i) / n + ((f[3][r] - f[0][r]) * j) / n) as V3;
        // (the same push for a point shared by two faces; none near the edges)
        const inside = q.filter((x) => Math.abs(x) > 0.4999).length === 1 && i > 2 && j > 2 && i < n - 2 && j < n - 2;
        const push = inside ? lumps * Math.sin(q[0] * 631 + q[1] * 997 + q[2] * 1409) : 0;
        return q.map((x) => (Math.abs(x) > 0.4999 ? x * (1 + 2 * push) : x)) as V3;
      };
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) faces.push([p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)]);
    }
    return meshOf(faces);
  };

  it('many short edges read as the long one they make (they are gathered)', () => {
    const fine = read(fineCube(60), 'edges', 0.3), plain = read(CUBE, 'edges', 0.3);
    for (let i = 0; i <= 20; i++) {
      const p: V3 = [0.5 - i * 0.015, 0.5, 0.0137 * i];
      expect(Math.abs(at(fine, p, UP) - at(plain, p, UP))).toBeLessThan(0.05);
    }
  });

  it('the small lumps of a dense scanned surface cancel out', () => {
    const r = read(fineCube(60, 0.0005), 'edges', 0.1);
    let most = 0;
    for (let i = 0; i < 100; i++) most = Math.max(most, at(r, [-0.3 + (i % 10) * 0.063, 0.5, -0.3 + Math.floor(i / 10) * 0.061], UP));
    expect(most).toBeLessThan(0.05);
    expect(at(r, [0.5, 0.5, 0.1], UP)).toBeGreaterThan(0.95);
  });

  it('a smooth ball has no worn edges', () => {
    const ball = primitiveMesh('sphere')!;
    const r = read(ball, 'edges');
    let most = 0;
    for (let v = 0; v < ball.vertexCount; v += 7) most = Math.max(most, r.at(...(ball.positions.slice(v * 3, v * 3 + 3) as unknown as V3), ...(ball.normals.slice(v * 3, v * 3 + 3) as unknown as V3), 0, 0));
    expect(most).toBeLessThan(0.05);
  });

  for (const [name, faces] of [
    ['two boxes pushed together', [...box([-0.5, 0, -0.5], [0.5, 0.2, 0.5]), ...box([-0.4, 0.1, -0.4], [-0.2, 0.9, 0.4])]],
    ['two boxes flush on one side', [...box([-0.5, 0, -0.5], [0.5, 0.2, 0.5]), ...box([-0.5, 0.2, -0.4], [-0.2, 0.9, 0.4])]],
    ['one real L', prism([[-0.5, 0], [0.5, 0], [0.5, 0.2], [-0.2, 0.2], [-0.2, 0.9], [-0.5, 0.9]], [[0, 1, 2, 3], [0, 3, 4, 5]])],
  ] as [string, Face[]][]) {
    it(`L shape, ${name}: dirt in the inner corner`, () => {
      const m = meshOf(faces);
      const corners = read(m, 'corners'), edges = read(m, 'edges');
      expect(at(corners, [-0.2, 0.2, 0.1], UP)).toBeGreaterThan(0.95);
      expect(at(corners, [-0.2, 0.2, 0.1], [1, 0, 0])).toBeGreaterThan(0.95);
      expect(at(corners, [0.1, 0.2, 0.1], UP)).toBe(0);
      expect(at(corners, [0.5, 0.2, 0.1], UP)).toBe(0);
      // no worn line in the inner corner
      expect(at(edges, [-0.19, 0.2, 0.1], UP)).toBeLessThan(0.05);
      expect(at(edges, [0.5, 0.2, 0.1], UP)).toBeCloseTo(1, 3);
    });
  }

  it('a thin plate: the far side does not count', () => {
    const m = meshOf(box([-0.5, -0.005, -0.5], [0.5, 0.005, 0.5]));
    const r = read(m, 'edges');
    expect(at(r, [0.49, 0.005, 0], UP)).toBeGreaterThan(0.7);
    expect(at(r, [0.3, 0.005, 0], UP)).toBe(0);
  });

  it('top and low follow the up they are given (the world up on a turned part)', () => {
    const turned: V3 = [1, 0, 0];
    expect(at(read(CUBE, 'top', 0.08, ONE, turned), [0.5, 0, 0], [1, 0, 0])).toBe(1);
    expect(at(read(CUBE, 'top', 0.08, ONE, turned), [0, 0.5, 0], UP)).toBe(0);
    const low = read(CUBE, 'low', 0.2, [2, 1, 1], turned);
    expect(at(low, [-0.5, 0, 0], [-1, 0, 0])).toBeCloseTo(1, 5);
    expect(at(low, [-0.45, 0, 0], UP)).toBeCloseTo(0.5, 5);
    expect(at(low, [0, 0, 0], UP)).toBe(0);
  });

  it('under: below a table top, not beside it, not on top', () => {
    const table = meshOf([...box([-0.6, 0.7, -0.6], [0.6, 0.8, 0.6]), ...box([-0.5, 0, -0.5], [-0.4, 0.72, -0.4]), ...box([0.4, 0, 0.4], [0.5, 0.72, 0.5])]);
    const r = read(table, 'under', 0.3);
    expect(at(r, [-0.4, 0.68, -0.45], [1, 0, 0])).toBeGreaterThan(0.8);
    expect(at(r, [-0.4, 0.2, -0.45], [1, 0, 0])).toBe(0);
    expect(at(r, [0, 0.8, 0], UP)).toBe(0);
    expect(at(r, [0, 0.7, 0], [0, -1, 0])).toBe(1);
    expect(at(r, [-0.45, 0, -0.45], [0, -1, 0])).toBe(0);
  });

  it('wall with a sill: streaks start under the sill', () => {
    const wall = meshOf([...box([-4.5, 0, 0], [4.5, 3.4, 0.3]), ...box([-1, 2, -0.15], [1, 2.1, 0.05])]);
    const r = read(wall, 'under', 0.8);
    const n: V3 = [0, 0, -1];
    expect(at(r, [0, 1.98, 0], n)).toBeGreaterThan(0.8);
    expect(at(r, [0, 1.6, 0], n)).toBeGreaterThan(0.2);
    expect(at(r, [0, 1.6, 0], n)).toBeLessThan(at(r, [0, 1.9, 0], n));
    expect(at(r, [2, 1.9, 0], n)).toBe(0);
    expect(at(r, [0, 2.5, 0], n)).toBe(0);
    // the crease under the sill opens downward and gathers about a third; the one on top of the sill gathers in full
    const corners = read(wall, 'corners', 0.1);
    expect(at(corners, [0, 2, 0], n)).toBeLessThan(0.5);
    expect(at(corners, [0, 2, 0], n)).toBeGreaterThan(0.05);
    expect(at(corners, [0, 2.1, 0], n)).toBeGreaterThan(0.95);
  });

  it('picture: by UVs, or from the front', () => {
    const picture = { data: new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), width: 2, height: 1 };
    const r = surfaceReach(CUBE, ONE, term('picture'), UP, picture);
    expect(at(r, [-0.5, 0, 0], UP)).toBe(0);
    expect(at(r, [0.5, 0, 0], UP)).toBeCloseTo(1, 6);
  });
});

// ---------------------------------------------------------------- the finer mesh

/** How often each edge between two places is used. */
function edgeUses(m: ParsedModel): number[] {
  const ids = new Map<string, number>();
  const id = (v: number) => {
    const k = [0, 1, 2].map((r) => Math.round(m.positions[v * 3 + r] * 1e5)).join();
    if (!ids.has(k)) ids.set(k, ids.size);
    return ids.get(k)!;
  };
  const uses = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = id(m.indices[t + e]), b = id(m.indices[t + ((e + 1) % 3)]);
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  }
  return [...uses.values()];
}

/** At random places inside the triangles: how far the straight reach is from the true one. */
function errors(m: ParsedModel, reach: Float32Array, k: number, r: SurfaceReach, samples = 4000): { worst: number; over: number } {
  let seed = 7;
  const random = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
  // by area, so that large triangles are asked too
  const area: number[] = [];
  let sum = 0;
  const p = (v: number): V3 => [m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]];
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [p(m.indices[t]), p(m.indices[t + 1]), p(m.indices[t + 2])];
    area.push((sum += Math.hypot(...cross(sub(b, a), sub(c, a))) + 1e-4));
  }
  let worst = 0, over = 0;
  for (let i = 0; i < samples; i++) {
    const want = random() * sum;
    let lo = 0, hi = area.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (area[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    let u = random(), v = random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = [1 - u - v, u, v];
    const q = [0, 0, 0], n = [0, 0, 0];
    let straight = 0;
    for (let c = 0; c < 3; c++) {
      const vi = m.indices[lo * 3 + c];
      for (let j = 0; j < 3; j++) { q[j] += m.positions[vi * 3 + j] * w[c]; n[j] += m.normals[vi * 3 + j] * w[c]; }
      straight += reach[vi * 4 + k] * w[c];
    }
    const off = Math.abs((r.curve ? r.curve(straight) : straight) - at(r, q as V3, unit(n as V3)));
    worst = Math.max(worst, off);
    if (off > 0.1) over++;
  }
  return { worst, over: over / samples };
}

const opts = { budget: 300_000, tolerance: 0.04 };
const reachOf = (m: ParsedModel, where: SurfaceMaskTerm['where'], width: number, size = ONE): RefineReach => ({ ...read(m, where, width, size), width });

describe('the finer mesh', () => {
  const shapes: [string, ParsedModel, number][] = [
    ['cube', CUBE, 0.08],
    ['L of two boxes', meshOf([...box([-0.5, 0, -0.5], [0.5, 0.2, 0.5]), ...box([-0.4, 0.1, -0.4], [-0.2, 0.9, 0.4])]), 0.08],
    ['wall with sill', meshOf([...box([-4.5, 0, 0], [4.5, 3.4, 0.3]), ...box([-1, 2, -0.15], [1, 2.1, 0.05])]), 0.1],
  ];
  for (const [name, mesh, width] of shapes) {
    it(`${name}: no cracks, and straight inside every triangle`, () => {
      const list = [reachOf(mesh, 'edges', width), reachOf(mesh, 'corners', width), reachOf(mesh, 'low', width * 2)];
      const { mesh: fine, reach } = refineForMask(mesh, ONE, list, opts);
      expect(fine.triangleCount).toBeLessThan(opts.budget);
      expect(reach.length).toBe(fine.vertexCount * 4);
      expect(edgeUses(fine).filter((n) => n !== 2).length).toBe(0);
      const e = list.map((r, k) => errors(fine, reach, k, r, 6000));
      console.log(name, fine.triangleCount, 'triangles; worst', e.map((x) => x.worst.toFixed(3)).join(' '));
      for (const x of e) expect(x.over).toBeLessThan(0.002);
    });
  }

  it('under: only the shadow borders stay rough', () => {
    const wall = shapes[2][1];
    const r = reachOf(wall, 'under', 0.8);
    const { mesh: fine, reach } = refineForMask(wall, ONE, [r], opts);
    expect(edgeUses(fine).filter((n) => n !== 2).length).toBe(0);
    const e = errors(fine, reach, 0, r);
    console.log('under', fine.triangleCount, 'triangles; worst', e.worst.toFixed(3), 'over 0.1:', e.over);
    expect(e.over).toBeLessThan(0.02);
  });

  it('keeps to the budget, groups and pieces', () => {
    const mesh: ParsedModel = { ...CUBE, groups: [{ start: 0, count: 18, material: 0 }, { start: 18, count: 18, material: 0 }], split: { names: ['a'], triPart: new Uint32Array(12) } };
    const { mesh: fine } = refineForMask(mesh, ONE, [reachOf(mesh, 'edges', 0.08)], { budget: 2000, tolerance: 0.04 });
    expect(fine.triangleCount).toBeLessThanOrEqual(2000);
    expect(fine.triangleCount).toBeGreaterThan(1500);
    expect(edgeUses(fine).filter((n) => n !== 2).length).toBe(0);
    expect(fine.groups.reduce((n, g) => n + g.count, 0)).toBe(fine.indices.length);
    expect(fine.split!.triPart.length).toBe(fine.triangleCount);
  });

  it('a mesh that needs no split keeps its geometry', () => {
    const { mesh: fine } = refineForMask(CUBE, ONE, [reachOf(CUBE, 'top', 0.08)], opts);
    expect(fine).not.toBe(CUBE);
    expect(fine.positions).toBe(CUBE.positions);
    expect(fine.indices).toBe(CUBE.indices);
  });

  it('is quick enough on a wall and on a dense mesh (times printed)', () => {
    const wall = () => meshOf(box([-4.5, 0, -0.15], [4.5, 3.4, 0.15]));
    for (const where of ['edges', 'under'] as const) {
      const m = wall();
      const t = performance.now();
      const { mesh: fine } = refineForMask(m, ONE, [reachOf(m, where, 0.04)], opts);
      console.log('wall', where, Math.round(performance.now() - t), 'ms', fine.triangleCount, 'triangles');
    }
    // a lumpy ball of 100k triangles
    const lat = 224, lon = 224, faces: Face[] = [];
    const p = (i: number, j: number): V3 => {
      const a = (i / lat) * Math.PI, b = (j / lon) * 2 * Math.PI, r = 1 + 0.03 * Math.sin(a * 9) * Math.sin(b * 7);
      return [r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b)];
    };
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) faces.push([p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)]);
    const dense = meshOf(faces);
    for (const [where, width] of [['edges', 0.04], ['edges', 0.2], ['corners', 0.08], ['under', 0.04]] as const) {
      const m = { ...dense };
      const t = performance.now();
      const { mesh: fine } = refineForMask(m, ONE, [reachOf(m, where, width)], opts);
      console.log('dense', dense.triangleCount, where, width, Math.round(performance.now() - t), 'ms', fine.triangleCount, 'triangles');
    }
    // 200k questions, 20k edges
    const coarser: Face[] = [];
    const q = (i: number, j: number): V3 => p((i * lat) / 82, (j * lon) / 82);
    for (let i = 0; i < 82; i++) for (let j = 0; j < 82; j++) coarser.push([q(i, j), q(i, j + 1), q(i + 1, j + 1), q(i + 1, j)]);
    const small = meshOf(coarser);
    const r = read(small, 'edges', 0.08);
    const t = performance.now();
    for (let i = 0; i < 200_000; i++) {
      const v = small.indices[(i * 7) % small.indices.length] * 3;
      r.at(small.positions[v], small.positions[v + 1], small.positions[v + 2], small.normals[v], small.normals[v + 1], small.normals[v + 2], 0, 0);
    }
    console.log('200k questions on', small.triangleCount, 'triangles,', Math.round(performance.now() - t), 'ms');
  }, 180_000);
});
