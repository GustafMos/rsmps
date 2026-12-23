/**
 * Mix Material: two materials into one Physical material. Both sides are first Physical numbers (`toPhysical`); what differs between
 * them per pixel is baked into the pictures a Physical material already has (colour + opacity, the three packs, one normal picture,
 * emission), over ONE tile: the larger of the two texture tiles, the other one repeated a whole number of times so it still wraps.
 * Settings without a channel in a pack (IOR, tints, scatter radius, film...) take the mix's average.
 */
import { PHYS_DEFAULTS } from './gen-physical';
import { PHYS_PACKS, type PackName } from './mat-bake';
import { bottomOf, maskAnd } from './surface-mask';
import type { ImageValue, MaterialLayer, MaterialPhys, MaterialValue, NodeGpu, SurfaceMaskValue, UniformValue } from '../types';

type V3 = [number, number, number];
type V4 = [number, number, number, number];
const MAX_SIZE = 2048;
/** Layers a material can have over its bottom one; the lowest are dropped beyond that. */
export const MAX_LAYERS = 6;
/** Soft edge of "Blend by height", in height units. */
const HEIGHT_DEPTH = 0.1;
/** Soft shore of "Fill low spots", in height units. */
const SHORE = 0.06;
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const lerp = (a: number, b: number, t: number): number => (a === b ? a : a * (1 - t) + b * t);
const lerp3 = (a: readonly number[], b: readonly number[], t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c: readonly number[]): V3 => [c[0], c[1], c[2]];

/** Any material kind as a Physical one: its own numbers, or the closest Physical numbers to its look. */
export function toPhysical(m: MaterialValue): MaterialValue {
  if (m.model === 'physical') return m.phys ? m : { ...m, phys: { ...PHYS_DEFAULTS } };
  const phys: MaterialPhys = { ...PHYS_DEFAULTS, mapFrame: 'object', mapPlace: m.flags.triplanar ? 'box' : 'front', mapGrain: 'x', mapTurn: 0 };
  let base = m.base;
  let [rough, metal, spec, alpha] = m.a;
  let emit: V4 = [m.b[0], m.b[1], m.b[2], m.flags.emission ? m.b[3] : 0];
  switch (m.model) {
    case 'lambert':
      rough = 1; metal = 0; spec = 0;
      break;
    case 'pbr':
      // the older highlight is narrower than its number says, and its strength runs from 0 to 1 like the level does
      rough = Math.max(0.05, rough); spec = clamp01(spec);
      break;
    case 'soft':
      phys.subsurface = clamp01(m.e[0]);
      phys.subsurfaceRadius = [clamp01(m.c[0]), clamp01(m.c[1]), clamp01(m.c[2])];
      phys.subsurfaceScale = 0.3;
      rough = 0.55; metal = 0; spec = clamp01(m.e[1]);
      break;
    case 'glass':
      phys.transmission = 1;
      metal = 0; spec = 0.5; alpha = 1;
      break;
    case 'emissive':
      // unlit glow of its own colour, plus the light it adds
      emit = [base[0], base[1], base[2], 0.25 + (m.flags.emission ? m.b[3] : 0)];
      base = [base[0] * 0.5, base[1] * 0.5, base[2] * 0.5];
      rough = 1; metal = 0; spec = 0;
      break;
    default:
      // toon, hologram, matcap, wire grid: their base colour
      rough = 0.6; metal = 0; spec = 0.3;
  }
  phys.specularLevel = spec;
  return {
    kind: 'material',
    model: 'physical',
    phys,
    flags: { clay: false, triplanar: m.flags.triplanar, emission: emit[3] > 0, rim: false, sky: true, envAmbient: false },
    base,
    a: [rough, metal, spec, alpha],
    b: emit,
    c: m.c,
    d: [m.d[0], m.d[1], m.d[2], 0],
    e: m.e,
    f: [m.f[0], m.f[1], m.f[2], 0],
    skyTop: m.skyTop,
    skyHorizon: m.skyHorizon,
    skyBottom: m.skyBottom,
    maps: { ...m.maps, matcap: null },
  };
}

const PICTURES = ['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'packA', 'packB', 'packC', 'relief'] as const;
const hasPictures = (m: MaterialValue): boolean => PICTURES.some((k) => !!m.maps[k]);
const emission = (m: MaterialValue): V4 => (m.flags.emission ? m.b : [m.b[0], m.b[1], m.b[2], 0]);

/** Where one side's pictures are read in the mixed tile: uv = turn(q - 0.5 - offset of the result) x repeats + 0.5 + its offset. */
interface Side {
  m: MaterialValue;
  repeats: number;
  /** Quarter turns against the result's picture. */
  quarter: number;
  offset: [number, number];
}

const quarterOf = (m: MaterialValue, host: MaterialValue): number => {
  const p = m.phys!, h = host.phys!;
  // a different grain is a quarter turn on the faces that show both; turns snap to quarters so the tile still wraps
  const way = (g: typeof p.mapGrain) => (g === 'piece' ? 'x' : (g ?? 'x')); // Each piece: the picture's own left-to-right, as with X
  const grain = way(p.mapGrain) === way(h.mapGrain) ? 0 : 90;
  return ((Math.round(((p.mapTurn ?? 0) - (h.mapTurn ?? 0) + grain) / 90) % 4) + 4) % 4;
};

const sideWgsl = (n: string): string => `
fn at_${n}(uv: vec2f) -> vec2f {
  let q = uv - 0.5 - u.off;
  let c = u.turn_${n}.x;
  let s = u.turn_${n}.y;
  return vec2f(c * q.x - s * q.y, s * q.x + c * q.y) * u.turn_${n}.z + 0.5 + u.off_${n};
}`;

/** A wrapping bilinear read at the mip level that matches how densely the picture is repeated. */
const READ_WGSL = `
fn readWrap(t: texture_2d<f32>, uv: vec2f, repeats: f32) -> vec4f {
  let d0 = vec2f(textureDimensions(t, 0));
  let ratio = d0 * repeats / u.size;
  let level = clamp(i32(floor(log2(max(max(ratio.x, ratio.y), 1.0)) + 0.5)), 0, i32(textureNumLevels(t)) - 1);
  let d = vec2i(textureDimensions(t, level));
  let p = fract(uv) * vec2f(d) - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let a = (i + d) % d;
  let b = (i + 1 + d) % d;
  return mix(mix(textureLoad(t, a, level), textureLoad(t, vec2i(b.x, a.y), level), f.x), mix(textureLoad(t, vec2i(a.x, b.y), level), textureLoad(t, b, level), f.x), f.y);
}`;

export interface MixOptions {
  /** The Mix slider, used where no mask picture is wired. */
  amount: number;
  mask: ImageValue | null;
  /** 0..1: how much the higher of the two height pictures wins near the edge. */
  heightBlend: number;
  /** 0..1: how much B lies like water, at a level the mix sets: the low places of A fill first, its high places stay dry longest. */
  fill?: number;
  /** The mask changes with time (so the mixed relief does). */
  maskMoves?: boolean;
  /** Told when layers had to be left out. */
  note?: (text: string) => void;
}

/** The darkest and the brightest value of a mask (0..255), looked for in every texel: 8 x 8 blocks at a time, then read back. */
async function range(gpu: NodeGpu, mask: ImageValue): Promise<[number, number]> {
  let from: ImageValue = mask;
  let first = true;
  while (first || from.width > 8 || from.height > 8) {
    const next = gpu.pass({
      label: `mix material range ${first ? 'mask' : 'blocks'}`,
      size: { width: Math.ceil(from.width / 8), height: Math.ceil(from.height / 8), unit: 1 },
      textures: { src: from },
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = vec2i(textureDimensions(src));
  var lo = 1.0;
  var hi = 0.0;
  for (var y = 0; y < 8; y++) {
    for (var x = 0; x < 8; x++) {
      let c = textureLoad(src, min(vec2i(px) * 8 + vec2i(x, y), d - 1), 0);
      ${first ? `let v = clamp(luma(c.rgb), 0.0, 1.0);
      lo = min(lo, v);
      hi = max(hi, v);` : `lo = min(lo, c.r);
      hi = max(hi, c.g);`}
    }
  }
  return vec4f(lo, hi, 0.0, 1.0);
}`,
    });
    from = next;
    first = false;
  }
  const data = await gpu.read(from);
  let lo = 255, hi = 0;
  for (let i = 0; i < data.length; i += 4) {
    lo = Math.min(lo, data[i]);
    hi = Math.max(hi, data[i + 1]);
  }
  return [lo, hi];
}

function capped(layers: MaterialLayer[], note: ((text: string) => void) | undefined): MaterialLayer[] {
  if (layers.length <= MAX_LAYERS) return layers;
  note?.(`Only ${MAX_LAYERS} layers are kept: the lowest ${layers.length - MAX_LAYERS} are left out.`);
  return layers.slice(layers.length - MAX_LAYERS);
}
const layered = (bottom: MaterialValue, layers: MaterialLayer[]): MaterialValue => (layers.length ? { ...bottom, layers } : bottom);

/**
 * Mix Material with a surface mask wired: nothing is baked. B is laid over A as one more layer where the mask is white, and B's own
 * layers follow, each only where the mask is too.
 */
export function mixLayered(
  _gpu: NodeGpu,
  matA: MaterialValue,
  matB: MaterialValue,
  opts: { mask: SurfaceMaskValue; amount?: number; heightBlend: number; raise?: number; note?: (text: string) => void },
): MaterialValue {
  const over = (l: MaterialLayer): MaterialLayer => ({ ...l, material: toPhysical(l.material) });
  // a mask that can mark nothing (Strength 0) adds no layer: the picture is that of A alone, with its mesh left as it is
  if (opts.mask.terms.some((t) => t.strength <= 0 && !t.invert && t.where !== 'picture')) return layered(toPhysical(bottomOf(matA)), (matA.layers ?? []).map(over));
  const layers = [
    ...(matA.layers ?? []).map(over),
    { material: toPhysical(bottomOf(matB)), mask: opts.mask, heightBlend: clamp01(opts.heightBlend), ...(opts.raise ? { raise: opts.raise } : {}) },
    ...(matB.layers ?? []).map((l) => ({ ...over(l), mask: maskAnd(opts.mask, l.mask) })),
  ];
  return layered(toPhysical(bottomOf(matA)), capped(layers, opts.note));
}

/** A mix by the slider or a picture. Where a side has layers of its own, the mix is made of each pair and laid out the same way. */
export async function mixMaterials(gpu: NodeGpu, matA: MaterialValue, matB: MaterialValue, opts: MixOptions): Promise<MaterialValue> {
  if (!matA.layers?.length && !matB.layers?.length) return mixBaked(gpu, matA, matB, opts);
  const amount = clamp01(opts.amount);
  if (!opts.mask) {
    if (amount <= 0) return toPhysical(matA);
    if (amount >= 1) return toPhysical(matB);
  } else {
    const [lo, hi] = await range(gpu, opts.mask);
    if (hi <= 0) return toPhysical(matA);
    if (lo >= 255) return toPhysical(matB);
  }
  const A = bottomOf(matA), B = bottomOf(matB);
  const bottom = await mixBaked(gpu, A, B, opts);
  const layers: MaterialLayer[] = [];
  for (const l of matA.layers ?? []) layers.push({ ...l, material: await mixBaked(gpu, l.material, B, opts) });
  for (const l of matB.layers ?? []) layers.push({ ...l, material: await mixBaked(gpu, A, l.material, opts) });
  return layered(bottom, capped(layers, opts.note));
}

async function mixBaked(gpu: NodeGpu, matA: MaterialValue, matB: MaterialValue, opts: MixOptions): Promise<MaterialValue> {
  const A = toPhysical(matA);
  const B = toPhysical(matB);
  const amount = clamp01(opts.amount);
  const byHeight = opts.heightBlend > 0 && !!A.maps.height && !!B.maps.height;
  const fills = (opts.fill ?? 0) > 0 && !!A.maps.height;
  const perPixel = !!opts.mask || byHeight || fills;
  if (!opts.mask) {
    if (amount <= 0) return A;
    if (amount >= 1) return B;
  } else {
    // a mask that is black (or white) everywhere is one side alone: no bake, and nothing is lost to the bake's 8 bits
    const [lo, hi] = await range(gpu, opts.mask);
    if (hi <= 0) return A;
    if (lo >= 255) return B;
  }

  // ---- the tile
  const picA = hasPictures(A), picB = hasPictures(B);
  const host = !picA && picB ? B : A;
  const scales = [...(picA ? [A.d[0]] : []), ...(picB ? [B.d[0]] : [])];
  const scale = scales.length ? Math.min(...scales) : A.d[0];
  const side = (m: MaterialValue, pictured: boolean): Side => ({
    m,
    repeats: pictured ? Math.max(1, Math.round(m.d[0] / scale)) : 1,
    quarter: pictured ? quarterOf(m, host) : 0,
    offset: pictured ? [m.d[1], m.d[2]] : [host.d[1], host.d[2]],
  });
  const sa = side(A, picA), sb = side(B, picB);

  let width = opts.mask?.width ?? 4;
  let height = opts.mask?.height ?? 4;
  for (const s of [sa, sb]) {
    for (const key of [...PICTURES, 'height'] as const) {
      const map = s.m.maps[key];
      if (!map || (key === 'height' && !byHeight && !(fills && s === sa))) continue;
      width = Math.max(width, map.width * s.repeats);
      height = Math.max(height, map.height * s.repeats);
    }
  }
  const size = { width: Math.min(MAX_SIZE, width), height: Math.min(MAX_SIZE, height), unit: 1 };

  const turnOf = (s: Side): V4 => {
    const c = [1, 0, -1, 0][s.quarter], sn = [0, 1, 0, -1][s.quarter];
    return [c, sn, s.repeats, 0];
  };
  const common: Record<string, UniformValue> = {
    off: [host.d[1], host.d[2]], turn_a: turnOf(sa), turn_b: turnOf(sb), off_a: sa.offset, off_b: sb.offset, t: amount,
  };
  let weight: ImageValue | null = null;
  /** One baked picture: `body` returns the pixel; `mw(uv)` is how much of B it holds, `at_a(uv)` / `at_b(uv)` where a side is read. */
  const bake = (label: string, textures: Record<string, ImageValue>, uniforms: Record<string, UniformValue>, body: string, format: 'rgba8unorm' | 'rgba16float' = 'rgba8unorm') =>
    gpu.pass({
      label: `mix material ${label}`,
      size,
      format,
      textures: { ...textures, ...(weight ? { wt: weight } : {}) },
      uniforms: { ...common, ...uniforms },
      wgsl: `${READ_WGSL}${sideWgsl('a')}${sideWgsl('b')}
fn mw(uv: vec2f) -> f32 { return ${weight ? 'textureSampleLevel(wt, smpNearest, uv, 0.0).r' : 'u.t'}; }
${body}`,
    });

  // ---- how much of B each place has
  if (perPixel) {
    const textures: Record<string, ImageValue> = {
      ...(opts.mask ? { mk: opts.mask } : {}),
      ...(byHeight || fills ? { ha: A.maps.height! } : {}),
      ...(byHeight ? { hb: B.maps.height! } : {}),
    };
    weight = bake(
      'weight',
      textures,
      { hw: clamp01(opts.heightBlend), fill: clamp01(opts.fill ?? 0) },
      `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var t = ${opts.mask ? 'clamp(luma(textureSampleLevel(mk, smp, uv, 0.0).rgb), 0.0, 1.0)' : 'u.t'};
  ${byHeight ? `let ea = luma(readWrap(ha, at_a(uv), u.turn_a.z).rgb) * ${1 - HEIGHT_DEPTH} + (1.0 - t);
  let eb = luma(readWrap(hb, at_b(uv), u.turn_b.z).rgb) * ${1 - HEIGHT_DEPTH} + t;
  let top = max(ea, eb) - ${HEIGHT_DEPTH};
  let wa = max(ea - top, 0.0);
  let wb = max(eb - top, 0.0);
  t = mix(t, wb / max(wa + wb, 1e-5), u.hw);` : ''}
  ${fills ? `let level = t * ${1 + 2 * SHORE} - ${SHORE};
  let ground = luma(readWrap(ha, at_a(uv), u.turn_a.z).rgb);
  t = mix(t, smoothstep(-${SHORE}, ${SHORE}, level - ground), u.fill);` : ''}
  return vec4f(t, t, t, 1.0);
}`,
    );
  }

  const pa = A.phys!, pb = B.phys!;
  const maps: MaterialValue['maps'] = {
    colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null,
    environment: A.maps.environment ?? B.maps.environment,
    background: A.maps.background ?? B.maps.background,
  };

  // the average of the mix, only read back when a setting without a picture channel needs it
  const plain = (p: MaterialPhys) => JSON.stringify([p.ior, p.specularTint, p.anisotropyAngle, p.absorbColor, p.absorbDepth, p.subsurfaceRadius, p.subsurfaceScale, p.coatIor, p.coatTint, p.sheenRoughness, p.sheenTint, p.filmThickness, p.filmIor]);
  const skies = (m: MaterialValue) => JSON.stringify([m.skyTop, m.skyHorizon, m.skyBottom]);
  let mean = amount;
  if (weight && (plain(pa) !== plain(pb) || skies(A) !== skies(B))) {
    const small = gpu.mipped(weight);
    const probe = gpu.pass({
      label: 'mix material average', size: { width: 16, height: 16, unit: 1 }, textures: { wt: small },
      uniforms: { level: Math.max(0, Math.log2(Math.max(size.width, size.height) / 16)) },
      wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(wt, smp, uv, u.level); }',
    });
    const data = await gpu.read(probe);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i];
    mean = sum / ((data.length / 4) * 255);
  }

  // ---- the three packs: a number per side, or what its picture says
  const numbers = (m: MaterialValue): Record<string, number> => ({
    roughness: m.a[0], metallic: m.a[1], transmission: m.phys!.transmission,
    coat: m.phys!.coat, coatRoughness: m.phys!.coatRoughness, subsurface: m.phys!.subsurface,
    sheen: m.phys!.sheen, anisotropy: m.phys!.anisotropy, specularLevel: m.phys!.specularLevel,
  });
  const na = numbers(A), nb = numbers(B);
  const wired = new Set<string>();
  for (const [name, keys] of Object.entries(PHYS_PACKS) as [PackName, readonly string[]][]) {
    const pictured = (m: MaterialValue) => !!m.maps[name] || (name === 'packA' && !!m.maps.roughnessMap);
    if (!pictured(A) && !pictured(B) && !(perPixel && keys.some((k) => na[k] !== nb[k]))) continue;
    const textures: Record<string, ImageValue> = {};
    const uniforms: Record<string, UniformValue> = {};
    const read = (m: MaterialValue, n: 'a' | 'b', num: Record<string, number>): string => {
      uniforms[`n_${n}`] = [num[keys[0]], num[keys[1]], num[keys[2]]];
      let code = `var v_${n} = u.n_${n};\n`;
      const pack = m.maps[name];
      if (pack) {
        textures[`pk_${n}`] = pack;
        code += `  v_${n} = readWrap(pk_${n}, at_${n}(uv), u.turn_${n}.z).rgb;\n`;
      }
      const rm = name === 'packA' ? m.maps.roughnessMap : null;
      if (rm) {
        textures[`rm_${n}`] = rm;
        code += `  let r_${n} = readWrap(rm_${n}, at_${n}(uv), u.turn_${n}.z);\n  v_${n}.x = clamp(v_${n}.x * luma(r_${n}.rgb / max(r_${n}.a, 1e-4)) * 2.0, 0.03, 1.0);\n`;
      }
      return code;
    };
    const code = `${read(A, 'a', na)}  ${read(B, 'b', nb)}`;
    maps[name] = gpu.mipped(bake(name, textures, uniforms, `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${code}  return vec4f(mix(v_a, v_b, mw(uv)), 1.0);
}`));
    for (const k of keys) if (na[k] > 0 || nb[k] > 0 || pa.wired?.includes(k) || pb.wired?.includes(k)) wired.add(k);
  }

  // ---- colour and opacity
  let base = lerp3(A.base, B.base, mean);
  let alpha = lerp(A.a[3], B.a[3], mean);
  const colorDiffers = A.base.some((v, i) => v !== B.base[i]) || A.a[3] !== B.a[3];
  if (A.maps.colorMap || B.maps.colorMap || (perPixel && colorDiffers)) {
    const textures: Record<string, ImageValue> = {};
    const read = (m: MaterialValue, n: 'a' | 'b'): string => {
      let code = `var v_${n} = u.c_${n};\n`;
      if (m.maps.colorMap) {
        textures[`cm_${n}`] = m.maps.colorMap;
        code += `  let m_${n} = readWrap(cm_${n}, at_${n}(uv), u.turn_${n}.z);\n  v_${n} *= vec4f(m_${n}.rgb / max(m_${n}.a, 1e-4), m_${n}.a);\n`;
      }
      return code;
    };
    const code = `${read(A, 'a')}  ${read(B, 'b')}`;
    maps.colorMap = gpu.mipped(bake('colour', textures, { c_a: [...A.base, A.a[3]], c_b: [...B.base, B.a[3]] }, `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${code}  let v = mix(v_a, v_b, mw(uv));
  return vec4f(v.rgb * v.a, v.a);
}`));
    base = [1, 1, 1];
    alpha = 1;
  }

  // ---- how far the surface moves: both sides in scene units (a side that does not move it stays at 0)
  const reliefMode = A.maps.relief || B.maps.relief ? (pa.reliefMode === 'both' || pb.reliefMode === 'both' ? 'both' : 'displace') : null;
  const edgeRound = Math.max(...[pa, pb].map((q) => (q.reliefMode ? (q.edgeRound ?? 0) : 0)));
  const worn = edgeRound > 0 ? { edgeRound } : {};
  const reliefRead = (textures: Record<string, ImageValue>): string =>
    ([[A, 'a'], [B, 'b']] as const).map(([m, n]) => {
      if (!m.maps.relief) return `fn rel_${n}(uv: vec2f) -> f32 { return 0.0; }`;
      textures[`rl_${n}`] = m.maps.relief;
      return `fn rel_${n}(uv: vec2f) -> f32 { return readWrap(rl_${n}, at_${n}(uv), u.turn_${n}.z).r; }`;
    }).join('\n');
  if (reliefMode) {
    const textures: Record<string, ImageValue> = {};
    const reads = reliefRead(textures);
    maps.relief = gpu.mipped(bake('relief', textures, {}, `${reads}
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(mix(rel_a(uv), rel_b(uv), mw(uv)), 0.0, 0.0, 1.0); }`, 'rgba16float'));
  }

  // ---- normals: each side's slopes, at its strength, turned with its picture
  // With Both, the shading keeps the shape's own normals, so the normal picture also gets what the sides' pictures do not hold: the
  // step from one side's level to the other's, and the slopes of a side that only moves the surface.
  const steps = reliefMode === 'both' && (perPixel || pa.reliefMode === 'displace' || pb.reliefMode === 'displace');
  if (A.maps.normalMap || B.maps.normalMap || steps) {
    const textures: Record<string, ImageValue> = {};
    const read = (m: MaterialValue, n: 'a' | 'b'): string => {
      let code = `var v_${n} = vec3f(0.0, 0.0, 1.0);\n`;
      if (m.maps.normalMap) {
        textures[`nm_${n}`] = m.maps.normalMap;
        code += `  let m_${n} = readWrap(nm_${n}, at_${n}(uv), u.turn_${n}.z);
  if (m_${n}.a > 1e-3) {
    let t = m_${n}.rgb / m_${n}.a * 2.0 - 1.0;
    let s = t.xy / max(t.z, 0.1) * u.k_${n};
    let c = u.turn_${n}.x;
    let sn = u.turn_${n}.y;
    v_${n} = normalize(vec3f(s.x * c - s.y * sn, s.x * sn + s.y * c, 1.0));
  }\n`;
      }
      return code;
    };
    const code = `${read(A, 'a')}  ${read(B, 'b')}`;
    const uniforms: Record<string, UniformValue> = { k_a: A.f[2], k_b: B.f[2] };
    let helpers = '';
    let out = 'return vec4f(normalize(mix(v_a, v_b, mw(uv))) * 0.5 + 0.5, 1.0);';
    if (steps) {
      const only = (m: MaterialValue) => (m.phys!.reliefMode === 'displace' ? 1 : 0);
      uniforms.own = [only(A), only(B)];
      uniforms.per = scale / 2;
      // the slopes of a level: how much it rises to the right and upward, per scene unit
      const slope = (f: string) => `vec2f(${f}(fract(uv + vec2f(d.x, 0.0))) - ${f}(fract(uv - vec2f(d.x, 0.0))), ${f}(fract(uv - vec2f(0.0, d.y))) - ${f}(fract(uv + vec2f(0.0, d.y)))) * u.size * u.per`;
      helpers = reliefRead(textures);
      out = `let n = normalize(mix(v_a, v_b, mw(uv)));
  let d = 1.0 / u.size;
  let t = mw(uv);
  var s = -n.xy / max(n.z, 0.1);
  s += ${slope('mw')} * (rel_b(uv) - rel_a(uv));
  s += ${slope('rel_a')} * (u.own.x * (1.0 - t)) + ${slope('rel_b')} * (u.own.y * t);
  return vec4f(normalize(vec3f(-s, 1.0)) * 0.5 + 0.5, 1.0);`;
    }
    maps.normalMap = gpu.mipped(bake('normal', textures, uniforms, `${helpers}fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${code}  ${out}
}`, 'rgba16float'));
  }

  // ---- glow
  const ea = emission(A), eb = emission(B);
  const top = Math.max(ea[3], eb[3]);
  let glow: V4;
  const glowDiffers = ea.some((v, i) => v !== eb[i]) && top > 0;
  if (A.maps.emissionMap || B.maps.emissionMap || (perPixel && glowDiffers)) {
    const textures: Record<string, ImageValue> = {};
    const read = (m: MaterialValue, n: 'a' | 'b'): string => {
      let code = `var v_${n} = srgbToLinear(clamp(u.e_${n}.rgb, vec3f(0.0), vec3f(1.0))) * u.e_${n}.w;\n`;
      if (m.maps.emissionMap) {
        textures[`em_${n}`] = m.maps.emissionMap;
        code += `  v_${n} *= srgbToLinear(clamp(readWrap(em_${n}, at_${n}(uv), u.turn_${n}.z).rgb, vec3f(0.0), vec3f(1.0)));\n`;
      }
      return code;
    };
    const code = `${read(A, 'a')}  ${read(B, 'b')}`;
    maps.emissionMap = gpu.mipped(bake('emission', textures, { e_a: ea, e_b: eb, top: Math.max(top, 1e-4) }, `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${code}  return vec4f(linearToSrgb(clamp(mix(v_a, v_b, mw(uv)) / u.top, vec3f(0.0), vec3f(1.0))), 1.0);
}`));
    glow = [1, 1, 1, top];
  } else {
    const strength = lerp(ea[3], eb[3], mean);
    const col = [0, 1, 2].map((i) => (strength > 0 ? lerp(ea[i] * ea[3], eb[i] * eb[3], mean) / strength : lerp(ea[i], eb[i], mean)));
    glow = [col[0], col[1], col[2], strength];
  }

  // ---- the height, kept so that this mix can be height blended again
  if (A.maps.height || B.maps.height) {
    const textures: Record<string, ImageValue> = {};
    const read = (m: MaterialValue, n: 'a' | 'b'): string => {
      if (!m.maps.height) return `let v_${n} = 0.5;\n`;
      textures[`h_${n}`] = m.maps.height;
      return `let v_${n} = luma(readWrap(h_${n}, at_${n}(uv), u.turn_${n}.z).rgb);\n`;
    };
    const code = `${read(A, 'a')}  ${read(B, 'b')}`;
    maps.height = gpu.mipped(bake('height', textures, {}, `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${code}  return vec4f(vec3f(mix(v_a, v_b, mw(uv))), 1.0);
}`));
  }

  // ---- numbers without a picture: weighted by how much of each side's layer is there
  const by = (amountA: number, amountB: number): number => {
    const x = amountA * (1 - mean), y = amountB * mean;
    return x + y > 0 ? y / (x + y) : mean;
  };
  const coat = by(pa.coat, pb.coat), sheen = by(pa.sheen, pb.sheen), sss = by(pa.subsurface, pb.subsurface), thru = by(pa.transmission, pb.transmission), aniso = by(pa.anisotropy, pb.anisotropy);
  const h = host.phys!;
  const phys: MaterialPhys = {
    ior: lerp(pa.ior, pb.ior, mean),
    specularLevel: lerp(pa.specularLevel, pb.specularLevel, mean),
    specularTint: lerp3(pa.specularTint, pb.specularTint, mean),
    anisotropy: lerp(pa.anisotropy, pb.anisotropy, mean),
    anisotropyAngle: lerp(pa.anisotropyAngle, pb.anisotropyAngle, aniso),
    transmission: lerp(pa.transmission, pb.transmission, mean),
    absorbColor: lerp3(pa.absorbColor, pb.absorbColor, thru),
    absorbDepth: lerp(pa.absorbDepth, pb.absorbDepth, thru),
    subsurface: lerp(pa.subsurface, pb.subsurface, mean),
    subsurfaceRadius: lerp3(pa.subsurfaceRadius, pb.subsurfaceRadius, sss),
    subsurfaceScale: lerp(pa.subsurfaceScale, pb.subsurfaceScale, sss),
    coat: lerp(pa.coat, pb.coat, mean),
    coatRoughness: lerp(pa.coatRoughness, pb.coatRoughness, coat),
    coatIor: lerp(pa.coatIor, pb.coatIor, coat),
    coatTint: lerp3(pa.coatTint, pb.coatTint, coat),
    sheen: lerp(pa.sheen, pb.sheen, mean),
    sheenRoughness: lerp(pa.sheenRoughness, pb.sheenRoughness, sheen),
    sheenTint: lerp3(pa.sheenTint, pb.sheenTint, sheen),
    filmThickness: lerp(pa.filmThickness, pb.filmThickness, mean),
    filmIor: lerp(pa.filmIor, pb.filmIor, mean),
    wired: [...wired].sort(),
    mapFrame: h.mapFrame, mapPlace: h.mapPlace, mapGrain: h.mapGrain, mapTurn: h.mapTurn, ...(h.mapTiles ? { mapTiles: h.mapTiles } : {}),
    // Steepest slope and Worn edges: the larger of the two that move the surface
    ...(reliefMode ? { reliefMode, reliefSlope: Math.max(...[pa, pb].filter((q) => q.reliefMode).map((q) => q.reliefSlope ?? 56)), ...(pa.reliefMoves || pb.reliefMoves || opts.maskMoves ? { reliefMoves: true } : {}), ...worn } : {}),
  };
  return {
    kind: 'material',
    model: 'physical',
    phys,
    flags: { clay: false, triplanar: host.flags.triplanar, emission: glow[3] > 0 || !!maps.emissionMap, rim: false, sky: true, envAmbient: false },
    base: rgb(base),
    a: [lerp(A.a[0], B.a[0], mean), lerp(A.a[1], B.a[1], mean), lerp(A.a[2], B.a[2], mean), alpha],
    b: glow,
    c: host.c,
    d: [scale, host.d[1], host.d[2], 0],
    e: host.e,
    f: [host.f[0], host.f[1], 1, 0],
    skyTop: lerp3(A.skyTop, B.skyTop, mean),
    skyHorizon: lerp3(A.skyHorizon, B.skyHorizon, mean),
    skyBottom: lerp3(A.skyBottom, B.skyBottom, mean),
    maps,
  };
}
