/**
 * cut / join / common, done by manifold-3d (WebAssembly, Apache-2.0). It is loaded only when a recipe uses one, then kept. Its
 * output is triangles, so flat neighbours are merged back into polygons: bevel and the selectors need real faces.
 */
import type { ManifoldToplevel } from 'manifold-3d';
import { compact, triangulate, type EditMesh, type V3 } from '../mesh-edit';
import { cross, dot, len, pt, sub, unit } from '../mesh-tools-util';

export type BooleanOp = 'cut' | 'join' | 'common';

let wasm: ManifoldToplevel | null = null;
let loading: Promise<void> | null = null;

export const booleansReady = (): boolean => wasm !== null;

export function loadBooleans(): Promise<void> {
  loading ??= (async () => {
    const Module = (await import('manifold-3d')).default;
    const w = await Module();
    w.setup();
    wasm = w;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** manifold's triangles as a polygon mesh of ours. */
function fromManifold(g: ReturnType<InstanceType<ManifoldToplevel['Manifold']>['getMesh']>): EditMesh {
  const to = Array.from({ length: g.vertProperties.length / g.numProp }, (_, i) => i);
  for (let i = 0; i < (g.mergeFromVert?.length ?? 0); i++) to[g.mergeFromVert[i]] = g.mergeToVert[i];
  const v: number[] = [];
  for (let i = 0; i < to.length; i++) v.push(g.vertProperties[i * g.numProp], g.vertProperties[i * g.numProp + 1], g.vertProperties[i * g.numProp + 2]);
  const f: number[][] = [];
  for (let i = 0; i < g.triVerts.length; i += 3) f.push([to[g.triVerts[i]], to[g.triVerts[i + 2]], to[g.triVerts[i + 1]]]);
  return mergeFlat(compact({ v, f }).mesh);
}

/** The union of flat outlines (counter-clockwise, in XY) pushed out along Z, centred. Null when there is nothing. */
export function extrudeUnion(outlines: [number, number][][], depth: number): EditMesh | null {
  const { CrossSection } = wasm!;
  const flat = new CrossSection(outlines) // counter-clockwise outlines, united;
  const solid = flat.extrude(depth);
  try {
    if (solid.isEmpty()) return null;
    const m = fromManifold(solid.getMesh());
    return { v: m.v.map((x, i) => (i % 3 === 2 ? x - depth / 2 : x)), f: m.f };
  } finally {
    flat.delete();
    solid.delete();
  }
}

/** Null when a solid is not closed (manifold-3d refuses it) or nothing is left. */
export function booleanMesh(op: BooleanOp, a: EditMesh, b: EditMesh): EditMesh | 'open' | 'empty' {
  const { Manifold, Mesh } = wasm!;
  const made: { delete(): void }[] = [];
  const solid = (m: EditMesh) => {
    const tri = triangulate(m);
    // manifold wants triangles counter-clockwise from outside in right-handed numbers: the mirror of ours
    for (let i = 0; i < tri.length; i += 3) [tri[i + 1], tri[i + 2]] = [tri[i + 2], tri[i + 1]];
    const s = new Manifold(new Mesh({ numProp: 3, vertProperties: Float32Array.from(m.v), triVerts: tri }));
    made.push(s);
    if (s.status() !== 'NoError') throw new Error('open');
    return s;
  };
  try {
    const x = solid(a);
    const y = solid(b);
    const r = op === 'cut' ? x.subtract(y) : op === 'join' ? x.add(y) : x.intersect(y);
    made.push(r);
    if (r.isEmpty()) return 'empty';
    return fromManifold(r.getMesh());
  } catch (e) {
    if (e instanceof Error && (e.message === 'open' || e.name === 'ManifoldError')) return 'open';
    throw e;
  } finally {
    for (const s of made) s.delete();
  }
}

/** Largest polygon merging makes (ear clipping grows fast with corners). */
const MAX_CORNERS = 200;

/** Join neighbouring triangles that lie in one plane into polygons without holes, then drop points left in the middle of a straight edge. */
export function mergeFlat(m: EditMesh): EditMesh {
  let size = 0;
  for (let i = 0; i < m.v.length; i++) size = Math.max(size, Math.abs(m.v[i]));
  const tol = Math.max(1e-5, size * 2e-6);
  const faces: (number[] | null)[] = m.f.map((f) => f.slice());
  const normal: V3[] = [];
  const area: number[] = [];
  for (const [i, f] of m.f.entries()) {
    const n = cross(sub(pt(m, f[1]), pt(m, f[0])), sub(pt(m, f[2]), pt(m, f[0])));
    area[i] = len(n);
    normal[i] = unit(n);
  }
  const owner = new Map<string, number>(); // directed edge -> face
  m.f.forEach((f, fi) => f.forEach((a, k) => owner.set(`${a}>${f[(k + 1) % f.length]}`, fi)));
  const parent = m.f.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const edges: [number, number, number][] = [];
  m.f.forEach((f) => f.forEach((a, k) => {
    const b = f[(k + 1) % f.length];
    if (a < b) edges.push([a, b, len(sub(pt(m, a), pt(m, b)))]);
  }));
  edges.sort((x, y) => y[2] - x[2] || x[0] - y[0] || x[1] - y[1]);
  for (const [a, b] of edges) {
    const one = owner.get(`${a}>${b}`);
    const two = owner.get(`${b}>${a}`);
    if (one === undefined || two === undefined) continue;
    const i = root(one);
    const j = root(two);
    if (i === j) continue;
    const [big, small] = area[i] >= area[j] ? [i, j] : [j, i];
    const n = normal[big];
    if (dot(n, normal[small]) < 0.99) continue;
    const at = pt(m, faces[big]![0]);
    if (faces[small]!.some((p) => Math.abs(dot(sub(pt(m, p), at), n)) > tol)) continue;
    const ring = union(faces[big]!, faces[small]!);
    if (!ring) continue;
    faces[big] = ring;
    faces[small] = null;
    parent[small] = big;
  }
  const out = faces.filter((f): f is number[] => !!f);
  // a point that only two faces use, on a straight line between the same neighbours in both, is not a corner
  const uses = new Map<number, number[]>();
  out.forEach((f, fi) => f.forEach((p) => (uses.get(p) ?? uses.set(p, []).get(p)!).push(fi)));
  for (const [p, fs] of uses) {
    if (fs.length !== 2) continue;
    const [one, two] = fs.map((fi) => out[fi]);
    if (one.length <= 3 || two.length <= 3) continue;
    const beside = (f: number[]) => {
      const k = f.indexOf(p);
      return [f[(k + f.length - 1) % f.length], f[(k + 1) % f.length]];
    };
    const [a, b] = beside(one);
    const [c, d] = beside(two);
    if (a !== d || b !== c || a === b) continue;
    const u = sub(pt(m, p), pt(m, a));
    const w = sub(pt(m, b), pt(m, p));
    if (dot(u, w) <= 0 || len(cross(u, w)) > tol * len(sub(pt(m, b), pt(m, a)))) continue;
    one.splice(one.indexOf(p), 1);
    two.splice(two.indexOf(p), 1);
  }
  return compact({ v: m.v, f: out }).mesh;
}

/** The outline of two faces that share one unbroken run of edges, or null (they share more, so the result would have a hole). */
function union(a: number[], b: number[]): number[] | null {
  const run = (f: number[]) => f.map((x, k) => `${x}>${f[(k + 1) % f.length]}`);
  const inA = new Set(run(a));
  const inB = new Set(run(b));
  const next = new Map<number, number>();
  let count = 0;
  for (const [mine, theirs] of [[a, inB], [b, inA]] as const) {
    for (let k = 0; k < mine.length; k++) {
      const x = mine[k];
      const y = mine[(k + 1) % mine.length];
      if (theirs.has(`${y}>${x}`)) continue;
      if (next.has(x)) return null;
      next.set(x, y);
      count++;
    }
  }
  if (count < 3 || count > MAX_CORNERS) return null;
  const start = next.keys().next().value as number;
  const ring = [start];
  for (let at = next.get(start)!; at !== start && ring.length <= count; at = next.get(at)!) ring.push(at);
  return ring.length === count ? ring : null;
}
