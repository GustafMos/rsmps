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

export const OVER_UNIFORM_BYTES = 13 * 16;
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
  return `${out}
${maps}
${SURFACE_MASK_WGSL}
struct OverU { n: array<vec4f, 8>, slot: vec4f, high: vec4f, info: vec4f, mD: vec4f, ph6: vec4f };
@group(2) @binding(13) var<uniform> ov: OverU;
${v.underHeight ? '@group(2) @binding(14) var overUnder: texture_2d<f32>;' : ''}
${v.ownHeight ? '@group(2) @binding(15) var overOwn: texture_2d<f32>;' : ''}
struct UvPlace { d: vec4f, p: vec4f }
/** How much of this layer is at the pixel. The place is in the part's own frame, in scene units. */
fn overMask(i: VOut, front: bool) -> f32 {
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
  return m;
}
@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let m = overMask(i, front);
  if (m < 1.0 / 512.0) { discard; }
  return overBase(i, front) * m;
}
`;
}
