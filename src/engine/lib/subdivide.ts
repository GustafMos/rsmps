/**
 * Catmull-Clark subdivision with semi-sharp creases (Pixar / DeRose rules), on typed arrays. PURE: nothing mutates its input.
 *
 * A `Poly` is a polygon mesh: `start[f]..start[f+1]` are the corners of face f, `fv[c]` the point of corner c, `sharp[c]` the
 * crease sharpness of the edge from corner c to the next one. A sharpness of s keeps the edge sharp for the first s levels and lets
 * it round after that; a fraction blends the two rules. `attr` holds values per CORNER (uv, colour), which are split linearly, so
 * seams stay seams; `mat` is one number per face.
 *
 * An edge that started with a sharpness of at least the number of levels keeps a tiny value (HARD): it is still sharp, so whoever
 * makes normals splits them there.
 */
import type { EditMesh } from './mesh-edit';

/** What is left on an edge that stayed sharp through every level. */
export const HARD = 1e-6;
/** A sharpness that never wears off within the levels offered. */
export const FULL = 10;

export interface Poly {
  pos: Float64Array;
  start: Int32Array;
  fv: Int32Array;
  sharp: Float32Array;
  attr?: Float32Array;
  /** Values per corner in `attr`. */
  attrs?: number;
  mat?: Int32Array;
}

interface Edges {
  count: number;
  /** Edge of every corner (to the next corner). */
  of: Int32Array;
  lo: Int32Array;
  hi: Int32Array;
  /** First two faces on the edge, and how many there are. */
  f0: Int32Array;
  f1: Int32Array;
  faces: Int32Array;
  sharp: Float32Array;
  /** The corner that starts the edge in the first and second face. */
  c0: Int32Array;
  c1: Int32Array;
}

/** The edges of a mesh, numbered in the order they first appear. */
export function edgesOfPoly(m: Poly): Edges {
  const nv = m.pos.length / 3;
  const nc = m.fv.length;
  const head = new Int32Array(nv).fill(-1);
  const next = new Int32Array(nc);
  const of = new Int32Array(nc);
  const lo = new Int32Array(nc), hi = new Int32Array(nc), f0 = new Int32Array(nc), f1 = new Int32Array(nc).fill(-1), faces = new Int32Array(nc), c0 = new Int32Array(nc), c1 = new Int32Array(nc).fill(-1);
  const sharp = new Float32Array(nc);
  let count = 0;
  const nf = m.start.length - 1;
  for (let f = 0; f < nf; f++) {
    for (let c = m.start[f], end = m.start[f + 1]; c < end; c++) {
      const a = m.fv[c], b = m.fv[c + 1 < end ? c + 1 : m.start[f]];
      const l = a < b ? a : b, h = a < b ? b : a;
      let e = head[l];
      while (e >= 0 && hi[e] !== h) e = next[e];
      if (e < 0) {
        e = count++;
        lo[e] = l; hi[e] = h; f0[e] = f; c0[e] = c;
        next[e] = head[l]; head[l] = e;
      } else if (faces[e] === 1) { f1[e] = f; c1[e] = c; }
      faces[e]++;
      of[c] = e;
      if (m.sharp[c] > sharp[e]) sharp[e] = m.sharp[c];
    }
  }
  return { count, of, lo, hi, f0, f1, faces, sharp, c0, c1 };
}

/** One level. Point order: face points, edge points, then the old points; every face of n corners becomes n quads. */
export function catmullClarkStep(m: Poly): Poly {
  const nv = m.pos.length / 3;
  const nf = m.start.length - 1;
  const nc = m.fv.length;
  const E = edgesOfPoly(m);
  const ne = E.count;
  const P = m.pos;
  const out = new Float64Array((nf + ne + nv) * 3);
  // face points, and their sums round every point
  const Fx = new Float64Array(nv * 3);
  const Fn = new Int32Array(nv);
  for (let f = 0; f < nf; f++) {
    let x = 0, y = 0, z = 0;
    const s = m.start[f], end = m.start[f + 1];
    for (let c = s; c < end; c++) { const i = m.fv[c] * 3; x += P[i]; y += P[i + 1]; z += P[i + 2]; }
    const k = 1 / (end - s);
    out[f * 3] = x * k; out[f * 3 + 1] = y * k; out[f * 3 + 2] = z * k;
    for (let c = s; c < end; c++) {
      const v = m.fv[c];
      Fx[v * 3] += out[f * 3]; Fx[v * 3 + 1] += out[f * 3 + 1]; Fx[v * 3 + 2] += out[f * 3 + 2];
      Fn[v]++;
    }
  }
  const R = new Float64Array(nv * 3);
  const valence = new Int32Array(nv);
  const open = new Int32Array(nv), o0 = new Int32Array(nv), o1 = new Int32Array(nv);
  const creases = new Int32Array(nv), s0 = new Int32Array(nv), s1 = new Int32Array(nv);
  const weight = new Float64Array(nv);
  for (let e = 0; e < ne; e++) {
    const a = E.lo[e], b = E.hi[e];
    const inner = E.faces[e] === 2;
    const s = inner ? E.sharp[e] : 0;
    const at = (nf + e) * 3;
    for (let k = 0; k < 3; k++) {
      const pa = P[a * 3 + k], pb = P[b * 3 + k];
      const mid = pa + (pb - pa) * 0.5;
      let p = mid;
      if (inner && s < 1) {
        const smooth = (pa + pb + out[E.f0[e] * 3 + k] + out[E.f1[e] * 3 + k]) * 0.25;
        p = s > 0 ? smooth + (mid - smooth) * s : smooth;
      }
      out[at + k] = p;
      R[a * 3 + k] += pa + (pb - pa) * 0.5;
      R[b * 3 + k] += pb + (pa - pb) * 0.5;
    }
    for (let side = 0; side < 2; side++) {
      const v = side ? b : a, other = side ? a : b;
      valence[v]++;
      if (!inner) {
        if (open[v] === 0) o0[v] = other; else o1[v] = other;
        open[v]++;
      } else if (s > 0) {
        if (creases[v] === 0) s0[v] = other; else s1[v] = other;
        creases[v]++;
        // HARD only marks the edge for normals
        weight[v] += s;
      }
    }
  }
  for (let v = 0; v < nv; v++) {
    const at = (nf + ne + v) * 3;
    const n = valence[v];
    for (let k = 0; k < 3; k++) {
      const p = P[v * 3 + k];
      let q = p;
      if (n && open[v] === 0) {
        const F = Fx[v * 3 + k] * (1 / Fn[v]);
        const r = R[v * 3 + k] * (1 / n);
        q = (F + r * 2 + p * (n - 3)) * (1 / n);
        if (creases[v] >= 2) {
          const hard = creases[v] === 2 ? (P[s0[v] * 3 + k] + P[s1[v] * 3 + k] + p * 6) * (1 / 8) : p;
          const w = Math.min(1, weight[v] / creases[v]);
          q = w >= 1 ? hard : q + (hard - q) * w;
        }
      } else if (open[v] === 2) q = (P[o0[v] * 3 + k] + P[o1[v] * 3 + k] + p * 6) * (1 / 8);
      out[at + k] = q;
    }
  }
  const start = new Int32Array(nc + 1);
  const fv = new Int32Array(nc * 4);
  const sharp = new Float32Array(nc * 4);
  const A = m.attrs ?? 0;
  const attr = A ? new Float32Array(nc * 4 * A) : undefined;
  const mat = m.mat ? new Int32Array(nc) : undefined;
  const child = (s: number): number => (s >= 1 ? Math.max(s - 1, HARD) : 0);
  const mean = new Float64Array(A);
  for (let f = 0; f < nf; f++) {
    const s = m.start[f], end = m.start[f + 1];
    if (attr) {
      mean.fill(0);
      for (let c = s; c < end; c++) for (let a = 0; a < A; a++) mean[a] += m.attr![c * A + a];
      for (let a = 0; a < A; a++) mean[a] /= end - s;
    }
    for (let c = s; c < end; c++) {
      const prev = c > s ? c - 1 : end - 1, nxt = c + 1 < end ? c + 1 : s;
      const q = c * 4;
      start[c + 1] = q + 4;
      fv[q] = nf + ne + m.fv[c];
      fv[q + 1] = nf + E.of[c];
      fv[q + 2] = f;
      fv[q + 3] = nf + E.of[prev];
      sharp[q] = child(E.sharp[E.of[c]]);
      sharp[q + 3] = child(E.sharp[E.of[prev]]);
      if (attr) {
        for (let a = 0; a < A; a++) {
          const v = m.attr![c * A + a];
          attr[q * A + a] = v;
          attr[(q + 1) * A + a] = (v + m.attr![nxt * A + a]) / 2;
          attr[(q + 2) * A + a] = mean[a];
          attr[(q + 3) * A + a] = (m.attr![prev * A + a] + v) / 2;
        }
      }
      if (mat) mat[c] = m.mat![f];
    }
  }
  return { pos: out, start, fv, sharp, attr, attrs: m.attrs, mat };
}

/** Unit normal of every face (Newell), in the winding's right-handed sense: in engine space it points INTO the shape. */
export function polyNormals(m: Poly): Float64Array {
  const nf = m.start.length - 1;
  const out = new Float64Array(nf * 3);
  const P = m.pos;
  for (let f = 0; f < nf; f++) {
    let x = 0, y = 0, z = 0;
    const s = m.start[f], end = m.start[f + 1];
    for (let c = s; c < end; c++) {
      const a = m.fv[c] * 3, b = m.fv[c + 1 < end ? c + 1 : s] * 3;
      x += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]);
      y += (P[a + 2] - P[b + 2]) * (P[a] + P[b]);
      z += (P[a] - P[b]) * (P[a + 1] + P[b + 1]);
    }
    const l = Math.hypot(x, y, z) || 1;
    out[f * 3] = x / l; out[f * 3 + 1] = y / l; out[f * 3 + 2] = z / l;
  }
  return out;
}

/** Edges where the faces turn by more than `angle` degrees get at least sharpness `sharp` (in place on a copy of `sharp`). */
export function creaseByAngle(m: Poly, angle: number, sharp: number): Poly {
  if (!(angle < 180) || !(sharp > 0)) return m;
  const E = edgesOfPoly(m);
  const n = polyNormals(m);
  const cos = Math.cos((angle * Math.PI) / 180) - 1e-6;
  const out = Float32Array.from(m.sharp);
  for (let e = 0; e < E.count; e++) {
    if (E.faces[e] !== 2) continue;
    const a = E.f0[e] * 3, b = E.f1[e] * 3;
    if (n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2] >= cos) continue;
    for (const c of [E.c0[e], E.c1[e]]) out[c] = Math.max(out[c], sharp);
  }
  return { ...m, sharp: out };
}

/**
 * Smoothing group of every corner: corners at one point are one group when they can be reached without crossing a sharp edge.
 * `normals` are the groups' unit normals (outward in engine space), weighted by corner angle.
 */
export function cornerNormals(m: Poly): { group: Int32Array; normals: Float32Array } {
  const nc = m.fv.length;
  const E = edgesOfPoly(m);
  const parent = new Int32Array(nc);
  for (let i = 0; i < nc; i++) parent[i] = i;
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const faceOf = new Int32Array(nc);
  for (let f = 0; f + 1 < m.start.length; f++) faceOf.fill(f, m.start[f], m.start[f + 1]);
  const after = (c: number): number => (c + 1 < m.start[faceOf[c] + 1] ? c + 1 : m.start[faceOf[c]]);
  for (let e = 0; e < E.count; e++) {
    if (E.faces[e] !== 2 || E.sharp[e] > 0) continue;
    const a = E.c0[e], b = E.c1[e];
    for (const x of [a, after(a)]) for (const y of [b, after(b)]) if (m.fv[x] === m.fv[y]) parent[root(x)] = root(y);
  }
  const fn = polyNormals(m);
  const acc = new Float64Array(nc * 3);
  const P = m.pos;
  for (let c = 0; c < nc; c++) {
    const f = faceOf[c], s = m.start[f], end = m.start[f + 1];
    const v = m.fv[c] * 3, a = m.fv[c > s ? c - 1 : end - 1] * 3, b = m.fv[c + 1 < end ? c + 1 : s] * 3;
    const ux = P[a] - P[v], uy = P[a + 1] - P[v + 1], uz = P[a + 2] - P[v + 2];
    const wx = P[b] - P[v], wy = P[b + 1] - P[v + 1], wz = P[b + 2] - P[v + 2];
    const angle = Math.atan2(Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx), ux * wx + uy * wy + uz * wz);
    const r = root(c) * 3;
    for (let k = 0; k < 3; k++) acc[r + k] -= fn[f * 3 + k] * angle;
  }
  const group = new Int32Array(nc);
  const normals = new Float32Array(nc * 3);
  for (let c = 0; c < nc; c++) group[c] = root(c);
  for (let c = 0; c < nc; c++) {
    const r = group[c] * 3;
    const l = Math.hypot(acc[r], acc[r + 1], acc[r + 2]) || 1;
    for (let k = 0; k < 3; k++) normals[c * 3 + k] = acc[r + k] / l;
  }
  return { group, normals };
}

// ---- EditMesh ----------------------------------------------------------------------------------------------------------

const key = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function polyOf(m: EditMesh): Poly {
  const nf = m.f.length;
  const start = new Int32Array(nf + 1);
  for (let f = 0; f < nf; f++) start[f + 1] = start[f] + m.f[f].length;
  const fv = new Int32Array(start[nf]);
  const sharp = new Float32Array(start[nf]);
  const c = m.c;
  for (let f = 0; f < nf; f++) {
    const face = m.f[f];
    for (let k = 0; k < face.length; k++) {
      fv[start[f] + k] = face[k];
      if (c) sharp[start[f] + k] = c[key(face[k], face[(k + 1) % face.length])] ?? 0;
    }
  }
  return { pos: Float64Array.from(m.v), start, fv, sharp };
}

export function meshOfPoly(p: Poly): EditMesh {
  const f: number[][] = new Array(p.start.length - 1);
  let c: Record<string, number> | undefined;
  for (let i = 0; i < f.length; i++) {
    const s = p.start[i], end = p.start[i + 1];
    const face = new Array<number>(end - s);
    for (let k = s; k < end; k++) {
      face[k - s] = p.fv[k];
      if (p.sharp[k] > 0) (c ??= {})[key(p.fv[k], p.fv[k + 1 < end ? k + 1 : s])] = p.sharp[k];
    }
    f[i] = face;
  }
  return c ? { v: Array.from(p.pos), f, c } : { v: Array.from(p.pos), f };
}

/**
 * Support loops: extra edges `d` away from every crease, so a subdivided rim rounds tightly and evenly instead of over the whole
 * length of the faces beside it. A face creased all round gets an inset ring; a face creased on separate sides gets a strip cut off
 * along each; edges that run into a crease are split so the strips join up (no cracks: the split point is on the shared edge).
 */
export function supportLoops(m: EditMesh, creased: Set<string>, d: number): EditMesh {
  if (!creased.size || !(d > 0)) return m;
  const v = m.v.slice();
  const at = (i: number): [number, number, number] => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
  const push = (p: number[]): number => (v.push(p[0], p[1], p[2]), v.length / 3 - 1);
  const onCrease = new Set<number>();
  for (const k of creased) for (const i of k.split('-')) onCrease.add(Number(i));
  // point `d` from `u` along the edge to `w`, made once
  const split = new Map<string, number>();
  const near = (u: number, w: number): number | undefined => {
    if (!onCrease.has(u) || creased.has(key(u, w))) return undefined;
    let id = split.get(`${u}>${w}`);
    if (id === undefined) {
      const a = at(u), b = at(w);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
      const t = Math.min(0.3, d / l);
      split.set(`${u}>${w}`, (id = push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])));
    }
    return id;
  };
  const faces: number[][] = [];
  const c: Record<string, number> = { ...m.c };
  for (const face of m.f) {
    const n = face.length;
    const sides = face.map((a, k) => creased.has(key(a, face[(k + 1) % n])));
    if (sides.every(Boolean)) {
      // a ring round the face, a fixed distance in from its sides
      const cen = [0, 0, 0];
      for (const i of face) for (let j = 0; j < 3; j++) cen[j] += v[i * 3 + j] / n;
      let reach = Infinity;
      for (let k = 0; k < n; k++) {
        const a = at(face[k]), b = at(face[(k + 1) % n]);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const wx = cen[0] - a[0], wy = cen[1] - a[1], wz = cen[2] - a[2];
        const l = Math.hypot(ux, uy, uz) || 1;
        reach = Math.min(reach, Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / l);
      }
      const t = Math.min(0.4, d / (reach || 1));
      const inner = face.map((i) => push(at(i).map((x, j) => x + (cen[j] - x) * t)));
      for (let k = 0; k < n; k++) faces.push([face[k], face[(k + 1) % n], inner[(k + 1) % n], inner[k]]);
      faces.push(inner);
      continue;
    }
    // the outline with the split points in it
    const ring: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = face[k], b = face[(k + 1) % n];
      ring.push(a);
      const p = near(a, b), q = near(b, a);
      if (p !== undefined) ring.push(p);
      if (q !== undefined) ring.push(q);
    }
    let rest = ring;
    for (let k = 0; k < n; k++) {
      if (!sides[k] || sides[(k + n - 1) % n] || sides[(k + 1) % n]) continue;
      const a = face[k], b = face[(k + 1) % n];
      const i = rest.indexOf(a);
      const rot = [...rest.slice(i), ...rest.slice(0, i)];
      // rot = a b q ... p, where q and p must be split points and not the face's own corners
      const q = rot[2], p = rot[rot.length - 1];
      if (rot.length < 5 || rot[1] !== b || face.includes(q) || face.includes(p)) continue;
      faces.push([a, b, q, p]);
      rest = rot.slice(2);
    }
    faces.push(rest);
  }
  return Object.keys(c).length ? { v, f: faces, c } : { v, f: faces };
}
