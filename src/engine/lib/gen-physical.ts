/**
 * The physical material (Material "Physical"): the one WGSL text of its surface model, shared by the normal picture (lib/gen-material.ts,
 * lib/model-render.ts) and the raytraced one (lib/raytrace/rt-wgsl.ts). Pure functions over `Phys`, linear light, no bindings.
 *
 * Layers, outermost first: coat (GGX) -> sheen (Charlie + Neubelt) -> specular (anisotropic GGX, height-correlated Smith, with
 * multiple scattering put back; a thin film replaces its Fresnel term) -> diffuse. Transmission takes the diffuse's place (the
 * renderers handle what is behind). Directions are LOCAL to the shading frame (`PhF`): z = normal, x = tangent.
 */
import type { MaterialPhys } from '../types';

export const PHYS_DEFAULTS: MaterialPhys = {
  ior: 1.5, specularLevel: 0.5, specularTint: [1, 1, 1], anisotropy: 0, anisotropyAngle: 0,
  transmission: 0, absorbColor: [1, 1, 1], absorbDepth: 1,
  subsurface: 0, subsurfaceRadius: [1, 0.35, 0.2], subsurfaceScale: 0.1,
  coat: 0, coatRoughness: 0.05, coatIor: 1.5, coatTint: [1, 1, 1],
  sheen: 0, sheenRoughness: 0.3, sheenTint: [1, 1, 1],
  filmThickness: 0, filmIor: 1.33,
};

/** The placement of the pictures as one number: frame + 2 x place + 8 x grain. */
export function physPlaceCode(p: MaterialPhys): number {
  return (p.mapFrame === 'object' ? 1 : 0) + 2 * Math.max(0, ['box', 'uv', 'front', 'wrap'].indexOf(p.mapPlace === 'fit' ? 'wrap' : (p.mapPlace ?? 'box'))) + 8 * Math.max(0, ['x', 'y', 'z'].indexOf(p.mapGrain ?? 'x'));
}

const clamp = (v: number, lo: number, hi: number): number => (v > lo ? (v < hi ? v : hi) : lo);
export const physLinear = (c: number): number => {
  const x = clamp(c, 0, 1);
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const lin3 = (c: readonly number[]): [number, number, number] => [physLinear(c[0]), physLinear(c[1]), physLinear(c[2])];

/** Absorption per scene unit (linear rgb): after `absorbDepth` units white light has become `absorbColor`. */
export function physSigma(p: MaterialPhys): [number, number, number] {
  const depth = Math.max(0.001, p.absorbDepth);
  return lin3(p.absorbColor).map((c) => -Math.log(clamp(c, 0.001, 1)) / depth || 0) as [number, number, number];
}

/**
 * The numbers as eight vec4 with the colours linearised: the uniforms ph0..ph7 of the normal picture. The first seven are the
 * extended part of a raytraced material record (the eighth, the absorption, goes into its `second`).
 */
export function physVectors(p: MaterialPhys): number[] {
  return [
    clamp(p.ior, 1, 3), clamp(p.specularLevel, 0, 1), clamp(p.anisotropy, 0, 1), (p.anisotropyAngle * Math.PI) / 180,
    ...lin3(p.specularTint), clamp(p.transmission, 0, 1),
    clamp(p.coat, 0, 1), clamp(p.coatRoughness, 0, 1), clamp(p.coatIor, 1, 3), clamp(p.filmThickness, 0, 1500),
    ...lin3(p.coatTint), clamp(p.filmIor, 1, 3),
    ...lin3(p.sheenTint), clamp(p.sheen, 0, 1),
    // the radius is a length per channel, not a colour: used as it is
    clamp(p.subsurfaceRadius[0], 0, 1), clamp(p.subsurfaceRadius[1], 0, 1), clamp(p.subsurfaceRadius[2], 0, 1), clamp(p.subsurface, 0, 1),
    clamp(p.sheenRoughness, 0.1, 1), clamp(p.subsurfaceScale, 0, 2), ((p.mapTurn ?? 0) * Math.PI) / 180, physPlaceCode(p),
    ...physSigma(p), p.edgeRound ?? 0,
  ];
}
export const PHYS_VEC4 = 8;

/** Which lobes a material has: the structure of its shader (numbers are uniforms). A setting painted by a picture has its lobe. */
export function physLobes(p: MaterialPhys): string {
  const on = (k: 'anisotropy' | 'coat' | 'sheen' | 'transmission' | 'subsurface') => p[k] > 0 || !!p.wired?.includes(k);
  return `${on('anisotropy') ? 'a' : ''}${on('coat') ? 'c' : ''}${on('sheen') ? 's' : ''}${p.filmThickness > 0 ? 'f' : ''}${on('transmission') ? 't' : ''}${on('subsurface') ? 'u' : ''}`;
}

/** Which optional lobes the text is built with (all, unless a shader knows its material has fewer). */
export interface PhysHas {
  coat: boolean;
  sheen: boolean;
  film: boolean;
  /** An anisotropic highlight takes more samples of the surroundings (normal picture). */
  aniso: boolean;
}

/**
 * Directional albedo tables, 16 x 16, computed numerically for these very lobes: x = sqrt(cos of the view), y = roughness.
 * .x = GGX (height-correlated Smith) with F = 1, .y = its share weighted by (1 - v.h)^5, .z = the sheen lobe.
 */
const TABLE = `
  // roughness 0.000
  0.9192 0.8824 3.9055, 0.9216 0.8876 3.591, 0.993 0.9039 2.8033, 0.999 0.813 2.0059, 0.9998 0.6906 1.3143, 0.9999 0.5545 0.7791, 1 0.418 0.4097, 1 0.2928 0.1858, 1 0.1876 0.0698, 1 0.1074 0.0206, 1 0.0529 0.0044, 1 0.0211 0.0006, 1 0.006 0, 1 0.001 0, 1 0 0, 1 0 0,
  // roughness 0.067
  0.957 0.8778 3.9055, 0.8923 0.8285 3.591, 0.9649 0.8663 2.8033, 0.9932 0.8029 2.0059, 0.9979 0.6867 1.3143, 0.9993 0.5529 0.7791, 0.9998 0.4173 0.4097, 0.9999 0.2925 0.1858, 0.9999 0.1875 0.0698, 1 0.1074 0.0206, 1 0.053 0.0044, 1 0.0211 0.0006, 1 0.0061 0, 1 0.001 0, 1 0 0, 1 0 0,
  // roughness 0.133
  0.9885 0.7563 2.9636, 0.9526 0.736 2.7731, 0.8918 0.6969 2.281, 0.922 0.6855 1.7561, 0.9645 0.6306 1.2684, 0.9844 0.5268 0.8545, 0.9929 0.4055 0.5311, 0.9962 0.2874 0.2997, 0.9976 0.1857 0.1502, 0.9988 0.1072 0.0647, 0.9992 0.0533 0.0228, 0.9993 0.0214 0.0061, 0.9996 0.0063 0.0011, 0.9997 0.001 0.0001, 0.9997 0 0, 0.9998 0 0,
  // roughness 0.200
  0.9948 0.6097 2.0206, 0.977 0.6015 1.9262, 0.9239 0.5739 1.6745, 0.8905 0.5435 1.3913, 0.9044 0.5099 1.1094, 0.9372 0.4515 0.8477, 0.9634 0.3656 0.6179, 0.9787 0.2686 0.4264, 0.987 0.1782 0.2756, 0.9919 0.1052 0.1644, 0.9944 0.0535 0.0884, 0.996 0.0222 0.0414, 0.9968 0.0067 0.0159, 0.9976 0.0012 0.0044, 0.9981 0.0001 0.0007, 0.9982 0 0,
  // roughness 0.267
  0.9967 0.4778 1.554, 0.9859 0.4731 1.4959, 0.9497 0.4556 1.3387, 0.9089 0.429 1.1572, 0.8876 0.3963 0.9706, 0.8945 0.3551 0.7899, 0.9176 0.2995 0.6221, 0.942 0.2314 0.4722, 0.9608 0.161 0.3432, 0.9733 0.099 0.2366, 0.9814 0.0526 0.1526, 0.9864 0.0229 0.0901, 0.9896 0.0075 0.0469, 0.9917 0.0016 0.0201, 0.9934 0.0002 0.0059, 0.9943 0 0.0004,
  // roughness 0.333
  0.9974 0.3691 1.2794, 0.9895 0.3657 1.239, 0.9631 0.353 1.1286, 0.9282 0.3323 0.9996, 0.897 0.3048 0.8646, 0.8814 0.2714 0.7306, 0.8848 0.2315 0.6025, 0.901 0.1847 0.4835, 0.9215 0.1345 0.3759, 0.9403 0.0873 0.2813, 0.955 0.0491 0.2006, 0.9661 0.0229 0.1344, 0.9736 0.0083 0.0824, 0.9788 0.002 0.0441, 0.9826 0.0003 0.0183, 0.9853 0 0.0034,
  // roughness 0.400
  0.9976 0.2836 1.1012, 0.9909 0.2808 1.0706, 0.9691 0.2707 0.9869, 0.9392 0.2542 0.8884, 0.9079 0.2321 0.7842, 0.8829 0.2054 0.6796, 0.8703 0.1749 0.5777, 0.8714 0.1412 0.4807, 0.8828 0.1059 0.3904, 0.8993 0.0719 0.3079, 0.9167 0.0429 0.234, 0.9322 0.0216 0.1696, 0.9449 0.0086 0.115, 0.9547 0.0024 0.0704, 0.9621 0.0004 0.0359, 0.9677 0 0.0112,
  // roughness 0.467
  0.9975 0.2183 0.9779, 0.9911 0.2159 0.9534, 0.9709 0.2075 0.8863, 0.9435 0.194 0.807, 0.9132 0.1761 0.7228, 0.885 0.1549 0.6375, 0.8637 0.1313 0.5535, 0.8523 0.1061 0.4725, 0.8515 0.0807 0.3955, 0.8592 0.0564 0.3234, 0.8723 0.0352 0.2569, 0.8876 0.0189 0.1965, 0.9027 0.0083 0.1426, 0.9164 0.0027 0.0957, 0.9278 0.0005 0.0559, 0.9372 0 0.0237,
  // roughness 0.533
  0.9972 0.1692 0.8886, 0.9905 0.1673 0.8681, 0.97 0.1601 0.812, 0.9428 0.1487 0.7457, 0.9125 0.1341 0.675, 0.8825 0.1171 0.6032, 0.8563 0.0986 0.532, 0.8367 0.0794 0.4626, 0.8253 0.0606 0.3959, 0.8225 0.043 0.3324, 0.827 0.0277 0.2726, 0.8368 0.0157 0.2167, 0.8497 0.0074 0.1652, 0.8637 0.0026 0.1183, 0.8774 0.0006 0.0762, 0.8899 0 0.0393,
  // roughness 0.600
  0.9968 0.1329 0.8218, 0.9893 0.1311 0.8041, 0.9672 0.1248 0.7556, 0.9383 0.1151 0.6984, 0.9064 0.1029 0.6374, 0.8743 0.0891 0.5752, 0.8444 0.0744 0.5134, 0.8189 0.0596 0.4528, 0.7995 0.0454 0.3941, 0.7872 0.0324 0.3375, 0.7821 0.0213 0.2835, 0.7833 0.0125 0.2321, 0.7897 0.0062 0.1835, 0.7996 0.0024 0.1379, 0.8116 0.0006 0.0955, 0.8245 0 0.0563,
  // roughness 0.667
  0.9963 0.1061 0.7705, 0.9877 0.1044 0.7548, 0.963 0.0988 0.7119, 0.931 0.0902 0.6613, 0.8962 0.0799 0.6074, 0.8609 0.0685 0.5524, 0.827 0.0566 0.4976, 0.7966 0.045 0.4437, 0.7707 0.0341 0.3912, 0.7504 0.0244 0.3403, 0.7361 0.0161 0.2911, 0.728 0.0097 0.2438, 0.7254 0.005 0.1983, 0.7278 0.0021 0.1548, 0.7339 0.0006 0.1131, 0.743 0 0.0734,
  // roughness 0.733
  0.9957 0.0863 0.7302, 0.9858 0.0848 0.7161, 0.9575 0.0796 0.6773, 0.9216 0.0719 0.6316, 0.8826 0.0629 0.5831, 0.843 0.0533 0.5335, 0.8047 0.0436 0.4842, 0.7692 0.0343 0.4355, 0.7374 0.0258 0.388, 0.7101 0.0183 0.3417, 0.6879 0.0122 0.2966, 0.6709 0.0074 0.2529, 0.659 0.0039 0.2104, 0.652 0.0017 0.1691, 0.6495 0.0005 0.1288, 0.6508 0 0.0896,
  // roughness 0.800
  0.995 0.0716 0.6981, 0.9837 0.0702 0.6851, 0.9512 0.0653 0.6495, 0.9104 0.0582 0.6077, 0.8664 0.0503 0.5632, 0.8216 0.0421 0.5179, 0.7782 0.034 0.4728, 0.7373 0.0264 0.4283, 0.6998 0.0196 0.3848, 0.6662 0.0139 0.3422, 0.6369 0.0092 0.3007, 0.612 0.0056 0.2601, 0.5915 0.003 0.2203, 0.5754 0.0014 0.1813, 0.5634 0.0004 0.1428, 0.5552 0 0.1046,
  // roughness 0.867
  0.9943 0.0608 0.6721, 0.9813 0.0593 0.6599, 0.9441 0.0545 0.6268, 0.8979 0.048 0.588, 0.848 0.0409 0.5468, 0.7977 0.0337 0.5049, 0.7485 0.0268 0.4631, 0.7019 0.0205 0.422, 0.6587 0.0151 0.3817, 0.6192 0.0105 0.3422, 0.5837 0.0069 0.3036, 0.5521 0.0042 0.2658, 0.5245 0.0023 0.2285, 0.5005 0.0011 0.1917, 0.4801 0.0004 0.155, 0.4631 0 0.1183,
  // roughness 0.933
  0.9936 0.0527 0.6507, 0.9786 0.0512 0.6393, 0.9364 0.0464 0.6081, 0.8842 0.0402 0.5717, 0.8281 0.0337 0.5331, 0.7716 0.0273 0.4939, 0.7165 0.0214 0.4549, 0.6642 0.0161 0.4165, 0.6155 0.0117 0.3789, 0.5706 0.0081 0.342, 0.5296 0.0053 0.3059, 0.4926 0.0032 0.2704, 0.4594 0.0018 0.2354, 0.4295 0.0008 0.2005, 0.403 0.0003 0.1657, 0.3794 0 0.1305,
  // roughness 1.000
  0.9928 0.0465 0.6329, 0.9758 0.045 0.6221, 0.9281 0.0402 0.5926, 0.8697 0.0343 0.5581, 0.8071 0.0282 0.5216, 0.7441 0.0224 0.4846, 0.683 0.0173 0.4479, 0.6252 0.0128 0.4117, 0.5712 0.0091 0.3763, 0.5215 0.0062 0.3416, 0.4762 0.004 0.3076, 0.435 0.0024 0.2742, 0.3978 0.0013 0.2411, 0.3642 0.0006 0.2082, 0.334 0.0002 0.175, 0.3069 0 0.1415,
`;
const tableWgsl = (): string => {
  const rows = TABLE.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
  const cells = rows.join(' ').split(',').map((c) => c.trim()).filter(Boolean);
  return `const PH_TAB = array<vec3<f32>, ${cells.length}>(${cells.map((c) => `vec3<f32>(${c.split(' ').join(', ')})`).join(', ')});`;
};

/** The shared text. Needs `PI` and `TAU`. */
export function physWgsl(has: PhysHas = { coat: true, sheen: true, film: true, aniso: true }): string {
  return /* wgsl */ `
struct Phys {
  base: vec3<f32>, metal: f32,
  specTint: vec3<f32>, rough: f32,
  coatTint: vec3<f32>, ior: f32,
  sheenTint: vec3<f32>, spec: f32,
  sssRadius: vec3<f32>, aniso: f32,
  angle: f32, trans: f32, coat: f32, coatRough: f32,
  coatIor: f32, film: f32, filmIor: f32, sheen: f32,
  sheenRough: f32, sss: f32, sssScale: f32,
}
struct PhF { t: vec3<f32>, b: vec3<f32>, n: vec3<f32> }
struct PhSmp { l: vec3<f32>, sharp: bool }
const PH_COAT: bool = ${has.coat};
const PH_SHEEN: bool = ${has.sheen};
const PH_FILM: bool = ${has.film};
/** Directions of the surroundings per pixel (normal picture): a phone cannot take many, the mip blur covers the gaps. */
const PH_SAMPLES: i32 = ${has.aniso ? 32 : 16};
/** A lobe this smooth or smoother is not asked for the light of a disc or a sky table in the raytracer: its own rays find them. */
const PH_SHARP: f32 = 0.1;
${tableWgsl()}

fn phUnpack(base: vec3<f32>, metal: f32, rough: f32, p0: vec4<f32>, p1: vec4<f32>, p2: vec4<f32>, p3: vec4<f32>, p4: vec4<f32>, p5: vec4<f32>, p6: vec4<f32>) -> Phys {
  var P: Phys;
  P.base = base;
  P.metal = clamp(metal, 0.0, 1.0);
  P.rough = clamp(rough, 0.0, 1.0);
  P.ior = p0.x; P.spec = p0.y; P.aniso = p0.z; P.angle = p0.w;
  P.specTint = p1.rgb; P.trans = p1.w;
  P.coat = p2.x; P.coatRough = p2.y; P.coatIor = p2.z; P.film = p2.w;
  P.coatTint = p3.rgb; P.filmIor = p3.w;
  P.sheenTint = p4.rgb; P.sheen = p4.w;
  P.sssRadius = p5.rgb; P.sss = p5.w;
  P.sheenRough = p6.x; P.sssScale = p6.y;
  return P;
}

/** The shading frame: the tangent is the hint laid into the surface (Y where that vanishes), turned by the angle. */
fn phFrame(n: vec3<f32>, hint: vec3<f32>, angle: f32) -> PhF {
  var t = hint - n * dot(n, hint);
  if (!(dot(t, t) > 1e-4)) { t = vec3<f32>(0.0, 1.0, 0.0) - n * n.y; }
  if (!(dot(t, t) > 1e-8)) { t = vec3<f32>(1.0, 0.0, 0.0) - n * n.x; }
  t = normalize(t);
  t = t * cos(angle) + cross(n, t) * sin(angle);
  return PhF(t, cross(n, t), n);
}
/**
 * How much of the brushing holds here (1 = all). A direction laid over a closed shape must run together somewhere (as hair does at a crown):
 * towards the two spots that face the hint, the highlight goes over to a round one instead of pinching to a point.
 */
fn phHold(n: vec3<f32>, hint: vec3<f32>) -> f32 { return smoothstep(0.1, 0.8, length(hint - n * dot(n, hint))); }
/** World direction -> local; a view from just under the shading normal (a bent normal) is lifted to the horizon. */
fn phLocal(F: PhF, d: vec3<f32>) -> vec3<f32> { return vec3<f32>(dot(d, F.t), dot(d, F.b), dot(d, F.n)); }
fn phView(F: PhF, d: vec3<f32>) -> vec3<f32> {
  var v = phLocal(F, d);
  v.z = max(v.z, 1e-3);
  return v / max(length(v), 1e-6);
}
fn phWorld(F: PhF, l: vec3<f32>) -> vec3<f32> { return F.t * l.x + F.b * l.y + F.n * l.z; }

fn phMax3(c: vec3<f32>) -> f32 { return max(c.x, max(c.y, c.z)); }
fn phLum(c: vec3<f32>) -> f32 { return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)); }
fn phPow5(x: f32) -> f32 { let y = clamp(x, 0.0, 1.0); let y2 = y * y; return y2 * y2 * y; }

fn phAlpha(rough: f32, aniso: f32) -> vec2<f32> {
  let a = max(rough * rough, 0.002);
  let k = sqrt(1.0 - 0.9 * aniso);
  return vec2<f32>(a / k, a * k);
}
fn phD(h: vec3<f32>, a: vec2<f32>) -> f32 {
  let e = vec3<f32>(h.x / a.x, h.y / a.y, h.z);
  let d = dot(e, e);
  return 1.0 / (PI * a.x * a.y * d * d);
}
fn phLambda(v: vec3<f32>, a: vec2<f32>) -> f32 {
  let z = max(abs(v.z), 1e-4);
  return (sqrt(1.0 + (a.x * a.x * v.x * v.x + a.y * a.y * v.y * v.y) / (z * z)) - 1.0) * 0.5;
}
/** Height-correlated Smith visibility: includes the 1 / (4 NoL NoV). */
fn phV(v: vec3<f32>, l: vec3<f32>, a: vec2<f32>) -> f32 {
  let gv = l.z * length(vec3<f32>(a.x * v.x, a.y * v.y, v.z));
  let gl = v.z * length(vec3<f32>(a.x * l.x, a.y * l.y, l.z));
  return 0.5 / max(gv + gl, 1e-7);
}

/** Bilinear read of the albedo tables. */
fn phTab(mu: f32, rough: f32) -> vec3<f32> {
  let x = sqrt(clamp(mu, 0.0, 1.0)) * 15.0;
  let y = clamp(rough, 0.0, 1.0) * 15.0;
  let i = min(u32(x), 14u);
  let j = min(u32(y), 14u);
  let f = vec2<f32>(x - f32(i), y - f32(j));
  let k = j * 16u + i;
  return mix(mix(PH_TAB[k], PH_TAB[k + 1u], f.x), mix(PH_TAB[k + 16u], PH_TAB[k + 17u], f.x), f.y);
}

fn phF0d(P: Phys) -> vec3<f32> {
  let r = (P.ior - 1.0) / (P.ior + 1.0);
  return min(vec3<f32>(r * r * 2.0 * P.spec) * P.specTint, vec3<f32>(1.0));
}
fn phF90d(P: Phys) -> f32 { return min(1.0, 2.0 * P.spec); }
fn phF0c(P: Phys) -> f32 { let r = (P.coatIor - 1.0) / (P.coatIor + 1.0); return r * r; }
fn phFc(P: Phys, c: f32) -> f32 { let f0 = phF0c(P); return f0 + (1.0 - f0) * phPow5(1.0 - c); }

// ---- thin film: the RGB interference approximation of Belcour and Barla, as in the Khronos iridescence extension
fn phSens(opd: f32, shift: vec3<f32>) -> vec3<f32> {
  let phase = TAU * opd * 1.0e-9;
  let val = vec3<f32>(5.4856e-13, 4.4201e-13, 5.2481e-13);
  let pos = vec3<f32>(1.6810e+06, 1.7953e+06, 2.2084e+06);
  let vr = vec3<f32>(4.3278e+09, 9.3046e+09, 6.6121e+09);
  var xyz = val * sqrt(TAU * vr) * cos(pos * phase + shift) * exp(-(phase * phase) * vr);
  xyz.x = xyz.x + 9.7470e-14 * sqrt(TAU * 4.5282e+09) * cos(2.2399e+06 * phase + shift.x) * exp(-4.5282e+09 * phase * phase);
  xyz = xyz / 1.0685e-7;
  return mat3x3<f32>(vec3<f32>(3.2404542, -0.9692660, 0.0556434), vec3<f32>(-1.5371385, 1.8760108, -0.2040259), vec3<f32>(-0.4985314, 0.0415560, 1.0572252)) * xyz;
}
fn phFilm(P: Phys, cos1: f32, f0: vec3<f32>) -> vec3<f32> {
  let nf = mix(1.0, P.filmIor, smoothstep(0.0, 30.0, P.film));
  let s2 = (1.0 - cos1 * cos1) / (nf * nf);
  let c2 = sqrt(max(1.0 - s2, 0.0));
  let r0 = (nf - 1.0) / (nf + 1.0);
  let R12 = r0 * r0 + (1.0 - r0 * r0) * phPow5(1.0 - cos1);
  let T121 = 1.0 - R12;
  let q = sqrt(clamp(f0, vec3<f32>(0.0), vec3<f32>(0.999)));
  let nb = (vec3<f32>(1.0) + q) / (vec3<f32>(1.0) - q);
  let r1 = (nb - vec3<f32>(nf)) / (nb + vec3<f32>(nf));
  let R23 = r1 * r1 + (vec3<f32>(1.0) - r1 * r1) * phPow5(1.0 - c2);
  let phi = vec3<f32>(select(0.0, PI, nf >= 1.0)) + select(vec3<f32>(0.0), vec3<f32>(PI), nb < vec3<f32>(nf));
  let opd = 2.0 * nf * P.film * c2;
  let R123 = clamp(R12 * R23, vec3<f32>(1e-5), vec3<f32>(0.9999));
  let Rs = T121 * T121 * R23 / (vec3<f32>(1.0) - R123);
  var I = vec3<f32>(R12) + Rs;
  var Cm = Rs - vec3<f32>(T121);
  for (var m = 1; m <= 2; m = m + 1) {
    Cm = Cm * sqrt(R123);
    I = I + Cm * 2.0 * phSens(f32(m) * opd, f32(m) * phi);
  }
  return clamp(I, vec3<f32>(0.0), vec3<f32>(1.0));
}

/** Fresnel of the dielectric and of the metal part at this angle. */
fn phFd(P: Phys, c: f32) -> vec3<f32> {
  if (PH_FILM && P.film > 0.0) { return phFilm(P, c, phF0d(P)) * phF90d(P); }
  let f0 = phF0d(P);
  return f0 + (vec3<f32>(phF90d(P)) - f0) * phPow5(1.0 - c);
}
fn phFm(P: Phys, c: f32) -> vec3<f32> {
  if (PH_FILM && P.film > 0.0) { return phFilm(P, c, P.base); }
  return mix(P.base, P.specTint, phPow5(1.0 - c));
}
fn phF(P: Phys, c: f32) -> vec3<f32> { return mix(phFd(P, c), phFm(P, c), P.metal); }
fn phF0mix(P: Phys) -> vec3<f32> { return mix(phF0d(P), P.base, P.metal); }

/** Directional albedo of the dielectric highlight: what the diffuse (or the transmission) below does not get. */
fn phEspecD(P: Phys, nov: f32) -> vec3<f32> {
  let tab = phTab(nov, P.rough);
  let ess = max(tab.x, 0.05);
  var f0 = phF0d(P);
  var f90 = phF90d(P);
  if (PH_FILM && P.film > 0.0) { f0 = phFilm(P, nov, f0) * f90; }
  return min((f0 * (ess - tab.y) + vec3<f32>(f90 * tab.y)) * (vec3<f32>(1.0) + f0 * (1.0 / ess - 1.0)), vec3<f32>(1.0));
}
/** What the coat lets through to everything below. */
fn phUnder(P: Phys, nov: f32) -> vec3<f32> {
  if (!PH_COAT || P.coat <= 0.0) { return vec3<f32>(1.0); }
  return (1.0 - P.coat * phFc(P, nov)) * mix(vec3<f32>(1.0), P.coatTint, P.coat);
}
/** The share of light the sheen takes from what is below it. */
fn phSheenE(P: Phys, nov: f32) -> f32 {
  if (!PH_SHEEN || P.sheen <= 0.0) { return 0.0; }
  return P.sheen * phMax3(P.sheenTint) * min(phTab(nov, P.sheenRough).z, 1.0);
}
/** Diffuse albedo as seen from this angle, layers above already taken off. */
fn phDiffW(P: Phys, nov: f32) -> vec3<f32> {
  return phUnder(P, nov) * (1.0 - phSheenE(P, nov)) * P.base * (1.0 - P.metal) * (1.0 - P.trans) * (vec3<f32>(1.0) - phEspecD(P, nov));
}

/** Everything but the diffuse. sharp = false leaves out the lobes of roughness <= PH_SHARP. */
fn phGloss(P: Phys, v: vec3<f32>, l: vec3<f32>, sharp: bool) -> vec3<f32> {
  if (!(l.z > 0.0)) { return vec3<f32>(0.0); }
  let h = normalize(v + l);
  let vh = clamp(dot(v, h), 0.0, 1.0);
  var coat = vec3<f32>(0.0);
  if (PH_COAT && P.coat > 0.0 && (sharp || P.coatRough > PH_SHARP)) {
    let a = phAlpha(P.coatRough, 0.0);
    let ess = max(phTab(v.z, P.coatRough).x, 0.05);
    coat = vec3<f32>(P.coat * phFc(P, vh) * phD(h, a) * phV(v, l, a) * (1.0 + phF0c(P) * (1.0 / ess - 1.0)));
  }
  var sheen = vec3<f32>(0.0);
  if (PH_SHEEN && P.sheen > 0.0) {
    let a = max(P.sheenRough * P.sheenRough, 0.01);
    let s2 = max(1.0 - h.z * h.z, 0.0);
    let D = (2.0 + 1.0 / a) * pow(s2, 0.5 / a) / TAU;
    let vis = 1.0 / max(4.0 * (l.z + v.z - l.z * v.z), 1e-4);
    sheen = P.sheen * P.sheenTint * (D * vis / max(phTab(v.z, P.sheenRough).z, 1.0));
  }
  var spec = vec3<f32>(0.0);
  if (sharp || P.rough > PH_SHARP) {
    let a = phAlpha(P.rough, P.aniso);
    let ess = max(phTab(v.z, P.rough).x, 0.05);
    spec = phF(P, vh) * (vec3<f32>(1.0) + phF0mix(P) * (1.0 / ess - 1.0)) * (phD(h, a) * phV(v, l, a));
  }
  return coat + phUnder(P, v.z) * (sheen + (1.0 - phSheenE(P, v.z)) * spec);
}
/** The BSDF of the reflecting side (not times the cosine). */
fn phEval(P: Phys, v: vec3<f32>, l: vec3<f32>, sharp: bool) -> vec3<f32> {
  if (!(l.z > 0.0)) { return vec3<f32>(0.0); }
  return phGloss(P, v, l, sharp) + phDiffW(P, v.z) / PI;
}

// ---------------------------------------------------------------- sampling
/** A micro facet seen from v (Heitz: the visible normals of GGX). */
fn phVndf(v: vec3<f32>, a: vec2<f32>, u1: f32, u2: f32) -> vec3<f32> {
  let vh = normalize(vec3<f32>(a.x * v.x, a.y * v.y, v.z));
  let l2 = vh.x * vh.x + vh.y * vh.y;
  var t1 = vec3<f32>(1.0, 0.0, 0.0);
  if (l2 > 1e-12) { t1 = vec3<f32>(-vh.y, vh.x, 0.0) * inverseSqrt(l2); }
  let t2 = cross(vh, t1);
  let r = sqrt(u1);
  let ph = TAU * u2;
  let p1 = r * cos(ph);
  let s = 0.5 * (1.0 + vh.z);
  let p2 = (1.0 - s) * sqrt(max(1.0 - p1 * p1, 0.0)) + s * r * sin(ph);
  let n = t1 * p1 + t2 * p2 + vh * sqrt(max(1.0 - p1 * p1 - p2 * p2, 0.0));
  return normalize(vec3<f32>(a.x * n.x, a.y * n.y, max(n.z, 1e-6)));
}
/** The turn (0..1) that makes phVndf's u2 start at the direction \`across\` (in the surface plane) instead of at the view's own side. */
fn phTurn(v: vec3<f32>, a: vec2<f32>, across: vec2<f32>) -> f32 {
  let h = vec2<f32>(a.x * v.x, a.y * v.y);
  let l = length(h);
  if (!(l > 1e-6) || !(dot(across, across) > 1e-8)) { return 0.0; }
  return atan2(-dot(across, h), dot(across, vec2<f32>(-h.y, h.x))) / TAU;
}
/** Density of the direction l = v mirrored in a phVndf facet. */
fn phVndfPdf(v: vec3<f32>, l: vec3<f32>, a: vec2<f32>) -> f32 {
  let h = normalize(v + l);
  return phD(h, a) / ((1.0 + phLambda(v, a)) * 4.0 * max(v.z, 1e-4));
}
/** How often each lobe is picked (coat, sheen, specular, diffuse): by the energy it sends back. */
fn phWeights(P: Phys, v: vec3<f32>) -> vec4<f32> {
  var w = vec4<f32>(0.0);
  if (PH_COAT && P.coat > 0.0) { w.x = P.coat * phFc(P, v.z); }
  let under = phLum(phUnder(P, v.z));
  let se = phSheenE(P, v.z);
  w.y = se * under;
  w.z = phLum(mix(phEspecD(P, v.z), phFm(P, v.z), P.metal)) * under * (1.0 - se);
  w.w = phLum(phDiffW(P, v.z));
  let total = w.x + w.y + w.z + w.w;
  if (!(total > 1e-6)) { return vec4<f32>(0.0, 0.0, 0.0, 1.0); }
  // no lobe that exists is picked too rarely to be found
  w = select(vec4<f32>(0.0), max(w, vec4<f32>(0.08 * total)), w > vec4<f32>(1e-6));
  return w / (w.x + w.y + w.z + w.w);
}
fn phPdf(P: Phys, v: vec3<f32>, l: vec3<f32>) -> f32 {
  if (!(l.z > 0.0)) { return 0.0; }
  let w = phWeights(P, v);
  var pdf = (w.y + w.w) * l.z / PI;
  if (w.x > 0.0) { pdf = pdf + w.x * phVndfPdf(v, l, phAlpha(P.coatRough, 0.0)); }
  if (w.z > 0.0) { pdf = pdf + w.z * phVndfPdf(v, l, phAlpha(P.rough, P.aniso)); }
  return pdf;
}
/** A direction from three random numbers. l.z <= 0 = the path ends. */
fn phSample(P: Phys, v: vec3<f32>, u1: f32, u2: f32, u3: f32) -> PhSmp {
  let w = phWeights(P, v);
  if (u3 < w.x + w.z) {
    var rough = P.rough;
    var a = phAlpha(P.rough, P.aniso);
    if (u3 < w.x) {
      rough = P.coatRough;
      a = phAlpha(P.coatRough, 0.0);
    }
    let h = phVndf(v, a, u1, u2);
    return PhSmp(2.0 * dot(v, h) * h - v, rough <= PH_SHARP);
  }
  let r = sqrt(u1);
  let ph = TAU * u2;
  return PhSmp(vec3<f32>(r * cos(ph), r * sin(ph), sqrt(max(1.0 - u1, 0.0))), false);
}
`;
}

/** The normal picture's extras: one light from one direction, and what shows through a transmissive surface. */
export const PHYS_LIGHT_WGSL = /* wgsl */ `
/** f x cos toward one light (times pi x its strength = what is seen). The diffuse wraps and shines through where light soaks in. */
fn phLit(P: Phys, F: PhF, v: vec3f, Lw: vec3f) -> vec3f {
  let l = phLocal(F, Lw);
  let w = clamp(P.sssRadius * (P.sssScale * 4.0), vec3f(0.0), vec3f(1.0)) * P.sss;
  var d = clamp((vec3f(l.z) + w) / (vec3f(1.0) + w), vec3f(0.0), vec3f(1.0)) / (vec3f(1.0) + w);
  if (P.sss > 0.0) {
    // light from behind, through the thin edges
    let back = pow(max(dot(v, -normalize(l + vec3f(0.0, 0.0, 0.3))), 0.0), 3.0) * (1.0 - v.z);
    d = d + P.sssRadius * (P.sss * min(1.0, P.sssScale * 4.0) * back * 0.6);
  }
  return phGloss(P, v, l, true) * max(l.z, 0.0) + phDiffW(P, v.z) * d / PI;
}
/** What of the light from behind a transmissive surface comes through (its thickness is taken as one unit times the slant). */
fn phThrough(P: Phys, v: vec3f, sigma: vec3f) -> vec3f {
  return phUnder(P, v.z) * (1.0 - phSheenE(P, v.z)) * P.base * ((1.0 - P.metal) * P.trans) * (vec3f(1.0) - phEspecD(P, v.z)) * exp(-sigma * max(v.z, 0.2));
}
`;

/**
 * The surroundings of the normal picture as `fn name(P, F, v) -> vec3f`. `rad` names `fn(dir: vec3f, omega: f32) -> vec3f`, the linear
 * light coming from a direction (omega = the solid angle one sample stands for, to pick a blur); `irr` names `fn(n: vec3f) -> vec3f`,
 * the soft light a face with that normal gets.
 */
export function physEnvWgsl(name: string, rad: string, irr: string): string {
  return /* wgsl */ `
/** The surroundings, by sampling the same lobes the raytracer samples (a fixed set of PH_SAMPLES directions, so no noise and no flicker). */
fn ${name}(P: Phys, F: PhF, v: vec3f) -> vec3f {
  let nov = max(v.z, 1e-3);
  // the pattern of directions is laid against the screen: against the surface's own frame it would turn (and show) where that frame turns
  let across = phLocal(F, u.camRight).xy;
  let a = phAlpha(P.rough, P.aniso);
  let lv = phLambda(v, a);
  let turn = phTurn(v, a, across);
  var acc = vec3f(0.0);
  var accD = vec3f(0.0);
  var accW = 0.0;
  for (var i = 0; i < PH_SAMPLES; i = i + 1) {
    let h = phVndf(v, a, (f32(i) + 0.5) / f32(PH_SAMPLES), fract(f32(i) * 0.6180339887 + 0.5) + turn);
    let vh = max(dot(v, h), 0.0);
    let l = 2.0 * vh * h - v;
    if (!(l.z > 0.0)) { continue; }
    let w = (1.0 + lv) / (1.0 + lv + phLambda(l, a));
    let fd = phFd(P, vh);
    var f = fd;
    if (P.metal > 0.0) { f = mix(fd, phFm(P, vh), P.metal); }
    let pdf = phD(h, a) / ((1.0 + lv) * 4.0 * nov);
    acc = acc + ${rad}(phWorld(F, l), 1.0 / (f32(PH_SAMPLES) * pdf)) * f * w;
    accD = accD + fd * w;
    accW = accW + w;
  }
  // multiple scattering put back with the albedo of these very samples, so a white surface in white light stays white
  let ess = max(accW / f32(PH_SAMPLES), 0.05);
  let spec = acc / f32(PH_SAMPLES) * (vec3f(1.0) + phF0mix(P) * (1.0 / ess - 1.0));
  let eD = min(accD / f32(PH_SAMPLES) * (vec3f(1.0) + phF0d(P) * (1.0 / ess - 1.0)), vec3f(1.0));
  var coat = vec3f(0.0);
  if (PH_COAT && P.coat > 0.0) {
    let ac = phAlpha(P.coatRough, 0.0);
    let lvc = phLambda(v, ac);
    let turnC = phTurn(v, ac, across);
    var cw = 0.0;
    for (var i = 0; i < 8; i = i + 1) {
      let h = phVndf(v, ac, (f32(i) + 0.5) / 8.0, fract(f32(i) * 0.6180339887 + 0.5) + turnC);
      let vh = max(dot(v, h), 0.0);
      let l = 2.0 * vh * h - v;
      if (!(l.z > 0.0)) { continue; }
      let w = (1.0 + lvc) / (1.0 + lvc + phLambda(l, ac));
      let pdf = phD(h, ac) / ((1.0 + lvc) * 4.0 * nov);
      let f = phFc(P, vh);
      coat = coat + ${rad}(phWorld(F, l), 1.0 / (8.0 * pdf)) * f * w;
      cw = cw + w;
    }
    coat = coat * (P.coat / 8.0 * (1.0 + phF0c(P) * (8.0 / max(cw, 0.4) - 1.0)));
  }
  // the soft light; where light soaks into the surface, some of it comes from behind
  var irr = ${irr}(F.n);
  if (P.sss > 0.0) {
    let w = clamp(P.sssRadius * (P.sssScale * 4.0), vec3f(0.0), vec3f(1.0)) * P.sss;
    irr = mix(irr, (irr + ${irr}(-F.n)) * 0.5, w);
  }
  let se = phSheenE(P, v.z);
  var sheen = vec3f(0.0);
  if (PH_SHEEN && P.sheen > 0.0) { sheen = P.sheen * P.sheenTint * min(phTab(v.z, P.sheenRough).z, 1.0) * irr; }
  let diff = P.base * ((1.0 - P.metal) * (1.0 - P.trans)) * (vec3f(1.0) - eD) * irr;
  return coat + phUnder(P, v.z) * (sheen + (1.0 - se) * (spec + diff));
}
`;
}
