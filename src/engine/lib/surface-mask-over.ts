/**
 * The draw of one layer of a layered material (lib/surface-mask-parts.ts): the Physical material's model shader, changed so that it
 * reads the mask's reach from a second vertex buffer and keeps only as much of each pixel as the mask says. Only this variant is
 * changed: every other shader is the same text as without layers.
 */
import type { MaterialValue, ModelPart } from '../types';
import { physVectors, PHYS_DEFAULTS } from './gen-physical';
import { PH_WRAP_WGSL, physMapsWgsl } from './gen-phys-maps';
import { patchWgsl } from './scene-aa';
import { SURFACE_MASK_WGSL } from './surface-mask';

/** Which Height maps the border is shaped by: one pipeline per combination, so no slider ever compiles. */
export interface OverVariant {
  underHeight: boolean;
  ownHeight: boolean;
}

export const OVER_UNIFORM_BYTES = 14 * 16;
/** Sampled textures of the frame and the file's own picture, which every material draw already binds. */
const OTHER_TEXTURES = 7;

export function overVariantOf(device: GPUDevice, m: MaterialValue, under: MaterialValue): OverVariant {
  const used = Object.entries(m.maps).filter(([k, v]) => !!v && k !== 'height' && k !== 'relief').length;
  const room = (device.limits.maxSampledTexturesPerShaderStage ?? 16) - OTHER_TEXTURES - used;
  const underHeight = !!under.maps.height && !!under.phys && room >= 1;
  return { underHeight, ownHeight: underHeight && !!m.maps.height && room >= 2 };
}

export const overVariantKey = (v: OverVariant): string => `|over${v.underHeight ? 'u' : ''}${v.ownHeight ? 'o' : ''}`;

export function overExtraEntries(v: OverVariant): GPUBindGroupLayoutEntry[] {
  const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
  return [{ binding: 13, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }, ...(v.underHeight ? [texture(14)] : []), ...(v.ownHeight ? [texture(15)] : [])];
}

export function overUniformData(over: NonNullable<ModelPart['over']>, m: MaterialValue, v: OverVariant): Float32Array<ArrayBuffer> {
  const d = new Float32Array(OVER_UNIFORM_BYTES / 4);
  over.terms.slice(0, 4).forEach((t, k) => {
    d.set(t.numbers, k * 8);
    d[32 + k] = t.slot;
    d[36 + k] = t.high ? 1 : -1;
  });
  d.set([Math.min(4, over.terms.length), Math.min(1, Math.max(0, over.heightBlend)), v.underHeight ? 1 : 0, v.ownHeight ? 1 : 0], 40);
  d.set(over.under.d, 44);
  if (v.underHeight) d.set(physVectors(over.under.phys ?? PHYS_DEFAULTS).slice(24, 28), 48);
  d[52] = over.raise ?? 0;
  return d;
}

/** `wgsl` = the Physical material's model shader (lib/model-render.ts `materialDrawWgsl`, not the glass one). */
export function overShader(wgsl: string, m: MaterialValue, v: OverVariant): string {
  let out = patchWgsl(wgsl, '@location(3) col: vec4f };', '@location(3) col: vec4f, @location(4) reach: vec4f };');
  out = patchWgsl(out, '@location(9) vFire: vec3f,', '@location(9) vFire: vec3f,\n  @location(10) reach: vec4f,');
  out = patchWgsl(out, 'o.col = i.col;', 'o.col = i.col;\n  o.reach = i.reach;');
  out = patchWgsl(out, '@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {', 'fn overBase(i: VOut, front: bool) -> vec4f {');
  // the pictures' placing code is only there for a material with pictures of its own
  const maps = v.underHeight && !out.includes('fn phPlace(') ? `${PH_WRAP_WGSL}${physMapsWgsl(true, true)}` : '';
  // the height under the layer, read where that material places its pictures; the layer's own height goes against it at half weight
  const read = (tex: string, u: string) => `
    u.mD = ${u}.d; u.ph6 = ${u}.p;
    {
      let k = select(vec3f(1.0), 1.0 / size, (u32(u.ph6.w + 0.5) & 1u) == 1u);
      gWrapSize = size * k;
      gPlDx = vec3f(dot(a0, dpx), dot(a1, dpx), dot(a2, dpx)) * k;
      gPlDy = vec3f(dot(a0, dpy), dot(a1, dpy), dot(a2, dpy)) * k;
      phPlace(pl * k, nl);
      height = luma(phRead(${tex}).rgb) - 0.5;
    }`;
  const heights = v.underHeight ? `
  if (ov.info.y > 0.0) {
    var V = normalize(fr.camPos.xyz - i.wpos);
    if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
    var n = normalize(i.wnrm);
    if (i32(ins.info.y) == 1) { n = normalize(cross(dpx, dpy)); if (dot(n, V) < 0.0) { n = -n; } } else if (!front) { n = -n; }
    let nl = vec3f(dot(a0, n), dot(a1, n), dot(a2, n));
    gMeshUv = vec3f(warpUv(i).x * 2.0 - 1.0, 1.0 - warpUv(i).y * 2.0, mt.info.w);
    let tt = cross(dpy, n) * du1.x + cross(n, dpx) * du2.x;
    let bb = -(cross(dpy, n) * du1.y + cross(n, dpx) * du2.y);
    gMeshT = select(vec3f(0.0), tt / length(tt), length(tt) > 1e-12);
    gMeshB = select(vec3f(0.0), bb / length(bb), length(bb) > 1e-12);
    gUvDx = du1; gUvDy = du2;
    matSetup(fr.camRight.xyz, fr.camUp.xyz, fr.camFwd.xyz, a0, a1, a2);
    let own = UvPlace(u.mD, u.ph6);
    let under = UvPlace(ov.mD, ov.ph6);
    var height = 0.0;${read('overUnder', 'under')}
    var rise = height;${v.ownHeight ? `${read('overOwn', 'own')}
    rise -= 0.5 * height;` : ''}
    push = ov.info.y * 1.2 * rise;
  }` : '';
  // the thick edge tilts the normal before anything is lit with it
  out = patchWgsl(out, '  var S = phSurf(base.rgb, n, plP, nlP, a0);', '  if (ov.lift.x != 0.0) { n = normalize(n - gTilt); }\n  var S = phSurf(base.rgb, n, plP, nlP, a0);');
  return `${out}
${maps}
${SURFACE_MASK_WGSL}
struct OverU { n: array<vec4f, 8>, slot: vec4f, high: vec4f, info: vec4f, mD: vec4f, ph6: vec4f, lift: vec4f };
@group(2) @binding(13) var<uniform> ov: OverU;
${v.underHeight ? '@group(2) @binding(14) var overUnder: texture_2d<f32>;' : ''}
${v.ownHeight ? '@group(2) @binding(15) var overOwn: texture_2d<f32>;' : ''}
struct UvPlace { d: vec4f, p: vec4f }
/** The slope of the layer's thick edge at the pixel, in the scene's frame (0 = flat). Taken off the surface's normal. */
var<private> gTilt: vec3f;
/**
 * The thick edge of one layer: a height 0..1 that rises from the border inward over a somewhat wider stretch than the colour's soft
 * border, its slope, and the soft contact shade beside it. The noise is read at two places next to the pixel and only the reach goes
 * by derivative, so the lit rim is as fine as the pixels (derivatives of the whole mask would step in blocks of 2 x 2).
 */
fn overEdge(i: VOut, pl: vec3f, dpl1: vec3f, dpl2: vec3f, push: f32) -> vec2f {
  let dr1 = dpdx(i.reach); let dr2 = dpdy(i.reach);
  let raise = ov.lift.x;
  let across = cross(dpl1, dpl2);
  let face = across / max(length(across), 1e-20);
  let q1 = cross(dpl2, face); let q2 = cross(face, dpl1);
  let det = dot(dpl1, q1);
  if (abs(det) < 1e-20) { return vec2f(0.0); }
  var t1 = cross(face, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(face.x) > 0.7));
  t1 = normalize(t1);
  let t2 = cross(face, t1);
  let pix = max(length(dpl1), length(dpl2));
  let e = max(pix * 0.7, 1e-5);
  var h = 1.0;
  var slope = vec3f(0.0);
  var near = 1.0;
  for (var k = 0; k < i32(ov.info.x); k++) {
    let s = i32(ov.slot[k]);
    let a = ov.n[2 * k]; let b = ov.n[2 * k + 1];
    // runs are a faint film: no edge of their own to light
    if (a.x < 0.0) { near = 0.0; continue; }
    let r = i.reach[s];
    // how the reach goes along the two directions (a number per vertex: straight inside each triangle)
    let g = (dr1[s] * q1 + dr2[s] * q2) / det;
    let lift = push * ov.high[k];
    let v0 = maskValue(r, a, b, pl, lift, 0.0);
    let v1 = maskValue(r + dot(g, t1) * e, a, b, pl + t1 * e, lift, 0.0);
    let v2 = maskValue(r + dot(g, t2) * e, a, b, pl + t2 * e, lift, 0.0);
    let gv = vec2f(v1 - v0, v2 - v0) / e;
    let steep = length(gv);
    let half = abs(a.y);
    let start = a.x - half;
    // at least a few pixels wide, and no steeper than the edge is high
    let wide = clamp(steep * max(4.0 * pix, 2.0 * abs(raise)), 2.0 * half + 0.05, 0.9);
    let inverted = b.w < 0.0;
    let into = select(v0 - start, a.x + half - v0, inverted);
    let u = clamp(into / wide, 0.0, 1.0);
    // rounded: steepest at the very edge, level further in
    let hk = u * (2.0 - u);
    var dk = 2.0 * (1.0 - u) / wide;
    if (into <= 0.0) { dk = 0.0; }
    if (inverted) { dk = -dk; }
    slope = slope * hk + (t1 * gv.x + t2 * gv.y) * (dk * h);
    h *= hk;
    // the shade reaches this far out from the border (in the mask's own units, never down to where the reach ends)
    let far = clamp(steep * max(5.0 * pix, 2.5 * abs(raise)), 0.02, max(0.02, a.x * 0.8));
    let off = select(a.x - v0, v0 - a.x, inverted);
    near *= clamp(1.0 - off / far, 0.0, 1.0);
  }
  let size = min(1.0, abs(raise) / 0.004);
  var tilt = slope * raise;
  let len = length(tilt);
  if (len > 1.1) { tilt *= 1.1 / len; }
  gTilt = tilt;
  // above 0: a shade on what lies beside the layer. Below 0: the layer lies in the shade of the edge round it
  if (raise > 0.0) { return vec2f(0.45 * size * near * near, 0.0); }
  return vec2f(0.0, 0.4 * size * (1.0 - h));
}

/** How much of this layer is at the pixel, the contact shade beside it and the shade on it. The place is in the part's own frame, in scene units. */
fn overMask(i: VOut, front: bool) -> vec3f {
  let ins = insts[i.inst];
  let dpx = dpdx(i.wpos); let dpy = dpdy(i.wpos);
  let du1 = dpdx(i.uv); let du2 = dpdy(i.uv);
  let c0 = ins.model[0].xyz; let c1 = ins.model[1].xyz; let c2 = ins.model[2].xyz;
  let size = max(vec3f(length(c0), length(c1), length(c2)), vec3f(1e-6));
  let a0 = c0 / size.x; let a1 = c1 / size.y; let a2 = c2 / size.z;
  let rel = i.wpos - ins.model[3].xyz;
  let pl = vec3f(dot(a0, rel), dot(a1, rel), dot(a2, rel));
  var push = 0.0;${heights}
  var m = 1.0;
  for (var k = 0; k < i32(ov.info.x); k++) {
    m *= maskAmount(i.reach[i32(ov.slot[k])], ov.n[2 * k], ov.n[2 * k + 1], pl, push * ov.high[k]);
  }
  var shade = vec2f(0.0);
  if (ov.lift.x != 0.0) {
    shade = overEdge(i, pl, vec3f(dot(a0, dpx), dot(a1, dpx), dot(a2, dpx)), vec3f(dot(a0, dpy), dot(a1, dpy), dot(a2, dpy)), push);
    // (worked out along the part's own axes: turned into the scene's)
    gTilt = a0 * gTilt.x + a1 * gTilt.y + a2 * gTilt.z;
  }
  return vec3f(m, shade);
}
@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let o = overMask(i, front);
  let m = o.x;
  let beside = o.y * (1.0 - m);
  if (m < 1.0 / 512.0 && beside < 1.0 / 512.0) { discard; }
  var c = overBase(i, front) * m;
  if (ov.lift.x == 0.0) { return c; }
  c = vec4f(c.rgb * (1.0 - o.z), c.a);
  // premultiplied: black laid over the picture so far, where the layer itself is not
  return vec4f(c.rgb, c.a + (1.0 - c.a) * beside);
}
`;
}
