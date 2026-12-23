/**
 * Wear Mask "Other objects too": inner corners and under ledges also see the other parts of the same scene. The part's shape is read on a
 * mesh made of its own triangles plus those of the neighbours that come close, in the part's own frame. The result is only ever read
 * on the part's own surface, and the finer mesh is still made from the part alone. Pure CPU.
 */
import { joinedShapes } from './surface-reach';
import type { V3 } from './surface-mask';
import type { ModelPart } from '../types';

type Mesh = ModelPart['mesh'];
/** Triangles of all neighbours together. */
const MAX_NEAR_TRIS = 60_000;
/**
 * Inner corners: a gap up to this much of the width still counts as touching, the neighbours are grown by it. Not for ledges: their
 * rays cross a small gap anyway, and a grown neighbour would swallow the strip right under it, which then reads as open air.
 */
const GAP = 0.1;

/** Glass one sees through: it holds no dirt against anything, and nothing gathers where it stands. */
export const clearGlass = (m: NonNullable<ModelPart['material']>): boolean =>
  (m.model === 'glass' || (m.model === 'physical' && (m.phys?.transmission ?? 0) > 0)) && !m.solidGlass && !m.pictureOnly && !m.maps.background;

/** A part that stands still and is solid: only these are neighbours. */
export const solidStill = (q: ModelPart): boolean =>
  !q.mesh.liveKey && !q.mesh.skin && !q.catcher && !q.liquid && !q.volume && !q.light && !q.lampBody && !q.sea && q.mesh.triangleCount > 0 && q.matrix.length === 16 && !(q.material && clearGlass(q.material));

/** A neighbour: its mesh, and where it stands as seen from the part (3 x 4, rows; mesh coordinates -> the part's axes in scene units). */
export interface Neighbour { mesh: Mesh; at: number[] }

/** Inverse of the upper 3 x 3 (rows) of a column-major 4 x 4. */
function inverse(m: readonly number[]): number[] | null {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-12)) return null;
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
}

/** The parts of `others` whose box comes within `reach` of the box of part `own`. `shapes[i]` = the mesh that part i's shape is read on. */
export function neighboursOf(parts: readonly ModelPart[], shapes: readonly Mesh[], own: number, size: V3, reach: number): Neighbour[] {
  const m = parts[own].matrix, inv = inverse(m);
  if (!inv) return [];
  const { min, max } = shapes[own].bounds;
  const lo = [0, 1, 2].map((r) => min[r] * size[r] - reach), hi = [0, 1, 2].map((r) => max[r] * size[r] + reach);
  const out: Neighbour[] = [];
  for (let j = 0; j < parts.length; j++) {
    const q = parts[j];
    if (j === own || !solidStill(q)) continue;
    const o = q.matrix, at: number[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        let v = 0;
        for (let k = 0; k < 3; k++) v += inv[r * 3 + k] * (c < 3 ? o[c * 4 + k] : o[12 + k] - m[12 + k]);
        at.push(v * size[r]);
      }
    }
    const b = shapes[j].bounds;
    let apart = false;
    for (let r = 0; r < 3 && !apart; r++) {
      let from = at[r * 4 + 3], to = from;
      for (let c = 0; c < 3; c++) {
        const p = at[r * 4 + c] * b.min[c], s = at[r * 4 + c] * b.max[c];
        from += Math.min(p, s);
        to += Math.max(p, s);
      }
      apart = from > hi[r] || to < lo[r];
    }
    if (!apart) out.push({ mesh: shapes[j], at });
  }
  return out;
}

const ids = new WeakMap<Mesh, number>();
let nextId = 0;
/** Which meshes stand where, rounded so that the noise of the sums does not count as movement. Order does not matter. */
export const neighbourKey = (list: readonly Neighbour[]): string =>
  list
    .map((n) => {
      let id = ids.get(n.mesh);
      if (id === undefined) ids.set(n.mesh, (id = ++nextId));
      return `${id}@${n.at.map((v, i) => (Math.round(v * (i % 4 === 3 ? 1000 : 10_000)) || 0)).join()}`;
    })
    .sort()
    .join('/');

/** The neighbour's triangles near the part, grown by `gap`, in the part's axes (scene units): 9 numbers per triangle and its normal. */
function nearTriangles({ mesh, at }: Neighbour, lo: number[], hi: number[], gap: number, room: number): { P: number[]; N: number[] } | null {
  const n = mesh.vertexCount;
  const Q = new Float64Array(n * 3);
  for (let v = 0; v < n; v++) {
    for (let r = 0; r < 3; r++) Q[v * 3 + r] = at[r * 4] * mesh.positions[v * 3] + at[r * 4 + 1] * mesh.positions[v * 3 + 1] + at[r * 4 + 2] * mesh.positions[v * 3 + 2] + at[r * 4 + 3];
  }
  // normals go through the inverse transpose
  const t = inverse([at[0], at[4], at[8], 0, at[1], at[5], at[9], 0, at[2], at[6], at[10], 0, 0, 0, 0, 1]);
  if (!t) return null;
  const P: number[] = [], N: number[] = [];
  const I = mesh.indices;
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    let out = false;
    for (let r = 0; r < 3 && !out; r++) out = Math.min(Q[a + r], Q[b + r], Q[c + r]) > hi[r] || Math.max(Q[a + r], Q[b + r], Q[c + r]) < lo[r];
    if (out) continue;
    const ux = Q[b] - Q[a], uy = Q[b + 1] - Q[a + 1], uz = Q[b + 2] - Q[a + 2], vx = Q[c] - Q[a], vy = Q[c + 1] - Q[a + 1], vz = Q[c + 2] - Q[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (!(l > 1e-18)) continue;
    let facing = 0;
    for (const v of [a, b, c]) {
      const nx = mesh.normals[v], ny = mesh.normals[v + 1], nz = mesh.normals[v + 2];
      facing += x * (t[0] * nx + t[1] * ny + t[2] * nz) + y * (t[3] * nx + t[4] * ny + t[5] * nz) + z * (t[6] * nx + t[7] * ny + t[8] * nz);
    }
    const flip = facing < 0;
    for (const v of flip ? [a, c, b] : [a, b, c]) P.push(Q[v], Q[v + 1], Q[v + 2]);
    const f = (flip ? -1 : 1) / l;
    N.push(x * f, y * f, z * f);
    if (N.length / 3 > room) return null;
  }
  if (!(gap > 0)) return { P, N };
  // grown: every point moves so that each of its faces is `gap` further out (corners of a box stay corners, without a crack)
  const points = new Map<string, { faces: number[]; move?: number[] }>();
  const round = 1 / Math.max(1e-9, gap * 1e-2);
  const keys: string[] = [];
  for (let i = 0; i < P.length; i += 3) {
    const key = `${Math.round(P[i] * round)},${Math.round(P[i + 1] * round)},${Math.round(P[i + 2] * round)}`;
    keys.push(key);
    let p = points.get(key);
    if (!p) points.set(key, (p = { faces: [] }));
    const o = ((i / 9) | 0) * 3;
    let have = false;
    for (let k = 0; k < p.faces.length && !have; k += 3) have = p.faces[k] * N[o] + p.faces[k + 1] * N[o + 1] + p.faces[k + 2] * N[o + 2] > 0.99;
    if (!have) p.faces.push(N[o], N[o + 1], N[o + 2]);
  }
  for (const p of points.values()) {
    const d = [0, 0, 0];
    for (let pass = 0; pass < 4; pass++) {
      for (let k = 0; k < p.faces.length; k += 3) {
        const more = gap - (d[0] * p.faces[k] + d[1] * p.faces[k + 1] + d[2] * p.faces[k + 2]);
        for (let r = 0; r < 3; r++) d[r] += p.faces[k + r] * more;
      }
    }
    const long = Math.hypot(d[0], d[1], d[2]), cut = long > 3 * gap ? (3 * gap) / long : 1;
    p.move = d.map((v) => v * cut);
  }
  keys.forEach((key, i) => {
    const move = points.get(key)!.move!;
    for (let r = 0; r < 3; r++) P[i * 3 + r] += move[r];
  });
  return { P, N };
}

/**
 * The part's mesh with the near triangles of its neighbours added, in the part's mesh coordinates. A neighbour that would take the
 * triangles over the limit is left out. Returns the mesh itself when nothing is near.
 */
export function joinedWith(mesh: Mesh, size: V3, neighbours: readonly Neighbour[], width: number, where: 'corners' | 'under'): Mesh {
  const gap = where === 'corners' ? GAP * width : 0, reach = width + gap;
  const lo = [0, 1, 2].map((r) => mesh.bounds.min[r] * size[r] - reach), hi = [0, 1, 2].map((r) => mesh.bounds.max[r] * size[r] + reach);
  const added: { P: number[]; N: number[] }[] = [];
  let tris = 0;
  for (const n of neighbours) {
    const got = nearTriangles(n, lo, hi, gap, MAX_NEAR_TRIS - tris);
    if (!got || !got.N.length) continue;
    added.push(got);
    tris += got.N.length / 3;
  }
  if (!tris) return mesh;
  const vertexCount = mesh.vertexCount + tris * 3;
  const positions = new Float32Array(vertexCount * 3), normals = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(mesh.indices.length + tris * 3);
  positions.set(mesh.positions.subarray(0, mesh.vertexCount * 3));
  normals.set(mesh.normals.subarray(0, mesh.vertexCount * 3));
  indices.set(mesh.indices);
  let v = mesh.vertexCount, i = mesh.indices.length;
  for (const { P, N } of added) {
    for (let k = 0; k < P.length; k += 3, v++) {
      const o = ((k / 9) | 0) * 3;
      // (a mesh normal is the scene's times the size: the reading divides by it again)
      const nx = N[o] * size[0], ny = N[o + 1] * size[1], nz = N[o + 2] * size[2], l = Math.hypot(nx, ny, nz) || 1;
      for (let r = 0; r < 3; r++) positions[v * 3 + r] = P[k + r] / size[r];
      normals.set([nx / l, ny / l, nz / l], v * 3);
      indices[i++] = v;
    }
  }
  // (bounds stay the part's own: they set how fine the reading is, which a huge floor must not)
  const out: Mesh = { ...mesh, positions, normals, indices, vertexCount, triangleCount: indices.length / 3, uvs: new Float32Array(vertexCount * 2), colors: new Uint8Array(vertexCount * 4).fill(255), groups: [], hasUVs: false };
  delete out.polys;
  joinedShapes.add(out);
  return out;
}
