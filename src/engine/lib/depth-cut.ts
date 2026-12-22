/**
 * Depth jumps of Image to 3D ("Depth jumps: Cut"): turns a soft-edged depth map into flat-stepped SHEETS and finds the lines between them.
 *
 * Everything is baked on a small grid (the silhouette grid), in cells, row 0 = the top of the picture:
 *  1. smallest / largest depth in a window of radius r around each cell (two separable passes), then the two plateau values beside
 *     each step, carried into the ramp from the level cells next to it (r + 3 tiny passes);
 *  2. `sheet` = (near depth N, far depth F, side m, raw depth). Where the window holds a step larger than the jump size, a cell of the soft
 *     ramp takes the value of its plateau (N = the near one, F = the far one) and `m` says which side of the step it is on (> 0 near).
 *     Elsewhere N = F = the depth and m = 0. The surface depth at any point is `m > 0 ? N : F` with linearly filtered values, so the line
 *     between two sheets is where the filtered `m` changes sign: smooth, not stair-stepped, and no slope is left;
 *  3. `near` = (distance in cells to the nearest such line, N there, F there), by jump flooding with a reach cap.
 */
import type { ImageValue, NodeGpu } from '../types';
import { gridFor, type Grid } from './gen-sdf2d';

/** Window radius (cells) in which a step is looked for. */
export const cutRadius = (grid: Grid): number => Math.min(8, Math.max(1, Math.ceil(0.008 * Math.max(grid.gw, grid.gh))));

/*
 * Edge depth. A depth map's edge is soft and a few pixels off the sharp edge of a cut-out, so a band of the object along its outline reads
 * the background's depth (shreds behind it with Cut, stepped walls with Join). Cells within `band` of the outline (both sides of it) take
 * the depth from further inside: from where a walk up the silhouette's distance field gets a little more than `band` deep, or, in a part
 * thinner than that, from its middle line (the walk stops when it stops climbing). Walking, not averaging a window: it cannot cross a gap to another part,
 * and it runs along a depth step that reaches the outline, so both sides of the step keep their own depth. The picture's frame is no
 * outline: a picture without transparency is left exactly as it is. Three passes on a small grid: two for the distance, one walk.
 */
const EDGE_ROW = /* wgsl */ `
fn solidAt(c: vec2i, dims: vec2i) -> bool {
  let q = clamp(c, vec2i(0), dims - 1);
  return textureSampleLevel(src, smp, (vec2f(q) + 0.5) / vec2f(dims), 0.0).a > u.thr;
}
/** Cells to the nearest transparent cell (r) and to the nearest solid cell (g) of this row. */
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(u.size);
  let c = vec2i(floor(px));
  let r = i32(u.r);
  var out = vec2f(1000.0);
  for (var d = -r; d <= r; d++) {
    let a = f32(abs(d));
    if (solidAt(c + vec2i(d, 0), dims)) { out.y = min(out.y, a); } else { out.x = min(out.x, a); }
  }
  return vec4f(out, 0.0, 1.0);
}`;

/** Signed distance to the outline in cells, positive inside, capped at the search radius. */
const EDGE_DIST = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(row));
  let c = vec2i(floor(px));
  let r = i32(u.r);
  let solid = textureLoad(row, c, 0).r > 0.5;
  var best = f32(r + 1) * f32(r + 1);
  for (var d = -r; d <= r; d++) {
    let s = textureLoad(row, clamp(c + vec2i(0, d), vec2i(0), dims - 1), 0);
    let x = select(s.g, s.r, solid);
    best = min(best, x * x + f32(d * d));
  }
  let dist = sqrt(best) - 0.5;
  return vec4f(select(-dist, dist, solid), 0.0, 0.0, 1.0);
}`;

/** (carried depth x weight, weight): the weight is 1 within the band of the outline and 0 elsewhere, where the depth map stays. */
const EDGE_WALK = /* wgsl */ `
fn sdAt(p: vec2f) -> f32 { return textureSampleLevel(sdist, smp, p / u.size, 0.0).r; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var p = floor(px) + 0.5;
  var s = textureLoad(sdist, vec2i(floor(px)), 0).r;
  let w = select(0.0, clamp(u.band - s, 0.0, 1.0), s > -u.band);
  if (w == 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  for (var i = 0; i < i32(u.steps); i++) {
    if (s >= u.deep) { break; }
    let g = vec2f(sdAt(p + vec2f(1.0, 0.0)) - sdAt(p - vec2f(1.0, 0.0)), sdAt(p + vec2f(0.0, 1.0)) - sdAt(p - vec2f(0.0, 1.0)));
    let len = length(g);
    if (len < 1e-3) { break; }
    let step = clamp(u.deep - s, 0.25, 1.0);
    let q = p + g / len * step;
    let sq = sdAt(q);
    if (sq < s + 0.4 * step) { break; }
    p = q;
    s = sq;
  }
  // a few cells round the end point, only those about as deep: the noise of a live depth map is evened out
  var sum = 0.0;
  var wsum = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let q = p + vec2f(f32(i), f32(j));
      let k = clamp(sdAt(q) - s + 1.5, 0.0, 1.0);
      sum += clamp(luma(textureSampleLevel(dep, smp, q / u.size, 0.0).rgb), 0.0, 1.0) * k;
      wsum += k;
    }
  }
  return vec4f(w * sum / max(wsum, 1e-4), w, 0.0, 1.0);
}`;

/** The most cells on the long side of the grid the edge depth is carried on. */
const EDGE_GRID_CAP = 256;
/** The walk goes this many bands deep: just past the band the depth can still be on its soft edge (a shifted map left creases there). */
const EDGE_DEEPER = 1.35;

/**
 * The carried depth of a cut-out's rim (see EDGE_ROW), for `band` = a share of the long side; null when there is nothing to carry.
 * A reader takes `luma(depth) * (1 - e.g) + e.r`. The caller recycles it.
 */
export function bakeEdgeDepth(gpu: NodeGpu, img: ImageValue, depth: ImageValue, share: number, threshold: number): ImageValue | null {
  const grid = gridFor({ width: img.width, height: img.height }, 0, EDGE_GRID_CAP);
  const band = share * Math.max(grid.gw, grid.gh);
  if (!(band >= 0.5)) return null;
  const size = { width: grid.gw, height: grid.gh };
  const r = Math.ceil(band) + 1;
  const row = gpu.pass({ label: 'edge depth row', size, textures: { src: img }, uniforms: { r, thr: threshold }, wgsl: EDGE_ROW, format: 'rgba16float' });
  const sdist = gpu.pass({ label: 'edge depth distance', size, textures: { row }, uniforms: { r }, wgsl: EDGE_DIST, format: 'rgba16float' });
  gpu.recycle(row);
  const out = gpu.pass({ label: 'edge depth walk', size, textures: { sdist, dep: depth }, uniforms: { band, deep: band * EDGE_DEEPER, steps: 3 * Math.ceil(band) + 2 }, wgsl: EDGE_WALK, format: 'rgba16float' });
  gpu.recycle(sdist);
  return out;
}

const MINMAX_H = (edge: boolean) => /* wgsl */ `
fn lumAt(c: vec2i, dims: vec2i) -> f32 {
  let q = clamp(c, vec2i(0), dims - 1);
  let at = (vec2f(q) + 0.5) / vec2f(dims);
  var v = luma(textureSampleLevel(dep, smp, at, 0.0).rgb);
  ${edge ? 'let e = textureSampleLevel(dedge, smp, at, 0.0);\n  v = v * (1.0 - e.g) + e.r;' : ''}
  return clamp(v, 0.0, 1.0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(u.size);
  let c = vec2i(floor(px));
  let r = i32(u.r);
  let mid = lumAt(c, dims);
  var lo = mid;
  var hi = mid;
  var near = 0.0;
  for (var d = -r; d <= r; d++) {
    let v = lumAt(c + vec2i(d, 0), dims);
    lo = min(lo, v);
    hi = max(hi, v);
  }
  for (var d = -2; d <= 2; d++) { near += lumAt(c + vec2i(d, 0), dims); }
  return vec4f(lo, hi, mid, near / 5.0);
}`;

/** Second half of the window: (smallest, largest, the cell's own depth, the mean depth of the 5 x 5 cells around it). */
const MINMAX_V = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(src));
  let c = vec2i(floor(px));
  let r = i32(u.r);
  let me = textureLoad(src, c, 0);
  var lo = me.r;
  var hi = me.g;
  var mean = 0.0;
  for (var d = -2; d <= 2; d++) { mean += textureLoad(src, clamp(c + vec2i(0, d), vec2i(0), dims - 1), 0).a; }
  for (var d = -r; d <= r; d++) {
    let s = textureLoad(src, clamp(c + vec2i(0, d), vec2i(0), dims - 1), 0);
    lo = min(lo, s.r);
    hi = max(hi, s.g);
  }
  return vec4f(lo, hi, me.b, mean / 5.0);
}`;

/**
 * Side of a cell in a step: > 0 near. A cell close to the middle of the step is read from the 5 x 5 mean, not its own depth, so the
 * noise of a live depth map does not flip single cells (ragged specks along the cut); a cell clearly on one side decides for itself,
 * so thin things stay. The small bias gives a straight steep slope one side only, instead of a random one per cell.
 */
const SIDE = /* wgsl */ `
fn sideOf(w: vec4f) -> f32 {
  let mid = (w.r + w.g) * 0.5 - 0.004;
  let own = w.b - mid;
  return select(own, w.a - mid, abs(own) < 0.25 * (w.g - w.r));
}`;

/**
 * Start of the plateau values: (near, far, near known, far known). A cell whose depth is level right around it already is on its
 * plateau (a gently sloping wall beside the step keeps its slope); a cell of the soft ramp is never level. The values are the median
 * of the 5 x 5 cells: on a clean map that is the cell's own depth, on a noisy one it is far steadier. Noise also hides every level
 * cell, so level is read from the 5 x 5 means as well.
 */
const PLATEAU_START = /* wgsl */ `${SIDE}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(win));
  let c = vec2i(floor(px));
  let w = textureLoad(win, c, 0);
  // far from any step the value is never borrowed: skip the work
  if (w.g - w.r <= 0.3 * u.jump) { return vec4f(w.b, w.b, 1.0, 1.0); }
  var lo = vec2f(w.b, w.a);
  var hi = lo;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let v = textureLoad(win, clamp(c + vec2i(i, j), vec2i(0), dims - 1), 0).ba;
      lo = min(lo, v);
      hi = max(hi, v);
    }
  }
  // the median of the 5 x 5 cells
  var m: array<f32, 25>;
  for (var n = 0; n < 25; n++) {
    let v = textureLoad(win, clamp(c + vec2i(n % 5 - 2, n / 5 - 2), vec2i(0), dims - 1), 0).b;
    var k = n;
    while (k > 0 && m[k - 1] > v) {
      m[k] = m[k - 1];
      k--;
    }
    m[k] = v;
  }
  let l = m[12];
  if (w.g - w.r <= u.jump) { return vec4f(l, l, 1.0, 1.0); }
  let level = min(hi.x - lo.x, hi.y - lo.y) < 0.08 * u.jump;
  let near = level && sideOf(w) > 0.0;
  let far = level && sideOf(w) <= 0.0;
  return vec4f(select(w.g, l, near), select(w.r, l, far), select(0.0, 1.0, near), select(0.0, 1.0, far));
}`;

/**
 * One step of carrying the plateaus into the ramp: a cell that does not know a plateau takes the mean of the neighbours that do and
 * are close to it. So it continues the surface beside it, without a ledge where the step zone ends.
 */
const PLATEAU_SPREAD = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(prev));
  let c = vec2i(floor(px));
  let me = textureLoad(prev, c, 0);
  let k = i32(u.k);
  if (me.b > 0.5 && me.a > 0.5) { return me; }
  let w = textureLoad(win, c, 0);
  let range = w.g - w.r;
  // near and far stay more than the jump size apart
  let tol = min(0.25 * range, 0.5 * (range - u.jump));
  var sum = vec2f(0.0);
  var n = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let s = textureLoad(prev, clamp(c + vec2i(i, j) * k, vec2i(0), dims - 1), 0);
      if (s.b > 0.5 && s.r >= w.g - tol) { sum.x += s.r; n.x += 1.0; }
      if (s.a > 0.5 && s.g <= w.r + tol) { sum.y += s.g; n.y += 1.0; }
    }
  }
  var out = me;
  if (me.b < 0.5 && n.x > 0.0) { out.r = sum.x / n.x; out.b = 1.0; }
  if (me.a < 0.5 && n.y > 0.0) { out.g = sum.y / n.y; out.a = 1.0; }
  return out;
}`;

/** The `sheet` picture: (near, far, side, depth). */
const SHEET = /* wgsl */ `${SIDE}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = vec2i(floor(px));
  let w = textureLoad(win, c, 0);
  let range = w.g - w.r;
  if (range <= u.jump) { return vec4f(w.b, w.b, 0.0, w.b); }
  let v = textureLoad(prev, c, 0);
  var m = clamp(sideOf(w) / range, -1.0, 1.0);
  if (abs(m) < 0.002) { m = select(-0.002, 0.002, m > 0.0); }
  return vec4f(v.r, v.g, m, w.b);
}`;

/** Flood seeds: where the filtered side changes sign between a cell and a neighbour. xy = the cell, z = axis (1 = x, 2 = y), w = offset. */
const SEEDS = (blocky: boolean) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(sheet));
  let c = vec2i(floor(px));
  let me = textureLoad(sheet, c, 0).b;
  var best = vec4f(-1.0, -1.0, 0.0, 0.0);
  var bd = 10.0;
  if (me == 0.0) { return best; }
  for (var i = 0; i < 4; i++) {
    var d = vec2i(0, 0);
    if (i == 0) { d.x = 1; } else if (i == 1) { d.x = -1; } else if (i == 2) { d.y = 1; } else { d.y = -1; }
    let q = c + d;
    if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) { continue; }
    let o = textureLoad(sheet, q, 0).b;
    if (o == 0.0 || (o > 0.0) == (me > 0.0)) { continue; }
    let t = ${blocky ? '0.5' : 'clamp(me / (me - o), 0.0, 1.0)'};
    if (t < bd) {
      bd = t;
      best = vec4f(f32(c.x), f32(c.y), select(2.0, 1.0, d.x != 0), t * f32(d.x + d.y));
    }
  }
  return best;
}`;

const SEED_AT = /* wgsl */ `
fn seedAt(s: vec4f) -> vec2f { return s.xy + select(vec2f(0.0, s.w), vec2f(s.w, 0.0), s.z < 1.5); }`;

const FLOOD = /* wgsl */ `${SEED_AT}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(prev));
  let c = vec2i(floor(px));
  let k = i32(u.k);
  var best = vec4f(-1.0, -1.0, 0.0, 0.0);
  var bd = 1e12;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let q = c + vec2i(dx, dy) * k;
      if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) { continue; }
      let s = textureLoad(prev, q, 0);
      if (s.z > 0.5) {
        let d = distance(vec2f(c), seedAt(s));
        if (d < bd) { bd = d; best = s; }
      }
    }
  }
  return best;
}`;

const NEAREST = /* wgsl */ `${SEED_AT}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = vec2i(floor(px));
  let s = textureLoad(prev, c, 0);
  if (s.z < 0.5) { return vec4f(u.cap, 0.0, 0.0, 1.0); }
  let at = textureLoad(sheet, vec2i(s.xy), 0);
  return vec4f(min(distance(vec2f(c), seedAt(s)), u.cap), at.r, at.g, 1.0);
}`;

/** (smallest, largest, own depth, 5 x 5 mean) of the depth map in the `r` cells around each cell of `grid`. The caller recycles it. */
export function bakeDepthWindow(gpu: NodeGpu, depth: ImageValue, grid: Grid, r: number, edge: ImageValue | null = null): ImageValue {
  const size = { width: grid.gw, height: grid.gh };
  const h = gpu.pass({ label: 'depth cut window x', size, textures: { dep: depth, dedge: edge }, uniforms: { r }, wgsl: MINMAX_H(!!edge), format: 'rgba16float' });
  const win = gpu.pass({ label: 'depth cut window y', size, textures: { src: h }, uniforms: { r }, wgsl: MINMAX_V, format: 'rgba16float' });
  gpu.recycle(h);
  return win;
}

/** The `sheet` picture of a depth map on a grid (see the file comment). The caller recycles it. */
export function bakeSheets(gpu: NodeGpu, depth: ImageValue, grid: Grid, jump: number, edge: ImageValue | null = null): ImageValue {
  const size = { width: grid.gw, height: grid.gh };
  const r = cutRadius(grid);
  const win = bakeDepthWindow(gpu, depth, grid, r, edge);
  let cur = gpu.pass({ label: 'depth cut plateau', size, textures: { win }, uniforms: { jump }, wgsl: PLATEAU_START, format: 'rgba16float' });
  // r + 2 steps of one cell, then one long step: the zone is up to 2r cells plus the ramp wide
  for (let i = 0; i < r + 3; i++) {
    const prev = cur;
    cur = gpu.pass({ label: 'depth cut plateau spread', size, textures: { prev, win }, uniforms: { jump, k: i < r + 2 ? 1 : r + 1 }, wgsl: PLATEAU_SPREAD, format: 'rgba16float' });
    gpu.recycle(prev);
  }
  const sheet = gpu.pass({ label: 'depth cut sheet', size, textures: { prev: cur, win }, uniforms: { jump }, wgsl: SHEET, format: 'rgba16float' });
  gpu.recycle(cur);
  gpu.recycle(win);
  return sheet;
}

/** The `near` picture: distance (cells, at most about an eighth of the picture) to the nearest cut line and that line's two depths. */
export function bakeCutDistance(gpu: NodeGpu, sheet: ImageValue, blocky: boolean): ImageValue {
  const size = { width: sheet.width, height: sheet.height };
  const reach = Math.max(16, Math.ceil(Math.max(size.width, size.height) / 16));
  let k = 1;
  while (k < reach && k * 2 < Math.max(size.width, size.height)) k *= 2;
  const cap = 2 * k - 1;
  let cur = gpu.pass({ label: 'depth cut seeds', size, textures: { sheet }, wgsl: SEEDS(blocky), format: 'rgba16float' });
  for (; k >= 1; k = Math.floor(k / 2)) {
    const prev = cur;
    cur = gpu.pass({ label: 'depth cut flood', size, textures: { prev }, uniforms: { k }, wgsl: FLOOD, format: 'rgba16float' });
    gpu.recycle(prev);
  }
  const out = gpu.pass({ label: 'depth cut distance', size, textures: { prev: cur, sheet }, uniforms: { cap }, wgsl: NEAREST, format: 'rgba16float' });
  gpu.recycle(cur);
  return out;
}

export interface CutRead {
  /** The picture's alpha per cell, 0..1 (what `readCoverage` gives). */
  coverage: Float32Array;
  /** Snapped depth per cell, 0..1: the near or far plateau in a jump, else the depth map. */
  depth: Float32Array;
  /** The depth map itself per cell (8-bit), for a back that stays solid. */
  raw: Float32Array;
}

/** One readback for the 3D Model output: coverage and snapped depth (16-bit) of the mesh grid. */
export async function readCoverageAndSheets(gpu: NodeGpu, img: ImageValue, depth: ImageValue, grid: Grid, nearest: boolean, jump: number, edge: ImageValue | null = null): Promise<CutRead> {
  const sheet = bakeSheets(gpu, depth, grid, jump, edge);
  const packed = gpu.pass({
    label: 'image mesh coverage and depth',
    size: { width: grid.gw, height: grid.gh },
    textures: { src: img, sheet },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(src, ${nearest ? 'smpNearest' : 'smp'}, uv, 0.0).a;
  let s = textureLoad(sheet, vec2i(floor(px)), 0);
  let v = floor(clamp(select(s.g, s.r, s.b > 0.0), 0.0, 1.0) * 65535.0 + 0.5);
  let hi = floor(v / 256.0);
  return vec4f(hi / 255.0, (v - hi * 256.0) / 255.0, a, s.a);
}`,
  });
  gpu.recycle(sheet);
  const bytes = await gpu.read(packed, false);
  gpu.recycle(packed);
  const n = grid.gw * grid.gh;
  const out: CutRead = { coverage: new Float32Array(n), depth: new Float32Array(n), raw: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    out.depth[i] = (bytes[i * 4] * 256 + bytes[i * 4 + 1]) / 65535;
    out.coverage[i] = bytes[i * 4 + 2] / 255;
    out.raw[i] = bytes[i * 4 + 3] / 255;
  }
  return out;
}
