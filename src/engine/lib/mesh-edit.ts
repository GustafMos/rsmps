/**
 * Polygon mesh editing for the 3D Modeler node. PURE: every function returns a NEW mesh and never touches its input, so the
 * editor can keep the old mesh for undo and the node can use the mesh param directly.
 *
 * DATA. `EditMesh` is what the node's `mesh` param stores (small and JSON-safe):
 *   v   flat x,y,z per vertex, in ENGINE SPACE (x right, y up, z AWAY from the camera, see lib/gen-model.ts)
 *   f   polygons (3 or more corners) as lists of vertex indices
 *   c   optional creases (sharpness by edge), used by the smoothing (lib/subdivide.ts)
 * WINDING. A face is front-facing when its corners run counter-clockwise AS SEEN ON SCREEN, which is how the model renderer
 * (and the glTF / OBJ loaders, which only mirror z) treat it. Because engine space is a mirror of the usual right-handed one,
 * the right-handed cross product of such a face points INTO the shape; `faceNormal` returns the OUTWARD normal (the one that
 * points at the viewer), so callers never need to think about this.
 *
 * SELECTION. `Sel` = { mode, ids }: point = vertex indices, face = face indices, edge = keys "a-b" with a < b (see `edgeKey`).
 *
 * LIMITS. Smoothing refuses to build more than MAX_FACES faces (plain-English Error).
 */
import type { ModelMaterial, ParsedModel } from './gen-model';
import { DEFAULT_MATERIAL } from './gen-model';
import { writeGlb } from './glb-write';
import { catmullClarkStep, cornerNormals, creaseByAngle, FULL, meshOfPoly, polyOf } from './subdivide';

export interface EditMesh {
  v: number[];
  f: number[][];
  /** Crease sharpness by edge key (see `edgeKey`): how many smoothing levels the edge stays sharp for. Absent: none. */
  c?: Record<string, number>;
}
export type V3 = [number, number, number];
export type SelMode = 'point' | 'edge' | 'face';
export interface Sel {
  mode: SelMode;
  ids: (number | string)[];
}

/** Most faces smoothing may produce. */
export const MAX_FACES = 200_000;
const MAX_VERTS = 1_000_000;

// ---- small vector helpers ----------------------------------------------------------------------------------------------
const pt = (m: EditMesh, i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-20 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const avg = (ps: V3[]): V3 => {
  let s: V3 = [0, 0, 0];
  for (const p of ps) s = add(s, p);
  return ps.length ? mul(s, 1 / ps.length) : s;
};

/** Key of the edge between two vertices: "a-b" with a < b. */
export const edgeKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);
const parseKey = (k: string): [number, number] | null => {
  const m = /^(\d+)-(\d+)$/.exec(k);
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const copy = (m: EditMesh): EditMesh => ({ ...m, v: m.v.slice(), f: m.f.map((f) => f.slice()) });

/** The creases with every end renumbered by `map` (-1 = that point is gone). Undefined when none are left. */
export function mapCreases(c: Record<string, number> | undefined, map: (i: number) => number, into?: Record<string, number>): Record<string, number> | undefined {
  let out = into;
  for (const [k, s] of Object.entries(c ?? {})) {
    const e = parseKey(k);
    if (!e) continue;
    const a = map(e[0]), b = map(e[1]);
    if (a >= 0 && b >= 0 && a !== b) (out ??= {})[edgeKey(a, b)] = s;
  }
  return out;
}
/** `m` with these creases (none = no `c` at all, so an uncreased mesh stays exactly as it was). */
export const withCreases = (m: EditMesh, c: Record<string, number> | undefined): EditMesh => (c && Object.keys(c).length ? { v: m.v, f: m.f, c } : { v: m.v, f: m.f });

// ---- start shapes ------------------------------------------------------------------------------------------------------

/** Make every face of a convex shape centred on the origin wind the way the renderer expects (outward normal toward the viewer side). */
function orientOutward(m: EditMesh): EditMesh {
  const o = copy(m);
  o.f.forEach((f, fi) => {
    if (dot(faceNormal(o, fi), sub(faceCenter(o, fi), [0, 0, 0])) < 0) f.reverse();
  });
  return o;
}

/** A starting shape about 1 unit across, centred on the origin: cube (6 quads), plane (2 x 2 quads facing up), cylinder (12 sides + n-gon caps), sphere (12 x 8, quads and pole triangles). */
export function startMesh(kind: 'cube' | 'plane' | 'cylinder' | 'sphere'): EditMesh {
  if (kind === 'plane') {
    const v: number[] = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) v.push(i * 0.5 - 0.5, 0, j * 0.5 - 0.5);
    const f: number[][] = [];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) f.push([j * 3 + i, (j + 1) * 3 + i, (j + 1) * 3 + i + 1, j * 3 + i + 1]);
    const m = { v, f };
    m.f.forEach((face, fi) => {
      if (faceNormal(m, fi)[1] < 0) face.reverse();
    });
    return m;
  }
  if (kind === 'cylinder') {
    const N = 12;
    const v: number[] = [];
    for (const y of [-0.5, 0.5]) for (let i = 0; i < N; i++) v.push(0.5 * Math.cos((i / N) * Math.PI * 2), y, 0.5 * Math.sin((i / N) * Math.PI * 2));
    const f: number[][] = [];
    for (let i = 0; i < N; i++) f.push([i, (i + 1) % N, N + ((i + 1) % N), N + i]);
    f.push(Array.from({ length: N }, (_, i) => i));
    f.push(Array.from({ length: N }, (_, i) => N + i));
    return orientOutward({ v, f });
  }
  if (kind === 'sphere') {
    const S = 12;
    const R = 8;
    const v: number[] = [0, 0.5, 0];
    for (let r = 1; r < R; r++) {
      const a = (r / R) * Math.PI;
      for (let i = 0; i < S; i++) v.push(0.5 * Math.sin(a) * Math.cos((i / S) * Math.PI * 2), 0.5 * Math.cos(a), 0.5 * Math.sin(a) * Math.sin((i / S) * Math.PI * 2));
    }
    v.push(0, -0.5, 0);
    const ring = (r: number, i: number) => 1 + (r - 1) * S + (i % S);
    const bottom = v.length / 3 - 1;
    const f: number[][] = [];
    for (let i = 0; i < S; i++) f.push([0, ring(1, i), ring(1, i + 1)]);
    for (let r = 1; r < R - 1; r++) for (let i = 0; i < S; i++) f.push([ring(r, i), ring(r + 1, i), ring(r + 1, i + 1), ring(r, i + 1)]);
    for (let i = 0; i < S; i++) f.push([ring(R - 1, i), bottom, ring(R - 1, i + 1)]);
    return orientOutward({ v, f });
  }
  const v: number[] = [];
  for (let i = 0; i < 8; i++) v.push(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5);
  const f = [
    [0, 1, 3, 2],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 3, 7, 5],
  ];
  return orientOutward({ v, f });
}

// ---- reading -----------------------------------------------------------------------------------------------------------

/**
 * Make a mesh out of anything read from a saved project. Returns null when it is not a mesh at all (not an object, vertices not
 * a list of finite numbers in threes, faces not a list). Faces that point at missing vertices, repeat a vertex or have fewer
 * than 3 corners are dropped (a corner listed twice in a row is merged first).
 */
export function validMesh(raw: unknown): EditMesh | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { v?: unknown; f?: unknown };
  if (!Array.isArray(r.v) || !Array.isArray(r.f) || r.v.length % 3 !== 0 || r.v.length > MAX_VERTS * 3) return null;
  for (const x of r.v) if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  const n = r.v.length / 3;
  const f: number[][] = [];
  for (const face of r.f) {
    if (!Array.isArray(face)) continue;
    const out: number[] = [];
    let ok = true;
    for (const i of face) {
      if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= n) {
        ok = false;
        break;
      }
      if (out[out.length - 1] !== i) out.push(i);
    }
    if (!ok) continue;
    if (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
    if (out.length >= 3 && new Set(out).size === out.length) f.push(out);
  }
  const c: Record<string, number> = {};
  const given = (raw as { c?: unknown }).c;
  if (given && typeof given === 'object') {
    for (const [k, s] of Object.entries(given)) {
      const e = parseKey(k);
      if (e && e[0] < n && e[1] < n && typeof s === 'number' && s > 0 && Number.isFinite(s)) c[k] = Math.min(FULL, s);
    }
  }
  return withCreases({ v: (r.v as number[]).slice(), f }, c);
}

/** Unique edges as [a, b] with a < b, in the order they first appear. */
export function edgesOf(m: EditMesh): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const f of m.f) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const k = edgeKey(a, b);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(a < b ? [a, b] : [b, a]);
      }
    }
  }
  return out;
}

/** Outward unit normal of a face (the side the renderer shows). Works for concave polygons (Newell's method). */
export function faceNormal(m: EditMesh, fi: number): V3 {
  const f = m.f[fi];
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = pt(m, f[i]);
    const b = pt(m, f[(i + 1) % f.length]);
    n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]);
  }
  // Newell's vector is the right-handed one, which points into the shape in engine space: flip it
  return unit(mul(n, -1));
}

/** Average of a face's corners. */
export function faceCenter(m: EditMesh, fi: number): V3 {
  return avg(m.f[fi].map((i) => pt(m, i)));
}

/** Vertex indices a selection covers (sorted, unique): the points, the ends of the edges, or the corners of the faces. */
export function selectedVerts(m: EditMesh, sel: Sel): number[] {
  const n = m.v.length / 3;
  const out = new Set<number>();
  const ok = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
  if (sel.mode === 'point') {
    for (const id of sel.ids) if (typeof id === 'number' && ok(id)) out.add(id);
  } else if (sel.mode === 'edge') {
    for (const id of sel.ids) {
      const e = typeof id === 'string' ? parseKey(id) : null;
      if (e && ok(e[0]) && ok(e[1])) {
        out.add(e[0]);
        out.add(e[1]);
      }
    }
  } else {
    for (const fi of selectedFaces(m, sel)) for (const i of m.f[fi]) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** Face indices a selection covers: the chosen faces, or (point / edge mode) the faces whose corners are all selected. */
export function selectedFaces(m: EditMesh, sel: Sel): number[] {
  if (sel.mode === 'face') {
    const s = new Set<number>();
    for (const id of sel.ids) if (typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < m.f.length) s.add(id);
    return [...s].sort((a, b) => a - b);
  }
  const verts = new Set(selectedVerts(m, sel));
  const out: number[] = [];
  m.f.forEach((f, fi) => {
    if (f.length && f.every((i) => verts.has(i))) out.push(fi);
  });
  return out;
}

/** Unit normal of several faces together (area-weighted average); [0,1,0] when they cancel out. */
export function averageNormal(m: EditMesh, faces: number[]): V3 {
  return unit(normalSum(m, faces));
}

/** The faces' outward normals added up, each by its area: zero length when they cancel out (or there are none). */
export function normalSum(m: EditMesh, faces: number[]): V3 {
  let s: V3 = [0, 0, 0];
  for (const fi of faces) {
    if (!m.f[fi]) continue;
    s = add(s, mul(faceNormal(m, fi), faceArea(m, fi)));
  }
  return s;
}

export function faceArea(m: EditMesh, fi: number): number {
  const f = m.f[fi];
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < f.length; i++) n = add(n, cross(pt(m, f[i]), pt(m, f[(i + 1) % f.length])));
  return Math.hypot(n[0], n[1], n[2]) / 2;
}

// ---- editing -----------------------------------------------------------------------------------------------------------

/** Move the listed vertices: `fn` gets each one's position and returns the new one. Used for move / turn / size. */
export function transformVerts(m: EditMesh, verts: number[], fn: (p: V3) => V3): EditMesh {
  const o = copy(m);
  const n = m.v.length / 3;
  for (const i of new Set(verts)) {
    if (!Number.isInteger(i) || i < 0 || i >= n) continue;
    const q = fn(pt(m, i));
    o.v[i * 3] = q[0];
    o.v[i * 3 + 1] = q[1];
    o.v[i * 3 + 2] = q[2];
  }
  return o;
}

/** Drop vertices no face uses and renumber. `map` = old index -> new index (-1 when dropped). */
export function compact(m: EditMesh): { mesh: EditMesh; map: number[] } {
  const n = m.v.length / 3;
  const used = new Uint8Array(n);
  for (const f of m.f) for (const i of f) used[i] = 1;
  const map = new Array<number>(n).fill(-1);
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    if (used[i]) {
      map[i] = v.length / 3;
      v.push(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]);
    }
  }
  return { mesh: withCreases({ v, f: m.f.map((f) => f.map((i) => map[i])) }, mapCreases(m.c, (i) => map[i] ?? -1)), map };
}

const validFaceList = (m: EditMesh, faces: number[]): number[] => [...new Set(faces)].filter((i) => Number.isInteger(i) && i >= 0 && i < m.f.length).sort((a, b) => a - b);

/**
 * REGION extrude: the chosen faces that touch stay joined as one piece. They are replaced (same face numbers) by copies on new
 * vertices, and side quads join the copies to the rest of the shape along the region's outer edge only. Nothing has moved yet:
 * the caller pulls `verts` (the new top vertices, renumbered) along `averageNormal(mesh, faces)`.
 * Extruding every face of a closed shape adds no sides; the shape is simply copied onto fresh vertices (still closed).
 */
export function extrudeFaces(m: EditMesh, faces: number[]): { mesh: EditMesh; faces: number[]; verts: number[] } {
  const sel = validFaceList(m, faces);
  if (!sel.length) return { mesh: copy(m), faces: [], verts: [] };
  const dup = new Map<number, number>();
  const v = m.v.slice();
  for (const fi of sel) {
    for (const i of m.f[fi]) {
      if (!dup.has(i)) {
        dup.set(i, v.length / 3);
        v.push(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]);
      }
    }
  }
  // an edge used by exactly one selected face lies on the region's outline
  const count = new Map<string, number>();
  for (const fi of sel) {
    const f = m.f[fi];
    for (let k = 0; k < f.length; k++) {
      const key = edgeKey(f[k], f[(k + 1) % f.length]);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  const f = m.f.map((face) => face.slice());
  for (const fi of sel) f[fi] = m.f[fi].map((i) => dup.get(i)!);
  for (const fi of sel) {
    const face = m.f[fi];
    for (let k = 0; k < face.length; k++) {
      const a = face[k];
      const b = face[(k + 1) % face.length];
      if (count.get(edgeKey(a, b)) === 1) f.push([a, b, dup.get(b)!, dup.get(a)!]);
    }
  }
  const { mesh, map } = compact({ v, f, c: mapCreases(m.c, (i) => dup.get(i) ?? -1, { ...m.c }) });
  const verts = [...dup.values()].map((i) => map[i]).sort((a, b) => a - b);
  return { mesh, faces: sel, verts };
}

/** Individual inset: every chosen face gets a smaller copy of itself (`amount` 0..1 of the way to its centre) inside a ring of quads. The inner faces keep the old face numbers. */
export function insetFaces(m: EditMesh, faces: number[], amount: number): { mesh: EditMesh; faces: number[] } {
  const sel = validFaceList(m, faces);
  const t = Math.min(1, Math.max(0, Number.isFinite(amount) ? amount : 0));
  const v = m.v.slice();
  const f = m.f.map((face) => face.slice());
  for (const fi of sel) {
    const face = m.f[fi];
    const c = faceCenter(m, fi);
    const inner = face.map((i) => {
      const p = lerp(pt(m, i), c, t);
      v.push(p[0], p[1], p[2]);
      return v.length / 3 - 1;
    });
    f[fi] = inner;
    for (let k = 0; k < face.length; k++) {
      const k2 = (k + 1) % face.length;
      f.push([face[k], face[k2], inner[k2], inner[k]]);
    }
  }
  return { mesh: withCreases({ v, f }, m.c), faces: sel };
}

/**
 * Cut every chosen face into smaller ones: a quad into 4 quads, a triangle into 4 triangles, a bigger polygon into one quad per
 * corner (all around a new centre point). Neighbouring faces that were not chosen get the new edge midpoints added to their
 * outline (so they may turn into n-gons), which leaves no cracks. Returns the numbers of all the new small faces.
 */
export function subdivideFaces(m: EditMesh, faces: number[]): { mesh: EditMesh; faces: number[] } {
  const sel = validFaceList(m, faces);
  const chosen = new Set(sel);
  const v = m.v.slice();
  const mid = new Map<string, number>();
  const midOf = (a: number, b: number): number => {
    const k = edgeKey(a, b);
    let i = mid.get(k);
    if (i === undefined) {
      const p = lerp(pt(m, a), pt(m, b), 0.5);
      i = v.length / 3;
      v.push(p[0], p[1], p[2]);
      mid.set(k, i);
    }
    return i;
  };
  for (const fi of sel) {
    const f = m.f[fi];
    for (let k = 0; k < f.length; k++) midOf(f[k], f[(k + 1) % f.length]);
  }
  const out: number[][] = m.f.map((f, fi) => {
    if (chosen.has(fi)) return f;
    const g: number[] = [];
    for (let k = 0; k < f.length; k++) {
      const a = f[k];
      const b = f[(k + 1) % f.length];
      g.push(a);
      const mi = mid.get(edgeKey(a, b));
      if (mi !== undefined) g.push(mi);
    }
    return g;
  });
  const made: number[] = [];
  const put = (fi: number, first: boolean, face: number[]) => {
    if (first) {
      out[fi] = face;
      made.push(fi);
    } else {
      out.push(face);
      made.push(out.length - 1);
    }
  };
  for (const fi of sel) {
    const f = m.f[fi];
    const n = f.length;
    const e = f.map((a, k) => midOf(a, f[(k + 1) % n]));
    if (n === 3) {
      put(fi, true, [f[0], e[0], e[2]]);
      put(fi, false, [f[1], e[1], e[0]]);
      put(fi, false, [f[2], e[2], e[1]]);
      put(fi, false, [e[0], e[1], e[2]]);
    } else {
      const c = faceCenter(m, fi);
      v.push(c[0], c[1], c[2]);
      const ci = v.length / 3 - 1;
      for (let k = 0; k < n; k++) put(fi, k === 0, [f[k], e[k], ci, e[(k + n - 1) % n]]);
    }
  }
  let c: Record<string, number> | undefined = m.c && { ...m.c };
  for (const [k, i] of mid) {
    const s = c?.[k];
    if (!s) continue;
    const [a, b] = parseKey(k)!;
    delete c![k];
    c![edgeKey(a, i)] = c![edgeKey(i, b)] = s;
  }
  return { mesh: withCreases({ v, f: out }, c), faces: made };
}

/** Delete: face mode removes those faces; point / edge mode removes every face that uses one of those points or edges. Unused points are dropped and the rest renumbered. */
export function deleteSel(m: EditMesh, sel: Sel): EditMesh {
  const kill = new Set<number>();
  if (sel.mode === 'face') {
    for (const fi of selectedFaces(m, sel)) kill.add(fi);
  } else if (sel.mode === 'point') {
    const verts = new Set(selectedVerts(m, sel));
    m.f.forEach((f, fi) => {
      if (f.some((i) => verts.has(i))) kill.add(fi);
    });
  } else {
    const keys = new Set(sel.ids.filter((x): x is string => typeof x === 'string'));
    m.f.forEach((f, fi) => {
      for (let k = 0; k < f.length; k++) if (keys.has(edgeKey(f[k], f[(k + 1) % f.length]))) kill.add(fi);
    });
  }
  return compact({ v: m.v.slice(), f: m.f.filter((_, fi) => !kill.has(fi)).map((f) => f.slice()), c: m.c }).mesh;
}

// ---- smoothing ---------------------------------------------------------------------------------------------------------

/** Which edges keep their shape while smoothing: those where faces turn by more than `angle` degrees, with this sharpness. */
export interface CreaseBy {
  angle: number;
  sharp: number;
}

/**
 * Catmull-Clark smoothing, 0..5 levels (0 returns the input), with the mesh's creases (`c`) and, with `by`, the edges over an angle.
 * Open edges keep the usual boundary rule. Throws a plain Error above MAX_FACES faces.
 */
export function smoothMesh(m: EditMesh, levels: number, by?: CreaseBy): EditMesh {
  const L = Math.min(5, Math.max(0, Math.round(Number.isFinite(levels) ? levels : 0)));
  if (!L) return m;
  let next = 0;
  for (const f of m.f) next += f.length;
  const total = next * 4 ** (L - 1);
  if (total > MAX_FACES) throw new Error(`This shape would have ${total.toLocaleString('en-US')} faces after smoothing; the limit is ${MAX_FACES.toLocaleString('en-US')}. Lower Smooth, or use fewer faces.`);
  let cur = polyOf(m);
  if (by) cur = creaseByAngle(cur, by.angle, by.sharp);
  for (let l = 0; l < L; l++) cur = catmullClarkStep(cur);
  return meshOfPoly(cur);
}

// ---- triangles ---------------------------------------------------------------------------------------------------------

/** Triangles of one face as index triples into `m.v`, same winding as the face. Ear clipping in the face's own plane; a plain fan when it fails. */
export function triangulateFace(m: EditMesh, fi: number): number[] {
  const f = m.f[fi];
  const n = f.length;
  if (n < 3) return [];
  if (n === 3) return [f[0], f[1], f[2]];
  // right-handed (Newell) normal = -outward normal; build 2D axes u, w with u x w = N so the polygon runs counter-clockwise in (u, w) when N matches its winding
  const N = mul(faceNormal(m, fi), -1);
  const ref: V3 = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(ref, N));
  const w = cross(N, u);
  const pts = f.map((i) => {
    const p = pt(m, i);
    return [dot(p, u), dot(p, w)] as [number, number];
  });
  const area2 = (a: number, b: number, c: number) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const inside = (p: number, a: number, b: number, c: number) => area2(a, b, p) >= -1e-12 && area2(b, c, p) >= -1e-12 && area2(c, a, p) >= -1e-12;
  const idx = f.map((_, k) => k);
  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n + 8) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length];
      const b = idx[k];
      const c = idx[(k + 1) % idx.length];
      if (area2(a, b, c) <= 1e-12) continue; // reflex or flat corner
      let empty = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (inside(q, a, b, c)) {
          empty = false;
          break;
        }
      }
      if (!empty) continue;
      out.push(f[a], f[b], f[c]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push(f[idx[0]], f[idx[1]], f[idx[2]]);
  else for (let k = 1; k + 1 < idx.length; k++) out.push(f[idx[0]], f[idx[k]], f[idx[k + 1]]); // fallback fan
  return out;
}

/** Triangle indices (into `m.v`) for the whole mesh: ear clipping per face, so concave n-gons fill correctly. Winding is kept. */
export function triangulate(m: EditMesh): Uint32Array {
  const out: number[] = [];
  for (let fi = 0; fi < m.f.length; fi++) for (const i of triangulateFace(m, fi)) out.push(i);
  return Uint32Array.from(out);
}

// ---- files and drawing -------------------------------------------------------------------------------------------------

const fmt = (x: number): string => {
  const s = x.toFixed(6);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') || '0' : s;
};

/** Wavefront OBJ text, polygons kept. z is mirrored back (the loaders mirror z on import), so the file is a normal right-handed one. */
export function toObj(m: EditMesh, name: string): string {
  const lines = [`# ${name || 'model'}`, `o ${(name || 'model').replace(/\s+/g, '_')}`];
  for (let i = 0; i < m.v.length / 3; i++) lines.push(`v ${fmt(m.v[i * 3])} ${fmt(m.v[i * 3 + 1])} ${fmt(-m.v[i * 3 + 2] || 0)}`);
  for (const f of m.f) lines.push(`f ${f.map((i) => i + 1).join(' ')}`);
  return lines.join('\n') + '\n';
}

const linearOf = (c: number): number => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/** Binary glTF 2.0 (.glb): one mesh, triangles with flat normals, z mirrored to right-handed, `color` (sRGB) as the base colour. */
export function toGlb(m: EditMesh, color: [number, number, number, number]): Uint8Array {
  const tri = triangulate(m);
  const count = tri.length;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  // flat normal per triangle from its own corners (outward in engine space)
  for (let t = 0; t < count; t += 3) {
    const a = pt(m, tri[t]);
    const b = pt(m, tri[t + 1]);
    const c = pt(m, tri[t + 2]);
    const nn = unit(mul(cross(sub(b, a), sub(c, a)), -1));
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c][k];
      const o = (t + k) * 3;
      pos[o] = p[0];
      pos[o + 1] = p[1];
      pos[o + 2] = -p[2];
      nrm[o] = nn[0];
      nrm[o + 1] = nn[1];
      nrm[o + 2] = -nn[2];
      for (let j = 0; j < 3; j++) {
        lo[j] = Math.min(lo[j], pos[o + j]);
        hi[j] = Math.max(hi[j], pos[o + j]);
      }
    }
  }
  const bin = new Uint8Array(pos.byteLength + nrm.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(nrm.buffer), pos.byteLength);
  const has = count > 0;
  const json = {
    asset: { version: '2.0', generator: 'RSMPS 3D Modeler' },
    scene: 0,
    scenes: [{ nodes: has ? [0] : [] }],
    nodes: has ? [{ name: 'Model', mesh: 0 }] : [],
    meshes: has ? [{ name: 'Model', primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0, mode: 4 }] }] : [],
    materials: [{ name: 'Color', pbrMetallicRoughness: { baseColorFactor: [linearOf(color[0]), linearOf(color[1]), linearOf(color[2]), Math.min(1, Math.max(0, color[3]))], metallicFactor: 0, roughnessFactor: 0.8 } }],
    ...(has
      ? {
          buffers: [{ byteLength: bin.byteLength }],
          bufferViews: [
            { buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 },
            { buffer: 0, byteOffset: pos.byteLength, byteLength: nrm.byteLength, target: 34962 },
          ],
          accessors: [
            { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: lo, max: hi },
            { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
          ],
        }
      : {}),
  };
  return writeGlb(json, has ? bin : new Uint8Array(0));
}

/**
 * The mesh as the renderer wants it (see ParsedModel). `smooth` rounds it first (smoothMesh). `flat`: every face has its own
 * vertices and its own normal (crisp facets); otherwise vertices are shared and normals averaged (soft). One material, white, so
 * the node's Color colours it. `wireIndices` lists the polygon edges (not triangle diagonals) for the edge overlay.
 */
export function toParsedModel(m: EditMesh, opts: { smooth: number; flat: boolean; crease?: number; keep?: CreaseBy }): ParsedModel {
  const s = smoothMesh(m, opts.smooth, opts.keep);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const wire: number[] = [];
  /** The polygons as vertex numbers of the model (kept beside the triangles for the Subdivision node). */
  const polys: number[][] = [];
  if (!opts.flat && opts.crease !== undefined) {
    creased(s, opts.crease, positions, normals, indices, wire, polys);
  } else if (!opts.flat && s.c) {
    // soft shading with creases: the normals split where an edge is still sharp
    const p = polyOf(s);
    const { group, normals: n } = cornerNormals(p);
    const made = new Map<number, number>();
    s.f.forEach((f, fi) => {
      const corner = f.map((v, k) => {
        const c = p.start[fi] + k;
        let id = made.get(group[c]);
        if (id === undefined) {
          made.set(group[c], (id = positions.length / 3));
          positions.push(s.v[v * 3], s.v[v * 3 + 1], s.v[v * 3 + 2]);
          normals.push(n[c * 3], n[c * 3 + 1], n[c * 3 + 2]);
        }
        return id;
      });
      polys.push(corner);
      for (const [a, b, c] of chunks(triangulateFace(s, fi))) indices.push(corner[f.indexOf(a)], corner[f.indexOf(b)], corner[f.indexOf(c)]);
      for (let k = 0; k < f.length; k++) wire.push(corner[k], corner[(k + 1) % f.length]);
    });
  } else if (opts.flat) {
    for (let fi = 0; fi < s.f.length; fi++) {
      const f = s.f[fi];
      const nn = faceNormal(s, fi);
      const base = positions.length / 3;
      for (const i of f) {
        positions.push(s.v[i * 3], s.v[i * 3 + 1], s.v[i * 3 + 2]);
        normals.push(nn[0], nn[1], nn[2]);
      }
      for (const [a, b, c] of chunks(triangulateFace(s, fi))) indices.push(base + f.indexOf(a), base + f.indexOf(b), base + f.indexOf(c));
      for (let k = 0; k < f.length; k++) wire.push(base + k, base + ((k + 1) % f.length));
      polys.push(f.map((_, k) => base + k));
    }
  } else {
    const acc = new Float64Array(s.v.length);
    s.f.forEach((f, fi) => {
      const w = mul(faceNormal(s, fi), faceArea(s, fi));
      for (const i of f) {
        acc[i * 3] += w[0];
        acc[i * 3 + 1] += w[1];
        acc[i * 3 + 2] += w[2];
      }
    });
    for (let i = 0; i < s.v.length / 3; i++) {
      const nn = unit([acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]]);
      positions.push(s.v[i * 3], s.v[i * 3 + 1], s.v[i * 3 + 2]);
      normals.push(nn[0], nn[1], nn[2]);
    }
    for (const i of triangulate(s)) indices.push(i);
    for (const f of s.f) polys.push(f.slice());
    for (const [a, b] of edgesOf(s)) wire.push(a, b);
  }
  const pos = new Float32Array(positions);
  const vertexCount = pos.length / 3;
  const bounds = { min: [Infinity, Infinity, Infinity] as V3, max: [-Infinity, -Infinity, -Infinity] as V3 };
  for (let i = 0; i < pos.length; i++) {
    bounds.min[i % 3] = Math.min(bounds.min[i % 3], pos[i]);
    bounds.max[i % 3] = Math.max(bounds.max[i % 3], pos[i]);
  }
  if (!vertexCount) bounds.min = bounds.max = [0, 0, 0];
  const material: ModelMaterial = { ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] };
  return {
    positions: pos,
    normals: new Float32Array(normals),
    uvs: new Float32Array(vertexCount * 2),
    colors: new Uint8Array(vertexCount * 4).fill(255),
    indices: Uint32Array.from(indices),
    polys: polyList(polys, s),
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [material],
    bounds,
    vertexCount,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
    wireIndices: Uint32Array.from(wire),
  };
}

/**
 * Auto smooth: corners share a normal only across faces that meet at less than `crease` degrees. Points at the same place are one point
 * (booleans leave them unshared). Faces in one flat area count as ONE face, weighted by the area of all of it times the corner angle they
 * take up together, so it makes no difference how a flat side is cut into slivers.
 */
function creased(s: EditMesh, crease: number, positions: number[], normals: number[], indices: number[], wire: number[], polys: number[][]): void {
  const n = s.v.length / 3;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < s.v.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], s.v[i]);
    hi[i % 3] = Math.max(hi[i % 3], s.v[i]);
  }
  const step = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9) * 1e-5;
  const seen = new Map<string, number>();
  const weld = Array.from({ length: n }, (_, i) => {
    const key = `${Math.round(s.v[i * 3] / step)},${Math.round(s.v[i * 3 + 1] / step)},${Math.round(s.v[i * 3 + 2] / step)}`;
    let at = seen.get(key);
    if (at === undefined) seen.set(key, (at = i));
    return at;
  });
  const face = s.f.map((_, fi) => faceNormal(s, fi));
  const areas = s.f.map((_, fi) => faceArea(s, fi));
  // flat areas: neighbours that look the same way are one
  const parent = s.f.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const edges = new Map<string, number>();
  s.f.forEach((f, fi) => {
    for (let k = 0; k < f.length; k++) {
      const a = weld[f[k]], b = weld[f[(k + 1) % f.length]];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      const other = edges.get(key);
      if (other === undefined) edges.set(key, fi);
      else if (face[fi][0] * face[other][0] + face[fi][1] * face[other][1] + face[fi][2] * face[other][2] > 0.99996) parent[root(fi)] = root(other);
    }
  });
  const patch = new Array<number>(s.f.length).fill(0);
  s.f.forEach((_, fi) => (patch[root(fi)] += areas[fi]));
  // at every point: the flat areas that meet there, with the angle each takes up
  const at = new Map<number, Map<number, number>>();
  s.f.forEach((f, fi) => {
    f.forEach((v, k) => {
      const p = [s.v[v * 3], s.v[v * 3 + 1], s.v[v * 3 + 2]];
      const [u, w] = [f[(k + f.length - 1) % f.length], f[(k + 1) % f.length]].map((j) => unit([s.v[j * 3] - p[0], s.v[j * 3 + 1] - p[1], s.v[j * 3 + 2] - p[2]]));
      const angle = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2])));
      let here = at.get(weld[v]);
      if (!here) at.set(weld[v], (here = new Map()));
      here.set(root(fi), (here.get(root(fi)) ?? 0) + angle);
    });
  });
  const cos = Math.cos((crease * Math.PI) / 180) - 1e-6;
  const made = new Map<string, number>();
  s.f.forEach((f, fi) => {
    const corner = f.map((v) => {
      const here = [...at.get(weld[v])!];
      // a sliver with no area of its own has no direction to trust: it takes the biggest neighbour's
      let own = face[root(fi)];
      if (areas[fi] < step * step) own = face[here.reduce((a, b) => (patch[b[0]] > patch[a[0]] ? b : a))[0]];
      const sum: V3 = [0, 0, 0];
      for (const [r, angle] of here) {
        if (own[0] * face[r][0] + own[1] * face[r][1] + own[2] * face[r][2] < cos) continue;
        for (let i = 0; i < 3; i++) sum[i] += face[r][i] * patch[r] * angle;
      }
      const nn = Math.hypot(...sum) > 0 ? unit(sum) : own;
      const key = `${weld[v]},${Math.round(nn[0] * 1e4)},${Math.round(nn[1] * 1e4)},${Math.round(nn[2] * 1e4)}`;
      let id = made.get(key);
      if (id === undefined) {
        made.set(key, (id = positions.length / 3));
        positions.push(s.v[v * 3], s.v[v * 3 + 1], s.v[v * 3 + 2]);
        normals.push(nn[0], nn[1], nn[2]);
      }
      return id;
    });
    polys.push(corner);
    for (const [a, b, c] of chunks(triangulateFace(s, fi))) indices.push(corner[f.indexOf(a)], corner[f.indexOf(b)], corner[f.indexOf(c)]);
    for (let k = 0; k < f.length; k++) wire.push(corner[k], corner[(k + 1) % f.length]);
  });
}

/** Faces as typed arrays, with the sharpness of each side (by the mesh's own point numbers in `s`). */
function polyList(faces: number[][], s: EditMesh): NonNullable<ParsedModel['polys']> {
  const start = new Int32Array(faces.length + 1);
  faces.forEach((f, i) => (start[i + 1] = start[i] + f.length));
  const corners = new Int32Array(start[faces.length]);
  faces.forEach((f, i) => corners.set(f, start[i]));
  return { start, corners, sharp: polyOf(s).sharp };
}

function* chunks(a: number[]): Generator<[number, number, number]> {
  for (let i = 0; i + 2 < a.length; i += 3) yield [a[i], a[i + 1], a[i + 2]];
}

