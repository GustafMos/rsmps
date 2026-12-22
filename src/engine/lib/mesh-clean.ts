/** The tools that tidy a shape: Merge, Weld, Fill, Flip Normals, Triangulate and Dissolve. */
import { compact, edgeKey, faceArea, faceNormal, selectedFaces, triangulateFace, type EditMesh, type V3 } from './mesh-edit';
import { openRings } from './mesh-shapes';
import { add, dot, edgeFaces, endsOf, fail, len, mul, pt, sub } from './mesh-tools-util';

const FOLDS = 'Joining those points would fold the shape into itself';

/** Move every point to `to(i)`, then drop what that flattened: repeated corners, empty faces, and walls now back to back. */
export function joinPoints(m: EditMesh, to: number[], at: Map<number, V3>): { mesh: EditMesh; map: number[] } {
  const v = m.v.slice();
  for (const [i, p] of at) v.splice(i * 3, 3, ...p);
  const faces = m.f
    .map((face) => face.map((i) => to[i]).filter((id, k, a) => id !== a[(k + 1) % a.length]))
    .filter((face) => face.length >= 3 && new Set(face).size === face.length && faceArea({ v, f: [face] }, 0) > 1e-9);
  // two faces on the same points: opposite ones were an inside wall and go, equal ones are one face
  const groups = new Map<string, number[][]>();
  for (const face of faces) {
    const key = [...face].sort((a, b) => a - b).join(',');
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(face);
  }
  const runs = (face: number[], a: number, b: number) => face[(face.indexOf(a) + 1) % face.length] === b;
  const kept = [...groups.values()].flatMap((g) => (g.length > 1 && g.some((other) => !runs(other, g[0][0], g[0][1])) ? [] : [g[0]]));
  if (!kept.length) fail('That would leave nothing of the shape');
  const { mesh, map } = compact({ v, f: kept });
  const directed = new Set<string>();
  for (const face of mesh.f) {
    face.forEach((a, k) => {
      const key = `${a}>${face[(k + 1) % face.length]}`;
      if (directed.has(key)) fail(FOLDS);
      directed.add(key);
    });
  }
  for (const uses of edgeFaces(mesh).values()) if (uses.length > 2) fail(FOLDS);
  return { mesh, map };
}

/** The picked points become one, at their middle or at the first or last one picked. `verts` is in picking order. */
export function mergePoints(m: EditMesh, verts: number[], where: string): { mesh: EditMesh; point: number | null } {
  if (verts.length < 2) fail('Pick two or more points to merge');
  const keep = where === 'last' ? verts[verts.length - 1] : verts[0];
  const middle = mul(verts.reduce<V3>((s, i) => add(s, pt(m, i)), [0, 0, 0]), 1 / verts.length);
  const to = Array.from({ length: m.v.length / 3 }, (_, i) => i);
  for (const i of verts) to[i] = keep;
  const { mesh, map } = joinPoints(m, to, new Map([[keep, where === 'center' ? middle : pt(m, keep)]]));
  return { mesh, point: map[keep] >= 0 ? map[keep] : null };
}

/** Points within `distance` of each other become one, at their middle. */
export function weld(m: EditMesh, distance: number): { mesh: EditMesh; welded: number } {
  const n = m.v.length / 3;
  const to = Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => (to[i] === i ? i : (to[i] = root(to[i])));
  // a grid as coarse as the distance, so only the neighbouring cells need looking at
  const size = Math.max(distance, 1e-6);
  const cells = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const p = pt(m, i);
    const [x, y, z] = p.map((c) => Math.floor(c / size));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) if (len(sub(p, pt(m, j))) <= distance) to[root(i)] = root(j);
    }
    const key = `${x},${y},${z}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(i);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) (groups.get(root(i)) ?? groups.set(root(i), []).get(root(i))!).push(i);
  const at = new Map<number, V3>();
  for (const [r, list] of groups) if (list.length > 1) at.set(r, mul(list.reduce<V3>((s, i) => add(s, pt(m, i)), [0, 0, 0]), 1 / list.length));
  const full = Array.from({ length: n }, (_, i) => root(i));
  return { mesh: joinPoints(m, full, at).mesh, welded: n - groups.size };
}

/** A face over each picked open ring of edges, facing the same way as the faces around it. */
export function fill(m: EditMesh, keys: string[]): { mesh: EditMesh; faces: number[] } {
  const rings = openRings(m, keys, 'Pick a whole open border: a closed ring of edges with a face on one side only');
  if (!rings.length) fail('Pick a whole open border: a closed ring of edges with a face on one side only');
  const mesh = { v: m.v.slice(), f: [...m.f.map((f) => f.slice()), ...rings] };
  const faces = rings.map((_, i) => m.f.length + i);
  for (const fi of faces) if (faceArea(mesh, fi) < 1e-9) fail('That ring is flat like a line; there is no area to fill');
  for (const uses of edgeFaces(mesh).values()) if (uses.length > 2) fail('There is already a face there');
  return { mesh, faces };
}

/** Turn faces to look the other way (all of them when none are picked). */
export function flip(m: EditMesh, faces: number[]): EditMesh {
  const want = new Set(faces.length ? faces : m.f.map((_, i) => i));
  return { v: m.v.slice(), f: m.f.map((f, fi) => (want.has(fi) ? f.slice().reverse() : f.slice())) };
}

/** Cut faces into triangles (all of them when none are picked). */
export function toTriangles(m: EditMesh, faces: number[]): { mesh: EditMesh; faces: number[] } {
  const want = new Set(faces.length ? faces : m.f.map((_, i) => i));
  const f = m.f.map((face) => face.slice());
  const made: number[] = [];
  for (const fi of want) {
    if (!m.f[fi]) continue;
    const t = triangulateFace(m, fi);
    for (let k = 0; k < t.length; k += 3) {
      const tri = [t[k], t[k + 1], t[k + 2]];
      if (faceArea({ v: m.v, f: [tri] }, 0) < 1e-9) fail('One of those faces has points in a straight line and cannot be split cleanly');
      if (k === 0) {
        f[fi] = tri;
        made.push(fi);
      } else {
        made.push(f.length);
        f.push(tri);
      }
    }
  }
  return { mesh: { v: m.v.slice(), f }, faces: made };
}

/** Take away the picked edges between flat neighbours, so the two faces become one. */
export function dissolve(m: EditMesh, keys: string[]): { mesh: EditMesh; faces: number[] } {
  const CANNOT = 'Dissolve works on edges between two faces that lie flat together';
  const faces: (number[] | null)[] = m.f.map((f) => f.slice());
  const merged = new Set<number>();
  let done = 0;
  for (const key of keys) {
    const [a, b] = endsOf(key);
    const has = (face: number[] | null, x: number, y: number) => !!face && face.includes(x) && face[(face.indexOf(x) + 1) % face.length] === y;
    const one = faces.findIndex((f) => has(f, a, b));
    const two = faces.findIndex((f) => has(f, b, a));
    if (one < 0 || two < 0) continue;
    if (dot(faceNormal({ v: m.v, f: [faces[one]!] }, 0), faceNormal({ v: m.v, f: [faces[two]!] }, 0)) < 0.999) fail(CANNOT);
    // the edges of both that the other one does not run back over
    const next = new Map<number, number>();
    for (const [mine, theirs] of [[faces[one]!, faces[two]!], [faces[two]!, faces[one]!]]) {
      mine.forEach((x, k) => {
        const y = mine[(k + 1) % mine.length];
        if (has(theirs, y, x)) return;
        if (next.has(x)) fail(CANNOT);
        next.set(x, y);
      });
    }
    const ring = [next.keys().next().value as number];
    while (next.get(ring[ring.length - 1]) !== ring[0] && ring.length <= next.size) ring.push(next.get(ring[ring.length - 1])!);
    if (ring.length !== next.size || edgeKey(a, b) !== key) fail(CANNOT);
    faces[one] = ring;
    faces[two] = null;
    merged.add(one);
    done++;
  }
  if (!done) fail(CANNOT);
  const kept: number[][] = [];
  const made: number[] = [];
  faces.forEach((f, fi) => {
    if (!f) return;
    if (merged.has(fi)) made.push(kept.length);
    kept.push(f);
  });
  return { mesh: compact({ v: m.v.slice(), f: kept }).mesh, faces: made };
}
