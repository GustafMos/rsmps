/**
 * Exact numbers about recipe parts: size, volume, faults, and between two parts the gap (on the triangles) or that they overlap.
 * PURE. Volumes and areas are of the triangles; a face that is not flat is measured as its triangles.
 */
import { edgeKey, triangulate, type EditMesh, type V3 } from '../mesh-edit';
import { add, cross, dot, edgeFaces, len, mul, sub, unit } from '../mesh-tools-util';
import { signedVolume } from './shapes';

export interface PartMeasure {
  min: V3;
  max: V3;
  size: V3;
  center: V3;
  faces: number;
  points: number;
  /** Every edge has exactly two faces. */
  closed: boolean;
  /** Only when closed. */
  volume?: number;
  area?: number;
  /** Separate pieces that share no point. */
  pieces: number;
  problems: string[];
}

type Tri = [V3, V3, V3];

export function triangles(m: EditMesh): Tri[] {
  const t = triangulate(m);
  const at = (i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
  const out: Tri[] = [];
  for (let i = 0; i < t.length; i += 3) out.push([at(t[i]), at(t[i + 1]), at(t[i + 2])]);
  return out;
}

const triArea = ([a, b, c]: Tri): number => len(cross(sub(b, a), sub(c, a))) / 2;

/** Faces looking the other way from most of their neighbours: the smaller side of every connected piece. */
function flippedFaces(m: EditMesh, uses: Map<string, number[]>): number {
  const side = new Array<number>(m.f.length).fill(0);
  const runs = (fi: number, a: number, b: number) => m.f[fi][(m.f[fi].indexOf(a) + 1) % m.f[fi].length] === b;
  let total = 0;
  for (let start = 0; start < m.f.length; start++) {
    if (side[start]) continue;
    side[start] = 1;
    const found = [start];
    for (const fi of found) {
      m.f[fi].forEach((a, k) => {
        const b = m.f[fi][(k + 1) % m.f[fi].length];
        const two = uses.get(edgeKey(a, b))!;
        if (two.length !== 2) return;
        const other = two[0] === fi ? two[1] : two[0];
        if (side[other]) return;
        side[other] = runs(other, a, b) ? -side[fi] : side[fi];
        found.push(other);
      });
    }
    const one = found.filter((fi) => side[fi] === 1).length;
    total += Math.min(one, found.length - one);
  }
  return total;
}

/** One point number of every separate piece. */
function pieceStarts(m: EditMesh): number[] {
  const parent = Array.from({ length: m.v.length / 3 }, (_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (const f of m.f) for (const i of f) parent[root(i)] = root(f[0]);
  return [...new Set(m.f.map((f) => root(f[0])))];
}

export function measurePart(m: EditMesh): PartMeasure {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.v.length; i++) {
    min[i % 3] = Math.min(min[i % 3], m.v[i]);
    max[i % 3] = Math.max(max[i % 3], m.v[i]);
  }
  if (!m.v.length) min.fill(0), max.fill(0);
  const uses = edgeFaces(m);
  const flipped = flippedFaces(m, uses);
  const open = [...uses.values()].filter((n) => n.length === 1).length;
  const crowded = [...uses.values()].filter((n) => n.length > 2).length;
  const closed = m.f.length > 0 && !open && !crowded;
  const tris = triangles(m);
  const flat = m.f.filter((f) => triangles({ v: m.v, f: [f] }).reduce((s, t) => s + triArea(t), 0) < 1e-9).length;
  const volume = closed ? signedVolume(m) : undefined;
  const problems: string[] = [];
  if (open) problems.push(`${open} open edges`);
  if (crowded) problems.push(`${crowded} edges with more than 2 faces`);
  if (flipped) problems.push(`${flipped} flipped faces`);
  if (flat) problems.push(`${flat} zero-area faces`);
  if (volume !== undefined && volume < 0) problems.push('inside out');
  return {
    min,
    max,
    size: sub(max, min),
    center: mul(add(min, max), 0.5),
    faces: m.f.length,
    points: m.v.length / 3,
    closed,
    volume: volume === undefined ? undefined : Math.abs(volume),
    area: tris.reduce((s, t) => s + triArea(t), 0),
    pieces: pieceStarts(m).length,
    problems,
  };
}

// ---- between two parts ---------------------------------------------------------------------------------------------------

interface Node {
  min: V3;
  max: V3;
  tris?: Tri[];
  kids?: [Node, Node];
}

function tree(tris: Tri[]): Node {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const p of t) for (let a = 0; a < 3; a++) (min[a] = Math.min(min[a], p[a])), (max[a] = Math.max(max[a], p[a]));
  if (tris.length <= 4) return { min, max, tris };
  const size = sub(max, min);
  const axis = size.indexOf(Math.max(...size));
  const sorted = tris.slice().sort((x, y) => x[0][axis] + x[1][axis] + x[2][axis] - (y[0][axis] + y[1][axis] + y[2][axis]));
  const half = sorted.length >> 1;
  return { min, max, kids: [tree(sorted.slice(0, half)), tree(sorted.slice(half))] };
}

const boxGap = (a: Node, b: { min: V3; max: V3 }): number => Math.hypot(...[0, 1, 2].map((i) => Math.max(0, a.min[i] - b.max[i], b.min[i] - a.max[i])));

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function pointTri(p: V3, [a, b, c]: Tri): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const n = cross(ab, ac);
  const nn = dot(n, n);
  if (nn > 1e-20) {
    const d = dot(sub(p, a), n) / nn;
    const q = sub(p, mul(n, d));
    const inside = [[a, b], [b, c], [c, a]].every(([x, y]) => dot(cross(sub(y, x), sub(q, x)), n) >= 0);
    if (inside) return Math.abs(d) * Math.sqrt(nn);
  }
  return Math.min(segSeg(p, p, a, b), segSeg(p, p, b, c), segSeg(p, p, c, a));
}

/** Shortest distance between two line pieces. */
function segSeg(p: V3, q: V3, r: V3, s: V3): number {
  const d1 = sub(q, p);
  const d2 = sub(s, r);
  const w = sub(p, r);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, w);
  let x = 0;
  let y = 0;
  if (a <= 1e-20) y = e <= 1e-20 ? 0 : clamp01(f / e);
  else {
    const c = dot(d1, w);
    if (e <= 1e-20) x = clamp01(-c / a);
    else {
      const b = dot(d1, d2);
      const det = a * e - b * b;
      x = det > 1e-20 ? clamp01((b * f - c * e) / det) : 0;
      y = (b * x + f) / e;
      if (y < 0) (y = 0), (x = clamp01(-c / a));
      else if (y > 1) (y = 1), (x = clamp01((b - c) / a));
    }
  }
  return len(sub(add(p, mul(d1, x)), add(r, mul(d2, y))));
}

/** Where the segment p-q passes through the triangle: 0 not at all, 1 touching its rim or ending on it, 2 clean through. */
function pierces(p: V3, q: V3, [a, b, c]: Tri, eps: number): 0 | 1 | 2 {
  const n = unit(cross(sub(b, a), sub(c, a)));
  const dp = dot(sub(p, a), n);
  const dq = dot(sub(q, a), n);
  if ((dp > eps && dq > eps) || (dp < -eps && dq < -eps) || Math.abs(dp - dq) <= eps) return 0;
  const x = add(p, mul(sub(q, p), dp / (dp - dq)));
  let inside = Infinity;
  for (const [s, t] of [[a, b], [b, c], [c, a]]) inside = Math.min(inside, dot(cross(sub(t, s), sub(x, s)), n) / (len(sub(t, s)) || 1));
  if (inside < -eps) return 0;
  return inside > eps && Math.abs(dp) > eps && Math.abs(dq) > eps ? 2 : 1;
}

function triTri(x: Tri, y: Tri, eps: number): { d: number; cross: boolean } {
  let touch = false;
  for (const [s, t] of [[x, y], [y, x]]) {
    for (let i = 0; i < 3; i++) {
      const hit = pierces(s[i], s[(i + 1) % 3], t, eps);
      if (hit === 2) return { d: 0, cross: true };
      if (hit) touch = true;
    }
  }
  if (touch) return { d: 0, cross: false };
  let d = Infinity;
  for (let i = 0; i < 3; i++) {
    d = Math.min(d, pointTri(x[i], y), pointTri(y[i], x));
    for (let j = 0; j < 3; j++) d = Math.min(d, segSeg(x[i], x[(i + 1) % 3], y[j], y[(j + 1) % 3]));
  }
  return { d, cross: false };
}

function nearestPoint(node: Node, p: V3, best: number): number {
  if (boxGap(node, { min: p, max: p }) >= best) return best;
  if (node.tris) return node.tris.reduce((b, t) => Math.min(b, pointTri(p, t)), best);
  for (const k of node.kids!) best = nearestPoint(k, p, best);
  return best;
}

/** Ray casting along a direction no flat face is likely to run along. */
function insideOf(tris: Tri[], p: V3): boolean {
  const dir: V3 = [0.57731, 0.57757, 0.57717];
  let hits = 0;
  for (const [a, b, c] of tris) {
    const e1 = sub(b, a);
    const e2 = sub(c, a);
    const h = cross(dir, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-14) continue;
    const s = sub(p, a);
    const u = dot(s, h) / det;
    const q = cross(s, e1);
    const v = dot(dir, q) / det;
    if (u >= 0 && v >= 0 && u + v <= 1 && dot(e2, q) / det > 0) hits++;
  }
  return hits % 2 === 1;
}

export interface Between {
  overlap: boolean;
  /** Smallest distance between the surfaces (0 when touching or overlapping). */
  gap: number;
}

/** Overlap means they share space: surfaces cross, or one has points inside the other (closed) one. Touching is a gap of 0. */
export function between(a: EditMesh, b: EditMesh): Between {
  const ta = triangles(a);
  const tb = triangles(b);
  if (!ta.length || !tb.length) return { overlap: false, gap: Infinity };
  const x = tree(ta);
  const y = tree(tb);
  const scale = Math.max(...sub(x.max, x.min), ...sub(y.max, y.min), 1e-9);
  const eps = scale * 2e-6;
  let best = Infinity;
  let crossing = false;
  const walk = (m: Node, n: Node) => {
    if (crossing || boxGap(m, n) > best + eps) return;
    if (m.tris && n.tris) {
      for (const s of m.tris) {
        for (const t of n.tris) {
          const r = triTri(s, t, eps);
          best = Math.min(best, r.d);
          if (r.cross) crossing = true;
        }
      }
      return;
    }
    // split the bigger box, nearer half first
    const [split, other, first] = !n.tris && (m.tris || len(sub(n.max, n.min)) > len(sub(m.max, m.min))) ? [n, m, false] : [m, n, true];
    const kids = split.kids!.slice().sort((p, q) => boxGap(p, other) - boxGap(q, other));
    for (const k of kids) first ? walk(k, other) : walk(other, k);
  };
  walk(x, y);
  if (crossing) return { overlap: true, gap: 0 };
  const inside = (mesh: EditMesh, tris: Tri[], into: EditMesh, intoTree: Node, intoTris: Tri[]): boolean => {
    if (!measureClosed(into)) return false;
    const starts = pieceStarts(mesh).slice(0, 64);
    const step = Math.max(1, Math.floor(tris.length / 200));
    const samples: V3[] = starts.map((i) => [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]]);
    for (let i = 0; i < tris.length; i += step) samples.push(mul(add(add(tris[i][0], tris[i][1]), tris[i][2]), 1 / 3));
    const lo: V3 = [0, 1, 2].map((i) => Math.max(x.min[i], y.min[i])) as V3;
    const hi: V3 = [0, 1, 2].map((i) => Math.min(x.max[i], y.max[i])) as V3;
    // two identical or flush shapes have no point strictly inside each other: the middle of the shared box settles it
    const mid = mul(add(lo, hi), 0.5);
    if ([0, 1, 2].every((i) => hi[i] - lo[i] > eps * 4) && insideOf(tris, mid) && insideOf(intoTris, mid) && nearestPoint(intoTree, mid, Infinity) > eps * 4) return true;
    return samples.some((p) => [0, 1, 2].every((i) => p[i] >= intoTree.min[i] && p[i] <= intoTree.max[i]) && nearestPoint(intoTree, p, Infinity) > eps * 4 && insideOf(intoTris, p));
  };
  if (inside(a, ta, b, y, tb) || inside(b, tb, a, x, ta)) return { overlap: true, gap: 0 };
  return { overlap: false, gap: best <= eps ? 0 : best };
}

const measureClosed = (m: EditMesh): boolean => [...edgeFaces(m).values()].every((n) => n.length === 2);

/** Up to 3 decimals, no trailing zeros. */
export const short = (n: number): string => String(Math.round(n * 1000) / 1000 || 0);

export function partLine(name: string, p: PartMeasure): string {
  return [
    `${name}: ${p.size.map(short).join('x')} at ${[0, 1, 2].map((i) => `${short(p.min[i])}..${short(p.max[i])}`).join(',')}`,
    `${p.faces} faces`,
    ...(p.pieces > 1 ? [`${p.pieces} pieces`] : []),
    p.closed ? 'closed' : 'open',
    ...(p.volume === undefined ? [] : [`vol ${short(p.volume)}`]),
    `area ${short(p.area!)}`,
    ...p.problems.map((x) => `! ${x}`),
  ].join(' · ');
}

export const gapLine = (a: string, b: string, r: Between): string => `${a}~${b}: ${r.overlap ? 'overlap' : r.gap === 0 ? 'touching' : `gap ${r.gap < 0.001 ? r.gap.toExponential(1) : r.gap.toFixed(r.gap < 1 ? 3 : 2)}`}`;
