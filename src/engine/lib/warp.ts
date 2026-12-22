/**
 * Warp maths shared by Corner Pin, Mesh Warp and the handle overlay. Pure: no GPU, no DOM.
 * Points are [x, y] in 0..1 of the picture (x to the right, y DOWN, like the picture itself); they may leave 0..1.
 */
export type Pt = [number, number];
/** Row-major 3x3: [m00, m01, m02, m10, m11, m12, m20, m21, m22]. */
export type M3 = [number, number, number, number, number, number, number, number, number];

export const UNIT_QUAD: Pt[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** Handles may be dragged this far outside the picture. */
export const WARP_MIN = -0.5;
export const WARP_MAX = 1.5;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Four corners from a node param (top-left, top-right, bottom-right, bottom-left), or null when it is not four good points. */
export function validCorners(raw: unknown): Pt[] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const out: Pt[] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2 || !num(p[0]) || !num(p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}

export function isIdentityCorners(q: readonly Pt[], eps = 1e-4): boolean {
  return q.every((p, i) => Math.abs(p[0] - UNIT_QUAD[i][0]) < eps && Math.abs(p[1] - UNIT_QUAD[i][1]) < eps);
}

/** Solves A x = b (n x n) by Gaussian elimination with partial pivoting. Null when singular. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (Math.abs(a[best][c]) < 1e-10) return null;
    [a[c], a[best]] = [a[best], a[c]];
    [b[c], b[best]] = [b[best], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k];
    x[r] = s / a[r][r];
  }
  return x;
}

/** The projective map H with applyH(H, src[i]) = dst[i] for the four point pairs. Null when degenerate (three points on a line, a repeated point). */
export function homography(src: readonly Pt[], dst: readonly Pt[]): M3 | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  if (!h || !h.every(Number.isFinite)) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function det3(m: M3): number {
  return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

/** Inverse of a 3x3, or null when it has none. */
export function invert3(m: M3): M3 | null {
  const d = det3(m);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null;
  const [a, b, c, d2, e, f, g, h, i] = m;
  const k = 1 / d;
  return [
    (e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k,
    (f * g - d2 * i) * k, (a * i - c * g) * k, (c * d2 - a * f) * k,
    (d2 * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d2) * k,
  ];
}

/** Applies H to a point (divides by w). A point sent to infinity comes back as [NaN, NaN]. */
export function applyH(m: M3, p: Pt): Pt {
  const w = m[6] * p[0] + m[7] * p[1] + m[8];
  if (Math.abs(w) < 1e-12) return [NaN, NaN];
  return [(m[0] * p[0] + m[1] * p[1] + m[2]) / w, (m[3] * p[0] + m[4] * p[1] + m[5]) / w];
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** True when the four corners, in order, make a proper convex quad (no crossing, no dent, no flat corner). */
export function isConvexQuad(q: readonly Pt[]): boolean {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
    if (!Number.isFinite(c) || Math.abs(c) < 1e-9) return false;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** +1 when the corners go clockwise on screen (y down), -1 when counter-clockwise. */
export function quadWinding(q: readonly Pt[]): 1 | -1 {
  let a = 0;
  for (let i = 0; i < 4; i++) a += q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1];
  return a >= 0 ? 1 : -1;
}

/* ------------------------------- mesh ------------------------------- */

export type Mesh = Pt[][]; // rows of columns

export const MESH_MIN = 2;
export const MESH_MAX = 12;

export function regularMesh(cols: number, rows: number): Mesh {
  const out: Mesh = [];
  for (let r = 0; r < rows; r++) {
    const row: Pt[] = [];
    for (let c = 0; c < cols; c++) row.push([cols > 1 ? c / (cols - 1) : 0, rows > 1 ? r / (rows - 1) : 0]);
    out.push(row);
  }
  return out;
}

/** The mesh param as a rows x cols grid of points, or null when it is empty / not exactly that shape. */
export function validMesh(raw: unknown, cols: number, rows: number): Mesh | null {
  if (!Array.isArray(raw) || raw.length !== rows) return null;
  const out: Mesh = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== cols) return null;
    const r: Pt[] = [];
    for (const p of row) {
      if (!Array.isArray(p) || p.length < 2 || !num(p[0]) || !num(p[1])) return null;
      r.push([p[0], p[1]]);
    }
    out.push(r);
  }
  return out;
}

/** Any well-formed mesh of any size (rows x cols read from the data itself), or null. */
export function anyMesh(raw: unknown): Mesh | null {
  if (!Array.isArray(raw) || raw.length < 2 || !Array.isArray(raw[0])) return null;
  return validMesh(raw, raw[0].length, raw.length);
}

/** True when the mesh is (within eps) the regular grid, so nothing is warped. */
export function isRegularMesh(mesh: Mesh, eps = 1e-4): boolean {
  const rows = mesh.length;
  const cols = mesh[0]?.length ?? 0;
  const reg = regularMesh(cols, rows);
  return mesh.every((row, r) => row.every((p, c) => Math.abs(p[0] - reg[r][c][0]) < eps && Math.abs(p[1] - reg[r][c][1]) < eps));
}

/** Catmull-Rom through p1..p2 at t, with p0 and p3 the neighbours. */
function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Control point (r, c), extended past the edge by mirroring the neighbour, so a straight row stays straight. */
function at(mesh: Mesh, r: number, c: number): Pt {
  const rows = mesh.length;
  const cols = mesh[0].length;
  if (r < 0 || r > rows - 1) {
    const e = r < 0 ? 0 : rows - 1;
    const i = r < 0 ? 1 : rows - 2;
    const a = at(mesh, e, c);
    const b = at(mesh, i, c);
    return [2 * a[0] - b[0], 2 * a[1] - b[1]];
  }
  if (c < 0 || c > cols - 1) {
    const e = c < 0 ? 0 : cols - 1;
    const i = c < 0 ? 1 : cols - 2;
    const a = mesh[r][e];
    const b = mesh[r][i];
    return [2 * a[0] - b[0], 2 * a[1] - b[1]];
  }
  return mesh[r][c];
}

/**
 * Where the mesh sends picture position (u, v) in 0..1: smooth = Catmull-Rom through the control points (the surface passes
 * through every point), otherwise straight bilinear patches.
 */
export function evalMesh(mesh: Mesh, smooth: boolean, u: number, v: number): Pt {
  const rows = mesh.length;
  const cols = mesh[0].length;
  const fx = Math.min(cols - 1, Math.max(0, u * (cols - 1)));
  const fy = Math.min(rows - 1, Math.max(0, v * (rows - 1)));
  const c0 = Math.min(cols - 2, Math.floor(fx));
  const r0 = Math.min(rows - 2, Math.floor(fy));
  const tx = fx - c0;
  const ty = fy - r0;
  if (!smooth) {
    const a = mesh[r0][c0], b = mesh[r0][c0 + 1], c = mesh[r0 + 1][c0], d = mesh[r0 + 1][c0 + 1];
    return [0, 1].map((k) => (a[k] * (1 - tx) + b[k] * tx) * (1 - ty) + (c[k] * (1 - tx) + d[k] * tx) * ty) as Pt;
  }
  const rowAt = (r: number, k: 0 | 1) => cr(at(mesh, r, c0 - 1)[k], at(mesh, r, c0)[k], at(mesh, r, c0 + 1)[k], at(mesh, r, c0 + 2)[k], tx);
  return [0, 1].map((k) => cr(rowAt(r0 - 1, k as 0 | 1), rowAt(r0, k as 0 | 1), rowAt(r0 + 1, k as 0 | 1), rowAt(r0 + 2, k as 0 | 1), ty)) as Pt;
}

/** Smallest cell area (in picture-fraction squared) that still counts as a real cell. */
const CELL_EPS = 1e-7;
/** Pieces per cell the fold check cuts the drawn surface into (the same 8 the node draws for Smooth; 4 missed small folds on random meshes, see warp.test.ts). */
export const FOLD_SUB = 8;

/** True when a quad of control points is dented, crossed, flipped the wrong way round or flat. */
function cellFolds(q: Pt[]): boolean {
  if (!isConvexQuad(q) || quadWinding(q) !== 1) return true;
  let a = 0;
  for (let i = 0; i < 4; i++) a += q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1];
  return Math.abs(a) / 2 < CELL_EPS;
}

/**
 * True when the picture folds over itself. Checks the surface that is DRAWN: with Curve = Smooth the surface is cut into triangles like
 * the node does and a fold is any triangle that has flipped round or is flat; with Linear the grid cells must also each be a proper
 * clockwise convex quad. A regular mesh never folds.
 */
export function meshFolds(mesh: Mesh, smooth = false, sub = FOLD_SUB): boolean {
  if (!smooth) {
    for (let r = 0; r + 1 < mesh.length; r++) {
      for (let c = 0; c + 1 < mesh[r].length; c++) {
        if (cellFolds([mesh[r][c], mesh[r][c + 1], mesh[r + 1][c + 1], mesh[r + 1][c]])) return true;
      }
    }
  }
  const rows = mesh.length;
  const cols = mesh[0].length;
  const nx = (cols - 1) * sub;
  const ny = (rows - 1) * sub;
  const w = nx + 1;
  const g = new Float64Array(w * (ny + 1) * 2);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const p = evalMesh(mesh, smooth, i / nx, j / ny);
      g[(j * w + i) * 2] = p[0];
      g[(j * w + i) * 2 + 1] = p[1];
    }
  }
  const eps = CELL_EPS / (sub * sub); // twice the area of a triangle that is as small as a still-real cell allows
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = (j * w + i) * 2;
      const b = a + 2;
      const c = a + w * 2;
      const d = c + 2;
      // the two triangles of the piece, as drawn: (a b c) and (b d c); both must run clockwise (y down)
      const t1 = (g[b] - g[a]) * (g[c + 1] - g[a + 1]) - (g[b + 1] - g[a + 1]) * (g[c] - g[a]);
      const t2 = (g[d] - g[b]) * (g[c + 1] - g[b + 1]) - (g[d + 1] - g[b + 1]) * (g[c] - g[b]);
      if (!(t1 > eps) || !(t2 > eps)) return true;
    }
  }
  return false;
}

/**
 * The mesh to use for an edit: `current + t * (wanted - current)` with the largest t in 0..1 that does not fold. `smooth` is the node's
 * Curve (the surface that is drawn is what must not fold). When `current` is already folded (an old project) the edit is not limited,
 * so a fold can always be dragged out of.
 */
export function limitMove(current: Mesh, wanted: Mesh, smooth = false): Mesh {
  if (meshFolds(current, smooth) || !meshFolds(wanted, smooth)) return wanted;
  const at = (t: number): Mesh => current.map((row, r) => row.map((p, c) => [p[0] + t * (wanted[r][c][0] - p[0]), p[1] + t * (wanted[r][c][1] - p[1])] as Pt));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (meshFolds(at(mid), smooth)) hi = mid;
    else lo = mid;
  }
  return at(lo);
}

/** Where a pull may push: the falloff radius and the picture's height / width, so distances are the ones seen on screen (both in picture widths). */
export interface PushReach {
  radius: number;
  aspect: number;
}

/** How far a pull may reach ahead of the point, in lengths of the pull, from the least to the most. */
const PUSH_MIN = 1;
const PUSH_MAX = 6;

/**
 * How much each point (row-major) of `from` is pushed when point `index` is pulled by `d`: a wake that reaches only AHEAD of the pull.
 * `k` 0..1 = how strong. Points behind or level with the pulled point get 0. Ahead, the push falls evenly to 0 over a few lengths of the
 * pull (all points move the same way, so the picture does not fold as long as that slope is gentle), and the wake opens sideways with
 * the distance, more so for a larger `k`.
 */
function wakeWeights(from: Mesh, index: number, d: Pt, k: number, reach: PushReach): number[] {
  const flat = from.flat();
  const c = flat[index];
  const len = Math.hypot(d[0], d[1] * reach.aspect);
  if (!(len > 0)) return flat.map(() => 0);
  const ex = d[0] / len;
  const ey = (d[1] * reach.aspect) / len;
  const far = len * (PUSH_MIN + k * (PUSH_MAX - PUSH_MIN));
  const side = Math.max(reach.radius, 1e-3);
  const open = 0.25 + 3 * k;
  return flat.map((p) => {
    const x = p[0] - c[0];
    const y = (p[1] - c[1]) * reach.aspect;
    const ahead = x * ex + y * ey;
    if (ahead <= 1e-6 || ahead >= far) return 0;
    const l = Math.max(0, Math.abs(y * ex - x * ey) - ahead * open) / side;
    if (l >= 1) return 0;
    return (1 - ahead / far) * (1 - l * l * (3 - 2 * l));
  });
}

/**
 * Force pull for Proportional Edit: the mesh after dragging point `index` of `from` (the mesh when the drag began) by `d`, with `weights`
 * (one per point, row-major, 0..1; the grabbed point always moves fully) saying how much each point follows. When that would fold, the
 * points AHEAD of the pull are pushed along, as little as needed (see `wakeWeights`); points behind and beside it stay where the falloff
 * leaves them, so the picture stretches there instead of sliding away as a whole. When even the widest push folds (the pushed points have reached
 * the limit WARP_MIN..WARP_MAX, or the mesh is very uneven) the pull stops there. When `from` is already folded (an old project)
 * nothing is limited.
 */
export function pushMove(from: Mesh, index: number, d: Pt, weights: readonly number[] | null, smooth = false, reach: PushReach = { radius: 0.25, aspect: 1 }): Mesh {
  const cols = from[0].length;
  const clamp = (v: number) => Math.min(WARP_MAX, Math.max(WARP_MIN, v));
  const base = from.flat().map((_, i) => (i === index ? 1 : weights ? weights[i] ?? 0 : 0));
  /** The mesh for a pull by `by` with a wake of strength `k` (null = the falloff alone). */
  const make = (by: Pt, k: number | null): Mesh => {
    const wake = k === null ? null : wakeWeights(from, index, by, k, reach);
    return from.map((row, r) =>
      row.map((p, c) => {
        const i = r * cols + c;
        const w = wake ? Math.max(base[i], wake[i]) : base[i];
        return w ? ([clamp(p[0] + by[0] * w), clamp(p[1] + by[1] * w)] as Pt) : p;
      }),
    );
  };
  const folds = (m: Mesh) => meshFolds(m, smooth);
  const first = make(d, null);
  if (!folds(first) || folds(from)) return first;
  const part = (t: number): Pt => [d[0] * t, d[1] * t];
  let by = d;
  if (folds(make(d, 1))) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      if (folds(make(part(mid), 1))) hi = mid;
      else lo = mid;
    }
    by = part(lo);
  }
  let best = make(by, 1);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    const m = make(by, mid);
    if (folds(m)) lo = mid;
    else (hi = mid), (best = m);
  }
  return best;
}

/** The same surface on a new grid of control points: the new points sit on the old surface, so the shape is kept. */
export function resampleMesh(mesh: Mesh | null, cols: number, rows: number): Mesh {
  if (!mesh || mesh.length < 2 || mesh[0].length < 2) return regularMesh(cols, rows);
  const out: Mesh = [];
  for (let r = 0; r < rows; r++) {
    const row: Pt[] = [];
    for (let c = 0; c < cols; c++) {
      const p = evalMesh(mesh, true, cols > 1 ? c / (cols - 1) : 0, rows > 1 ? r / (rows - 1) : 0);
      row.push([Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]);
    }
    out.push(row);
  }
  return out;
}

/** The mesh a node should use for cols x rows: its own when it fits, the resampled old one when the size changed, a regular grid when empty. */
export function meshFor(raw: unknown, cols: number, rows: number): Mesh {
  return validMesh(raw, cols, rows) ?? (Array.isArray(raw) && raw.length ? resampleMesh(anyMesh(raw), cols, rows) : regularMesh(cols, rows));
}

/**
 * Triangles of the warped surface. Each cell between control points is cut into `sub` x `sub` pieces. Output: 4 floats per vertex
 * (x, y of the destination, u, v of the picture; the uv grid is regular), 3 vertices per triangle, no index buffer.
 */
export function tessellate(mesh: Mesh, smooth: boolean, sub: number): Float32Array {
  const rows = mesh.length;
  const cols = mesh[0].length;
  const s = Math.max(1, Math.floor(sub));
  const nx = (cols - 1) * s;
  const ny = (rows - 1) * s;
  const grid = new Float32Array((nx + 1) * (ny + 1) * 4);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const v = j / ny;
      const p = evalMesh(mesh, smooth, u, v);
      const o = (j * (nx + 1) + i) * 4;
      grid[o] = p[0];
      grid[o + 1] = p[1];
      grid[o + 2] = u;
      grid[o + 3] = v;
    }
  }
  const out = new Float32Array(nx * ny * 6 * 4);
  let w = 0;
  const put = (i: number, j: number) => {
    const o = (j * (nx + 1) + i) * 4;
    out[w++] = grid[o];
    out[w++] = grid[o + 1];
    out[w++] = grid[o + 2];
    out[w++] = grid[o + 3];
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      put(i, j); put(i + 1, j); put(i, j + 1);
      put(i + 1, j); put(i + 1, j + 1); put(i, j + 1);
    }
  }
  return out;
}

/** The mesh lines (every row and every column of control points, following the surface) as a line list: x0, y0, x1, y1 per segment. */
export function meshLines(mesh: Mesh, smooth: boolean, sub: number): Float32Array {
  const rows = mesh.length;
  const cols = mesh[0].length;
  const s = Math.max(1, Math.floor(sub));
  const out: number[] = [];
  const line = (f: (t: number) => Pt, n: number) => {
    let prev = f(0);
    for (let i = 1; i <= n; i++) {
      const p = f(i / n);
      out.push(prev[0], prev[1], p[0], p[1]);
      prev = p;
    }
  };
  for (let r = 0; r < rows; r++) line((t) => evalMesh(mesh, smooth, t, r / (rows - 1)), (cols - 1) * s);
  for (let c = 0; c < cols; c++) line((t) => evalMesh(mesh, smooth, c / (cols - 1), t), (rows - 1) * s);
  return new Float32Array(out);
}

/** A cheap text key of a mesh and its settings (for caching the triangles). */
export function meshKey(mesh: Mesh, smooth: boolean, sub: number): string {
  let h = 2166136261;
  for (const row of mesh) for (const p of row) for (const v of p) h = Math.imul(h ^ Math.round(v * 1e5), 16777619) >>> 0;
  return `${mesh[0].length}x${mesh.length}|${smooth ? 's' : 'l'}|${sub}|${h}`;
}
