/**
 * Small GPU signed distance fields of a picture's silhouette (jump flooding), shared by Image to 3D and SDF 3D (2D shape input).
 *
 * `occupancy` samples the picture on a grid (grid texel = one art pixel when the picture has an art grid) and thresholds it.
 * `signedField` turns that into the field: r = signed distance to the silhouette edge in GRID CELLS (negative inside), measured from
 * the cell centre, rgba16float. About 2 + log2(grid) tiny passes on a grid that is at most 512 on its long side.
 * `profileMask` turns a drawing into the silhouette of its surface of revolution (for the lathe mode).
 */
import type { ImageValue, NodeGpu } from '../types';

export interface Grid {
  gw: number;
  gh: number;
}

/** Grid for a picture: follows the art grid when the picture has one, else at most `cap` cells on the long side (1024 by default: small lettering on a big canvas needs about 2 source pixels per cell to keep its strokes). */
export function gridFor(img: { width: number; height: number; cell?: number }, resolution: number, cap = 1024): Grid {
  let gw: number;
  const long = Math.max(img.width, img.height);
  if (resolution >= 1) gw = Math.min(resolution, long);
  else if (img.cell && img.cell > 1.001) gw = Math.min(512, long / img.cell);
  else gw = Math.min(cap, long);
  const k = Math.max(1, Math.round(gw)) / long;
  return { gw: Math.max(1, Math.round(img.width * k)), gh: Math.max(1, Math.round(img.height * k)) };
}

/** Image to 3D's automatic grid on a live picture: at most this many cells on the long side, so the field can be rebuilt every frame. */
export const LIVE_GRID_CAP = 256;

/** Image to 3D's grid: `gridFor`, but automatic (0) on a live picture stops at `LIVE_GRID_CAP`. An art grid and a typed number are not changed. */
export function silhouetteGrid(img: { width: number; height: number; cell?: number }, resolution: number, live: boolean): Grid {
  return gridFor(img, resolution, live ? LIVE_GRID_CAP : undefined);
}

const OCC_WGSL = (fromBrightness: boolean, nearest: boolean) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, ${nearest ? 'smpNearest' : 'smp'}, uv, 0.0);
  let v = ${fromBrightness ? 'luma(unpremul(c).rgb) * c.a' : 'c.a'};
  let o = select(0.0, 1.0, v > u.thr);
  return vec4f(o, o, o, 1.0);
}`;

/** r = 1 where the picture's alpha (or brightness) exceeds `threshold`. */
export function occupancy(gpu: NodeGpu, image: ImageValue, grid: Grid, o: { threshold: number; fromBrightness: boolean; nearest: boolean }): ImageValue {
  return gpu.pass({
    label: 'sdf2d occupancy',
    size: { width: grid.gw, height: grid.gh },
    textures: { src: image },
    uniforms: { thr: o.threshold },
    wgsl: OCC_WGSL(o.fromBrightness, o.nearest),
  });
}

const OCC_AT = /* wgsl */ `
fn occAt(t: texture_2d<f32>, c: vec2i, dims: vec2i) -> bool {
  if (c.x < 0 || c.y < 0 || c.x >= dims.x || c.y >= dims.y) { return false; }
  return textureLoad(t, c, 0).r > 0.5;
}`;

const JFA_INIT = /* wgsl */ `${OCC_AT}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(occ));
  let c = vec2i(floor(px));
  let me = occAt(occ, c, dims);
  let edge = occAt(occ, c + vec2i(1, 0), dims) != me || occAt(occ, c - vec2i(1, 0), dims) != me || occAt(occ, c + vec2i(0, 1), dims) != me || occAt(occ, c - vec2i(0, 1), dims) != me;
  if (edge) { return vec4f(f32(c.x), f32(c.y), 1.0, 0.0); }
  return vec4f(-1.0, -1.0, 0.0, 0.0);
}`;

const JFA_STEP = /* wgsl */ `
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
        let d = distance(vec2f(c), s.xy);
        if (d < bd) { bd = d; best = s; }
      }
    }
  }
  return best;
}`;

const JFA_FINAL = /* wgsl */ `${OCC_AT}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(occ));
  let c = vec2i(floor(px));
  let s = textureLoad(prev, c, 0);
  var d = 4000.0;
  if (s.z > 0.5) { d = distance(vec2f(c), s.xy); }
  let g = (d + 0.5) * select(1.0, -1.0, occAt(occ, c, dims));
  return vec4f(g, 0.0, 0.0, 1.0);
}`;

const FIELD_BLUR = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(src));
  let c = vec2i(floor(px));
  var sum = 0.0;
  var wsum = 0.0;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let w = (3.0 - abs(f32(dx)) * 0.9) * (3.0 - abs(f32(dy)) * 0.9);
      sum += textureLoad(src, clamp(c + vec2i(dx, dy), vec2i(0), dims - 1), 0).r * w;
      wsum += w;
    }
  }
  return vec4f(sum / wsum, 0.0, 0.0, 1.0);
}`;

/*
 * Limited-reach field (`reach` of signedField): the jump flood starts at a smaller step and the distance is clamped to `2 * k0 - 1` cells (a
 * clamped value is still a valid "at least this far" bound for the march), so a 1024-cell grid needs 7 flood passes instead of 10. The blur is
 * split into two passes of 5 reads (its weights are separable) and the first of them also computes the final distance: 2 passes less.
 */
const FINAL_SHARED = /* wgsl */ `${OCC_AT}
fn fieldCell(c0: vec2i) -> f32 {
  let dims = vec2i(textureDimensions(occ));
  let c = clamp(c0, vec2i(0), dims - 1);
  let s = textureLoad(prev, c, 0);
  var d = u.cap;
  if (s.z > 0.5) { d = min(distance(vec2f(c), s.xy), u.cap); }
  return (d + 0.5) * select(1.0, -1.0, occAt(occ, c, dims));
}`;
const FINAL_BLUR_H = /* wgsl */ `${FINAL_SHARED}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = vec2i(floor(px));
  var sum = 0.0;
  var wsum = 0.0;
  for (var dx = -2; dx <= 2; dx++) {
    let w = 3.0 - abs(f32(dx)) * 0.9;
    sum += fieldCell(c + vec2i(dx, 0)) * w;
    wsum += w;
  }
  return vec4f(sum / wsum, 0.0, 0.0, 1.0);
}`;
const BLUR_V = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(src));
  let c = vec2i(floor(px));
  var sum = 0.0;
  var wsum = 0.0;
  for (var dy = -2; dy <= 2; dy++) {
    let w = 3.0 - abs(f32(dy)) * 0.9;
    sum += textureLoad(src, clamp(c + vec2i(0, dy), vec2i(0), dims - 1), 0).r * w;
    wsum += w;
  }
  return vec4f(sum / wsum, 0.0, 0.0, 1.0);
}`;
const FINAL_CAPPED = /* wgsl */ `${FINAL_SHARED}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return vec4f(fieldCell(vec2i(floor(px))), 0.0, 0.0, 1.0);
}`;

/** Flood seeds straight from the picture (the occupancy pass folded in): z = 1 on edge cells, w = the cell is occupied (carried through the steps). */
const JFA_INIT_SRC = /* wgsl */ `
fn occHere(c: vec2i, dims: vec2i) -> bool {
  if (c.x < 0 || c.y < 0 || c.x >= dims.x || c.y >= dims.y) { return false; }
  return textureSampleLevel(src, smp, (vec2f(c) + 0.5) / vec2f(dims), 0.0).a > u.thr;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(u.size);
  let c = vec2i(floor(px));
  let me = occHere(c, dims);
  let w = select(0.0, 1.0, me);
  let edge = occHere(c + vec2i(1, 0), dims) != me || occHere(c - vec2i(1, 0), dims) != me || occHere(c + vec2i(0, 1), dims) != me || occHere(c - vec2i(0, 1), dims) != me;
  if (edge) { return vec4f(f32(c.x), f32(c.y), 1.0, w); }
  return vec4f(-1.0, -1.0, 0.0, w);
}`;

const JFA_STEP_W = /* wgsl */ `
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
        let d = distance(vec2f(c), s.xy);
        if (d < bd) { bd = d; best = s; }
      }
    }
  }
  best.w = textureLoad(prev, c, 0).w;
  return best;
}`;

const FINAL_BLUR_H_W = FINAL_BLUR_H.replace(FINAL_SHARED, FINAL_SHARED.replace('occAt(occ, c, dims)', 's.w > 0.5').replace('let dims = vec2i(textureDimensions(occ));', 'let dims = vec2i(textureDimensions(prev));'));

/**
 * Smooth signed field of a picture's alpha silhouette with a limited reach, in the fewest passes: the occupancy pass is folded into the flood
 * start. Same field as `signedField(occupancy(...), true, reach)`. Not for blocky silhouettes (they also read the occupancy picture).
 */
export function signedFieldOfImage(gpu: NodeGpu, image: ImageValue, grid: Grid, threshold: number, reach: number): ImageValue {
  const size = { width: grid.gw, height: grid.gh };
  const [k0, cap] = floodStart(size, reach);
  let cur = gpu.pass({ label: 'sdf2d jfa init', size, textures: { src: image }, uniforms: { thr: threshold }, wgsl: JFA_INIT_SRC, format: 'rgba16float' });
  for (let k = k0; k >= 1; k = Math.floor(k / 2)) {
    const prev = cur;
    cur = gpu.pass({ label: 'sdf2d jfa step', size, textures: { prev }, uniforms: { k }, wgsl: JFA_STEP_W, format: 'rgba16float' });
    gpu.recycle(prev);
  }
  const h = gpu.pass({ label: 'sdf2d field blur x', size, textures: { prev: cur }, uniforms: { cap }, wgsl: FINAL_BLUR_H_W, format: 'rgba16float' });
  gpu.recycle(cur);
  const v = gpu.pass({ label: 'sdf2d blur y', size, textures: { src: h }, wgsl: BLUR_V, format: 'rgba16float' });
  gpu.recycle(h);
  return v;
}

/** First flood step and distance clamp (cells) for a reach. */
function floodStart(size: { width: number; height: number }, reach: number): [number, number] {
  let kFull = 1;
  while (kFull * 2 < Math.max(size.width, size.height)) kFull *= 2;
  let k = 1;
  while (k * 2 < Math.max(1, reach) + 1) k *= 2;
  k = Math.min(k, kFull);
  return [k, 2 * k - 1];
}

/**
 * Signed distance field (cells) of an occupancy picture. `smooth` blurs the lattice out of the zero contour (curved outlines). Recycles its temporaries.
 * `reach` (cells, optional) says how far from the edge the field must stay exact: beyond it the value is only a lower bound. Omitted = exact everywhere.
 */
export function signedField(gpu: NodeGpu, occ: ImageValue, smooth = false, reach?: number): ImageValue {
  const size = { width: occ.width, height: occ.height };
  if (reach !== undefined) {
    let [k, cap] = floodStart(size, reach);
    let cur = gpu.pass({ label: 'sdf2d jfa init', size, textures: { occ }, wgsl: JFA_INIT, format: 'rgba16float' });
    for (; k >= 1; k = Math.floor(k / 2)) {
      const prev = cur;
      cur = gpu.pass({ label: 'sdf2d jfa step', size, textures: { prev }, uniforms: { k }, wgsl: JFA_STEP, format: 'rgba16float' });
      gpu.recycle(prev);
    }
    if (!smooth) {
      const out = gpu.pass({ label: 'sdf2d field', size, textures: { prev: cur, occ }, uniforms: { cap }, wgsl: FINAL_CAPPED, format: 'rgba16float' });
      gpu.recycle(cur);
      return out;
    }
    const h = gpu.pass({ label: 'sdf2d field blur x', size, textures: { prev: cur, occ }, uniforms: { cap }, wgsl: FINAL_BLUR_H, format: 'rgba16float' });
    gpu.recycle(cur);
    const v = gpu.pass({ label: 'sdf2d blur y', size, textures: { src: h }, wgsl: BLUR_V, format: 'rgba16float' });
    gpu.recycle(h);
    return v;
  }
  let cur = gpu.pass({ label: 'sdf2d jfa init', size, textures: { occ }, wgsl: JFA_INIT, format: 'rgba16float' });
  let k = 1;
  while (k * 2 < Math.max(size.width, size.height)) k *= 2;
  for (; k >= 1; k = Math.floor(k / 2)) {
    const prev = cur;
    cur = gpu.pass({ label: 'sdf2d jfa step', size, textures: { prev }, uniforms: { k }, wgsl: JFA_STEP, format: 'rgba16float' });
    gpu.recycle(prev);
  }
  const out = gpu.pass({ label: 'sdf2d field', size, textures: { prev: cur, occ }, wgsl: JFA_FINAL, format: 'rgba16float' });
  gpu.recycle(cur);
  if (!smooth) return out;
  const blurred = gpu.pass({ label: 'sdf2d blur', size, textures: { src: out }, wgsl: FIELD_BLUR, format: 'rgba16float' });
  gpu.recycle(out);
  return blurred;
}

/**
 * Lathe: the silhouette of the drawing's surface of revolution. For every row the radius is the farthest occupied pixel from the
 * vertical centre line; the result is symmetric about it. Two passes (row radii, then the mask).
 */
export function profileMask(gpu: NodeGpu, occ: ImageValue): ImageValue {
  const radii = gpu.pass({
    label: 'lathe radii',
    size: { width: 1, height: occ.height },
    textures: { occ },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(occ));
  let y = i32(floor(px.y));
  let cx = f32(dims.x) * 0.5;
  var r = 0.0;
  for (var x = 0; x < dims.x; x++) {
    if (textureLoad(occ, vec2i(x, y), 0).r > 0.5) { r = max(r, abs(f32(x) + 0.5 - cx)); }
  }
  return vec4f(r, 0.0, 0.0, 1.0);
}`,
    format: 'rgba16float',
  });
  const mask = gpu.pass({
    label: 'lathe mask',
    size: { width: occ.width, height: occ.height },
    textures: { radii },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let r = textureLoad(radii, vec2i(0, i32(floor(px.y))), 0).r;
  let o = select(0.0, 1.0, abs(px.x - u.size.x * 0.5) < r);
  return vec4f(o, o, o, 1.0);
}`,
  });
  gpu.recycle(radii);
  return mask;
}

/**
 * WGSL for reading a field in a march shader. Needs textures `fld` (signed field) and, for the blocky variant, `occ`; uniforms
 * `grid` (vec2 cells) and `cellW` (object units per cell). `sd2(pc)` takes a position in CELLS from the top-left of the grid and
 * returns the signed distance in CELLS (a lower bound). The blocky variant is exact for staircase (pixel art) silhouettes.
 */
export const SDF2D_WGSL = (blocky: boolean): string => /* wgsl */ `
fn fieldAt(pc: vec2f) -> f32 { return textureSampleLevel(fld, smp, pc / u.grid, 0.0).r; }
${
  blocky
    ? `fn occCell(c: vec2i) -> bool {
  let dims = vec2i(u.grid);
  if (c.x < 0 || c.y < 0 || c.x >= dims.x || c.y >= dims.y) { return false; }
  return textureLoad(occ, c, 0).r > 0.5;
}
fn sd2in(pc: vec2f) -> f32 {
  let g = fieldAt(pc);
  if (abs(g) > 3.0) { return g - sign(g) * 1.5; }
  let ci = vec2i(floor(pc));
  let me = occCell(ci);
  var best = 1.0;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let k = ci + vec2i(dx, dy);
      if (occCell(k) != me) {
        let lo = vec2f(k);
        let q = max(max(lo - pc, pc - (lo + 1.0)), vec2f(0.0));
        best = min(best, length(q));
      }
    }
  }
  return select(best, -best, me);
}`
    : `fn sd2in(pc: vec2f) -> f32 { return fieldAt(pc) * 0.92; }`
}
fn sd2(pc: vec2f) -> f32 {
  let pcl = clamp(pc, vec2f(0.0), u.grid);
  return sd2in(pcl) + length(pc - pcl);
}
`;
