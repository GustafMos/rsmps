import { describe, expect, it } from 'vitest';
import { parseModelBytes } from './gen-model-load';
import {
  averageNormal, deleteSel, edgeKey, edgesOf, extrudeFaces, faceCenter, faceNormal, insetFaces, selectedFaces, selectedVerts, smoothMesh,
  startMesh, subdivideFaces, toGlb, toObj, toParsedModel, transformVerts, triangulate, validMesh, type EditMesh,
} from './mesh-edit';

const edgeUse = (m: EditMesh) => {
  const c = new Map<string, number>();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const k = edgeKey(f[i], f[(i + 1) % f.length]);
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return c;
};
const closed = (m: EditMesh) => [...edgeUse(m).values()].every((n) => n === 2);
const outward = (m: EditMesh) => m.f.every((_, fi) => {
  const c = faceCenter(m, fi);
  const n = faceNormal(m, fi);
  return c[0] * n[0] + c[1] * n[1] + c[2] * n[2] > 0;
});
const unusedVerts = (m: EditMesh) => {
  const used = new Set(m.f.flat());
  return m.v.length / 3 - used.size;
};
const cube = () => startMesh('cube');

describe('start shapes', () => {
  it('have the promised counts, are closed (except the plane) and face outward', () => {
    const c = cube();
    expect([c.v.length / 3, c.f.length]).toEqual([8, 6]);
    const cy = startMesh('cylinder');
    expect([cy.v.length / 3, cy.f.length]).toEqual([24, 14]);
    const s = startMesh('sphere');
    expect(s.f.filter((f) => f.length === 3).length).toBe(24);
    expect(s.f.filter((f) => f.length === 4).length).toBe(12 * 6);
    for (const m of [c, cy, s]) {
      expect(closed(m)).toBe(true);
      expect(outward(m)).toBe(true);
    }
    const pl = startMesh('plane');
    expect(pl.f.length).toBe(4);
    for (let i = 0; i < 4; i++) expect(faceNormal(pl, i)[1]).toBeCloseTo(1);
  });
});

describe('reading', () => {
  it('validMesh survives garbage', () => {
    expect(validMesh(null)).toBeNull();
    expect(validMesh('x')).toBeNull();
    expect(validMesh({ v: [0, 1], f: [] })).toBeNull();
    expect(validMesh({ v: [0, 0, NaN], f: [] })).toBeNull();
    expect(validMesh({ v: [0, 0, 0, 1, 0, 0, 0, 1, 0], f: [[0, 1, 2], [0, 1, 9], [0, 1], [0, 0, 1], 'x', [0, 1, 1.5], [0, 1, 2, 2]] })).toEqual({ v: [0, 0, 0, 1, 0, 0, 0, 1, 0], f: [[0, 1, 2], [0, 1, 2]] });
    expect(validMesh(JSON.parse(JSON.stringify(cube())))).toEqual(cube());
  });
  it('edges, selections and normals', () => {
    const m = cube();
    expect(edgesOf(m).length).toBe(12);
    expect(selectedVerts(m, { mode: 'face', ids: [0] }).length).toBe(4);
    expect(selectedVerts(m, { mode: 'edge', ids: [edgeKey(0, 1), 'junk'] })).toEqual([0, 1]);
    expect(selectedVerts(m, { mode: 'point', ids: [3, 99, 'x'] })).toEqual([3]);
    // all four corners of face 0 selected as points: that face (and only it) is selected
    const f0 = m.f[0];
    expect(selectedFaces(m, { mode: 'point', ids: f0 })).toEqual([0]);
    expect(selectedFaces(m, { mode: 'point', ids: [0, 1] })).toEqual([]);
    const top = m.f.findIndex((_, i) => faceNormal(m, i)[1] > 0.99);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(averageNormal(m, [top])[1]).toBeCloseTo(1);
    averageNormal(m, [0, 0]).forEach((x, k) => expect(x).toBeCloseTo(faceNormal(m, 0)[k]));
  });
  it('transformVerts returns a new mesh and leaves the old one alone', () => {
    const m = cube();
    const before = JSON.stringify(m);
    const t = transformVerts(m, [0], (p) => [p[0] + 1, p[1], p[2]]);
    expect(JSON.stringify(m)).toBe(before);
    expect(t.v[0]).toBeCloseTo(m.v[0] + 1);
    expect(t.v.slice(3)).toEqual(m.v.slice(3));
  });
});

describe('editing a cube', () => {
  it('extrude one face: 5 + 4 faces, closed, outward after pulling', () => {
    const m = cube();
    const top = m.f.findIndex((_, i) => faceNormal(m, i)[1] > 0.99);
    const e = extrudeFaces(m, [top]);
    expect(e.mesh.f.length).toBe(10);
    expect(e.mesh.v.length / 3).toBe(12);
    expect(e.faces).toEqual([top]);
    expect(e.verts.length).toBe(4);
    expect(closed(e.mesh)).toBe(true);
    const n = averageNormal(e.mesh, e.faces);
    const pulled = transformVerts(e.mesh, e.verts, (p) => [p[0] + n[0], p[1] + n[1], p[2] + n[2]]);
    expect(closed(pulled)).toBe(true);
    expect(outward(pulled)).toBe(true);
    expect(Math.max(...pulled.v.filter((_, i) => i % 3 === 1))).toBeCloseTo(1.5);
    expect(unusedVerts(e.mesh)).toBe(0);
  });
  it('extrude two neighbouring faces as one region: sides only on the outline', () => {
    const m = cube();
    const top = m.f.findIndex((_, i) => faceNormal(m, i)[1] > 0.99);
    const share = (a: number[], b: number[]) => a.filter((i) => b.includes(i)).length === 2;
    const nb = m.f.findIndex((f, i) => i !== top && share(f, m.f[top]));
    const e = extrudeFaces(m, [top, nb]);
    // 6 faces stay as faces, outline of the 2-face region has 6 edges
    expect(e.mesh.f.length).toBe(6 + 6);
    expect(closed(e.mesh)).toBe(true);
    const n = averageNormal(e.mesh, e.faces);
    expect(outward(transformVerts(e.mesh, e.verts, (p) => [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3, p[2] + n[2] * 0.3]))).toBe(true);
  });
  it('extrude every face of a closed shape is sane', () => {
    const m = cube();
    const e = extrudeFaces(m, [0, 1, 2, 3, 4, 5]);
    expect(e.mesh.f.length).toBe(6);
    expect(e.mesh.v.length / 3).toBe(8);
    expect(closed(e.mesh)).toBe(true);
    expect(outward(e.mesh)).toBe(true);
    expect(e.verts.length).toBe(8);
  });
  it('inset: ring of quads, no cracks, inner faces keep their numbers', () => {
    const m = cube();
    const r = insetFaces(m, [0], 0.3);
    expect(r.mesh.f.length).toBe(10);
    expect(r.mesh.v.length / 3).toBe(12);
    expect(r.faces).toEqual([0]);
    expect(closed(r.mesh)).toBe(true);
    expect(outward(r.mesh)).toBe(true);
    const all = insetFaces(m, [0, 1, 2, 3, 4, 5], 0.2);
    expect(all.mesh.f.length).toBe(6 + 24);
    expect(closed(all.mesh)).toBe(true);
    // the inner face is smaller, around the same centre
    expect(faceCenter(r.mesh, 0)[0]).toBeCloseTo(faceCenter(m, 0)[0]);
  });
  it('subdivide: one face -> 4 and neighbours get midpoints; all faces -> 24; no cracks', () => {
    const m = cube();
    const one = subdivideFaces(m, [0]);
    expect(one.faces.length).toBe(4);
    expect(one.mesh.f.length).toBe(9);
    expect(one.mesh.f.filter((f) => f.length === 5).length).toBe(4); // the four neighbours became n-gons
    expect(closed(one.mesh)).toBe(true);
    expect(outward(one.mesh)).toBe(true);
    const all = subdivideFaces(m, [0, 1, 2, 3, 4, 5]);
    expect(all.mesh.f.length).toBe(24);
    expect(all.mesh.v.length / 3).toBe(26);
    expect(closed(all.mesh)).toBe(true);
    const tri = subdivideFaces(startMesh('sphere'), [0]);
    expect(tri.faces.length).toBe(4);
    expect(closed(tri.mesh)).toBe(true);
    const ngon = subdivideFaces(startMesh('cylinder'), [12]);
    expect(ngon.faces.length).toBe(12);
    expect(closed(ngon.mesh)).toBe(true);
  });
  it('delete drops faces and unused points and renumbers', () => {
    const m = cube();
    const d = deleteSel(m, { mode: 'face', ids: [0] });
    expect(d.f.length).toBe(5);
    expect(d.v.length / 3).toBe(8); // every corner is still used by other faces
    const two = deleteSel(m, { mode: 'face', ids: [0, 1, 2] });
    expect(unusedVerts(two)).toBe(0);
    expect(Math.max(...two.f.flat())).toBe(two.v.length / 3 - 1);
    expect(deleteSel(m, { mode: 'point', ids: [0] }).f.length).toBe(3);
    expect(deleteSel(m, { mode: 'edge', ids: [edgeKey(m.f[0][0], m.f[0][1])] }).f.length).toBe(4);
    expect(deleteSel(m, { mode: 'face', ids: [0, 1, 2, 3, 4, 5] })).toEqual({ v: [], f: [] });
    expect(m.f.length).toBe(6);
  });
});

describe('smoothing', () => {
  it('cube level 1 = 24 quads / 26 points, level 0 is the input, closed and outward', () => {
    const m = cube();
    expect(smoothMesh(m, 0)).toBe(m);
    const s = smoothMesh(m, 1);
    expect([s.f.length, s.v.length / 3]).toEqual([24, 26]);
    expect(s.f.every((f) => f.length === 4)).toBe(true);
    expect(closed(s)).toBe(true);
    expect(outward(s)).toBe(true);
    // every point is pulled in from the sharp corners (distance from the middle at most that of a cube corner, 0.866)
    expect(Math.max(...Array.from({ length: 26 }, (_, i) => Math.hypot(s.v[i * 3], s.v[i * 3 + 1], s.v[i * 3 + 2])))).toBeLessThan(0.8);
    const s3 = smoothMesh(m, 3);
    expect(s3.f.length).toBe(6 * 4 ** 3);
    expect(closed(s3)).toBe(true);
  });
  it('an open plane keeps its boundary (boundary rule) and does not shrink to a point', () => {
    const p = startMesh('plane');
    const s = smoothMesh(p, 2);
    expect(Math.max(...s.v.filter((_, i) => i % 3 === 0))).toBeCloseTo(0.5, 5);
    expect(s.v.filter((_, i) => i % 3 === 1).every((y) => y === 0)).toBe(true);
  });
  it('refuses a huge result with a readable message', () => {
    let m = cube();
    m = subdivideFaces(m, [0, 1, 2, 3, 4, 5]).mesh;
    m = subdivideFaces(m, m.f.map((_, i) => i)).mesh;
    m = subdivideFaces(m, m.f.map((_, i) => i)).mesh;
    m = subdivideFaces(m, m.f.map((_, i) => i)).mesh;
    m = subdivideFaces(m, m.f.map((_, i) => i)).mesh;
    expect(m.f.length).toBeGreaterThan(5000);
    expect(() => smoothMesh(m, 3)).toThrow(/limit/);
  });
});

describe('triangles and files', () => {
  it('triangulate: quads, a concave L-shape, a fan fallback', () => {
    expect(triangulate(cube()).length).toBe(36);
    // an L-shaped hexagon in the xy plane, wound like a front face (clockwise in right-handed x/y = counter-clockwise on screen? the helper decides), area 3
    const L = { v: [0, 0, 0, 2, 0, 0, 2, 1, 0, 1, 1, 0, 1, 2, 0, 0, 2, 0], f: [[0, 1, 2, 3, 4, 5]] };
    if (faceNormal(L, 0)[2] < 0) L.f[0].reverse();
    const t = triangulate(L);
    expect(t.length).toBe(12);
    let area = 0;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i], t[i + 1], t[i + 2]].map((k) => [L.v[k * 3], L.v[k * 3 + 1]]);
      const ar = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
      area += Math.abs(ar);
      // every triangle keeps the face's winding
      const tn = { v: [...L.v], f: [[t[i], t[i + 1], t[i + 2]]] };
      expect(faceNormal(tn, 0)[2]).toBeCloseTo(faceNormal(L, 0)[2]);
    }
    expect(area).toBeCloseTo(3);
  });
  it('toParsedModel: flat splits per face, smooth shares points; edges are polygon edges', () => {
    const flat = toParsedModel(cube(), { smooth: 0, flat: true });
    expect(flat.vertexCount).toBe(24);
    expect(flat.triangleCount).toBe(12);
    expect(flat.wireIndices!.length).toBe(24 * 2 / 2 * 2); // 6 faces x 4 edges x 2
    const soft = toParsedModel(cube(), { smooth: 0, flat: false });
    expect(soft.vertexCount).toBe(8);
    expect(soft.wireIndices!.length).toBe(24);
    for (let i = 0; i < soft.vertexCount; i++) expect(Math.hypot(soft.normals[i * 3], soft.normals[i * 3 + 1], soft.normals[i * 3 + 2])).toBeCloseTo(1);
    const sm = toParsedModel(cube(), { smooth: 1, flat: false });
    expect(sm.vertexCount).toBe(26);
    expect(sm.triangleCount).toBe(48);
    expect(toParsedModel({ v: [], f: [] }, { smooth: 0, flat: true }).triangleCount).toBe(0);
  });
  it('glb and obj read back with the same triangles and size', () => {
    const m = extrudeFaces(cube(), [0]);
    const mesh = transformVerts(m.mesh, m.verts, (p) => [p[0] + 0.3, p[1] + 0.4, p[2] + 0.5]);
    const want = toParsedModel(mesh, { smooth: 0, flat: true });
    const glb = toGlb(mesh, [1, 0.5, 0.25, 1]);
    const obj = new TextEncoder().encode(toObj(mesh, 'My shape'));
    for (const bytes of [glb, obj]) {
      const got = parseModelBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      expect(got.triangleCount).toBe(want.triangleCount);
      for (let k = 0; k < 3; k++) {
        expect(got.bounds.min[k]).toBeCloseTo(want.bounds.min[k], 4);
        expect(got.bounds.max[k]).toBeCloseTo(want.bounds.max[k], 4);
      }
      // the loaders' normals agree with the winding: a face seen from outside runs counter-clockwise on screen, i.e. outward = minus the right-handed cross product
      for (let i = 0; i < got.indices.length; i += 3) {
        const [a, b, c] = [got.indices[i], got.indices[i + 1], got.indices[i + 2]];
        const P = (k: number) => [got.positions[k * 3], got.positions[k * 3 + 1], got.positions[k * 3 + 2]];
        const [pa, pb, pc] = [P(a), P(b), P(c)];
        const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        const w = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
        const cr = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const dotp = -(cr[0] * got.normals[a * 3] + cr[1] * got.normals[a * 3 + 1] + cr[2] * got.normals[a * 3 + 2]);
        expect(dotp).toBeGreaterThan(0);
      }
    }
    const g = parseModelBytes(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer);
    // sRGB (1, 0.5, 0.25) survives the linear factor round trip
    expect(g.materials[0].baseColor[0]).toBeCloseTo(1, 2);
    expect(g.materials[0].baseColor[1]).toBeCloseTo(0.5, 2);
    expect(g.materials[0].baseColor[2]).toBeCloseTo(0.25, 2);
    expect(toObj(cube(), 'a b')).toContain('o a_b');
    expect(() => parseModelBytes(toGlb({ v: [], f: [] }, [1, 1, 1, 1]).buffer as ArrayBuffer)).not.toThrow(/crash/);
  });
});
