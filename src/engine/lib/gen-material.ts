/**
 * Materials for the 3D family. The Material node makes a `MaterialValue` (plain numbers + optional pictures); 3D Object (primitives),
 * Image to 3D and SDF 3D read it through `materialWgsl` / `materialUniforms` / `materialTextures`.
 *
 * Shader per MODEL: the generated `matShade` contains exactly the model's code and the texture lookups of the pictures that are
 * wired, nothing else (a matte material has no specular, a material without maps no texture reads). The structure is `materialKey`;
 * every number is a uniform, so moving a Material slider never compiles anything.
 *
 * Lighting stays the family's lights (`u.light`, `u.ambient`, `u.cel`, `u.steps`). Textures are mapped triplanar (or planar from the
 * front when the Material says so) in OBJECT space, so they stay on the object when it spins. Colours are blended in sRGB like the
 * rest of the family.
 */
import { filteredTap } from './scene-aa';
import type { ImageValue, MaterialValue, UniformValue } from '../types';
import { PH_WRAP_VARS, PH_WRAP_WGSL, physMapsWgsl } from './gen-phys-maps';
import { PHYS_DEFAULTS, PHYS_VEC4, physLobes, PHYS_LIGHT_WGSL, physEnvWgsl, physVectors, physWgsl } from './gen-physical';

export type MatModel = MaterialValue['model'];

const TEX_NAMES = { colorMap: 'matColor', normalMap: 'matNormal', roughnessMap: 'matRough', emissionMap: 'matEmit', matcap: 'matcapTex', environment: 'matEnvTex', background: 'matBgTex', packA: 'matPackA', packB: 'matPackB', packC: 'matPackC' } as const;

/** Textures to bind for a material (null = absent, `gpu.pass` skips them). */
export function materialTextures(m: MaterialValue | null): Record<string, ImageValue | null> {
  const out: Record<string, ImageValue | null> = {};
  for (const [k, name] of Object.entries(TEX_NAMES)) out[name] = (m && m.maps[k as keyof MaterialValue['maps']]) || null;
  return out;
}

/** Structure of the generated shader: what differs here is a different shader, nothing else. */
export function materialKey(m: MaterialValue | null): string {
  if (!m) return 'nomat';
  const f = m.flags;
  const maps = Object.entries(m.maps)
    .filter(([k]) => k !== 'height' && k !== 'relief') // no shader reads them (slopes: in the normal picture; relief: in the mesh)
    .map(([k, v]) => (v ? (k.startsWith('pack') ? k : k[0] + k[1]) : ''))
    .join('');
  return `${m.model}${m.model === 'physical' ? `-${physLobes(m.phys ?? PHYS_DEFAULTS)}` : ''}${f.clay ? '-clay' : ''}${f.triplanar ? '-tri' : ''}${f.emission ? '-em' : ''}${f.rim ? '-rim' : ''}${f.envAmbient ? '-ea' : ''}:${maps}`;
}

/** Uniform values (`phase` is already inside `d`). */
export function materialUniforms(m: MaterialValue): Record<string, UniformValue> {
  const out: Record<string, UniformValue> = { mBase: [...m.base, 1], mA: m.a, mB: m.b, mC: m.c, mD: m.d, mE: m.e, mF: m.f, skyT: [...m.skyTop, 1], skyH: [...m.skyHorizon, 1], skyB: [...m.skyBottom, 1] };
  if (m.model === 'physical') {
    const v = physVectors(m.phys ?? PHYS_DEFAULTS);
    for (let k = 0; k < PHYS_VEC4; k++) out[`ph${k}`] = v.slice(k * 4, k * 4 + 4) as [number, number, number, number];
  }
  return out;
}

/** The physical material's part of `materialWgsl` (`matEnvAt` comes before it): its pictures, the surface as `Phys`, and `matShade`. */
function physicalWgsl(m: MaterialValue, mesh: boolean, raster: boolean, lightArgs: boolean): string {
  const has = (k: keyof MaterialValue['maps']) => !!m.maps[k];
  const lobes = physLobes(m.phys ?? PHYS_DEFAULTS);
  const anyMap = (['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'packA', 'packB', 'packC'] as const).some(has);
  return `${physWgsl({ coat: lobes.includes('c'), sheen: lobes.includes('s'), film: lobes.includes('f'), aniso: lobes.includes('a') })}
${PH_WRAP_VARS}
${anyMap ? PH_WRAP_WGSL + physMapsWgsl(mesh, raster) : ''}
fn phMatRad(d: vec3f, omega: f32) -> vec3f { return srgbToLinear(clamp(matEnvAt(d), vec3f(0.0), vec3f(1.0))); }
/** The soft light of the Material's own surroundings on a face: 16 directions of its half of them, weighted by the cosine. */
fn phMatIrr(n: vec3f) -> vec3f {
  var t = cross(n, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.9));
  t = normalize(t);
  let b = cross(n, t);
  var sum = vec3f(0.0);
  for (var i = 0; i < 16; i = i + 1) {
    let r = sqrt((f32(i) + 0.5) / 16.0);
    let a = f32(i) * 2.399963;
    sum = sum + phMatRad(t * (r * cos(a)) + b * (r * sin(a)) + n * sqrt(max(1.0 - r * r, 0.0)), 0.0);
  }
  return sum / 16.0;
}
${PHYS_LIGHT_WGSL}
${physEnvWgsl('phEnv', 'phMatRad', 'phMatIrr')}
struct PhSurf { P: Phys, F: PhF, emis: vec3f, alpha: f32 }
/** The Material read at one point of a surface. base = the surface's own colour (sRGB), tanW = its tangent in the world (before the angle). */
fn phSurf(base: vec3f, n0: vec3f, pl: vec3f, nl: vec3f, tanW: vec3f) -> PhSurf {
  var alb = base * u.mBase.rgb;
  var n = n0;
  var rough = clamp(u.mA.x, 0.0, 1.0);
  var metal = u.mA.y;
  var alpha = u.mA.w;
  var p0 = u.ph0; var p1 = u.ph1; var p2 = u.ph2; var p4 = u.ph4; var p5 = u.ph5;
  var spread = 0.0;
  ${anyMap ? 'gWorn = u.ph7.w;\n  phPlace(pl, nl);' : ''}
  ${has('colorMap') ? 'let tc = phRead(matColor);\n  alb = alb * tc.rgb;\n  alpha = alpha * tc.a;' : ''}
  ${has('packA') ? 'let ka = phRead(matPackA);\n  rough = ka.r;\n  metal = ka.g;\n  p1.w = ka.b;' : ''}
  ${has('packB') ? 'let kb = phRead(matPackB);\n  p2.x = kb.r;\n  p2.y = kb.g;\n  p5.w = kb.b;' : ''}
  ${has('packC') ? 'let kc = phRead(matPackC);\n  p4.w = kc.r;\n  p0.z = kc.g;\n  p0.y = kc.b;' : ''}
  ${has('roughnessMap') ? 'rough = clamp(rough * luma(phRead(matRough).rgb) * 2.0, 0.03, 1.0);' : ''}
  ${has('normalMap') ? 'let bent = phReadNormal(matNormal, n, u.mF.z);\n  n = bent.xyz;\n  spread = bent.w;' : ''}
  var S: PhSurf;
  S.P = phUnpack(srgbToLinear(clamp(alb, vec3f(0.0), vec3f(1.0))), metal, ${has('normalMap') ? 'phWiden(rough, spread)' : 'rough'}, p0, p1, p2, u.ph3, p4, p5, u.ph6);
  ${has('normalMap') ? 'if (PH_COAT) { S.P.coatRough = phWiden(S.P.coatRough, spread); }' : ''}
  // the tangent: the axis the grain runs along, or the model's own where the pictures go by its UVs
  let code = u32(u.ph6.w + 0.5);
  let grain = code / 8u;
  var hint = tanW;
  if (grain == 1u) { hint = u.t1; }
  if (grain == 2u) { hint = u.t2; }
  ${mesh ? 'if (gMeshUv.z > 0.5 && (code / 2u) % 4u == 1u) { hint = gMeshT; }' : ''}
  // Wrapped box: the brush runs round the parcel with the picture
  if (phWrapOn() && grain != 1u) { hint = u.t0 * (nl.y * nl.y - nl.z) + u.t2 * nl.x; }
  S.P.aniso = S.P.aniso * phHold(n, hint);
  S.F = phFrame(n, hint, S.P.angle);
  S.emis = vec3f(0.0);
  ${m.flags.emission ? `S.emis = srgbToLinear(clamp(u.mB.rgb, vec3f(0.0), vec3f(1.0))) * u.mB.w${has('emissionMap') ? ' * srgbToLinear(clamp(phRead(matEmit).rgb, vec3f(0.0), vec3f(1.0)))' : ''};` : ''}
  S.alpha = alpha;
  return S;
}
fn ${lightArgs ? 'matShadeL' : 'matShade'}(base: vec3f, n0: vec3f, rd: vec3f, ao: f32, sh: f32, pl: vec3f, nl: vec3f, scr: vec2f${lightArgs ? ', lightIn: vec3f, ambIn: f32' : ''}) -> vec4f {
  let amb = ${lightArgs ? 'ambIn' : 'u.ambient'};
  let S = phSurf(base, n0, pl, nl, u.t0);
  let v = phView(S.F, -rd);
  let L = normalize(${lightArgs ? 'lightIn' : 'u.light'});
  var lin = phLit(S.P, S.F, v, L) * (PI * (1.0 - amb) * sh) + phEnv(S.P, S.F, v) * ao + S.emis;
  if (S.P.trans > 0.0) { lin = lin + phThrough(S.P, v, u.ph7.rgb) * phMatRad(refract(rd, S.F.n, 1.0 / S.P.ior), 0.0); }
  return vec4f(linearToSrgb(clamp(lin, vec3f(0.0), vec3f(1.0))), S.alpha);
}`;
}

/** Materials that do not simply show their colour under a lamp: metal is mostly shine, glass only shine, and the glowing or painted looks ignore lamps (as in Raytraced). */
const LAMP_SHARE: Partial<Record<MaterialValue['model'], string>> = {
  pbr: 'gLamp = vec4f(alb * (1.0 - 0.6 * metal), 1.0);',
  glass: 'gLamp = vec4f(0.0, 0.0, 0.0, 1.0);',
  emissive: 'gLamp = vec4f(0.0);',
  hologram: 'gLamp = vec4f(0.0);',
  matcap: 'gLamp = vec4f(0.0);',
  wire: 'gLamp = vec4f(0.0);',
};

/** The `alpha` multiplier a material contributes (opacity lives in `a.w`; per-pixel opacity is inside the generated shader). */
export function materialWgsl(m: MaterialValue, opts: { mesh?: boolean; lightArgs?: boolean; through?: boolean; raster?: boolean; filtered?: boolean } = {}): string {
  const mesh = !!opts.mesh;
  const lightArgs = !!opts.lightArgs;
  const has = (k: keyof MaterialValue['maps']) => !!m.maps[k];
  const tri = m.flags.triplanar;
  const lines: string[] = [];
  // Mesh mode (rasterised models): `gMeshUv` = (2u - 1, 1 - 2v, has UVs) and the surface's tangent / bitangent (`gMeshT`, `gMeshB`) are
  // set by the caller. A model with UVs reads its maps through them; without UVs everything is the object-space (triplanar) path.
  if (mesh) lines.push('var<private> gMeshUv: vec3f;\nvar<private> gMeshT: vec3f;\nvar<private> gMeshB: vec3f;');
  // What the caller lights with the scene's lamps: the surface's own colour (rgb, colour map included) and how much of a lamp's shine it shows (a).
  if (mesh) lines.push('var<private> gLamp: vec4f;');

  // --- texture lookups ---------------------------------------------------------------------------------------------
  lines.push(`
fn matTriW(nl: vec3f) -> vec3f {
  let w0 = pow(abs(nl) + vec3f(1e-4), vec3f(4.0));
  return w0 / (w0.x + w0.y + w0.z);
}
fn matUV(q: vec2f) -> vec2f { return q * u.mD.x + vec2f(0.5) + u.mD.yz; }`);
  // gFoot = size of one pixel on the surface in the object's own units (0 = no filtering: rasterised users). Maps that are shown smaller than
  // their pixels are averaged over that footprint (3x3 taps) instead of read at one point, which would shimmer.
  lines.push('var<private> gFoot: f32;');
  // The clear-glass draw of the 3D Scene: glass hands these to the fragment stage, which mixes in what is behind (lib/model-render.ts).
  const through = !!opts.through && m.model === 'glass';
  if (through) lines.push('var<private> gThAlb: vec3f;\nvar<private> gThRefr: vec3f;\nvar<private> gThOff: vec2f;\nvar<private> gThF: f32;\nvar<private> gThRough: f32;');
  const lookup = (key: keyof typeof TEX_NAMES): string => {
    const tex = TEX_NAMES[key];
    const s = (uv: string) => `tap_${tex}(matUV(${uv}))`;
    return `fn tri_${tex}(pl: vec3f, nl: vec3f) -> vec4f {
  ${mesh ? `if (gMeshUv.z > 0.5) { return ${s('vec2f(gMeshUv.x, -gMeshUv.y)')}; }` : ''}
  ${tri ? `let w = matTriW(nl);\n  return ${s('vec2f(pl.z, -pl.y)')} * w.x + ${s('vec2f(pl.x, pl.z)')} * w.y + ${s('vec2f(pl.x, -pl.y)')} * w.z;` : `return ${s('vec2f(pl.x, -pl.y)')};`}
}`;
  };
  for (const k of ['colorMap', 'normalMap', 'roughnessMap', 'emissionMap'] as const) {
    if (!has(k) || m.model === 'physical') continue; // (Physical reads its pictures itself)
    const tex = TEX_NAMES[k];
    lines.push(`fn tap_${tex}(uv: vec2f) -> vec4f {
  let fp = gFoot * u.mD.x;
  let dims = vec2f(textureDimensions(${tex}));
  ${opts.filtered ? filteredTap(tex) : ''}if (fp * max(dims.x, dims.y) <= 1.0) { return unpremul(textureSampleLevel(${tex}, smp, uv, 0.0)); }
  var acc = vec4f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) { acc += unpremul(textureSampleLevel(${tex}, smp, uv + vec2f(f32(i), f32(j)) * (fp * 0.33), 0.0)); }
  }
  return acc / 9.0;
}`);
    lines.push(lookup(k));
  }

  // --- environment -------------------------------------------------------------------------------------------------
  lines.push(
    has('environment')
      ? `fn matEnvAt(dir: vec3f) -> vec3f {
  let uv = vec2f(atan2(dir.x, dir.z) / TAU + 0.5, 0.5 - asin(clamp(dir.y, -1.0, 1.0)) / PI);
  return unpremul(textureSampleLevel(matEnvTex, smp, uv, 0.0)).rgb;
}`
      : `fn matEnvAt(dir: vec3f) -> vec3f {
  return mix(mix(u.skyB.rgb, u.skyH.rgb, smoothstep(-0.6, 0.0, dir.y)), u.skyT.rgb, smoothstep(0.0, 0.8, dir.y));
}`,
  );

  // --- the model -----------------------------------------------------------------------------------------------------
  let normalCode = has('normalMap')
    ? `{
    ${
      tri
        ? `let w = matTriW(nl);
    let tx = tap_matNormal(matUV(vec2f(pl.z, -pl.y))).rgb * 2.0 - 1.0;
    let ty = tap_matNormal(matUV(vec2f(pl.x, pl.z))).rgb * 2.0 - 1.0;
    let tz = tap_matNormal(matUV(vec2f(pl.x, -pl.y))).rgb * 2.0 - 1.0;
    let pert = w.x * vec3f(0.0, tx.y, tx.x) + w.y * vec3f(ty.x, 0.0, ty.y) + w.z * vec3f(tz.x, tz.y, 0.0);`
        : `let tz = tap_matNormal(matUV(vec2f(pl.x, -pl.y))).rgb * 2.0 - 1.0;
    let pert = vec3f(tz.x, tz.y, 0.0);`
    }
    let nl2 = normalize(nl + pert * u.mF.z);
    n = normalize(u.t0 * nl2.x + u.t1 * nl2.y + u.t2 * nl2.z);
  }`
    : '';
  if (mesh && has('normalMap')) {
    // UV path: tangent-space normal from the model's own coordinates, applied on the world tangent / bitangent of the surface.
    normalCode = `if (gMeshUv.z > 0.5) {
    let tm = tap_matNormal(matUV(vec2f(gMeshUv.x, -gMeshUv.y))).rgb * 2.0 - 1.0;
    n = normalize(n + (gMeshT * tm.x + gMeshB * tm.y) * u.mF.z);
  } else ${normalCode}`;
  }
  if (m.model === 'physical') return [...lines, physicalWgsl(m, mesh, !!opts.raster, lightArgs)].join('\n');
  const ambCol = m.flags.envAmbient ? 'mix(vec3f(1.0), matEnvAt(n) * 1.5, u.mE.w)' : 'vec3f(1.0)';
  const banded = `var lit = diff;
  if (u.cel > 0.5) { lit = min(floor(diff * u.steps), u.steps - 1.0) / (u.steps - 1.0); }`;
  let model = '';
  switch (m.model) {
    case 'lambert':
      model = `${m.flags.clay ? 'let diff2 = clamp(dot(n, L) * 0.7 + 0.3, 0.0, 1.0) * sh;' : 'let diff2 = diff;'}
  var lit = diff2;
  if (u.cel > 0.5) { lit = min(floor(diff2 * u.steps), u.steps - 1.0) / (u.steps - 1.0); }
  col = alb * (u.ambient * ao * ${ambCol} + (1.0 - u.ambient) * lit);`;
      break;
    case 'soft':
      // Cheap subsurface fake. mC.rgb = glow-through colour, mE.x = softness (how far light wraps round), mE.y = shine.
      model = `let sw = clamp(u.mE.x, 0.0, 1.0) * 0.9 + 0.05;
  let wd = clamp((dot(n, L) + sw) / (1.0 + sw), 0.0, 1.0) * mix(1.0, sh, 0.75);
  let wdc = wd * wd * (3.0 - 2.0 * wd);
  let band = 4.0 * wdc * (1.0 - wdc);
  let sc = mix(alb, u.mC.rgb * mix(vec3f(1.0), alb, 0.35), clamp(band * (0.3 + 0.7 * sw), 0.0, 1.0));
  let tr = pow(clamp(dot(V, -normalize(L + n * 0.4)), 0.0, 1.0), 3.0) * (0.25 + 0.75 * (1.0 - ndv)) * (0.3 + 0.7 * sw) * mix(1.0, sh, 0.5);
  let H = normalize(L + V);
  let shn = clamp(u.mE.y, 0.0, 1.0);
  let spw = pow(max(dot(n, H), 0.0), mix(6.0, 48.0, shn)) * shn * 0.35 * select(0.0, 1.0, dot(n, L) > 0.0) * sh;
  col = sc * (u.ambient * ao * ${ambCol} + (1.0 - u.ambient) * wdc) + u.mC.rgb * tr * 0.9 + vec3f(spw);`;
      break;
    case 'pbr':
      model = `${banded}
  let H = normalize(L + V);
  let ndh = max(dot(n, H), 0.0);
  let vdh = max(dot(V, H), 0.0);
  let metal = clamp(u.mA.y, 0.0, 1.0);
  let f0 = mix(vec3f(0.04) * (0.25 + u.mA.z), alb, metal);
  let F = f0 + (vec3f(1.0) - f0) * pow(1.0 - vdh, 5.0);
  let a = rough * rough;
  let a2 = min(a * a + gFoot * gFoot * 0.25, 1.0);
  let dd = ndh * ndh * (a2 - 1.0) + 1.0;
  let D = min(a2 / (PI * dd * dd), 40.0);
  var sp = F * (D * 0.25 / max(ndv, 0.25)) * diff;
  if (u.cel > 0.5) { sp = vec3f(step(0.5, max(sp.x, max(sp.y, sp.z)))) * F; }
  let Fe = f0 + (vec3f(1.0) - f0) * pow(1.0 - ndv, 5.0) * (1.0 - rough);
  col = alb * (1.0 - metal) * (u.ambient * ao * ${ambCol} + (1.0 - u.ambient) * lit) + sp * u.mA.z * 4.0 + matEnvAt(reflect(rd, n)) * Fe * (1.0 - rough * 0.7) * ao;`;
      break;
    case 'glass':
      model = `let H = normalize(L + V);
  let F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  let off = vec2f(dot(n, u.camRight), -dot(n, u.camUp)) * u.mF.y;
  ${
    has('background')
      ? 'let refr = unpremul(textureSampleLevel(matBgTex, smp, clamp(scr + off, vec2f(0.0), vec2f(1.0)), 0.0)).rgb * alb;'
      : 'let refr = matEnvAt(refract(rd, n, 0.75)) * alb;'
  }
  let gl = pow(max(dot(n, H), 0.0), mix(300.0, 40.0, rough)) * diff;
  col = mix(refr, matEnvAt(reflect(rd, n)), F) + vec3f(gl * (0.4 + u.mA.z));
  alpha = clamp(alpha + F * (1.0 - alpha) + gl, 0.0, 1.0);${through ? '\n  gThAlb = alb; gThRefr = refr; gThOff = off; gThF = F; gThRough = rough;' : ''}`;
      break;
    case 'toon':
      model = `let st = max(u.mE.x, 2.0);
  let bw = max(gFoot * 0.9, 1e-4);
  var band = 0.0;
  for (var bi = 1; bi < 8; bi++) {
    if (f32(bi) >= st) { break; }
    band += smoothstep(f32(bi) / st - bw, f32(bi) / st + bw, diff);
  }
  band = band / (st - 1.0);
  let H = normalize(L + V);
  let hl = smoothstep(0.6 - bw, 0.6 + bw, pow(max(dot(n, H), 0.0), 40.0)) * select(0.0, 1.0, diff > 0.0);
  col = alb * (u.ambient * ao * ${ambCol} + (1.0 - u.ambient) * band) + vec3f(hl * u.mA.z);
  if (ndv < u.mE.y) { col = alb * 0.08; }`;
      break;
    case 'emissive':
      model = `${banded}
  col = alb * (0.2 * ao + 0.3 * lit);`;
      break;
    case 'hologram':
      model = `${banded}
  let scanFade = 1.0 - smoothstep(0.25, 0.5, gFoot * u.mE.z);
  let scan = 0.5 + 0.5 * sin(pl.y * u.mE.z * TAU - u.mD.w) * scanFade;
  let fres = pow(1.0 - ndv, u.mF.x);
  col = alb * (0.25 + 0.75 * scan) * (0.55 + 0.45 * lit) + u.mC.rgb * fres * u.mC.w * 1.5;
  alpha = clamp((0.2 + 0.5 * scan + fres) * alpha, 0.0, 1.0);`;
      break;
    case 'matcap':
      model = has('matcap')
        ? `let mc = vec2f(dot(n, u.camRight), -dot(n, u.camUp)) * 0.5 + 0.5;
  col = alb * unpremul(textureSampleLevel(matcapTex, smp, mc, 0.0)).rgb;`
        : `let nv = vec3f(dot(n, u.camRight), dot(n, u.camUp), -dot(n, u.camFwd));
  let lv = normalize(vec3f(-0.5, 0.6, 0.7));
  col = alb * (0.2 + 0.8 * max(dot(nv, lv), 0.0)) + vec3f(pow(max(dot(nv, normalize(lv + vec3f(0.0, 0.0, 1.0))), 0.0), 30.0) * 0.4);`;
      break;
    case 'wire':
      model = `${banded}
  let g = abs(fract(pl * u.mE.z) - 0.5);
  let k = 0.5 - max(g.x, max(g.y, g.z));
  let lw = max(u.mF.y, 0.002);
  let fpc = gFoot * u.mE.z * 1.2;
  let lwe = max(lw, fpc);
  var line = (1.0 - smoothstep(0.0, lwe, k)) * (lw / lwe);
  line = mix(line, clamp(3.0 * lw, 0.0, 1.0), smoothstep(0.3, 0.7, fpc));
  col = alb * (0.55 + 0.45 * lit);
  alpha = alpha * line;`;
      break;
  }
  model = model.replaceAll('u.ambient', 'amb');
  const rimOn = m.flags.rim && m.model !== 'hologram' && m.model !== 'wire' && m.model !== 'matcap';
  lines.push(`
fn ${lightArgs ? 'matShadeL' : 'matShade'}(base: vec3f, n0: vec3f, rd: vec3f, ao: f32, sh: f32, pl: vec3f, nl: vec3f, scr: vec2f${lightArgs ? ', lightIn: vec3f, ambIn: f32' : ''}) -> vec4f {
  let amb = ${lightArgs ? 'ambIn' : 'u.ambient'};
  var alb = base * u.mBase.rgb;
  var n = n0;
  var alpha = u.mA.w;
  var rough = clamp(u.mA.x, 0.03, 1.0);
  ${has('colorMap') ? 'alb = alb * tri_matColor(pl, nl).rgb;' : ''}
  ${has('roughnessMap') ? 'rough = clamp(rough * luma(tri_matRough(pl, nl).rgb) * 2.0, 0.03, 1.0);' : ''}
  ${normalCode}
  let L = normalize(${lightArgs ? 'lightIn' : 'u.light'});
  let V = -rd;
  let ndv = clamp(dot(n, V), 0.0, 1.0);
  let diff = max(dot(n, L), 0.0) * sh;
  var col = vec3f(0.0);
  ${model}
  ${mesh ? LAMP_SHARE[m.model] ?? 'gLamp = vec4f(alb, 1.0);' : ''}
  ${m.flags.emission ? `col += u.mB.rgb * u.mB.w${has('emissionMap') ? ' * tri_matEmit(pl, nl).rgb' : ''};` : ''}
  ${rimOn ? 'col += u.mC.rgb * u.mC.w * pow(1.0 - ndv, u.mF.x);' : ''}
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), alpha);
}`);
  return lines.join('\n');
}

/* ------------------------------------------------------------------------------------------------------------------------- */
/* Rasterised users (custom models, 3D Array cards): the SAME `matShade` above, fed from a uniform buffer + texture group.     */
/* ------------------------------------------------------------------------------------------------------------------------- */

/** Binding numbers of the material group of a rasterised shader. */
export const MAT_BINDING = { buffer: 0, colorMap: 1, normalMap: 2, roughnessMap: 3, emissionMap: 4, matcap: 5, environment: 6, background: 7, sampler: 8, packA: 9, packB: 10, packC: 11, mapSampler: 12 } as const;
const MAT_MAP_KEYS = ['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'matcap', 'environment', 'background', 'packA', 'packB', 'packC'] as const;
const MAT_BUF_VEC4 = 12;
const WRAP_VEC4 = 2;

/**
 * WGSL of a material for a rasteriser: the declarations of its group, the private `u` that `matShade` reads (filled by `matSetup`
 * from the buffer plus the camera and surface frame the caller knows) and `matShade` itself (`materialWgsl`). Needs PRELUDE.
 * `mesh` adds the model-UV path (`gMeshUv`, `gMeshT`, `gMeshB`).
 */
export function materialRasterWgsl(m: MaterialValue, group: number, mesh: boolean, through = false, filtered = false): string {
  const decl = MAT_MAP_KEYS.filter((k) => m.maps[k])
    .map((k) => `@group(${group}) @binding(${MAT_BINDING[k]}) var ${TEX_NAMES[k]}: texture_2d<f32>;`)
    .join('\n');
  const phys = m.model === 'physical';
  const phNames = Array.from({ length: PHYS_VEC4 }, (_, k) => `ph${k}`);
  return /* wgsl */ `
struct MatU {
  light: vec3f, ambient: f32, cel: f32, steps: f32,
  camRight: vec3f, camUp: vec3f, camFwd: vec3f, t0: vec3f, t1: vec3f, t2: vec3f,
  mBase: vec4f, mA: vec4f, mB: vec4f, mC: vec4f, mD: vec4f, mE: vec4f, mF: vec4f, skyT: vec4f, skyH: vec4f, skyB: vec4f,${phys ? `\n  ${phNames.map((n) => `${n}: vec4f,`).join(' ')}` : ''}
};
var<private> u: MatU;
struct MatBuf { v: array<vec4f, ${MAT_BUF_VEC4 + (phys ? PHYS_VEC4 + WRAP_VEC4 : 0)}> };
@group(${group}) @binding(${MAT_BINDING.buffer}) var<uniform> mb: MatBuf;
@group(${group}) @binding(${MAT_BINDING.sampler}) var smp: sampler;${phys ? `\n@group(${group}) @binding(${MAT_BINDING.mapSampler}) var smpMap: sampler;` : ''}
${decl}
fn matSetup(cr: vec3f, cu: vec3f, cf: vec3f, t0: vec3f, t1: vec3f, t2: vec3f) {
  u.mBase = mb.v[0]; u.mA = mb.v[1]; u.mB = mb.v[2]; u.mC = mb.v[3]; u.mD = mb.v[4]; u.mE = mb.v[5]; u.mF = mb.v[6];
  u.skyT = mb.v[7]; u.skyH = mb.v[8]; u.skyB = mb.v[9];
  u.light = mb.v[10].xyz; u.ambient = mb.v[10].w; u.cel = mb.v[11].x; u.steps = mb.v[11].y;
  u.camRight = cr; u.camUp = cu; u.camFwd = cf; u.t0 = t0; u.t1 = t1; u.t2 = t2;${phys ? `\n  ${phNames.map((n, k) => `u.${n} = mb.v[${MAT_BUF_VEC4 + k}];`).join(' ')}\n  gWrapA = mb.v[${MAT_BUF_VEC4 + PHYS_VEC4}]; gWrapB = mb.v[${MAT_BUF_VEC4 + PHYS_VEC4 + 1}];` : ''}
}
${materialWgsl(m, { mesh, through, raster: true, filtered })}`;
}

/** The uniform buffer contents (48 floats, 88 for a physical material) for `materialRasterWgsl`. `wrap` = `wrapBounds` of the mesh drawn. `viewSize` = (width, height) of the render target (glass reads the background by screen position). */
export function materialRasterData(m: MaterialValue, o: { light: readonly number[]; ambient: number; cel: boolean; steps: number; width: number; height: number; wrap?: readonly number[] }): Float32Array<ArrayBuffer> {
  const d = new Float32Array((MAT_BUF_VEC4 + (m.model === 'physical' ? PHYS_VEC4 + WRAP_VEC4 : 0)) * 4);
  if (m.model === 'physical') {
    d.set(physVectors(m.phys ?? PHYS_DEFAULTS), MAT_BUF_VEC4 * 4);
    if (o.wrap) d.set(o.wrap, (MAT_BUF_VEC4 + PHYS_VEC4) * 4);
  }
  d.set([...m.base, 1, ...m.a, ...m.b, ...m.c, ...m.d, ...m.e, ...m.f, ...m.skyTop, 1, ...m.skyHorizon, 1, ...m.skyBottom, 1, o.light[0], o.light[1], o.light[2], o.ambient, o.cel ? 1 : 0, Math.max(2, Math.round(o.steps)), o.width, o.height]);
  return d;
}

/** Where `ambient` sits in the numbers of `materialRasterData`, in bytes (a sky worked out on the GPU is copied there). */
export const MATERIAL_AMBIENT_OFFSET = ((MAT_BUF_VEC4 - 2) * 4 + 3) * 4;

/** Room for the biggest material (a shader reads only as much as its own kind has). */
export const MATERIAL_RASTER_BYTES = (MAT_BUF_VEC4 + PHYS_VEC4 + WRAP_VEC4) * 16;

/** Bind group layout for one material structure (create it once per pipeline). */
export function materialRasterLayout(device: GPUDevice, m: MaterialValue, extra: readonly GPUBindGroupLayoutEntry[] = []): GPUBindGroupLayout {
  const entries: GPUBindGroupLayoutEntry[] = [
    { binding: MAT_BINDING.buffer, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: MAT_BINDING.sampler, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
  ];
  if (m.model === 'physical') entries.push({ binding: MAT_BINDING.mapSampler, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } });
  for (const k of MAT_MAP_KEYS) if (m.maps[k]) entries.push({ binding: MAT_BINDING[k], visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
  entries.push(...extra);
  return device.createBindGroupLayout({ entries });
}

const mapSamplers = new WeakMap<GPUDevice, GPUSampler>();
/** The sampler of the Physical material's pictures: they repeat, and stay sharp where the surface is seen at a slant. */
function mapSampler(device: GPUDevice): GPUSampler {
  let s = mapSamplers.get(device);
  if (!s) mapSamplers.set(device, (s = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 })));
  return s;
}

/** Bind group for a material's pictures + uniform buffer. `view` is `gpu.view`. */
export function materialRasterGroup(device: GPUDevice, layout: GPUBindGroupLayout, m: MaterialValue, buffer: GPUBuffer, sampler: GPUSampler, view: (t: GPUTexture) => GPUTextureView, extra: readonly GPUBindGroupEntry[] = []): GPUBindGroup {
  const entries: GPUBindGroupEntry[] = [
    { binding: MAT_BINDING.buffer, resource: { buffer, size: MATERIAL_RASTER_BYTES } },
    { binding: MAT_BINDING.sampler, resource: sampler },
  ];
  if (m.model === 'physical') entries.push({ binding: MAT_BINDING.mapSampler, resource: mapSampler(device) });
  for (const k of MAT_MAP_KEYS) {
    const img = m.maps[k];
    if (img) entries.push({ binding: MAT_BINDING[k], resource: view(img.texture) });
  }
  entries.push(...extra);
  return device.createBindGroup({ layout, entries });
}

/**
 * How much of a ground shadow a material casts: its opacity, and half of it for the hologram (whose pixels average about half
 * transparent). A solid material casts the full shadow.
 */
export const materialShadowFactor = (m: MaterialValue | null | undefined): number => (m ? Math.min(1, Math.max(0, m.a[3] * (m.model === 'hologram' ? 0.5 : 1))) : 1);

/**
 * A picture wired into a 3D node's own color wraps the object exactly like the Material node's "Color map" (the model's UVs where it has
 * them, triplanar where it has none). No Material wired: a plain matte material whose color map is the picture (base color white).
 * A Material wired that has its own color map keeps it (the Material wins); one without gets the picture as its color map.
 * No picture: the Material comes back untouched (null stays null).
 */
export function withPictureColor(mat: MaterialValue | null, picture: ImageValue | null | undefined): MaterialValue | null {
  if (!picture) return mat;
  if (mat) return mat.maps.colorMap ? mat : { ...mat, maps: { ...mat.maps, colorMap: picture } };
  return {
    kind: 'material',
    pictureOnly: true,
    model: 'lambert',
    flags: { clay: false, triplanar: true, emission: false, rim: false, sky: false, envAmbient: false },
    base: [1, 1, 1],
    a: [0.35, 0, 0, 1],
    b: [0, 0, 0, 0],
    c: [0, 0, 0, 0],
    d: [0.5, 0, 0, 0],
    e: [3, 0.25, 10, 0],
    f: [3, 0.12, 1, 0],
    skyTop: [0.55, 0.7, 0.95],
    skyHorizon: [0.85, 0.88, 0.92],
    skyBottom: [0.25, 0.22, 0.2],
    maps: { colorMap: picture, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
  };
}
