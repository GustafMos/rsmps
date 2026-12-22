/**
 * Catmull-Clark subdivision of a whole 3D Model (the Subdivision node). PURE. The polygons come from the model when it has them
 * (`polys`, the 3D Modeler); a file or a primitive only has triangles, so pairs that share their longest edge and lie in about one
 * plane are joined back into quads first. Points in the same spot are one (welded), uv and colour stay per corner, so seams stay.
 */
import type { ParsedModel } from './gen-model';
import { packed, rebuilt, weldByPosition, type SmoothResult } from './mesh-ops';
import { catmullClarkStep, cornerNormals, creaseByAngle, type Poly } from './subdivide';

export interface SubdivideOptions {
  levels: number;
  /** Edges where faces turn by more than this many degrees stay crisp (180 = none). */
  angle: number;
  /** How many levels they stay sharp for. */
  sharp: number;
  maxTriangles: number;
}

interface Faces {
  /** Vertex numbers of the source model, face after face. */
  start: number[];
  corners: number[];
  sharp: number[];
  material: number[];
}

/** The material of every triangle. */
function materials(m: ParsedModel): Int32Array {
  const out = new Int32Array(m.indices.length / 3);
  for (const g of m.groups) out.fill(g.material, g.start / 3, (g.start + g.count) / 3);
  return out;
}

/** The model's own polygons, when they still match its triangles. */
function ownFaces(m: ParsedModel): Faces | null {
  const p = m.polys;
  if (!p) return null;
  const nf = p.start.length - 1;
  if (p.corners.length - 2 * nf !== m.indices.length / 3 || p.corners.some((i) => i >= m.vertexCount)) return null;
  const mat = materials(m);
  const material: number[] = [];
  for (let f = 0, t = 0; f < nf; f++) {
    material.push(mat[t] ?? 0);
    t += p.start[f + 1] - p.start[f] - 2;
  }
  return { start: Array.from(p.start), corners: Array.from(p.corners), sharp: Array.from(p.sharp), material };
}

/** Quads from triangle pairs across their longest edge (the diagonal of what was a quad). */
function pairedFaces(m: ParsedModel, wid: Uint32Array, pos: Float32Array): Faces {
  const nt = m.indices.length / 3;
  const mat = materials(m);
  const normal = new Float64Array(nt * 3);
  const long = new Int8Array(nt); // which side (0..2) is longest
  const sides = new Map<number, number[]>(); // welded edge -> triangles
  const n = pos.length / 3;
  const key = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b);
  const live = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const w = [wid[m.indices[t * 3]], wid[m.indices[t * 3 + 1]], wid[m.indices[t * 3 + 2]]];
    if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
    live[t] = 1;
    const [a, b, c] = w.map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0];
    const l = Math.hypot(x, y, z) || 1;
    normal.set([x / l, y / l, z / l], t * 3);
    const len = [Math.hypot(...u), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), Math.hypot(...v)];
    // a hair of slack, so the two halves of a quad agree on a tie
    long[t] = len[0] >= len[1] * 0.9999 && len[0] >= len[2] * 0.9999 ? 0 : len[1] >= len[2] * 0.9999 ? 1 : 2;
    for (let s = 0; s < 3; s++) {
      const k = key(w[s], w[(s + 1) % 3]);
      (sides.get(k) ?? sides.set(k, []).get(k)!).push(t);
    }
  }
  const done = new Uint8Array(nt);
  const out: Faces = { start: [0], corners: [], sharp: [], material: [] };
  const push = (ids: number[], material: number) => {
    out.corners.push(...ids);
    out.start.push(out.corners.length);
    out.material.push(material);
  };
  for (let t = 0; t < nt; t++) {
    if (done[t] || !live[t]) continue;
    done[t] = 1;
    const i = [0, 1, 2].map((k) => m.indices[t * 3 + (long[t] + k) % 3]); // longest side first: i0 -> i1
    const pair = sides.get(key(wid[i[0]], wid[i[1]]))!;
    const o = pair.length === 2 ? (pair[0] === t ? pair[1] : pair[0]) : -1;
    if (o >= 0 && !done[o] && mat[o] === mat[t] && normal[t * 3] * normal[o * 3] + normal[t * 3 + 1] * normal[o * 3 + 1] + normal[t * 3 + 2] * normal[o * 3 + 2] > 0.93) {
      const j = [0, 1, 2].map((k) => m.indices[o * 3 + (long[o] + k) % 3]);
      if (wid[j[0]] === wid[i[1]] && wid[j[1]] === wid[i[0]]) {
        done[o] = 1;
        push([i[0], j[2], i[1], i[2]], mat[t]);
        continue;
      }
    }
    push(i, mat[t]);
  }
  out.sharp = new Array(out.corners.length).fill(0);
  return out;
}

export function catmullClarkModel(m: ParsedModel, o: SubdivideOptions): SmoothResult {
  if (o.levels < 1) return { model: m, steps: 0, capped: false };
  const w = weldByPosition(m.positions);
  const faces = ownFaces(m) ?? pairedFaces(m, w.ids, w.pos);
  // welding can make two corners of a face the same point: merge them, and drop what has no area left
  const start = [0], fv: number[] = [], src: number[] = [], sharp: number[] = [], mat: number[] = [];
  for (let f = 0; f + 1 < faces.start.length; f++) {
    const at = fv.length;
    for (let c = faces.start[f]; c < faces.start[f + 1]; c++) {
      const next = c + 1 < faces.start[f + 1] ? c + 1 : faces.start[f];
      if (w.ids[faces.corners[c]] === w.ids[faces.corners[next]]) continue;
      fv.push(w.ids[faces.corners[c]]);
      src.push(faces.corners[c]);
      sharp.push(faces.sharp[c]);
    }
    if (fv.length - at < 3) fv.length = src.length = sharp.length = at;
    else {
      start.push(fv.length);
      mat.push(faces.material[f]);
    }
  }
  const attr = new Float32Array(src.length * 6);
  src.forEach((i, c) => attr.set([m.uvs[i * 2], m.uvs[i * 2 + 1], m.colors[i * 4], m.colors[i * 4 + 1], m.colors[i * 4 + 2], m.colors[i * 4 + 3]], c * 6));
  let p: Poly = { pos: Float64Array.from(w.pos), start: Int32Array.from(start), fv: Int32Array.from(fv), sharp: Float32Array.from(sharp), attr, attrs: 6, mat: Int32Array.from(mat) };
  p = creaseByAngle(p, o.angle, o.sharp);
  let steps = 0;
  while (steps < o.levels && p.fv.length * 2 <= o.maxTriangles) {
    p = catmullClarkStep(p);
    steps++;
  }
  return { model: build(m, p), steps, capped: steps < o.levels };
}

/** The polygons as a model again: a vertex per point, smoothing group, uv and colour; quads cut in two, grouped by material. */
function build(src: ParsedModel, p: Poly): ParsedModel {
  const { group, normals } = cornerNormals(p);
  const nc = p.fv.length;
  const A = p.attr!;
  const first = new Int32Array(p.pos.length / 3).fill(-1);
  const next: number[] = [];
  const of: number[] = []; // the corner each vertex was made from
  const vertex = new Int32Array(nc);
  for (let c = 0; c < nc; c++) {
    const point = p.fv[c];
    let v = first[point];
    for (; v >= 0; v = next[v]) {
      const d = of[v];
      if (group[d] === group[c] && A[d * 6] === A[c * 6] && A[d * 6 + 1] === A[c * 6 + 1] && A[d * 6 + 2] === A[c * 6 + 2] && A[d * 6 + 3] === A[c * 6 + 3] && A[d * 6 + 4] === A[c * 6 + 4] && A[d * 6 + 5] === A[c * 6 + 5]) break;
    }
    if (v < 0) {
      v = of.length;
      of.push(c);
      next.push(first[point]);
      first[point] = v;
    }
    vertex[c] = v;
  }
  const n = of.length;
  const positions = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uvs = new Float32Array(n * 2), colors = new Uint8Array(n * 4);
  of.forEach((c, v) => {
    for (let k = 0; k < 3; k++) {
      positions[v * 3 + k] = p.pos[p.fv[c] * 3 + k];
      nrm[v * 3 + k] = normals[c * 3 + k];
    }
    uvs[v * 2] = A[c * 6];
    uvs[v * 2 + 1] = A[c * 6 + 1];
    for (let k = 0; k < 4; k++) colors[v * 4 + k] = Math.round(A[c * 6 + 2 + k]);
  });
  // faces by material, so each material is one run of triangles (and the polygons follow the same order)
  const nf = p.start.length - 1;
  const order = Array.from({ length: nf }, (_, i) => i).sort((a, b) => p.mat![a] - p.mat![b] || a - b);
  const lists = new Map<number, number[]>();
  const start = new Int32Array(nf + 1), corners = new Int32Array(nc), sharp = new Float32Array(nc);
  let at = 0;
  order.forEach((f, i) => {
    let list = lists.get(p.mat![f]);
    if (!list) lists.set(p.mat![f], (list = []));
    const s = p.start[f], end = p.start[f + 1];
    for (let c = s; c < end; c++, at++) {
      corners[at] = vertex[c];
      sharp[at] = p.sharp[c];
    }
    start[i + 1] = at;
    for (let c = s + 1; c + 1 < end; c++) list.push(vertex[s], vertex[c], vertex[c + 1]);
  });
  const { indices, groups } = packed([...lists].map(([material, idx]) => ({ material, idx: Uint32Array.from(idx) })));
  return { ...rebuilt(src, { positions, normals: nrm, uvs, colors, indices, groups }, []), polys: { start, corners, sharp } };
}

