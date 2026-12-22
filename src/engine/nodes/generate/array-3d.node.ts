import { defineNode } from '../../define';
import { snapMultiple, snapNote, wholeCycles } from '../../lib/loop-snap';
import { cameraBasis, PROJECTION_ID } from '../../lib/gen-camera';
import { GEN_HASH_WGSL } from '../../lib/gen-common';
import { rad, rgba4 } from '../../lib/copy-wgsl';
import { PRELUDE } from '../../gpu/prelude';
import { LIGHT_PARAMS, lightVector } from '../../lib/gen-3d';
import { materialKey, materialRasterData, materialRasterGroup, materialRasterLayout, materialRasterWgsl, MATERIAL_RASTER_BYTES } from '../../lib/gen-material';
import { beginMeshFrame, fitModel, meshBuffers, modelCopyBudget, modelTriangles, MODEL_TRIANGLE_BUDGET } from '../../lib/array-3d-mesh';
import type { CameraValue, Host, MaterialValue, ModelValue, NodeGpu } from '../../types';
import { isPerSecond, rateClock, rateText, rateTurns } from '../../lib/rate-clock';

/**
 * 3D Array: the input picture as textured cards instanced in 3D, one instanced draw call.
 *
 * No per-instance buffer exists: the vertex shader derives every card's place from `instance_index` and a few uniforms (layout, counts,
 * spacing, time), so changing a number never uploads or recompiles anything and the CPU cost does not depend on the card count. A depth
 * buffer (4x MSAA, depth24plus) gives correct overlaps; transparency is an alpha test written as a per-sample coverage mask (alpha 0..1
 * maps to 0..4 of the 4 samples, dithered per pixel), so cut-out edges stay anti-aliased while depth stays exact (no sorting needed).
 * Perspective and orthographic are exact; fisheye / panorama / cylinder are projected per vertex, so cards are subdivided (more as there are
 * fewer cards) to keep their edges smooth.
 *
 * Travel along Z wraps: card slot s = (index - travel * phase) mod count, so with whole spacings per loop the picture is identical at the
 * loop point and the stream never ends. Colours are attached to the card ("by copy") or to the depth on screen ("by depth", always loops).
 * One-click looping (Loop on): by-copy colours would only close when their period divides the travel, so the colour index of a card moves
 * toward the index of the slot it ends the loop in (see `array3dLoop`); cards that pick a sprite-sheet cell cannot blend, so the travel is
 * rounded to whole rings instead. With Loop off nothing changes.
 */
export const MAX_CARDS = 20_000;

/** Effective travel (whole spacings per loop) for the project clock. Pure. */
export function array3dLoop(p: { layout: string; travel: number; countZ: number; sheetColumns: number; sheetRows: number }, loop: boolean): { travel: number; blend: boolean; notes: string[] } {
  if (!loop || p.travel === 0 || p.layout === 'ring' || isPerSecond(p, 'travel')) return { travel: p.travel, blend: false, notes: [] };
  let travel = wholeCycles(p.travel);
  if (p.sheetColumns * p.sheetRows > 1) travel = snapMultiple(travel, Math.round(p.countZ));
  const n = snapNote('travel', p.travel, travel);
  return { travel, blend: true, notes: n ? [n] : [] };
}
const MAX_MSAA_BYTES = 700 * 1024 * 1024;
const LAYOUT = { grid: 0, tunnel: 1, ring: 2, helix: 3 } as const;

const COMMON_HEAD = /* wgsl */ `
${PRELUDE}
${GEN_HASH_WGSL}
struct Fr {
  camPos: vec4f, camRight: vec4f, camUp: vec4f, camFwd: vec4f, view: vec4f, depth: vec4f,
  p0: vec4f,  // layout, countX, countY, countZ
  p1: vec4f,  // spacing x, y, z, card width
  p2: vec4f,  // card height, radius, ring step (rad), card roll step (rad)
  p3: vec4f,  // travel (slots), orbit (rad), align to ring, double sided
  p4: vec4f,  // sheet columns, rows, vary (0 none, 1 order, 2 random), seed
  p5: vec4f,  // hue step (turns), brightness step, tint mode, colour by (0 copy, 1 depth)
  tintA: vec4f, tintB: vec4f, fogC: vec4f,
  fog: vec4f, // start, end, enabled, crisp
  p6: vec4f,  // total cards, 0, 0, 0
  p7: vec4f,  // light xyz (towards the light), ambient
  p8: vec4f,  // cel, cel steps, 0, 0
};
@group(0) @binding(0) var<uniform> fr: Fr;
`;

const COMMON_FN = /* wgsl */ `
fn pmodf(a: f32, b: f32) -> f32 { return a - b * floor(a / b); }
fn pmodi(a: i32, b: i32) -> i32 { let m = max(b, 1); return ((a % m) + m) % m; }

fn project(wp: vec3f) -> vec4f {
  let d = wp - fr.camPos.xyz;
  let v = vec3f(dot(d, fr.camRight.xyz), dot(d, fr.camUp.xyz), dot(d, fr.camFwd.xyz));
  let proj = i32(fr.camPos.w);
  let near = fr.depth.x; let far = fr.depth.y;
  let sw = fr.view.x; let sh = fr.view.y; let sx = fr.view.z; let sy = fr.view.w;
  let tanH = fr.camRight.w;
  if (proj == 1) {
    return vec4f((v.x / tanH + sx * v.z) * sw, (v.y / tanH + sy * v.z) * sh, far * (v.z - near) / (far - near), v.z);
  }
  if (proj == 0) {
    let h = fr.camFwd.w;
    return vec4f((v.x / h + sx) * sw, (v.y / h + sy) * sh, (v.z - near) / (far - near), 1.0);
  }
  let l = max(length(v), 1e-6);
  let dir = v / l;
  let z = clamp((l - near) / (far - near), 0.0, 1.0);
  if (proj == 2) {
    let th = acos(clamp(dir.z, -1.0, 1.0));
    let r = th / (fr.camUp.w * 0.5);
    let xl = length(v.xy);
    var d2 = vec2f(0.0);
    if (xl > 1e-6) { d2 = v.xy / xl; }
    let uf = d2 * r;
    return vec4f((uf.x + sx) * sw, (uf.y + sy) * sh, z, 1.0);
  }
  let lon = atan2(dir.x, dir.z);
  var ny = 0.0;
  if (proj == 3) { ny = asin(clamp(dir.y, -1.0, 1.0)) / (PI * 0.5); }
  else {
    let hr = max(length(dir.xz), 1e-6);
    ny = (dir.y / hr) / tan(clamp(fr.camUp.w * 0.5, 0.01, 1.5));
  }
  return vec4f(lon / PI + sx * sw, ny + sy * sh, z, 1.0);
}

struct Place { pos: vec3f, rgt: vec3f, upv: vec3f, zn: f32, cidx: f32, cell: vec4f };

// Where copy number ii sits: the layout maths shared by the picture cards and the 3D models.
fn place(i: i32) -> Place {
  let lay = i32(fr.p0.x + 0.5);
  let cxn = i32(fr.p0.y + 0.5); let cyn = i32(fr.p0.z + 0.5); let czn = i32(fr.p0.w + 0.5);
  let sp = fr.p1.xyz;
  let R = fr.p2.y;
  var pos = vec3f(0.0); var rgt = vec3f(1.0, 0.0, 0.0); var upv = vec3f(0.0, 1.0, 0.0);
  var zn = 0.0;
  var iz = 0;
  if (lay == 0) {
    let ix = i % cxn; let iy = (i / cxn) % cyn; iz = i / (cxn * cyn);
    let s = pmodf(f32(iz) - fr.p3.x, f32(czn));
    pos = vec3f((f32(ix) - f32(cxn - 1) * 0.5) * sp.x, (f32(iy) - f32(cyn - 1) * 0.5) * sp.y, s * sp.z);
    let roll = s * fr.p2.w;
    rgt = vec3f(cos(roll), sin(roll), 0.0); upv = vec3f(-sin(roll), cos(roll), 0.0);
    zn = s / f32(czn);
  } else if (lay == 1) {
    let ix = i % cxn; iz = i / cxn;
    let s = pmodf(f32(iz) - fr.p3.x, f32(czn));
    let a = 6.28318530718 * f32(ix) / f32(cxn) + s * fr.p2.z + fr.p3.y;
    pos = vec3f(R * sin(a), R * cos(a), s * sp.z);
    let roll = s * fr.p2.w - fr.p3.z * a;
    rgt = vec3f(cos(roll), sin(roll), 0.0); upv = vec3f(-sin(roll), cos(roll), 0.0);
    zn = s / f32(czn);
  } else if (lay == 2) {
    let ix = i % cxn; let iy = i / cxn; iz = iy;
    let a = 6.28318530718 * f32(ix) / f32(cxn) + fr.p3.y;
    pos = vec3f(R * sin(a), (f32(iy) - f32(cyn - 1) * 0.5) * sp.y, -R * cos(a));
    rgt = vec3f(cos(a), 0.0, sin(a)); upv = vec3f(0.0, 1.0, 0.0);
    zn = f32(iy) / f32(cyn);
  } else {
    iz = i;
    let s = pmodf(f32(iz) - fr.p3.x, f32(czn));
    let a = s * fr.p2.z + fr.p3.y;
    pos = vec3f(R * sin(a), (s - f32(czn - 1) * 0.5) * sp.y, -R * cos(a));
    rgt = vec3f(cos(a), 0.0, sin(a)); upv = vec3f(0.0, 1.0, 0.0);
    zn = s / f32(czn);
  }
  // colour index of the copy; with a looping travel it moves toward the index of the slot the copy ends the loop in (no pop at the wrap)
  var cidx = f32(select(i, iz, lay == 3));
  if (fr.p6.w > 0.5 && lay != 2) {
    let stride = select(select(cxn, cxn * cyn, lay == 0), 1, lay == 3);
    let tz = pmodi(iz - i32(round(fr.p6.y)), czn);
    cidx = mix(cidx, cidx + f32((tz - iz) * stride), smoothstep(0.6667, 1.0, fr.p6.z));
  }
  var o: Place;
  o.pos = pos; o.rgt = rgt; o.upv = upv; o.zn = zn; o.cidx = cidx; o.cell = vec4f(0.0);
  return o;
}

// Hue / brightness steps and the colour gradient, by copy number or by depth.
fn variation(rgb0: vec3f, cardIdx: f32, zn: f32, count: f32) -> vec3f {
  let n = select(cardIdx, zn * 1024.0, fr.p5.w > 0.5);
  var rgb = rgb0;
  if (fr.p5.x != 0.0) { var h = rgbToHsv(rgb); h.x = fract(h.x + fr.p5.x * n); rgb = hsvToRgb(h); }
  rgb = rgb * max(0.0, 1.0 + fr.p5.y * n);
  let g = select(saturate(cardIdx / max(count - 1.0, 1.0)), zn, fr.p5.w > 0.5);
  let grad = mix(fr.tintA.rgb, fr.tintB.rgb, g);
  if (fr.p5.z > 1.5) { rgb = grad; } else if (fr.p5.z > 0.5) { rgb = rgb * grad; }
  return rgb;
}
`;

/** A Physical material with pictures filters them by how fast the position runs over the screen (lib/gen-phys-maps.ts). */
const mapGrads = (m: MaterialValue, code: string): string =>
  m.model === 'physical' && (['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'packA', 'packB', 'packC'] as const).some((k) => m.maps[k]) ? code : '';

const shader = (m: MaterialValue | null): string => /* wgsl */ `
${COMMON_HEAD}
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var smpL: sampler;
@group(0) @binding(3) var smpN: sampler;
${m ? materialRasterWgsl(m, 1, false) : ''}
${COMMON_FN}

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) cardInfo: vec4f,   // card index (colour), depth position 0..1, 0, 0
  @location(2) @interpolate(flat) sheet: vec4f,  // sheet offset xy, scale zw
  @location(3) dist: f32,
  @location(4) wpos: vec3f,
  @location(5) @interpolate(flat) rgt: vec3f,
  @location(6) @interpolate(flat) upv: vec3f,
};

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let sub = max(i32(fr.depth.z + 0.5), 1);
  let q = i32(vi) / 6;
  let corner = i32(vi) % 6;
  var kx = array<f32, 6>(0.0, 1.0, 0.0, 1.0, 1.0, 0.0);
  var ky = array<f32, 6>(0.0, 0.0, 1.0, 0.0, 1.0, 1.0);
  let uvq = (vec2f(f32(q % sub), f32(q / sub)) + vec2f(kx[corner], ky[corner])) / f32(sub);

  let lay = i32(fr.p0.x + 0.5);
  let cxn = i32(fr.p0.y + 0.5); let cyn = i32(fr.p0.z + 0.5); let czn = i32(fr.p0.w + 0.5);
  let i = i32(ii);
  let pl = place(i);
  let pos = pl.pos; let rgt = pl.rgt; let upv = pl.upv; let zn = pl.zn;
  // sprite sheet
  let sc = fr.p4.x; let sr = fr.p4.y;
  let nsheet = i32(sc * sr + 0.5);
  var cell = 0;
  if (nsheet > 1) {
    if (fr.p4.z > 1.5) { cell = i32(floor(rnd4(i, 3, i32(fr.p4.w)).x * f32(nsheet))); }
    else if (fr.p4.z > 0.5) { cell = pmodi(i, nsheet); }
    cell = min(cell, nsheet - 1);
  }
  let shx = i32(sc + 0.5);
  let sheet = vec4f(f32(cell % shx) / sc, f32(cell / shx) / sr, 1.0 / sc, 1.0 / sr);

  let hx = fr.p1.w * 0.5; let hy = fr.p2.x * 0.5;
  let wp = pos + rgt * (hx * (uvq.x * 2.0 - 1.0)) + upv * (hy * (1.0 - uvq.y * 2.0));
  var o: VOut;
  o.clip = project(wp);
  o.uv = uvq;
  let cidx = pl.cidx;
  o.cardInfo = vec4f(cidx, zn, 0.0, 0.0);
  o.sheet = sheet;
  o.dist = length(wp - fr.camPos.xyz);
  o.wpos = wp;
  o.rgt = rgt;
  o.upv = upv;
  return o;
}

struct FOut { @location(0) color: vec4f, @builtin(sample_mask) mask: u32 };

@fragment fn fs(i: VOut, @builtin(front_facing) front: bool) -> FOut {
  let uvt = i.sheet.xy + i.uv * i.sheet.zw;
  let dim = vec2f(textureDimensions(tex));
  let dx = dpdx(uvt * dim); let dy = dpdy(uvt * dim);
  let tpp = max(length(dx), length(dy));
  var t: vec4f;
  if (tpp > 1.25) {
    let o = vec2f(0.25 * tpp) / dim;
    t = 0.25 * (textureSampleLevel(tex, smpL, uvt + vec2f(-o.x, -o.y), 0.0) + textureSampleLevel(tex, smpL, uvt + vec2f(o.x, -o.y), 0.0) +
                textureSampleLevel(tex, smpL, uvt + vec2f(-o.x, o.y), 0.0) + textureSampleLevel(tex, smpL, uvt + vec2f(o.x, o.y), 0.0));
  } else if (fr.fog.w > 0.5) {
    t = textureSampleLevel(tex, smpN, uvt, 0.0);
  } else {
    t = textureSampleLevel(tex, smpL, uvt, 0.0);
  }
  var out: FOut;
  out.mask = 0u;
  out.color = vec4f(0.0);
  if (!front && fr.p3.w < 0.5) { discard; }
  let c = unpremul(t);
  let rgb0 = variation(c.rgb, i.cardInfo.x, i.cardInfo.y, fr.p6.x);
  var rgb = rgb0;
  var a = c.a;
${m ? `
  {
    // Lit card: its own flat normal (two sided), the Material's model and, when wired, its normal map.
    var V = normalize(fr.camPos.xyz - i.wpos);
    if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
    var nn = normalize(cross(i.rgt, i.upv));
    if (dot(nn, V) < 0.0) { nn = -nn; }
    matSetup(fr.camRight.xyz, fr.camUp.xyz, fr.camFwd.xyz, i.rgt, i.upv, nn);
    ${mapGrads(m, 'gPlDx = vec3f(dpdx(i.uv.x), -dpdx(i.uv.y), 0.0) * 2.0; gPlDy = vec3f(dpdy(i.uv.x), -dpdy(i.uv.y), 0.0) * 2.0;')}
    let ms = matShade(rgb, nn, -V, 1.0, 1.0, vec3f(i.uv.x * 2.0 - 1.0, 1.0 - i.uv.y * 2.0, 0.0), vec3f(0.0, 0.0, 1.0), i.clip.xy / mb.v[11].zw);
    rgb = ms.rgb;
    a = a * ms.a;
  }` : ''}
  if (fr.fog.z > 0.5) {
    let f = saturate((i.dist - fr.fog.x) / max(fr.fog.y - fr.fog.x, 0.0001));
    rgb = mix(rgb, fr.fogC.rgb, f);
    a = a * mix(1.0, fr.fogC.a, f);
  }
  let dither = fract(dot(i.clip.xy, vec2f(0.7548776662, 0.56984029)));
  let cov = i32(floor(a * 4.0 + dither));
  if (cov <= 0) { discard; }
  out.mask = (1u << u32(min(cov, 4))) - 1u;
  out.color = vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), 1.0);
  return out;
}
`;

/** The 3D model path: one instanced indexed draw per mesh group. Placement comes from `place()`, the same maths as the cards. */
const modelShader = (m: MaterialValue | null): string => /* wgsl */ `
${COMMON_HEAD}
@group(0) @binding(1) var smpL: sampler;
@group(0) @binding(2) var smpN: sampler;
struct Pt {
  m0: vec4f, m1: vec4f, m2: vec4f, m3: vec4f,   // model -> copy space (columns)
  n0: vec4f, n1: vec4f, n2: vec4f,              // normal matrix (columns)
  tint: vec4f,                                  // part tint rgba
  flags: vec4f,                                 // tint mode (0 none, 1 multiply, 2 override), unlit, 0, 0
  color: vec4f,                                 // material base colour
  info: vec4f,                                  // masked, cutoff, has texture, has uvs
};
@group(1) @binding(0) var<uniform> pt: Pt;
@group(1) @binding(1) var baseTex: texture_2d<f32>;
${m ? materialRasterWgsl(m, 2, true) : ''}
${COMMON_FN}

struct VIn {
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec4f,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) cardInfo: vec4f,
  @location(2) col: vec4f,
  @location(3) dist: f32,
  @location(4) wpos: vec3f,
  @location(5) wnrm: vec3f,
  @location(6) lpos: vec3f,
  @location(7) @interpolate(flat) rgt: vec3f,
  @location(8) @interpolate(flat) upv: vec3f,
};

@vertex fn vs(v: VIn, @builtin(instance_index) ii: u32) -> VOut {
  let pl = place(i32(ii));
  let fwd = cross(pl.rgt, pl.upv);
  let lp = pt.m0.xyz * v.pos.x + pt.m1.xyz * v.pos.y + pt.m2.xyz * v.pos.z + pt.m3.xyz;
  let ln = pt.n0.xyz * v.nrm.x + pt.n1.xyz * v.nrm.y + pt.n2.xyz * v.nrm.z;
  let wp = pl.pos + pl.rgt * lp.x + pl.upv * lp.y + fwd * lp.z;
  var o: VOut;
  o.clip = project(wp);
  o.uv = v.uv;
  o.cardInfo = vec4f(pl.cidx, pl.zn, 0.0, 0.0);
  o.col = v.col;
  o.dist = length(wp - fr.camPos.xyz);
  o.wpos = wp;
  o.wnrm = pl.rgt * ln.x + pl.upv * ln.y + fwd * ln.z;
  o.lpos = lp / max(fr.p1.w, 1e-4) * 2.0;
  o.rgt = pl.rgt;
  o.upv = pl.upv;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  var base = pt.color * i.col;
  if (pt.info.z > 0.5) {
    var t = textureSampleLevel(baseTex, smpL, i.uv, 0.0);
    if (fr.fog.w > 0.5) { t = textureSampleLevel(baseTex, smpN, i.uv, 0.0); }
    var tr = vec3f(0.0);
    if (t.a > 0.00001) { tr = t.rgb / t.a; }
    base = base * vec4f(tr, t.a);
  }
  let mode = i32(pt.flags.x + 0.5);
  if (mode == 1) { base = base * pt.tint; }
  if (mode == 2) { base = vec4f(pt.tint.rgb, base.a * pt.tint.a); }
  if (pt.info.x > 0.5 && base.a < pt.info.y) { discard; }
  var rgb = variation(base.rgb, i.cardInfo.x, i.cardInfo.y, fr.p6.x);
  var a = 1.0;
  var V = normalize(fr.camPos.xyz - i.wpos);
  if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
  var n = normalize(i.wnrm);
  if (dot(n, V) < 0.0) { n = -n; }
${m ? `
  {
    let fw = cross(i.rgt, i.upv);
    matSetup(fr.camRight.xyz, fr.camUp.xyz, fr.camFwd.xyz, i.rgt, i.upv, fw);
    gMeshUv = vec3f(i.uv.x * 2.0 - 1.0, 1.0 - i.uv.y * 2.0, pt.info.w);
    let dp1 = dpdx(i.wpos); let dp2 = dpdy(i.wpos); let du1 = dpdx(i.uv); let du2 = dpdy(i.uv);
    let r1 = cross(dp2, n); let r2 = cross(n, dp1);
    let tt = r1 * du1.x + r2 * du2.x;
    let bb = -(r1 * du1.y + r2 * du2.y);
    gMeshT = select(vec3f(0.0), tt / length(tt), length(tt) > 1e-12);
    gMeshB = select(vec3f(0.0), bb / length(bb), length(bb) > 1e-12);
    let nl = vec3f(dot(i.rgt, n), dot(i.upv, n), dot(fw, n));
    ${mapGrads(m, 'gPlDx = dpdx(i.lpos); gPlDy = dpdy(i.lpos); gUvDx = du1; gUvDy = du2;')}
    let ms = matShade(rgb, n, -V, 1.0, 1.0, i.lpos, nl, i.clip.xy / mb.v[11].zw);
    rgb = ms.rgb;
    a = a * ms.a;
  }` : `
  if (pt.flags.y < 0.5) {
    var d = max(dot(n, fr.p7.xyz), 0.0);
    if (fr.p8.x > 0.5) { let st = max(fr.p8.y, 2.0); d = floor(d * st + 0.5) / st; }
    rgb = rgb * (fr.p7.w + (1.0 - fr.p7.w) * d);
  }`}
  if (fr.fog.z > 0.5) {
    let f = saturate((i.dist - fr.fog.x) / max(fr.fog.y - fr.fog.x, 0.0001));
    rgb = mix(rgb, fr.fogC.rgb, f);
    a = a * mix(1.0, fr.fogC.a, f);
  }
  let dither = fract(dot(i.clip.xy, vec2f(0.7548776662, 0.56984029)));
  if (i32(floor(a * 4.0 + dither)) <= 0) { discard; }
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

interface Pipe {
  pipeline: GPURenderPipeline;
  layout: GPUBindGroupLayout;
  matLayout: GPUBindGroupLayout | null;
  /** Model path only: per mesh group uniform + texture. */
  partLayout: GPUBindGroupLayout | null;
  linear: GPUSampler;
  nearest: GPUSampler;
  groups: WeakMap<GPUBuffer, WeakMap<GPUTexture, GPUBindGroup>>;
}
const pipes = new WeakMap<GPUDevice, Map<string, Promise<Pipe>>>();
const MAX_PIPES = 12;
/** Number of pipelines created so far (tests: moving a slider must not add one). */
export const array3dDebug = { pipelines: 0 };

/** One pipeline per material STRUCTURE (none = the unlit cards); every number is a uniform. */
function getPipe(device: GPUDevice, m: MaterialValue | null, model: boolean): Promise<Pipe> {
  let byKey = pipes.get(device);
  if (!byKey) pipes.set(device, (byKey = new Map()));
  const key = (model ? 'model|' : '') + (m ? materialKey(m) : 'none');
  let p = byKey.get(key);
  if (!p) {
    array3dDebug.pipelines++;
    p = (async () => {
      const module = device.createShaderModule({ label: 'array-3d', code: model ? modelShader(m) : shader(m) });
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === 'error');
      if (errors.length) throw new Error(`array-3d shader failed to compile: ${errors.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
      const V_F = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
      const layout = device.createBindGroupLayout({
        entries: model
          ? [
              { binding: 0, visibility: V_F, buffer: { type: 'uniform' } },
              { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
              { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
            ]
          : [
              { binding: 0, visibility: V_F, buffer: { type: 'uniform' } },
              { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
              { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
              { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
            ],
      });
      const partLayout = model
        ? device.createBindGroupLayout({
            entries: [
              { binding: 0, visibility: V_F, buffer: { type: 'uniform' } },
              { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
            ],
          })
        : null;
      const matLayout = m ? materialRasterLayout(device, m) : null;
      const layouts = [layout, ...(partLayout ? [partLayout] : []), ...(matLayout ? [matLayout] : [])];
      const pipeline = device.createRenderPipeline({
        label: model ? 'array-3d model' : 'array-3d',
        layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
        vertex: {
          module,
          entryPoint: 'vs',
          ...(model
            ? {
                buffers: [
                  {
                    arrayStride: 36,
                    attributes: [
                      { shaderLocation: 0, offset: 0, format: 'float32x3' as GPUVertexFormat },
                      { shaderLocation: 1, offset: 12, format: 'float32x3' as GPUVertexFormat },
                      { shaderLocation: 2, offset: 24, format: 'float32x2' as GPUVertexFormat },
                      { shaderLocation: 3, offset: 32, format: 'unorm8x4' as GPUVertexFormat },
                    ],
                  },
                ],
              }
            : {}),
        },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
        multisample: { count: 4 },
      });
      return {
        pipeline,
        layout,
        matLayout,
        partLayout,
        linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
        nearest: device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
        groups: new WeakMap(),
      };
    })();
    byKey.set(key, p);
    const entry = p;
    p.catch(() => {
      if (byKey!.get(key) === entry) byKey!.delete(key);
    });
    while (byKey.size > MAX_PIPES) byKey.delete(byKey.keys().next().value as string);
  } else {
    byKey.delete(key);
    byKey.set(key, p);
  }
  return p;
}

/** Camera used when none is wired: frames the layout so the first render already looks right. */
function defaultCamera(layout: keyof typeof LAYOUT, o: { cx: number; cy: number; cz: number; sx: number; sy: number; sz: number; w: number; h: number; radius: number }): CameraValue {
  const base = { kind: 'camera' as const, orthoSize: 4, roll: 0, shift: [0, 0] as [number, number] };
  if (layout === 'grid') {
    const fov = 50;
    const half = Math.max((o.cx * o.sx) / 2 + o.w / 2, (o.cy * o.sy) / 2 + o.h / 2);
    const d = (half / Math.tan((fov * Math.PI) / 360)) * 1.1;
    return { ...base, projection: 'perspective', fov, position: [0, 0, -d], target: [0, 0, 0] };
  }
  if (layout === 'tunnel') return { ...base, projection: 'perspective', fov: 75, position: [0, 0, -o.sz * 0.6], target: [0, 0, o.cz * o.sz] };
  const fov = 40;
  const ringH = layout === 'ring' ? o.cy * o.sy : o.cz * o.sy;
  const d = Math.max(o.radius * 2.6, (ringH / 2 / Math.tan((fov * Math.PI) / 360)) * 1.1 + o.radius);
  return { ...base, projection: 'perspective', fov, position: [0, d * 0.15, -d], target: [0, 0, 0] };
}

interface ModelDraw {
  ctx: { host: Host };
  gpu: NodeGpu;
  device: GPUDevice;
  data: Float32Array<ArrayBuffer>;
  mat: MaterialValue | null;
  model: ModelValue;
  W: number;
  H: number;
  unit: number;
  cardW: number;
  total: number;
  p: { cel: boolean; celSteps: number; ambient: number; lightAzimuth: number; lightElevation: number };
}

/** Copies of a real 3D model: one instanced indexed draw per mesh group, placement from instance_index (no per-copy buffer). */
async function renderModelCopies(d: ModelDraw) {
  const { gpu, device, data, mat, model, W, H, total } = d;
  const pipe = await getPipe(device, mat, true);
  const pl = pipe.partLayout!;
  const image = gpu.alloc(W, H, d.unit, 'rgba8unorm');
  const temp: GPUBuffer[] = [];
  const ubo = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'array-3d frame');
  device.queue.writeBuffer(ubo, 0, data);
  temp.push(ubo);
  const frameGroup = device.createBindGroup({
    layout: pipe.layout,
    entries: [
      { binding: 0, resource: { buffer: ubo, size: data.byteLength } },
      { binding: 1, resource: pipe.linear },
      { binding: 2, resource: pipe.nearest },
    ],
  });
  const { fits } = fitModel(model.parts, d.cardW);
  // A white texel for untextured groups: a tiny 1x1 from the pass pool is not needed; the shader skips the texture (info.z = 0) but the slot needs a view.
  const white = gpu.alloc(1, 1, 1, 'rgba8unorm');
  const draws: { vertex: GPUBuffer; index: GPUBuffer; group: GPUBindGroup; start: number; count: number }[] = [];
  beginMeshFrame();
  const cacheOk = model.parts.length <= 4;
  try {
    for (let pi = 0; pi < model.parts.length; pi++) {
      const part = model.parts[pi];
      const mesh = part.mesh;
      if (mesh.triangleCount === 0) continue;
      const bufs = meshBuffers(gpu, mesh, temp, cacheOk);
      const tintMode = part.tint ? (part.tint.mode === 'tint' ? 1 : part.tint.mode === 'override' ? 2 : 0) : 0;
      const tint = part.tint?.color ?? [1, 1, 1, 1];
      for (const g of mesh.groups) {
        if (g.count === 0) continue;
        const m = mesh.materials[g.material] ?? mesh.materials[0];
        let tex: GPUTexture | null = null;
        if (m?.texture && d.ctx.host.decodeImageBytes) tex = (await d.ctx.host.decodeImageBytes(m.texture.data, m.texture.mime))?.texture ?? null;
        const base = m?.baseColor ?? [1, 1, 1, 1];
        const pu = gpu.scratch(176, GPUBufferUsage.UNIFORM, 'array-3d part');
        const f = fits[pi];
        device.queue.writeBuffer(
          pu,
          0,
          new Float32Array([
            ...f.matrix,
            ...f.normal,
            tint[0], tint[1], tint[2], tint[3],
            tintMode, part.shading === 'unlit' ? 1 : 0, 0, 0,
            base[0], base[1], base[2], base[3],
            m && m.alphaMode !== 'opaque' ? 1 : 0, m?.alphaCutoff ?? 0.5, tex ? 1 : 0, mesh.hasUVs ? 1 : 0,
          ]),
        );
        temp.push(pu);
        const group = device.createBindGroup({
          layout: pl,
          entries: [
            { binding: 0, resource: { buffer: pu, size: 176 } },
            { binding: 1, resource: gpu.view(tex ?? white.texture) },
          ],
        });
        draws.push({ vertex: bufs.vertex, index: bufs.index, group, start: g.start, count: g.count });
      }
    }
    const msaa = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'array-3d msaa' });
    const depth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'array-3d depth' });
    const enc = device.createCommandEncoder({ label: 'array-3d model' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(image.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    rp.setPipeline(pipe.pipeline);
    rp.setBindGroup(0, frameGroup);
    if (mat && pipe.matLayout) {
      const mbuf = gpu.scratch(MATERIAL_RASTER_BYTES, GPUBufferUsage.UNIFORM, 'array-3d material frame');
      device.queue.writeBuffer(mbuf, 0, materialRasterData(mat, { light: lightVector(d.p), ambient: d.p.ambient, cel: d.p.cel, steps: d.p.celSteps, width: W, height: H }));
      rp.setBindGroup(2, materialRasterGroup(device, pipe.matLayout, mat, mbuf, pipe.linear, (t) => gpu.view(t)));
      temp.push(mbuf);
    }
    for (const dr of draws) {
      rp.setBindGroup(1, dr.group);
      rp.setVertexBuffer(0, dr.vertex);
      rp.setIndexBuffer(dr.index, 'uint32');
      rp.drawIndexed(dr.count, total, dr.start, 0, 0);
    }
    rp.end();
    device.queue.submit([enc.finish()]);
    gpu.releaseScratchTexture(msaa);
    gpu.releaseScratchTexture(depth);
  } finally {
    for (const b of temp) gpu.releaseScratch(b);
    gpu.recycle(white);
  }
  return image;
}

export default defineNode({
  id: 'array-3d',
  title: '3D Array',
  category: 'generate',
  description:
    'Many copies of a real 3D model (wire a 3D Model from 3D Object, 3D Character or 3D Modeler), or of a flat picture (cheaper), laid out as a grid, a tunnel of rings receding away, a carousel ring or a helix. Copies can stream towards the camera forever (they wrap round), fade into fog, and change hue or color from copy to copy. Uses the same Camera node as 3D Object. One draw call per part of the model, up to 20,000 copies.',
  guide: {
    does: 'Makes many copies of a 3D model (or of a flat picture) and places them in a grid, tunnel, ring or spiral.',
    steps: [
      'Wire a 3D Model into 3D Model (the 3D Model output of a 3D Object, 3D Character or 3D Modeler) to copy real 3D. Or wire a picture into Picture for flat cards, which is much cheaper.',
      'Pick a layout, then set how many copies and how far apart (Count and Spacing). Card size is how big each copy is.',
      'Optional: wire a Camera to look around, a Material to change the look, and use Travel or Turn to make the copies move and loop.',
      'If both a 3D Model and a Picture are wired, the 3D Model is used.',
    ],
    needs: [],
    seeAlso: ['object-3d', 'character-3d', 'modeler-3d'],
  },
  keywords: ['instances', 'cloner', 'cards', 'depth', 'tunnel', 'parallax', '3d grid', '3d array', 'array', 'duplicate', 'carousel', 'helix', 'ring', 'fly through', 'infinite', 'wall of images', 'billboards'],
  inputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Picture' }, camera: { type: 'camera', label: 'Camera' }, material: { type: 'material', label: 'Material' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    layout: {
      type: 'enum',
      default: 'grid',
      label: 'Layout',
      options: [
        { value: 'grid', label: 'Grid' },
        { value: 'tunnel', label: 'Tunnel' },
        { value: 'ring', label: 'Ring / carousel' },
        { value: 'helix', label: 'Helix' },
      ],
    },
    outputSize: {
      type: 'enum',
      default: 'canvas',
      label: 'Output size',
      options: [
        { value: 'canvas', label: 'Project canvas' },
        { value: 'input', label: 'Same as picture' },
      ],
    },
    countX: { type: 'number', default: 5, min: 1, max: 1000, softMax: 40, step: 1, integer: true, label: 'Count X', hint: 'Grid: across. Tunnel and ring: cards around the circle.', visibleIf: (p) => p.layout !== 'helix' },
    countY: { type: 'number', default: 3, min: 1, max: 1000, softMax: 40, step: 1, integer: true, label: 'Count Y', hint: 'Grid: down. Ring: rows stacked up the cylinder.', visibleIf: (p) => p.layout === 'grid' || p.layout === 'ring' },
    countZ: { type: 'number', default: 8, min: 1, max: 1000, softMax: 60, step: 1, integer: true, label: 'Count Z', hint: 'Grid and tunnel: depth. Helix: number of cards.', visibleIf: (p) => p.layout !== 'ring' },
    spacingX: { type: 'number', default: 1.2, min: 0.01, max: 50, step: 0.01, label: 'Spacing X', visibleIf: (p) => p.layout === 'grid' },
    spacingY: { type: 'number', default: 1.2, min: 0.01, max: 50, step: 0.01, label: 'Spacing Y', hint: 'Grid and ring: between rows. Helix: rise per card.', visibleIf: (p) => p.layout === 'grid' || p.layout === 'ring' || p.layout === 'helix' },
    spacingZ: { type: 'number', default: 1.5, min: 0.01, max: 50, step: 0.01, label: 'Spacing Z', visibleIf: (p) => p.layout === 'grid' || p.layout === 'tunnel' },
    cardWidth: { type: 'number', default: 1, min: 0.01, max: 50, step: 0.01, label: 'Card / model size', hint: 'Scene units. A picture card is this wide (the height follows the picture). A 3D model copy is this big along its longest side.' },
    radius: { type: 'number', default: 2, min: 0, max: 100, step: 0.05, label: 'Radius', visibleIf: (p) => p.layout !== 'grid' },
    stepRotate: { advanced: true, type: 'number', default: 12, min: -360, max: 360, step: 0.5, unit: 'deg', label: 'Turn per step', hint: 'Tunnel: each ring is turned this much more than the one before. Helix: angle between cards.', visibleIf: (p) => p.layout === 'tunnel' || p.layout === 'helix' },
    cardRoll: { advanced: true, type: 'number', default: 0, min: -360, max: 360, step: 0.5, unit: 'deg', label: 'Card roll per step', hint: 'Each deeper card is rolled this much about the view axis.', visibleIf: (p) => p.layout === 'grid' || p.layout === 'tunnel' },
    alignRing: { advanced: true, type: 'bool', default: false, label: 'Tops outward', visibleIf: (p) => p.layout === 'tunnel' },
    travel: { type: 'number', default: 0, min: -32, max: 32, step: 1, integer: true, unit: 'cycles', label: 'Travel', hint: 'Spacings the stream moves along Z (helix: up), per loop (whole) or per second. Cards wrap round so it never ends. 0 = still.', group: 'Motion', visibleIf: (p) => p.layout !== 'ring' },
    orbit: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Turn', hint: 'Spins the ring / tunnel / helix about its axis.', group: 'Motion', visibleIf: (p) => p.layout !== 'grid' },
    doubleSided: { advanced: true, type: 'bool', default: true, label: 'Show card backs', hint: 'Backs show the picture mirrored.' },
    crisp: { advanced: true, type: 'bool', default: false, label: 'Crisp', hint: 'Nearest-neighbor when a card is shown larger than its picture.' },
    colourBy: { advanced: true,
      type: 'enum',
      default: 'copy',
      label: 'Color steps follow',
      options: [
        { value: 'copy', label: 'Follows card' },
        { value: 'depth', label: 'Follows depth' },
      ],
      group: 'Color per card',
    },
    hueStep: { advanced: true, type: 'number', default: 0, min: -180, max: 180, step: 0.5, unit: 'deg', label: 'Hue shift per card', hint: 'By depth: per 1/1024 of the depth range.', group: 'Color per card' },
    brightnessStep: { advanced: true, type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Card brightness', hint: 'Brightness change per card.', group: 'Color per card' },
    tintMode: { advanced: true,
      type: 'enum',
      default: 'off',
      label: 'Color gradient',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'multiply', label: 'Multiply' },
        { value: 'fill', label: 'Fill' },
      ],
      group: 'Color per card',
    },
    tintA: { advanced: true, type: 'color', default: [1, 0.3, 0.2, 1], label: 'Near color', hint: 'Color of the near (first) card.', group: 'Color per card', visibleIf: (p) => p.tintMode !== 'off' },
    tintB: { advanced: true, type: 'color', default: [0.2, 0.5, 1, 1], label: 'Far color', hint: 'Color of the far (last) card.', group: 'Color per card', visibleIf: (p) => p.tintMode !== 'off' },
    fog: { advanced: true, type: 'bool', default: false, label: 'Depth fog', group: 'Fog' },
    fogColor: { advanced: true, type: 'color', default: [0, 0, 0, 1], label: 'Fog color', hint: 'With transparency in the color, far cards fade out instead of fading to a color.', group: 'Fog', visibleIf: (p) => p.fog === true },
    fogStart: { advanced: true, type: 'number', default: 4, min: 0, max: 500, step: 0.1, label: 'Fog starts', hint: 'Distance from the camera.', group: 'Fog', visibleIf: (p) => p.fog === true },
    fogEnd: { advanced: true, type: 'number', default: 14, min: 0.1, max: 500, step: 0.1, label: 'Fully fogged at', group: 'Fog', visibleIf: (p) => p.fog === true },
    sheetColumns: { advanced: true, type: 'number', default: 1, min: 1, max: 64, step: 1, integer: true, label: 'Sheet columns', hint: 'The picture is a sheet of equal sprites: each card shows one.', group: 'Sprite sheet' },
    sheetRows: { advanced: true, type: 'number', default: 1, min: 1, max: 64, step: 1, integer: true, label: 'Sprite sheet rows', group: 'Sprite sheet' },
    vary: { advanced: true,
      type: 'enum',
      default: 'sequence',
      label: 'Sprite pick', hint: 'Which sprite each card shows.',
      options: [
        { value: 'sequence', label: 'In order' },
        { value: 'random', label: 'Random' },
      ],
      group: 'Sprite sheet',
    },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Sprite sheet' },
    lightAzimuth: { ...LIGHT_PARAMS.lightAzimuth, hint: 'Only used while a Material is wired: it lights every card, with the normal of each card (and the normal map of the Material).' },
    lightElevation: LIGHT_PARAMS.lightElevation,
    ambient: LIGHT_PARAMS.ambient,
    cel: LIGHT_PARAMS.cel,
    celSteps: LIGHT_PARAMS.celSteps,
  },
  summary: (p, wired, clock) => {
    const n = p.layout === 'grid' ? p.countX * p.countY * p.countZ : p.layout === 'tunnel' ? p.countX * p.countZ : p.layout === 'ring' ? p.countX * p.countY : p.countZ;
    const a = array3dLoop(p, !!clock?.loop);
    const hasModel = !!wired?.has('model');
    const what = hasModel ? `${n} 3D copies${wired?.has('image') ? ' (the 3D Model is used, not the picture)' : ''}` : wired?.has('image') ? `${n} cards` : 'wire a 3D Model or a Picture';
    const heavy = hasModel && n > 100 ? ` · heavy models get fewer copies (${MODEL_TRIANGLE_BUDGET / 1_000_000} million triangles in all)` : '';
    return `${p.layout} · ${what}${heavy}${a.travel ? ` · travel ${rateText(p, 'travel', () => `${a.travel}/loop`)}` : ''}${a.notes.length ? ` · ${a.notes.join(', ')}` : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const modelIn = ctx.in.model && ctx.in.model.parts.some((q) => q.mesh.triangleCount > 0) ? ctx.in.model : null;
    if (!modelIn && !src) throw new Error('3D Array: wire a 3D Model (real 3D copies) or a Picture (flat cards) into it.');
    const out = p.outputSize === 'input' && src ? src : ctx.canvas;
    const layout = p.layout as keyof typeof LAYOUT;
    const cx = Math.max(1, Math.round(p.countX));
    const cy = Math.max(1, Math.round(p.countY));
    const cz = Math.max(1, Math.round(p.countZ));
    const requested = layout === 'grid' ? cx * cy * cz : layout === 'tunnel' ? cx * cz : layout === 'ring' ? cx * cy : cz;
    if (requested > MAX_CARDS) {
      throw new Error(`3D Array: ${requested.toLocaleString('en-US')} cards is more than the ${MAX_CARDS.toLocaleString('en-US')} limit. Lower the counts (now ${layout === 'grid' ? `${cx} × ${cy} × ${cz}` : layout === 'tunnel' ? `${cx} × ${cz}` : layout === 'ring' ? `${cx} × ${cy}` : `${cz}`}).`);
    }
    // heavy models: fewer copies (the summary line names the budget)
    const total = modelIn ? modelCopyBudget(modelTriangles(modelIn), requested).copies : requested;
    const device = ctx.gpu.device;
    const gpu: NodeGpu = ctx.gpu;
    const W = Math.round(out.width);
    const H = Math.round(out.height);
    if (W > device.limits.maxTextureDimension2D || H > device.limits.maxTextureDimension2D || W * H * 4 * 8 > MAX_MSAA_BYTES) {
      throw new Error(`3D Array: the output (${W}x${H}) is too large to render with anti-aliasing. Use a smaller frame.`);
    }
    const sheetC = Math.max(1, Math.round(p.sheetColumns));
    const sheetR = Math.max(1, Math.round(p.sheetRows));
    const cellAspect = src ? (src.height / sheetR) / (src.width / sheetC) : 1;
    const cardW = p.cardWidth;
    const cardH = cardW * cellAspect;
    const moving = p.travel !== 0 || p.orbit !== 0;
    const along = p.travel !== 0 ? rateClock(ctx.time, p, 'travel') : null;
    const phase = along?.phase ?? 0;
    const orbit = p.orbit !== 0 ? rateTurns(rateClock(ctx.time, p, 'orbit')) : 0;
    const al = array3dLoop(along ? { ...p, travel: along.cycles } : p, p.travel !== 0 && ctx.time.loop);

    const cam =
      ctx.in.camera ??
      defaultCamera(layout, { cx, cy, cz, sx: p.spacingX, sy: p.spacingY, sz: p.spacingZ, w: cardW, h: cardH, radius: p.radius });
    const basis = cameraBasis(cam);
    // bounding sphere of the layout, for the depth range
    const ext =
      layout === 'grid'
        ? Math.hypot(cx * p.spacingX, cy * p.spacingY, cz * p.spacingZ) / 2 + Math.hypot(cardW, cardH)
        : layout === 'tunnel'
          ? Math.hypot(p.radius + cardW, (cz * p.spacingZ) / 2)
          : layout === 'ring'
            ? Math.hypot(p.radius + cardW, (cy * p.spacingY) / 2 + cardH)
            : Math.hypot(p.radius + cardW, (cz * p.spacingY) / 2 + cardH);
    const centre: [number, number, number] = layout === 'grid' ? [0, 0, (cz * p.spacingZ) / 2] : layout === 'tunnel' ? [0, 0, (cz * p.spacingZ) / 2] : [0, 0, 0];
    const dist = Math.hypot(basis.position[0] - centre[0], basis.position[1] - centre[1], basis.position[2] - centre[2]);
    const exotic = cam.projection !== 'perspective' && cam.projection !== 'orthographic';
    const reach = ext * 1.1;
    const near = cam.projection === 'perspective' ? Math.max(dist - reach, dist * 0.002, 0.02) : exotic ? Math.max(dist - reach, 0) : dist - reach;
    const far = Math.max(dist + reach, near + 1e-3);
    const sub = modelIn ? 1 : exotic ? Math.max(1, Math.min(12, Math.floor(Math.sqrt(200_000 / total)))) : 1;
    const short = Math.min(W, H);
    const tintMode = p.tintMode === 'fill' ? 2 : p.tintMode === 'multiply' ? 1 : 0;
    const fc = rgba4(p.fogColor);
    const data = new Float32Array([
      ...basis.position, PROJECTION_ID[cam.projection] ?? 1,
      ...basis.right, Math.tan((Math.min(cam.projection === 'fisheye' ? 359 : 179, Math.max(1, cam.fov)) * Math.PI) / 360),
      ...basis.up, (Math.min(360, Math.max(1, cam.fov)) * Math.PI) / 180,
      ...basis.forward, Math.max(0.001, cam.orthoSize) / 2,
      short / W, short / H, cam.shift[0] * 2, cam.shift[1] * 2,
      near, far, sub, 0,
      LAYOUT[layout], cx, cy, cz,
      p.spacingX, p.spacingY, p.spacingZ, cardW,
      cardH, p.radius, rad(p.stepRotate), rad(p.cardRoll),
      al.travel * phase, Math.PI * 2 * orbit, p.alignRing ? 1 : 0, p.doubleSided ? 1 : 0,
      sheetC, sheetR, sheetC * sheetR > 1 ? (p.vary === 'random' ? 2 : 1) : 0, p.seed,
      p.hueStep / 360, p.brightnessStep, tintMode, p.colourBy === 'depth' ? 1 : 0,
      ...rgba4(p.tintA),
      ...rgba4(p.tintB),
      ...fc,
      p.fogStart, Math.max(p.fogEnd, p.fogStart + 0.01), p.fog ? 1 : 0, p.crisp ? 1 : 0,
      requested, al.travel, phase, al.blend ? 1 : 0,
      ...lightVector(p), p.ambient,
      p.cel ? 1 : 0, p.celSteps, 0, 0,
    ]);

    const mat = ctx.in.material;
    if (modelIn) return { image: await renderModelCopies({ ctx, gpu, device, data, mat, model: modelIn, W, H, unit: out.unit ?? 1, cardW, total, p }) };
    if (!src) throw new Error('3D Array: wire a Picture.');
    const pipe = await getPipe(device, mat, false);
    const image = gpu.alloc(W, H, out.unit ?? 1, 'rgba8unorm');
    const ubo = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'array-3d frame');
    device.queue.writeBuffer(ubo, 0, data);
    let byTex = pipe.groups.get(ubo);
    if (!byTex) pipe.groups.set(ubo, (byTex = new WeakMap()));
    let group = byTex.get(src.texture);
    if (!group) {
      group = device.createBindGroup({
        layout: pipe.layout,
        entries: [
          { binding: 0, resource: { buffer: ubo, size: data.byteLength } },
          { binding: 1, resource: gpu.view(src.texture) },
          { binding: 2, resource: pipe.linear },
          { binding: 3, resource: pipe.nearest },
        ],
      });
      byTex.set(src.texture, group);
    }
    const msaa = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'array-3d msaa' });
    const depth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'array-3d depth' });
    let matBuf: GPUBuffer | null = null;
    const enc = device.createCommandEncoder({ label: 'array-3d' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(image.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    rp.setPipeline(pipe.pipeline);
    rp.setBindGroup(0, group);
    if (mat && pipe.matLayout) {
      const mbuf = gpu.scratch(MATERIAL_RASTER_BYTES, GPUBufferUsage.UNIFORM, 'array-3d material frame');
      device.queue.writeBuffer(mbuf, 0, materialRasterData(mat, { light: lightVector(p), ambient: p.ambient, cel: p.cel, steps: p.celSteps, width: W, height: H }));
      rp.setBindGroup(1, materialRasterGroup(device, pipe.matLayout, mat, mbuf, pipe.linear, (t) => gpu.view(t)));
      matBuf = mbuf;
    }
    rp.draw(6 * sub * sub, total); // the one draw call
    rp.end();
    device.queue.submit([enc.finish()]);
    gpu.releaseScratchTexture(msaa);
    gpu.releaseScratchTexture(depth);
    gpu.releaseScratch(ubo);
    if (matBuf) gpu.releaseScratch(matBuf);
    return { image };
  },
});
