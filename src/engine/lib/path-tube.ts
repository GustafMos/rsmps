/**
 * A real 3D mesh that follows a path (pure): a tube, a flat ribbon or a square bar, swept along the path with parallel-transport frames
 * (no sudden twisting on bends; a closed path is joined seamlessly by spreading the leftover twist over the whole loop).
 * Used by Tube Along Path. The mesh is a ParsedModel in scene units, so the 3D Model wire and the 3D Scene can use it as it is.
 */
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { pathPointAt } from './path';
import type { PathValue, Vec3 } from '../types';

export type TubeProfile = 'round' | 'ribbon' | 'square';

export interface TubeOptions {
  profile: TubeProfile;
  /** Half the thickness (a ribbon is 4x wider than it is thick), scene units. */
  radius: number;
  /** Corners of a round tube (3..48). */
  sides: number;
  /** Thickness at the very end of the path as a factor of the start (1 = the same all along). */
  taper: number;
  /** How much of the path is built, 0..1 (from its start). */
  grow: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
/** Rotate v about the unit axis k by `ang` (Rodrigues). */
function rotate(v: Vec3, k: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const kv = cross(k, v);
  const kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

/** A profile: corner points (x along the frame's B, y along N) and whether neighbouring faces share smooth normals. */
function profileOf(o: TubeOptions): { pts: [number, number][]; smooth: boolean } {
  if (o.profile === 'square') return { pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]], smooth: false };
  if (o.profile === 'ribbon') return { pts: [[-2, -0.12], [2, -0.12], [2, 0.12], [-2, 0.12]], smooth: false };
  const n = Math.max(3, Math.min(48, Math.round(o.sides)));
  return { pts: Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)] as [number, number]), smooth: true };
}

/** Frames (tangent T, normal N, binormal B) at the given points, by parallel transport. A closed loop is made to meet its start. */
export function transportFrames(pos: Vec3[], closed: boolean): { T: Vec3[]; N: Vec3[]; B: Vec3[] } {
  const n = pos.length;
  const T: Vec3[] = pos.map((_, i) => {
    const a = closed ? pos[(i - 1 + n) % n] : pos[Math.max(0, i - 1)];
    const b = closed ? pos[(i + 1) % n] : pos[Math.min(n - 1, i + 1)];
    return norm(sub(b, a));
  });
  for (let i = 0; i < n; i++) if (len(T[i]) === 0) T[i] = i > 0 ? T[i - 1] : [0, 0, 1];
  const step = (N: Vec3, from: Vec3, to: Vec3): Vec3 => {
    const ax = cross(from, to);
    const l = len(ax);
    if (l < 1e-9) return N;
    return rotate(N, [ax[0] / l, ax[1] / l, ax[2] / l], Math.acos(Math.max(-1, Math.min(1, dot(from, to)))));
  };
  // start with the world "up" made square to the first direction, so a level path has its ribbon lying flat
  let up: Vec3 = [0, 1, 0];
  let n0 = sub(up, [T[0][0] * dot(up, T[0]), T[0][1] * dot(up, T[0]), T[0][2] * dot(up, T[0])]);
  if (len(n0) < 1e-4) {
    up = [1, 0, 0];
    n0 = sub(up, [T[0][0] * dot(up, T[0]), T[0][1] * dot(up, T[0]), T[0][2] * dot(up, T[0])]);
  }
  const N: Vec3[] = [norm(n0)];
  for (let i = 1; i < n; i++) N.push(norm(step(N[i - 1], T[i - 1], T[i])));
  if (closed && n > 2) {
    const end = norm(step(N[n - 1], T[n - 1], T[0]));
    const phi = Math.atan2(dot(cross(end, N[0]), T[0]), dot(end, N[0]));
    for (let i = 1; i < n; i++) N[i] = rotate(N[i], T[i], (phi * i) / n);
  }
  const B = N.map((nn, i) => norm(cross(T[i], nn)));
  return { T, N, B };
}

const cache = new Map<string, ParsedModel>();
const MAX_CACHED = 4;

/** A cheap identity of a path's shape for caches (its own key when it has one). */
export function pathKeyOf(path: PathValue): string {
  if (path.key) return path.key;
  const n = path.pts.length;
  let h = 0;
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 16))) for (let c = 0; c < 3; c++) h = (h * 31 + Math.round(path.pts[i][c] * 1000)) | 0;
  return `${n}|${path.closed ? 1 : 0}|${path.length.toFixed(4)}|${h}`;
}

/** Same mesh object for the same path and settings (the GPU upload is cached by that object). */
export function tubeMesh(path: PathValue, o: TubeOptions): ParsedModel {
  const key = `${pathKeyOf(path)}|${o.profile}|${o.radius}|${o.sides}|${o.taper}|${o.grow}`;
  let m = cache.get(key);
  if (m) {
    cache.delete(key);
  } else m = buildTube(path, o);
  cache.set(key, m);
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  return m;
}

/** Build the mesh (no cache). An empty mesh when the path has no length or `grow` is 0. */
export function buildTube(path: PathValue, o: TubeOptions): ParsedModel {
  const grow = Math.min(1, Math.max(0, o.grow));
  const prof = profileOf(o);
  const E = prof.pts.length;
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const empty = () => finish(pos, nrm, idx);
  if (path.pts.length < 2 || path.length <= 0 || grow <= 0 || o.radius <= 0) return empty();

  const full = path.closed && grow >= 1;
  // rings along the path: one per path sample, the last one exactly at `grow`
  const M = Math.min(path.pts.length, 256);
  const ts: number[] = [];
  const steps = Math.max(1, Math.round(M * grow));
  const count = full ? M : steps + 1;
  for (let k = 0; k < count; k++) ts.push(full ? k / M : Math.min(grow, (k / steps) * grow));
  if (!full && ts.length < 2) return empty();
  const pts = ts.map((t) => pathPointAt(path, t));
  const { T, N, B } = transportFrames(pts, full);
  const r = (t: number) => Math.max(0.005, o.radius * (1 + (o.taper - 1) * t));

  // ring vertices: smooth profiles share one vertex per corner, flat ones two per edge (so each face keeps its own normal)
  const perRing = prof.smooth ? E : E * 2;
  const ringVert = (k: number) => {
    const rr = r(ts[k]);
    const base = pos.length / 3;
    const at = (px: number, py: number): Vec3 => [
      pts[k][0] + (B[k][0] * px + N[k][0] * py) * rr,
      pts[k][1] + (B[k][1] * px + N[k][1] * py) * rr,
      pts[k][2] + (B[k][2] * px + N[k][2] * py) * rr,
    ];
    const push = (p: Vec3, nx: number, ny: number) => {
      pos.push(p[0], p[1], p[2]);
      nrm.push(...norm([B[k][0] * nx + N[k][0] * ny, B[k][1] * nx + N[k][1] * ny, B[k][2] * nx + N[k][2] * ny]));
    };
    if (prof.smooth) for (const [px, py] of prof.pts) push(at(px, py), px, py);
    else {
      for (let e = 0; e < E; e++) {
        const a = prof.pts[e];
        const b = prof.pts[(e + 1) % E];
        const en = norm([b[1] - a[1], -(b[0] - a[0]), 0]); // outward edge normal of a counter-clockwise profile
        push(at(a[0], a[1]), en[0], en[1]);
        push(at(b[0], b[1]), en[0], en[1]);
      }
    }
    return base;
  };
  const bases = ts.map((_, k) => ringVert(k));

  const tri = (a: number, b: number, c: number) => {
    const P = (i: number): Vec3 => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const cr = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    if (len(cr) < 1e-12) return;
    const nx = nrm[a * 3] + nrm[b * 3] + nrm[c * 3];
    const ny = nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1];
    const nz = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
    // engine space has z into the screen: a front-facing triangle winds against its normal in this arithmetic (see primitive-mesh)
    if (cr[0] * nx + cr[1] * ny + cr[2] * nz > 0) idx.push(a, c, b);
    else idx.push(a, b, c);
  };
  const segs = full ? count : count - 1;
  for (let k = 0; k < segs; k++) {
    const a = bases[k];
    const b = bases[(k + 1) % count];
    for (let e = 0; e < E; e++) {
      const i0 = prof.smooth ? e : e * 2;
      const i1 = prof.smooth ? (e + 1) % E : e * 2 + 1;
      tri(a + i0, a + i1, b + i1);
      tri(a + i0, b + i1, b + i0);
    }
  }
  // flat end caps on an open tube
  if (!full) {
    for (const [k, sign] of [[0, -1], [count - 1, 1]] as [number, number][]) {
      const rr = r(ts[k]);
      const c = pos.length / 3;
      pos.push(pts[k][0], pts[k][1], pts[k][2]);
      nrm.push(T[k][0] * sign, T[k][1] * sign, T[k][2] * sign);
      const ring: number[] = [];
      for (const [px, py] of prof.pts) {
        ring.push(pos.length / 3);
        pos.push(pts[k][0] + (B[k][0] * px + N[k][0] * py) * rr, pts[k][1] + (B[k][1] * px + N[k][1] * py) * rr, pts[k][2] + (B[k][2] * px + N[k][2] * py) * rr);
        nrm.push(T[k][0] * sign, T[k][1] * sign, T[k][2] * sign);
      }
      for (let e = 0; e < E; e++) tri(c, ring[e], ring[(e + 1) % E]);
    }
  }
  return finish(pos, nrm, idx);
}

function finish(pos: number[], nrm: number[], idx: number[]): ParsedModel {
  const positions = new Float32Array(pos);
  const vertexCount = positions.length / 3;
  const indices = Uint32Array.from(idx);
  return {
    positions,
    normals: new Float32Array(nrm),
    uvs: new Float32Array(vertexCount * 2),
    colors: new Uint8Array(vertexCount * 4).fill(255),
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
    bounds: computeBounds(positions),
    vertexCount,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
  };
}
