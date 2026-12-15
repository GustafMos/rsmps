/**
 * Projection Map maths: the list of surfaces (cleaning what a file may hold), and the triangles / lines that draw them.
 * Pure: no GPU, no DOM. Points are [x, y] in 0..1 of the OUTPUT frame (y down), like Corner Pin and Mesh Warp.
 */
import { applyH, homography, meshFor, MESH_MAX, MESH_MIN, UNIT_QUAD, validCorners, validMesh, WARP_MAX, WARP_MIN, tessellate, evalMesh, type Mesh, type Pt } from './warp';

export const MAX_SURFACES = 32;
export const MAX_SOURCES = 4;
/** Floats per vertex of `surfaceTriangles`: x, y, u, v, s, t, opacity, brightness (negative = plain white), softS, softT. */
export const VERTEX_FLOATS = 10;

export interface Surface {
  id: string;
  name: string;
  on: boolean;
  /** 1..4: which picture input it shows. */
  source: number;
  /** [x, y, w, h], 0..1 of the source picture. */
  slice: [number, number, number, number];
  kind: 'quad' | 'mesh';
  corners: Pt[];
  cols: number;
  rows: number;
  mesh: Mesh | [];
  opacity: number;
  brightness: number;
  soften: number;
}

export const WHOLE_SLICE: [number, number, number, number] = [0, 0, 1, 1];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pick = (v: unknown, lo: number, hi: number, fallback: number) => (isNum(v) ? clamp(v, lo, hi) : fallback);
const clampPoint = (p: Pt): Pt => [clamp(p[0], WARP_MIN, WARP_MAX), clamp(p[1], WARP_MIN, WARP_MAX)];

/** The first surface of a new node: the whole picture over the whole frame, so the node shows the picture unchanged at once. */
export function defaultSurface(id = 's1', name = 'Surface 1'): Surface {
  return { id, name, on: true, source: 1, slice: [...WHOLE_SLICE], kind: 'quad', corners: UNIT_QUAD.map((p) => [...p] as Pt), cols: 4, rows: 4, mesh: [], opacity: 1, brightness: 1, soften: 0 };
}

export const DEFAULT_SURFACES: Surface[] = [defaultSurface()];

/** A slice rectangle that lies inside its picture and has some size. */
export function cleanSlice(raw: unknown): [number, number, number, number] {
  if (!Array.isArray(raw) || raw.length < 4 || !raw.slice(0, 4).every(isNum)) return [...WHOLE_SLICE];
  const w = clamp(raw[2], 0.01, 1);
  const h = clamp(raw[3], 0.01, 1);
  return [clamp(raw[0], 0, 1 - w), clamp(raw[1], 0, 1 - h), w, h];
}

/** The surface list from anything a file may hold. A missing / broken value gives the default list; an empty list stays empty. */
export function readSurfaces(raw: unknown): Surface[] {
  if (!Array.isArray(raw)) return DEFAULT_SURFACES.map((s) => structuredClone(s));
  const out: Surface[] = [];
  const used = new Set<string>();
  for (const r of raw) {
    if (out.length >= MAX_SURFACES) break;
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const o = r as Record<string, unknown>;
    let id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 40) : '';
    if (!id || used.has(id)) id = freshId(used);
    used.add(id);
    const kind: 'quad' | 'mesh' = o.kind === 'mesh' ? 'mesh' : 'quad';
    const cols = Math.round(pick(o.cols, MESH_MIN, MESH_MAX, 4));
    const rows = Math.round(pick(o.rows, MESH_MIN, MESH_MAX, 4));
    const corners = (validCorners(o.corners) ?? UNIT_QUAD).map(clampPoint);
    const rawMesh = validMesh(o.mesh, cols, rows);
    const mesh: Mesh | [] = kind === 'mesh' ? meshFor(o.mesh, cols, rows).map((row) => row.map(clampPoint)) : rawMesh ? rawMesh.map((row) => row.map(clampPoint)) : [];
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : `Surface ${out.length + 1}`;
    out.push({
      id,
      name,
      on: o.on !== false,
      source: Math.round(pick(o.source, 1, MAX_SOURCES, 1)),
      slice: cleanSlice(o.slice),
      kind,
      corners,
      cols,
      rows,
      mesh,
      opacity: pick(o.opacity, 0, 1, 1),
      brightness: pick(o.brightness, 0, 2, 1),
      soften: pick(o.soften, 0, 200, 0),
    });
  }
  return out;
}

/** An id not in `used` (and remembers it there). */
export function freshId(used: Set<string>): string {
  let n = used.size + 1;
  while (used.has(`s${n}`)) n++;
  used.add(`s${n}`);
  return `s${n}`;
}

/** A new quad in the middle of the frame, 40% of it, showing the whole of Image. */
export function newSurface(existing: readonly Surface[]): Surface {
  const used = new Set(existing.map((s) => s.id));
  const id = freshId(used);
  const s = defaultSurface(id, `Surface ${existing.length + 1}`);
  s.corners = [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]];
  return s;
}

/** A copy of a surface, nudged a little so it can be seen apart, with its own id and name. */
export function duplicateSurface(s: Surface, existing: readonly Surface[]): Surface {
  const used = new Set(existing.map((x) => x.id));
  const id = freshId(used);
  const move = (p: Pt): Pt => clampPoint([p[0] + 0.03, p[1] + 0.03]);
  const base = s.name.replace(/ copy( \d+)?$/, '');
  return { ...structuredClone(s), id, name: `${base} copy`.slice(0, 40), corners: s.corners.map(move), mesh: s.mesh.length ? (s.mesh as Mesh).map((row) => row.map(move)) : [] };
}

/** A mesh that sits on the quad's four corners (with the same perspective look as a Corner Pin there). */
export function meshFromQuad(corners: readonly Pt[], cols: number, rows: number): Mesh {
  const h = homography(UNIT_QUAD, corners);
  const out: Mesh = [];
  for (let r = 0; r < rows; r++) {
    const row: Pt[] = [];
    for (let c = 0; c < cols; c++) {
      const u = cols > 1 ? c / (cols - 1) : 0;
      const v = rows > 1 ? r / (rows - 1) : 0;
      const p = h ? applyH(h, [u, v]) : ([corners[0][0] + (corners[1][0] - corners[0][0]) * u, corners[0][1] + (corners[3][1] - corners[0][1]) * v] as Pt);
      row.push([Number(p[0].toFixed(4)), Number(p[1].toFixed(4))]);
    }
    out.push(row);
  }
  return out;
}

/** The four outer corners of a mesh (top-left, top-right, bottom-right, bottom-left). */
export function quadFromMesh(mesh: Mesh): Pt[] {
  const last = mesh.length - 1;
  const end = mesh[0].length - 1;
  return [mesh[0][0], mesh[0][end], mesh[last][end], mesh[last][0]].map((p) => [p[0], p[1]] as Pt);
}

/** The surface with its shape switched, keeping its place on the frame. */
export function withKind(s: Surface, kind: 'quad' | 'mesh'): Surface {
  if (s.kind === kind) return s;
  if (kind === 'mesh') return { ...s, kind, mesh: meshFromQuad(s.corners, s.cols, s.rows) };
  const m = s.mesh.length ? (s.mesh as Mesh) : null;
  return { ...s, kind, corners: m ? quadFromMesh(m) : s.corners };
}

/** The surface with a new grid size: the shape you made is kept. */
export function withGrid(s: Surface, cols: number, rows: number): Surface {
  const c = Math.round(clamp(cols, MESH_MIN, MESH_MAX));
  const r = Math.round(clamp(rows, MESH_MIN, MESH_MAX));
  return { ...s, cols: c, rows: r, mesh: s.kind === 'mesh' ? meshFor(s.mesh, c, r) : [] };
}

/** The outline of a surface in the output frame, as a closed list of points (a quad: its corners; a mesh: along its edge). */
export function outlineOf(s: Surface, perSide = 8): Pt[] {
  if (s.kind === 'quad') return s.corners.map((p) => [p[0], p[1]] as Pt);
  const m = meshFor(s.mesh, s.cols, s.rows);
  const out: Pt[] = [];
  const side = (f: (t: number) => Pt) => { for (let i = 0; i < perSide; i++) out.push(f(i / perSide)); };
  side((t) => evalMesh(m, true, t, 0));
  side((t) => evalMesh(m, true, 1, t));
  side((t) => evalMesh(m, true, 1 - t, 1));
  side((t) => evalMesh(m, true, 0, 1 - t));
  return out;
}

/** Which surface a point of the frame falls in: the topmost (last) one that is on; -1 when none. */
export function surfaceAt(list: readonly Surface[], p: Pt): number {
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i].on) continue;
    if (inPolygon(outlineOf(list[i]), p)) return i;
  }
  return -1;
}

export function inPolygon(poly: readonly Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** The mean length of the surface's outer edges in pixels (used to turn Soften pixels into a share of the surface). */
function sizeInPixels(s: Surface, w: number, h: number): [number, number] {
  const q = s.kind === 'quad' ? s.corners : quadFromMesh(meshFor(s.mesh, s.cols, s.rows));
  const len = (a: Pt, b: Pt) => Math.hypot((b[0] - a[0]) * w, (b[1] - a[1]) * h);
  return [(len(q[0], q[1]) + len(q[3], q[2])) / 2, (len(q[0], q[3]) + len(q[1], q[2])) / 2];
}

const QUAD_SUB = 24;

/**
 * The triangles of one surface, `VERTEX_FLOATS` per vertex, three vertices per triangle. `white` paints it plain white (Highlight).
 * A quad is cut finely along its perspective map (so the picture keeps true perspective); a mesh follows its smooth surface.
 * `w`, `h`: the output picture size in pixels (for Soften).
 */
export function surfaceTriangles(s: Surface, w: number, h: number, white: boolean): Float32Array {
  const [sx, sy, sw, sh] = s.slice;
  let base: Float32Array; // x, y, s, t (the uv here is the surface's own 0..1 coordinates)
  if (s.kind === 'mesh') {
    base = tessellate(meshFor(s.mesh, s.cols, s.rows), true, 8);
  } else {
    base = tessellate(quadGrid(s.corners), false, 1);
    const hm = homography(UNIT_QUAD, s.corners);
    if (hm) {
      const n = QUAD_SUB;
      const grid: Mesh = [];
      for (let j = 0; j <= n; j++) {
        const row: Pt[] = [];
        for (let i = 0; i <= n; i++) row.push(applyH(hm, [i / n, j / n]));
        grid.push(row);
      }
      base = tessellate(grid, false, 1);
    }
  }
  const [pw, ph] = sizeInPixels(s, w, h);
  const softS = s.soften > 0 ? s.soften / Math.max(1, pw) : 0;
  const softT = s.soften > 0 ? s.soften / Math.max(1, ph) : 0;
  const count = base.length / 4;
  const out = new Float32Array(count * VERTEX_FLOATS);
  for (let i = 0; i < count; i++) {
    const o = i * VERTEX_FLOATS;
    const b = i * 4;
    out[o] = base[b];
    out[o + 1] = base[b + 1];
    out[o + 2] = sx + base[b + 2] * sw;
    out[o + 3] = sy + base[b + 3] * sh;
    out[o + 4] = base[b + 2];
    out[o + 5] = base[b + 3];
    out[o + 6] = s.opacity;
    out[o + 7] = white ? -1 : s.brightness;
    out[o + 8] = softS;
    out[o + 9] = softT;
  }
  return out;
}

/** A 2 x 2 "mesh" of the four corners (a fallback when the corners have no perspective map). */
function quadGrid(c: readonly Pt[]): Mesh {
  return [[c[0], c[1]], [c[3], c[2]]];
}

export type RGBA = [number, number, number, number];
export const GUIDE_COLOR: RGBA = [1, 0.82, 0.29, 1];

/** Guide lines of one surface (outline and a grid), as a line list: x0, y0, x1, y1, then the colour (r, g, b, a) of the segment. */
export function surfaceLines(s: Surface, selected: boolean): Float32Array {
  const a = selected ? 1 : 0.55;
  const col: RGBA = [GUIDE_COLOR[0] * a, GUIDE_COLOR[1] * a, GUIDE_COLOR[2] * a, a];
  const segs: number[] = [];
  const line = (f: (t: number) => Pt, n: number, k: number) => {
    let prev = f(0);
    const c = k < 1 ? [col[0] * k, col[1] * k, col[2] * k, col[3] * k] : col;
    for (let i = 1; i <= n; i++) {
      const p = f(i / n);
      segs.push(prev[0], prev[1], p[0], p[1], c[0], c[1], c[2], c[3]);
      prev = p;
    }
  };
  const at: (u: number, v: number) => Pt = s.kind === 'mesh'
    ? ((m) => (u: number, v: number) => evalMesh(m, true, u, v))(meshFor(s.mesh, s.cols, s.rows))
    : ((hm, c) => (u: number, v: number): Pt => (hm ? applyH(hm, [u, v]) : ([c[0][0] + (c[1][0] - c[0][0]) * u, c[0][1] + (c[3][1] - c[0][1]) * v] as Pt)))(homography(UNIT_QUAD, s.corners), s.corners);
  const n = 16;
  line((t) => at(t, 0), n, 1);
  line((t) => at(1, t), n, 1);
  line((t) => at(1 - t, 1), n, 1);
  line((t) => at(0, 1 - t), n, 1);
  for (let q = 1; q < 4; q++) {
    line((t) => at(t, q / 4), n, 0.6);
    line((t) => at(q / 4, t), n, 0.6);
  }
  return new Float32Array(segs);
}

/** A short text key of what shapes a surface's triangles (for caching). */
export function surfaceKey(s: Surface, w: number, h: number, white: boolean): string {
  return JSON.stringify([s.kind, s.kind === 'quad' ? s.corners : s.mesh, s.cols, s.rows, s.slice, s.opacity, s.brightness, s.soften, w, h, white]);
}

/** True when the list is one untouched surface that shows the whole of Image over the whole frame, so nothing needs drawing. */
export function isPassThrough(list: readonly Surface[]): boolean {
  if (list.length !== 1) return false;
  const s = list[0];
  return (
    s.on && s.source === 1 && s.kind === 'quad' && s.opacity === 1 && s.brightness === 1 && s.soften === 0 &&
    s.slice.every((v, i) => v === WHOLE_SLICE[i]) && s.corners.every((p, i) => p[0] === UNIT_QUAD[i][0] && p[1] === UNIT_QUAD[i][1])
  );
}
