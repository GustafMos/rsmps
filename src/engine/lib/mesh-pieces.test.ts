import { beforeAll, describe, expect, it } from 'vitest';
import { findPieces, pieceMesh, pieceParts } from './mesh-pieces';
import { toParsedModel } from './mesh-edit';
import { loadBooleans, runRecipe } from './recipe';
import type { ParsedModel } from './gen-model';
import type { MaterialValue, ModelPart } from '../types';

beforeAll(() => loadBooleans());

type V3 = [number, number, number];
const mesh = (text: string, flat = true): ParsedModel => toParsedModel(runRecipe(text).mesh, { smooth: 0, flat });
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const degrees = (a: V3, b: V3) => (Math.acos(Math.min(1, Math.abs(dot(unit(a), unit(b))))) * 180) / Math.PI;

/** A turn about x by `x` degrees, then y, then z (the recipe's rot). */
function turn(v: V3, x: number, y: number, z: number): V3 {
  const r = (d: number) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];
  let [a, b, c] = v;
  let [co, s] = r(x);
  [b, c] = [b * co - c * s, b * s + c * co];
  [co, s] = r(y);
  [a, c] = [a * co + c * s, -a * s + c * co];
  [co, s] = r(z);
  [a, b] = [a * co - b * s, a * s + b * co];
  return [a, b, c];
}

/** Per triangle: corners (times ratio), UVs, outward normal and the surface gradients of the picture's right (2u-1) and up (1-2v). */
function triangles(m: ParsedModel, ratio: V3 = [1, 1, 1]) {
  return Array.from({ length: m.indices.length / 3 }, (_, t) => {
    const id = [0, 1, 2].map((k) => m.indices[t * 3 + k]);
    const p = id.map((v) => [0, 1, 2].map((r) => m.positions[v * 3 + r] * ratio[r]) as V3);
    const uv = id.map((v) => [m.uvs[v * 2], m.uvs[v * 2 + 1]]);
    const e1 = sub(p[1], p[0]), e2 = sub(p[2], p[0]);
    // outward: as the vertex normals say, whatever the winding
    const g0 = unit(cross(e1, e2));
    const facing = id.reduce((s, v) => s + g0[0] * m.normals[v * 3] + g0[1] * m.normals[v * 3 + 1] + g0[2] * m.normals[v * 3 + 2], 0);
    const n: V3 = facing < 0 ? [-g0[0], -g0[1], -g0[2]] : g0;
    const g = (value: number[]): V3 => {
      const d1 = value[1] - value[0], d2 = value[2] - value[0];
      const a = dot(e1, e1), b = dot(e1, e2), c = dot(e2, e2), det = a * c - b * b;
      const x = (d1 * c - d2 * b) / det, y = (d2 * a - d1 * b) / det;
      return [e1[0] * x + e2[0] * y, e1[1] * x + e2[1] * y, e1[2] * x + e2[2] * y];
    };
    return { t, p, uv, n, right: g(uv.map((q) => 2 * q[0] - 1)), up: g(uv.map((q) => 1 - 2 * q[1])) };
  });
}

/** Every side triangle: the picture runs along `axis`, unmirrored (as on the plain -z face), at one size. */
function checkSides(m: ParsedModel, axis: V3, ratio: V3 = [1, 1, 1]): number {
  let worst = 0;
  for (const f of triangles(m, ratio)) {
    if (Math.abs(dot(f.n, unit(axis))) > 0.7) continue;
    worst = Math.max(worst, degrees(f.right, axis));
    expect(dot(cross(f.right, f.up), f.n)).toBeLessThan(0);
  }
  return worst;
}

/** How many long edges of a box the UVs do not run over. */
function breaks(m: ParsedModel, axis: V3): number {
  const at = new Map<string, string[]>();
  const edges = new Map<string, number>();
  for (const f of triangles(m)) {
    if (Math.abs(dot(f.n, unit(axis))) > 0.7) continue;
    for (let k = 0; k < 3; k++) {
      const a = f.p[k], b = f.p[(k + 1) % 3];
      const along = sub(b, a);
      if (degrees(along, axis) > 1) continue;
      const ends = [[a, f.uv[k]], [b, f.uv[(k + 1) % 3]]] as [V3, number[]][];
      ends.sort((x, y) => dot(x[0], axis) - dot(y[0], axis));
      const key = ends.map((e) => e[0].map((v) => v.toFixed(4)).join()).join('|');
      const value = ends.map((e) => e[1]);
      const had = at.get(key);
      if (!had) at.set(key, [JSON.stringify(value)]);
      else {
        const other = JSON.parse(had[0]) as number[][];
        const same = value.every((q, i) => Math.abs(q[0] - other[i][0]) < 1e-4 && Math.abs(q[1] - other[i][1]) < 1e-4);
        edges.set(key, same ? 0 : 1);
      }
    }
  }
  expect(edges.size).toBe(4);
  return [...edges.values()].reduce((a, b) => a + b, 0);
}

describe('pieces', () => {
  it.each<[string, string, number]>([
    ['a box', 'box 3 0.3 0.3', 1],
    ['two boards sharing a face', 'box 1 0.2 0.3 | add (box 1 0.2 0.3 | at 0 0.2 0)', 2],
    ['four planks side by side', 'box 2 0.1 0.2 | array 4 0 0 0.2', 4],
    ['a box with a hole cut through', 'box 2 1 1 | cut (cyl 0.2 3)', 1],
    ['two boxes touching at an edge', 'box 1 1 1 | add (box 1 1 1 | at 1 1 0)', 2],
    ['post and beam', 'box 0.2 2 0.2 | add (box 2 0.2 0.2 | at 0.5 0.8 0)', 2],
    ['a sphere', 'sphere 1', 1],
  ])('%s', (_, text, count) => {
    for (const flat of [true, false]) expect(findPieces(mesh(text, flat)).count).toBe(count);
  });
});

describe('UVs along each piece', () => {
  it('a box along X is the identity; along Y, Z or tilted the picture runs along it', () => {
    const cases: [string, V3][] = [
      ['box 3 0.3 0.3', [1, 0, 0]],
      ['box 0.3 3 0.3', [0, 1, 0]],
      ['box 0.3 0.3 3', [0, 0, 1]],
      ['box 3 0.3 0.3 | rot 0 0 37', turn([1, 0, 0], 0, 0, 37)],
      ['box 3 0.3 0.3 | rot 20 0 37', turn([1, 0, 0], 20, 0, 37)],
    ];
    for (const [text, axis] of cases) {
      const m = pieceMesh(mesh(text), [1, 1, 1]);
      const worst = checkSides(m, axis);
      console.log(`${text}: ${worst.toFixed(3)} deg off, ${breaks(m, axis)} broken long edge`);
      expect(worst).toBeLessThan(0.5);
      expect(breaks(m, axis)).toBe(1);
      for (const f of triangles(m)) {
        expect(Math.hypot(...f.right)).toBeCloseTo(1, 4);
        expect(Math.hypot(...f.up)).toBeCloseTo(1, 4);
      }
    }
    // the identity: on the front face right is x and up is y (one shift for the piece)
    const front = triangles(pieceMesh(mesh('box 3 0.3 0.3'), [1, 1, 1])).filter((f) => f.n[2] < -0.9);
    for (const f of front) {
      expect(dot(f.right, [1, 0, 0])).toBeCloseTo(1, 5);
      expect(dot(f.up, [0, 1, 0])).toBeCloseTo(1, 5);
    }
  });

  it('keeps one size with a non uniform ratio', () => {
    const ratio: V3 = [1, 0.5, 0.2];
    const m = pieceMesh(mesh('box 1 1 1'), ratio);
    for (const f of triangles(m, ratio)) {
      expect(Math.hypot(...f.right)).toBeCloseTo(1, 4);
      expect(Math.hypot(...f.up)).toBeCloseTo(1, 4);
    }
    expect(checkSides(m, [1, 0, 0], ratio)).toBeLessThan(0.5);
  });

  it('keeps the vertex numbers and drops the polygons', () => {
    const src = mesh('box 3 0.3 0.3', false);
    const m = pieceMesh(src, [1, 1, 1]);
    expect(m.polys).toBeUndefined();
    expect(m.hasUVs).toBe(true);
    expect(m.vertexCount).toBeGreaterThan(src.vertexCount);
    expect(Array.from(m.positions.subarray(0, src.vertexCount * 3))).toEqual(Array.from(src.positions));
    for (let i = 0; i < src.indices.length; i++) {
      for (let r = 0; r < 3; r++) expect(m.positions[m.indices[i] * 3 + r]).toBe(src.positions[src.indices[i] * 3 + r]);
    }
    expect(pieceMesh(src, [1, 1, 1])).toBe(m);
  });

  it('post and beam: each along its own side, shifted apart', () => {
    const src = mesh('box 0.2 2 0.2 | add (box 2 0.2 0.2 | at 0.5 0.8 0)');
    const { triPiece } = findPieces(src);
    const all = triangles(pieceMesh(src, [1, 1, 1]));
    const shifts: number[] = [];
    for (const [p, axis] of [[0, [0, 1, 0]], [1, [1, 0, 0]]] as [number, V3][]) {
      const own = all.filter((f) => triPiece[f.t] === p && Math.abs(dot(f.n, axis)) < 0.7);
      for (const f of own) expect(degrees(f.right, axis)).toBeLessThan(0.5);
      const front = own.find((f) => f.n[2] < -0.9)!;
      shifts.push(2 * front.uv[0][0] - 1 - dot(front.p[0], axis));
    }
    expect(Math.abs(shifts[0] - shifts[1])).toBeGreaterThan(0.05);
  });

  it('a round leg: along Y, the way round never jumps', () => {
    for (const text of ['cyl 0.1 1', 'lathe (rect 0.1 1 | at 0.05 0) 24', 'cyl 0.1 1 | rot 0 0 40']) {
      const axis: V3 = text.includes('rot') ? turn([0, 1, 0], 0, 0, 40) : [0, 1, 0];
      for (const flat of [true, false]) {
        const m = pieceMesh(mesh(text, flat), [1, 1, 1]);
        expect(checkSides(m, axis)).toBeLessThan(0.5);
        for (const f of triangles(m)) {
          if (Math.abs(dot(f.n, axis)) > 0.85) continue;
          const up = f.uv.map((q) => 1 - 2 * q[1]);
          expect(Math.max(...up) - Math.min(...up)).toBeLessThan(Math.PI * 0.1);
        }
      }
    }
  });

  it('an L shaped board runs along its longer arm; a tapered post along its length', () => {
    const L = pieceMesh(mesh('slab (poly 0,0 3,0 3,0.5 0.5,0.5 0.5,2 0,2) 0.1'), [1, 1, 1]);
    const face = triangles(L).filter((f) => Math.abs(f.n[2]) > 0.9);
    for (const f of face) expect(degrees(f.right, [1, 0, 0])).toBeLessThan(0.5);
    const post = pieceMesh(mesh('cone 0.14 0.1 1 4'), [1, 1, 1]);
    const off = Math.max(...triangles(post).filter((f) => Math.abs(f.n[1]) < 0.7).map((f) => degrees(f.right, [f.n[1] * -f.n[0], 1 - f.n[1] * f.n[1], f.n[1] * -f.n[2]])));
    console.log(`tapered post: ${off.toFixed(3)} deg off the face's own up line`);
    expect(off).toBeLessThan(1);
    // a strong taper keeps its middle, not one of its leaning edges
    for (const f of triangles(pieceMesh(mesh('cone 0.3 0.1 1.4 4'), [1, 1, 1]))) {
      if (Math.abs(f.n[1]) < 0.7) expect(degrees(f.right, [-f.n[1] * f.n[0], 1 - f.n[1] * f.n[1], -f.n[1] * f.n[2]])).toBeLessThan(2);
    }
  });
});

describe('pieceParts', () => {
  const material = (grain = 'piece', more: Record<string, unknown> = {}): MaterialValue =>
    ({ kind: 'material', model: 'physical', phys: { mapGrain: grain, mapPlace: 'wrap', ...more }, d: [0.5, 0, 0, 0], maps: {} }) as unknown as MaterialValue;
  const M = (sx: number, sy: number, sz: number) => [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1];

  it('returns the same array when nothing asks, and leaves live, skinned and textured meshes', () => {
    const box = mesh('box 1 1 1');
    const textured = { ...box, materials: [{ ...box.materials[0], texture: {} }] } as unknown as ParsedModel;
    const parts: ModelPart[] = [
      { mesh: box, matrix: M(1, 1, 1) },
      { mesh: box, matrix: M(1, 1, 1), material: material('x') },
      { mesh: { ...box, liveKey: 'a' }, matrix: M(1, 1, 1), material: material() },
      { mesh: { ...box, skin: {} as ParsedModel['skin'] }, matrix: M(1, 1, 1), material: material() },
      { mesh: textured, matrix: M(1, 1, 1), material: material() },
      { mesh: box, matrix: [], material: material() },
    ];
    expect(pieceParts(parts)).toBe(parts);
  });

  it('switches to the UVs, the same Material for equal parts, copies apart, once', () => {
    const box = mesh('box 1 1 1'), wood = material(), other = material('x');
    const parts: ModelPart[] = [
      { mesh: box, matrix: M(2, 0.2, 0.2), material: wood },
      { mesh: mesh('box 1 1 1'), matrix: M(2, 0.2, 0.2), material: wood },
      { mesh: box, matrix: M(2, 0.2, 0.2), material: other },
    ];
    const out = pieceParts(parts);
    expect(out[2]).toBe(parts[2]);
    expect(out[0].material!.phys!.mapPlace).toBe('uv');
    expect(out[0].material!.phys!.mapGrain).toBe('x');
    expect(out[0].material!.d).toEqual([1, 0, 0, 0]);
    expect(out[1].material!.d[1]).not.toBe(0);
    expect(out[1].material!.d[2]).not.toBe(0);
    const again = pieceParts(parts);
    expect(again[0].material).toBe(out[0].material);
    expect(again[1].material).toBe(out[1].material);
    expect(again[0].mesh).toBe(out[0].mesh);
    expect(pieceParts(out)).toBe(out);
    // sized by the object: Texture scale as it is, the mesh's own proportions
    const own = pieceParts([{ mesh: box, matrix: M(2, 0.2, 0.2), material: material('piece', { mapFrame: 'object' }) }]);
    expect(own[0].material!.d[0]).toBe(0.5);
    expect(own[0].mesh).toBe(pieceMesh(box, [1, 1, 1]));
  });

  it('switches the Materials of layers that ask, and only those', () => {
    const wood = material(), plain = material('x');
    const host = { ...plain, layers: [{ material: wood }, { material: plain }] };
    const part = { mesh: mesh('box 1 1 1'), matrix: M(1, 1, 1), material: host } as ModelPart;
    const [out, same] = pieceParts([part, { ...part, matrix: M(1, 1, 1), mesh: mesh('box 1 1 2') }]);
    const got = out.material as typeof host;
    expect(got.phys).toBe(plain.phys);
    expect(got.layers[0].material.phys!.mapPlace).toBe('uv');
    expect(got.layers[1].material).toBe(plain);
    expect(same.material).toBe(got);
  });
});
