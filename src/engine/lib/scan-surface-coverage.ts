/**
 * What of the floor, walls and ceiling has been photographed (pure). Every found surface is cut into cells of about 45 cm. A cell counts as
 * SEEN by a photo when its middle is inside the picture, the phone was between 0.4 and 6.5 metres from it, and the phone looked at it from
 * the room side at more than about 17 degrees to the surface (a very flat angle shows nothing useful). A cell is:
 *   0 = not seen (drawn red),  1 = seen from one spot (amber),  2 = seen from two spots at least 0.5 m apart (clear, a thin green outline).
 * The photos behind the numbers are only their stored poses, so the same code can run on a scan that was saved earlier.
 */
import { matFromQuat, qConj, qNorm, rotate, type Quat, type Vec3 } from './motion-math';
import type { ScanShot, ScanSurface, SurfaceKind } from './scan-data';
import { projectToShot } from './scan-data';
import { SURFACE_CELL } from './scan-surfaces';
import type { Lens, XrPose } from './xr-math';
import { project } from './xr-math';

export const SEEN_MIN_DISTANCE = 0.4;
export const SEEN_MAX_DISTANCE = 6.5;
/** cos of the smallest angle between the view line and the surface that still counts (about 17 degrees). */
export const SEEN_MIN_COS = 0.3;
export const SECOND_SPOT_DISTANCE = 0.5;
const MAX_CELLS = 700;

export type CellState = 0 | 1 | 2;

export interface CoverCell {
  surface: number;
  kind: SurfaceKind;
  /** Grid position inside its surface. */
  i: number;
  j: number;
  c: Vec3;
  n: Vec3;
  /** Corners in order round the cell. */
  corners: [Vec3, Vec3, Vec3, Vec3];
  state: CellState;
  /** The (up to two) places it was seen from. */
  views: Vec3[];
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The cells of the found surfaces. A floor or ceiling that lists cells uses those; every other surface is a grid over its extent. */
export function cellsOf(surfaces: readonly ScanSurface[]): CoverCell[] {
  const out: CoverCell[] = [];
  surfaces.forEach((s, si) => {
    if (out.length >= MAX_CELLS) return;
    const mk = (i: number, j: number, p00: Vec3, du: Vec3, dv: Vec3) => {
      const p10 = add(p00, du);
      const p11 = add(p10, dv);
      const p01 = add(p00, dv);
      out.push({ surface: si, kind: s.kind, i, j, c: add(add(p00, du, 0.5), dv, 0.5), n: s.n, corners: [p00, p10, p11, p01], state: 0, views: [] });
    };
    if (s.cells && s.cells.length >= 2 && s.kind !== 'wall') {
      const y = s.c[1];
      for (let k = 0; k + 1 < s.cells.length && out.length < MAX_CELLS; k += 2) {
        const ix = s.cells[k];
        const iz = s.cells[k + 1];
        mk(ix, iz, [ix * SURFACE_CELL, y, iz * SURFACE_CELL], [SURFACE_CELL, 0, 0], [0, 0, SURFACE_CELL]);
      }
      return;
    }
    const w = s.ext[1] - s.ext[0];
    const h = s.ext[3] - s.ext[2];
    if (!(w > 0.1) || !(h > 0.1)) return;
    const nu = Math.max(1, Math.min(16, Math.round(w / SURFACE_CELL)));
    const nv = Math.max(1, Math.min(8, Math.round(h / SURFACE_CELL)));
    const du: Vec3 = [(s.u[0] * w) / nu, (s.u[1] * w) / nu, (s.u[2] * w) / nu];
    const dv: Vec3 = [(s.v[0] * h) / nv, (s.v[1] * h) / nv, (s.v[2] * h) / nv];
    const o = add(add(s.c, s.u, s.ext[0]), s.v, s.ext[2]);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv && out.length < MAX_CELLS; j++) mk(i, j, add(add(o, du, i), dv, j), du, dv);
  });
  return out;
}

type Pose = Pick<ScanShot, 'pos' | 'quat' | 'w' | 'h' | 'fx' | 'fy' | 'cx' | 'cy'>;

/** Does a photo (its stored pose) see this cell well enough to count it? */
export function seesCell(shot: Pose, cell: Pick<CoverCell, 'c' | 'n'>): boolean {
  const dx = shot.pos[0] - cell.c[0];
  const dy = shot.pos[1] - cell.c[1];
  const dz = shot.pos[2] - cell.c[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < SEEN_MIN_DISTANCE || dist > SEEN_MAX_DISTANCE) return false;
  if ((dx * cell.n[0] + dy * cell.n[1] + dz * cell.n[2]) / dist < SEEN_MIN_COS) return false;
  const px = projectToShot(shot, cell.c);
  if (!px) return false;
  return px[0] >= shot.w * 0.04 && px[0] <= shot.w * 0.96 && px[1] >= shot.h * 0.04 && px[1] <= shot.h * 0.96;
}

export interface KindShare {
  seen: number;
  total: number;
  /** 0..100 */
  pct: number;
}

export class SurfaceCoverage {
  cells: CoverCell[] = [];
  surfaces: ScanSurface[] = [];
  /** Counts up when the cells or their states change (the drawing is rebuilt then). */
  version = 0;

  /** Replace the surfaces and replay the photos over the new cells. */
  setSurfaces(surfaces: readonly ScanSurface[], shots: readonly Pose[]): void {
    this.surfaces = [...surfaces];
    this.cells = cellsOf(surfaces);
    for (const s of shots) this.mark(s);
    this.version++;
  }

  /** One more photo. Returns whether any cell changed. */
  addShot(shot: Pose): boolean {
    const changed = this.mark(shot);
    if (changed) this.version++;
    return changed;
  }

  private mark(shot: Pose): boolean {
    let changed = false;
    // the rotation that takes the room into the camera's own axes, once per photo (many cells are asked)
    const m = matFromQuat(qConj(qNorm(shot.quat)));
    const px = shot.pos[0], py = shot.pos[1], pz = shot.pos[2];
    for (const c of this.cells) {
      if (c.state === 2) continue;
      const dx = px - c.c[0], dy = py - c.c[1], dz = pz - c.c[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist < SEEN_MIN_DISTANCE || dist > SEEN_MAX_DISTANCE || (dx * c.n[0] + dy * c.n[1] + dz * c.n[2]) / dist < SEEN_MIN_COS) continue;
      const ex = -dx, ey = -dy, ez = -dz; // cell minus phone
      const z = -(m[6] * ex + m[7] * ey + m[8] * ez);
      if (z <= 1e-6) continue;
      const u = (shot.fx * (m[0] * ex + m[1] * ey + m[2] * ez)) / z + shot.cx;
      const v = (shot.fy * -(m[3] * ex + m[4] * ey + m[5] * ez)) / z + shot.cy;
      if (u < shot.w * 0.04 || u > shot.w * 0.96 || v < shot.h * 0.04 || v > shot.h * 0.96) continue;
      if (!c.views.length) c.views.push([...shot.pos] as Vec3);
      else if (Math.hypot(shot.pos[0] - c.views[0][0], shot.pos[1] - c.views[0][1], shot.pos[2] - c.views[0][2]) >= SECOND_SPOT_DISTANCE) c.views.push([...shot.pos] as Vec3);
      else continue;
      c.state = Math.min(2, c.views.length) as CellState;
      changed = true;
    }
    return changed;
  }

  /** Per kind: how much of it has been photographed at least once. */
  shares(): Partial<Record<SurfaceKind, KindShare>> {
    const out: Partial<Record<SurfaceKind, KindShare>> = {};
    for (const c of this.cells) {
      const s = (out[c.kind] ??= { seen: 0, total: 0, pct: 0 });
      s.total++;
      if (c.state > 0) s.seen++;
    }
    for (const s of Object.values(out)) s.pct = s.total ? Math.round((s.seen / s.total) * 100) : 0;
    return out;
  }

  /** "Walls 70% · Floor 90% · Ceiling 40% seen" (only what was found), or '' when nothing is. */
  line(): string {
    const sh = this.shares();
    const part = (k: SurfaceKind, label: string) => (sh[k] ? [`${label} ${sh[k]!.pct}%`] : []);
    const parts = [...part('wall', 'Walls'), ...part('floor', 'Floor'), ...part('ceiling', 'Ceiling')];
    return parts.length ? `${parts.join(' · ')} seen` : '';
  }

  /** The share of all cells not seen yet (0..1; 0 when there are none). */
  unseenShare(): number {
    return this.cells.length ? this.cells.filter((c) => c.state === 0).length / this.cells.length : 0;
  }

  /** The cells inside the view of a pose right now and how many of those are not seen yet (to decide whether a photo here is worth it). */
  inView(pose: XrPose, lens: Lens): { total: number; unseen: number } {
    let total = 0;
    let unseen = 0;
    for (const c of this.cells) {
      const dx = pose.p[0] - c.c[0];
      const dy = pose.p[1] - c.c[1];
      const dz = pose.p[2] - c.c[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist < SEEN_MIN_DISTANCE || dist > SEEN_MAX_DISTANCE || (dx * c.n[0] + dy * c.n[1] + dz * c.n[2]) / dist < SEEN_MIN_COS) continue;
      const ndc = project(pose, lens, c.c);
      if (!ndc || Math.abs(ndc[0]) > 0.92 || Math.abs(ndc[1]) > 0.92) continue;
      total++;
      if (c.state === 0) unseen++;
    }
    return { total, unseen };
  }
}

/* ------------------------------------------------------------------ advice */

const DEG = Math.PI / 180;

/**
 * The one thing to do next about the surfaces, in plain words, or null when there is nothing worth saying (what is left is a few cells).
 * It names the part with most unseen cells, as seen from where the phone is and which way it points.
 */
export type AdvicePart = 'ceiling' | 'floor' | 'ahead' | 'left' | 'right' | 'behind';
export function surfaceAdviceFor(cov: SurfaceCoverage, pos: Vec3, quat: Quat): { text: string; part: AdvicePart } | null {
  const total = cov.cells.length;
  const unseen = cov.cells.filter((c) => c.state === 0);
  if (total < 6 || unseen.length < 3 || unseen.length / total < 0.12) return null;
  const f = rotate(qNorm(quat), [0, 0, -1]);
  const heading = Math.atan2(f[0], -f[2]);
  const bucket = { ceiling: 0, floor: 0, ahead: 0, left: 0, right: 0, behind: 0 };
  for (const c of unseen) {
    if (c.kind === 'ceiling') bucket.ceiling++;
    else if (c.kind === 'floor') bucket.floor++;
    else {
      const a = Math.atan2(c.c[0] - pos[0], -(c.c[2] - pos[2])) - heading;
      const d = a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // -pi..pi, positive = to the right
      if (Math.abs(d) <= 40 * DEG) bucket.ahead++;
      else if (Math.abs(d) >= 140 * DEG) bucket.behind++;
      else if (d > 0) bucket.right++;
      else bucket.left++;
    }
  }
  const best = (Object.entries(bucket) as [keyof typeof bucket, number][]).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < 2) return null;
  const text: Record<AdvicePart, string> = {
    ceiling: 'The ceiling is still red: tilt the phone up at it',
    floor: 'The floor is still red: tilt the phone down at it',
    ahead: 'The wall ahead is still red: point the phone at it',
    left: 'The wall on your left is still red: point the phone at it',
    right: 'The wall on your right is still red: point the phone at it',
    behind: 'The wall behind you is still red: turn round to it',
  };
  return { text: text[best[0]], part: best[0] };
}

/** The same, as words only. */
export const surfaceAdvice = (cov: SurfaceCoverage, pos: Vec3, quat: Quat): string | null => surfaceAdviceFor(cov, pos, quat)?.text ?? null;

/* ------------------------------------------------------------------ the picture in the room */

export interface SurfaceMesh {
  tris: Float32Array;
  lines: Float32Array;
}

const pv = (out: number[], p: Vec3, c: [number, number, number, number]) => out.push(p[0], p[1], p[2], c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]);

const FILL: Record<CellState, [number, number, number, number] | null> = { 0: [1, 0.2, 0.16, 0.18], 1: [1, 0.72, 0.12, 0.05], 2: null };
const EDGE: Record<CellState, [number, number, number, number]> = { 0: [1, 0.35, 0.3, 0.5], 1: [1, 0.8, 0.3, 0.3], 2: [0.35, 0.95, 0.5, 0.4] };
const OUTLINE: [number, number, number, number] = [1, 1, 1, 0.7];

/**
 * The tint and the outline, in the same vertex layout as the room guide (x y z, premultiplied r g b a). Not seen = red, seen once = amber,
 * seen from two spots = no tint and a thin green edge. The edge of each surface is a thin white band so the room's shape shows.
 */
export function buildSurfaceMesh(cov: SurfaceCoverage): SurfaceMesh {
  const tris: number[] = [];
  const lines: number[] = [];
  const key = (s: number, i: number, j: number) => `${s}/${i}/${j}`;
  const have = new Set(cov.cells.map((c) => key(c.surface, c.i, c.j)));
  const LIFT = 0.015;
  const BAND = 0.014;
  for (const c of cov.cells) {
    const lift: Vec3 = [c.n[0] * LIFT, c.n[1] * LIFT, c.n[2] * LIFT];
    const p = c.corners.map((q) => add(q, lift)) as [Vec3, Vec3, Vec3, Vec3];
    const fill = FILL[c.state];
    if (fill) for (const k of [0, 1, 2, 0, 2, 3]) pv(tris, p[k], fill);
    const e = EDGE[c.state];
    for (let k = 0; k < 4; k++) {
      pv(lines, p[k], e);
      pv(lines, p[(k + 1) % 4], e);
    }
    // the border of the surface: an edge with no cell next to it
    const neigh: [number, number, number][] = [
      [0, -1, 0],
      [1, 0, 1],
      [0, 1, 2],
      [-1, 0, 3],
    ];
    // edge k runs corner k to k+1: 0 = along i at j (neighbour j-1), 1 = along j at i+1 (neighbour i+1), 2 = along i at j+1, 3 = along j at i (neighbour i-1)
    for (const [di, dj, k] of neigh) {
      if (have.has(key(c.surface, c.i + di, c.j + dj))) continue;
      const a = p[k];
      const b = p[(k + 1) % 4];
      const ex: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const el = Math.hypot(ex[0], ex[1], ex[2]) || 1;
      // sideways in the surface, perpendicular to the edge
      const w: Vec3 = [(c.n[1] * ex[2] - c.n[2] * ex[1]) / el, (c.n[2] * ex[0] - c.n[0] * ex[2]) / el, (c.n[0] * ex[1] - c.n[1] * ex[0]) / el];
      const a0 = add(a, w, -BAND / 2);
      const a1 = add(a, w, BAND / 2);
      const b0 = add(b, w, -BAND / 2);
      const b1 = add(b, w, BAND / 2);
      for (const q of [a0, b0, b1, a0, b1, a1]) pv(tris, q, OUTLINE);
    }
  }
  return { tris: new Float32Array(tris), lines: new Float32Array(lines) };
}
