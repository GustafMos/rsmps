/**
 * Pure maths of the 3D Modeler's editing overlay (ModelerOverlay.tsx): where the mesh's points land on the picture, which faces
 * look at the camera, which point / edge / face a tap hits, and how a drag on the picture becomes a movement of the mesh.
 * Everything here works with the same matrix the renderer uses (`modelerWorldMatrix`, column-major 4x4, mesh -> world) and the
 * same camera maths as the object handles (gizmoMath.ts), so dots sit exactly on the rendered corners.
 */
import { edgeKey, faceNormal, type EditMesh, type SelMode, type V3 } from '../../engine/lib/mesh-edit';
import { axisAngle, projectPoint, screenRadius, type Lens } from './gizmoMath';

type M3 = number[];

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

/** A mesh point into the world. */
export function mulPoint(M: readonly number[], p: V3): V3 {
  return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
}
/** A direction (no position) into the world. */
export function mulDir(M: readonly number[], d: V3): V3 {
  return [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
}

/** The inverse of a column-major matrix that only moves, turns and scales (no perspective). Null when it has no inverse. */
export function invertAffine(M: readonly number[]): number[] | null {
  const a = [M[0], M[4], M[8], M[1], M[5], M[9], M[2], M[6], M[10]]; // row-major 3x3
  const det = a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;
  const k = 1 / det;
  const i = [
    (a[4] * a[8] - a[5] * a[7]) * k, (a[2] * a[7] - a[1] * a[8]) * k, (a[1] * a[5] - a[2] * a[4]) * k,
    (a[5] * a[6] - a[3] * a[8]) * k, (a[0] * a[8] - a[2] * a[6]) * k, (a[2] * a[3] - a[0] * a[5]) * k,
    (a[3] * a[7] - a[4] * a[6]) * k, (a[1] * a[6] - a[0] * a[7]) * k, (a[0] * a[4] - a[1] * a[3]) * k,
  ];
  const t: V3 = [M[12], M[13], M[14]];
  const tt: V3 = [-(i[0] * t[0] + i[1] * t[1] + i[2] * t[2]), -(i[3] * t[0] + i[4] * t[1] + i[5] * t[2]), -(i[6] * t[0] + i[7] * t[1] + i[8] * t[2])];
  return [i[0], i[3], i[6], 0, i[1], i[4], i[7], 0, i[2], i[5], i[8], 0, tt[0], tt[1], tt[2], 1];
}

/** Where every mesh point is on the picture. `x`, `y` are pixels of a W x H picture (y down); `ok` is false where the lens shows nothing. */
export interface MeshScreen {
  world: V3[];
  x: number[];
  y: number[];
  depth: number[];
  ok: boolean[];
}

export function projectMesh(mesh: EditMesh, M: readonly number[], lens: Lens, W: number, H: number): MeshScreen {
  const n = Math.floor(mesh.v.length / 3);
  const out: MeshScreen = { world: new Array(n), x: new Array(n), y: new Array(n), depth: new Array(n), ok: new Array(n) };
  for (let i = 0; i < n; i++) {
    const w = mulPoint(M, [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]]);
    const p = projectPoint(lens, w);
    out.world[i] = w;
    out.x[i] = p.x * W;
    out.y[i] = p.y * H;
    out.depth[i] = p.depth;
    out.ok[i] = p.visible && Number.isFinite(p.x) && Number.isFinite(p.y);
  }
  return out;
}

/** Which faces look at the camera (their outward side is towards it). */
export function frontFaces(mesh: EditMesh, scr: MeshScreen, M: readonly number[], lens: Lens): boolean[] {
  return mesh.f.map((f, fi) => {
    if (f.length < 3 || f.some((i) => !scr.ok[i])) return false;
    const n = unit(mulDir(M, faceNormal(mesh, fi)));
    let c: V3 = [0, 0, 0];
    for (const i of f) c = [c[0] + scr.world[i][0], c[1] + scr.world[i][1], c[2] + scr.world[i][2]];
    c = [c[0] / f.length, c[1] / f.length, c[2] / f.length];
    const toEye: V3 = lens.projection === 'orthographic' ? [-lens.fwd[0], -lens.fwd[1], -lens.fwd[2]] : sub(lens.pos, c);
    return dot(n, toEye) > 1e-7;
  });
}

/** The points and edges that can be seen: those of at least one front-facing face. */
export function visibleParts(mesh: EditMesh, front: readonly boolean[]): { verts: boolean[]; edges: { a: number; b: number; key: string }[] } {
  const verts = new Array<boolean>(Math.floor(mesh.v.length / 3)).fill(false);
  const seen = new Set<string>();
  const edges: { a: number; b: number; key: string }[] = [];
  mesh.f.forEach((f, fi) => {
    if (!front[fi]) return;
    for (let k = 0; k < f.length; k++) {
      const a = f[k];
      const b = f[(k + 1) % f.length];
      verts[a] = true;
      const key = edgeKey(a, b);
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ a: Math.min(a, b), b: Math.max(a, b), key });
      }
    }
  });
  return { verts, edges };
}

/** Is the pixel inside the polygon (even-odd rule)? */
export function insidePolygon(xs: readonly number[], ys: readonly number[], px: number, py: number): boolean {
  let inside = false;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
    if (ys[i] > py !== ys[j] > py && px < ((xs[j] - xs[i]) * (py - ys[i])) / (ys[j] - ys[i]) + xs[i]) inside = !inside;
  }
  return inside;
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * What a tap at pixel (x, y) hits in the given mode: a point number, an edge key ("a-b") or a face number; null for empty picture.
 * Only what can be seen can be picked. `tol` = how far (px) from a point or an edge still counts: finger sized.
 * Faces: the front face under the tap that is nearest to the camera.
 */
export function pickElement(mesh: EditMesh, scr: MeshScreen, front: readonly boolean[], mode: SelMode, x: number, y: number, tol: number): number | string | null {
  const vis = visibleParts(mesh, front);
  if (mode === 'point') {
    let best: number | null = null;
    let bd = tol;
    // nearest to the camera wins a tie, so a point at the back of a thin shape is not taken from the front one
    vis.verts.forEach((v, i) => {
      if (!v || !scr.ok[i]) return;
      const d = Math.hypot(scr.x[i] - x, scr.y[i] - y);
      if (d < bd - 0.5 || (d <= bd + 0.5 && best !== null && scr.depth[i] < scr.depth[best])) {
        bd = Math.min(bd, d);
        best = i;
      }
    });
    return best;
  }
  if (mode === 'edge') {
    let best: string | null = null;
    let bd = tol;
    for (const e of vis.edges) {
      if (!scr.ok[e.a] || !scr.ok[e.b]) continue;
      const d = segmentDistance(x, y, scr.x[e.a], scr.y[e.a], scr.x[e.b], scr.y[e.b]);
      if (d < bd) {
        bd = d;
        best = e.key;
      }
    }
    return best;
  }
  let best: number | null = null;
  let bz = Infinity;
  mesh.f.forEach((f, fi) => {
    if (!front[fi]) return;
    if (!insidePolygon(f.map((i) => scr.x[i]), f.map((i) => scr.y[i]), x, y)) return;
    const z = f.reduce((s, i) => s + scr.depth[i], 0) / f.length;
    if (z < bz) {
      bz = z;
      best = fi;
    }
  });
  return best;
}

/** Add the id to the list, or take it out when it is already there (a tap on a chosen thing unchooses it). */
export function toggleId<T>(ids: readonly T[], id: T): T[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Every id of the mode: all points, all edges ("a-b") or all faces. */
export function allIds(mesh: EditMesh, mode: SelMode): (number | string)[] {
  if (mode === 'point') return Array.from({ length: Math.floor(mesh.v.length / 3) }, (_, i) => i);
  if (mode === 'face') return mesh.f.map((_, i) => i);
  const keys = new Set<string>();
  for (const f of mesh.f) for (let k = 0; k < f.length; k++) keys.add(edgeKey(f[k], f[(k + 1) % f.length]));
  return [...keys];
}

/** Keep only the ids that still exist in the mesh (after an undo, or a change from outside). */
export function pruneIds(mesh: EditMesh, mode: SelMode, ids: readonly (number | string)[]): (number | string)[] {
  const ok = new Set<number | string>(allIds(mesh, mode));
  return ids.filter((i) => ok.has(i));
}

/* -------------------------------------------------------------------------- */
/* Dragging                                                                    */
/* -------------------------------------------------------------------------- */

/** How many pixels one world unit measures on the picture around `p` (a rough scale for drags along the view direction). */
export function pixelsPerUnit(lens: Lens, p: V3, W: number, H: number): number {
  return Math.max(1e-6, screenRadius(lens, p, 1) * Math.min(W, H));
}

/**
 * How far along `dir` (a world direction) a drag of (dxPx, dyPx) screen pixels goes: the direction is projected onto the picture and the
 * movement measured along it. World units. When the direction points straight at the camera it has no length on screen: then dragging UP
 * pushes along it (so the handle still works), measured at the scale of the picture there.
 */
export function dragAlongDir(lens: Lens, origin: V3, dir: V3, dxPx: number, dyPx: number, W: number, H: number): number {
  const d = unit(dir);
  const step = 0.25;
  const c = projectPoint(lens, origin);
  const e = projectPoint(lens, [origin[0] + d[0] * step, origin[1] + d[1] * step, origin[2] + d[2] * step]);
  const sx = (e.x - c.x) * W;
  const sy = (e.y - c.y) * H;
  const len2 = sx * sx + sy * sy;
  if (!e.visible || !c.visible || len2 < 36) return (-dyPx / pixelsPerUnit(lens, origin, W, H));
  return ((dxPx * sx + dyPx * sy) / len2) * step;
}

/** A movement of the world as a movement of the mesh's own points (the inverse of the object's turn and size). */
export function worldDeltaToMesh(inv: readonly number[], d: V3): V3 {
  return mulDir(inv, d);
}

/** +1 or -1: the sign that makes a positive angle turn the points counter-clockwise on the picture, about the world axis `axis` at `center`. */
export function ccwSign(lens: Lens, center: V3, axis: V3): 1 | -1 {
  const r = unit(Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  const side = unit([axis[1] * r[2] - axis[2] * r[1], axis[2] * r[0] - axis[0] * r[2], axis[0] * r[1] - axis[1] * r[0]]);
  const rot: M3 = axisAngle(axis, 0.3);
  const q: V3 = [rot[0] * side[0] + rot[1] * side[1] + rot[2] * side[2], rot[3] * side[0] + rot[4] * side[1] + rot[5] * side[2], rot[6] * side[0] + rot[7] * side[1] + rot[8] * side[2]];
  const a = projectPoint(lens, [center[0] + side[0], center[1] + side[1], center[2] + side[2]]);
  const b = projectPoint(lens, [center[0] + q[0], center[1] + q[1], center[2] + q[2]]);
  const c = projectPoint(lens, center);
  // screen y points down, so a counter-clockwise turn on screen has a negative cross product here
  const cr = (a.x - c.x) * (b.y - c.y) - (a.y - c.y) * (b.x - c.x);
  return cr < 0 ? 1 : -1;
}

/** Rotate a world point about the line through `center` along `axis` by `rad`. */
export function rotateAbout(p: V3, center: V3, axis: V3, rad: number): V3 {
  const r = axisAngle(axis, rad);
  const d = sub(p, center);
  return [center[0] + r[0] * d[0] + r[1] * d[1] + r[2] * d[2], center[1] + r[3] * d[0] + r[4] * d[1] + r[5] * d[2], center[2] + r[6] * d[0] + r[7] * d[1] + r[8] * d[2]];
}

/** The middle of a list of mesh points, in the world. */
export function worldCenter(mesh: EditMesh, M: readonly number[], verts: readonly number[]): V3 {
  let s: V3 = [0, 0, 0];
  let n = 0;
  for (const i of verts) {
    if (i * 3 + 2 >= mesh.v.length) continue;
    const w = mulPoint(M, [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]]);
    s = [s[0] + w[0], s[1] + w[1], s[2] + w[2]];
    n++;
  }
  return n ? [s[0] / n, s[1] / n, s[2] / n] : [0, 0, 0];
}
