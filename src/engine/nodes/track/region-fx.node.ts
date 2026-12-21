import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import type { ParamDef } from '../../types';
import { assignEffects, type GiveMode } from '../../lib/region-fx-assign';
import { areaOf, validRegions } from '../../lib/track-core';
import { MAX_REGIONS, REGION_WGSL, regionTable } from '../../lib/track-gpu';
import { SHAPE_WGSL, regionShapeTable } from '../../lib/region-shape';

const GIVE = [
  { value: 'all', label: 'All regions get A' },
  { value: 'cycle', label: 'Take turns by region' },
  { value: 'size', label: 'By size, largest first' },
  { value: 'left', label: 'Left to right' },
  { value: 'top', label: 'Top to bottom' },
  { value: 'label', label: 'By label or id' },
  { value: 'random', label: 'Random per region' },
] as const;
const GIVE_HINTS: Record<(typeof GIVE)[number]['value'], string> = {
  all: 'Every region gets effect A. Example: pixelate everything that moves.',
  cycle: 'Regions take turns A, B, C, D in the order they appeared. Example: every other object is blurred.',
  size: 'The biggest region gets A, the next B, and so on. Example: blur the biggest, pixelate the rest.',
  left: 'The region furthest left gets A, the next B, and so on.',
  top: 'The region highest up gets A, the next B, and so on.',
  label: 'You type which labels or ids get each effect. Example: A gets "person", B gets "car".',
  random: 'Each region gets a random effect that stays the same for that region. Change Seed to reshuffle.',
};

/** Where an effect slot gets its look from. 'wire' / 'off' use only the wired picture; the rest are built in (see BUILTIN_WGSL). */
const FX = [
  { value: 'wire', label: 'From its wire' },
  { value: 'off', label: 'Off' },
  { value: 'pixelate', label: 'Pixelate' },
  { value: 'blur', label: 'Blur' },
  { value: 'invert', label: 'Invert' },
  { value: 'bw', label: 'Black and white' },
  { value: 'tint', label: 'Tint' },
  { value: 'brighten', label: 'Brighten' },
  { value: 'darken', label: 'Darken' },
  { value: 'outline', label: 'Outline' },
  { value: 'hide', label: 'Hide, see through' },
  { value: 'solid', label: 'Solid color' },
  { value: 'dither', label: 'Dither' },
  { value: 'oilslick', label: 'Oil Slick' },
  { value: 'smear', label: 'Smear' },
  { value: 'voxel', label: 'Voxels' },
] as const;
type FxKind = (typeof FX)[number]['value'];
/** Index of a built-in in the shader (0 = none). */
const BUILTIN_ID: Record<string, number> = { pixelate: 1, blur: 2, invert: 3, bw: 4, tint: 5, brighten: 6, darken: 7, outline: 8, hide: 9, solid: 10, dither: 11, oilslick: 12, smear: 13, voxel: 14 };
const FX_HINT = 'Built-in effects need no wiring. To use your own effect instead, wire a picture into the matching Effect picture socket.';
const FX_OPTION_HINTS: Partial<Record<FxKind, string>> = {
  wire: 'Uses the picture wired into this effect. Nothing happens until you wire one.',
  off: 'Not used. A picture wired into this effect picture socket is still used.',
  pixelate: 'Big blocky pixels, for example to hide faces.',
  blur: 'Soft focus, for example to hide a number plate.',
  invert: 'Flips the colors to a negative.',
  bw: 'Removes the color.',
  tint: 'Colors the area with the color below.',
  brighten: 'Makes the area lighter or glowing.',
  darken: 'Makes the area darker.',
  outline: 'Turns the area into a line drawing.',
  hide: 'Makes the area see through, so what is behind shows.',
  solid: 'Covers the area with the color below, like a censor bar. A see-through color lets the picture show.',
  dither: 'Few colours with a dot pattern, like old computer screens. More amount, bigger dots and fewer colours.',
  oilslick: 'Rainbow colours that swirl like oil on water or a soap bubble, and slowly move.',
  smear: 'Drags the picture sideways into streaks, like a smudged wet painting. More amount, longer streaks.',
  voxel: 'Chunky blocks with a light top-left edge and dark bottom-right edge, so they look like little cubes. More amount, bigger blocks.',
};
const COLOR_FX = (k: unknown) => k === 'tint' || k === 'solid';
const EFFECTS = ['A', 'B', 'C', 'D'] as const;

const SHAPES = [
  { value: 'rect', label: 'Box' },
  { value: 'rounded', label: 'Rounded box' },
  { value: 'ellipse', label: 'Ellipse' },
] as const;

const CUTS = [
  { value: 'auto', label: 'Automatic' },
  { value: 'box', label: 'Box' },
  { value: 'object', label: 'Object shape' },
] as const;
const CUT_HINTS: Record<(typeof CUTS)[number]['value'], string> = {
  auto: 'Follows the real outline of each thing when the regions have one (Blob Tracker and Regions From Mask make them), otherwise the box.',
  box: 'Always the box, shaped by the Shape setting below.',
  object: 'Follows the outline of each thing. A region with no outline still uses its box.',
};

const LABEL_HINT = 'Labels or ids, comma separated, e.g. "person, 12". A word matches any label that contains it.';
const byLabel = (p: Record<string, unknown>) => p.give === 'label';

/** The built-in effects, chosen by uniforms (bk = kind per effect, ba = amount, bc0..bc3 = color) so switching them never compiles a new shader. */
const BUILTIN_WGSL = /* wgsl */ `
fn bfxLuma(p: vec2f) -> f32 { return luma(textureSampleLevel(src, smp, p / u.size, 0.0).rgb); }
fn builtinFx(kind: i32, amt: f32, col: vec4f, org: vec4f, uv: vec2f, px: vec2f) -> vec4f {
  let m = min(u.size.x, u.size.y);
  let a = org.a;
  let c = select(vec3f(0.0), org.rgb / max(a, 0.0001), a > 0.0001);
  var o = c;
  if (kind == 1) {
    let cell = amt * 0.06 * m;
    if (cell < 1.5) { return org; }
    let ctr = (floor(px / cell) + vec2f(0.5)) * cell;
    let q = cell * 0.25;
    let t = textureSampleLevel(src, smp, (ctr + vec2f(-q, -q)) / u.size, 0.0) + textureSampleLevel(src, smp, (ctr + vec2f(q, -q)) / u.size, 0.0)
          + textureSampleLevel(src, smp, (ctr + vec2f(-q, q)) / u.size, 0.0) + textureSampleLevel(src, smp, (ctr + vec2f(q, q)) / u.size, 0.0);
    return t * 0.25;
  }
  if (kind == 2) {
    let r = amt * 0.03 * m;
    if (r < 0.5) { return org; }
    var acc = vec4f(0.0);
    for (var j = 0; j < 24; j++) {
      let fj = f32(j);
      let rr = sqrt((fj + 0.5) / 24.0);
      let th = fj * 2.39996323;
      acc += textureSampleLevel(src, smp, (px + vec2f(cos(th), sin(th)) * rr * r) / u.size, 0.0);
    }
    return acc / 24.0;
  }
  if (kind == 3) { o = mix(c, vec3f(1.0) - c, amt); }
  else if (kind == 4) { o = mix(c, vec3f(luma(c)), amt); }
  else if (kind == 5) { o = mix(c, clamp(col.rgb * (0.2 + 1.1 * luma(c)), vec3f(0.0), vec3f(1.0)), amt); }
  else if (kind == 6) { o = clamp(c * (1.0 + amt) + vec3f(amt * 0.1), vec3f(0.0), vec3f(1.0)); }
  else if (kind == 7) { o = c * (1.0 - 0.9 * amt); }
  else if (kind == 8) {
    let d = max(1.0, m * 0.002);
    let gx = bfxLuma(px + vec2f(d, 0.0)) - bfxLuma(px - vec2f(d, 0.0));
    let gy = bfxLuma(px + vec2f(0.0, d)) - bfxLuma(px - vec2f(0.0, d));
    o = mix(c, vec3f(clamp(length(vec2f(gx, gy)) * 4.0, 0.0, 1.0)), amt);
  }
  else if (kind == 11) {
    let cell = max(1.0, floor(1.0 + amt * 0.02 * m));
    let q = floor(px / cell);
    let bx = i32(q.x) & 3;
    let by = i32(q.y) & 3;
    let xy = bx ^ by;
    let bi = (xy & 1) * 8 + (by & 1) * 4 + ((xy >> 1) & 1) * 2 + ((by >> 1) & 1);
    let thr = (f32(bi) + 0.5) / 16.0 - 0.5;
    let lv = mix(255.0, 2.0, clamp(amt, 0.0, 1.0));
    let lq = floor(clamp(c + vec3f(thr / max(lv, 1.0) * 1.0), vec3f(0.0), vec3f(1.0)) * lv + vec3f(0.5)) / max(lv, 1.0);
    o = mix(c, lq, clamp(amt * 4.0, 0.0, 1.0));
  }
  else if (kind == 12) {
    let l = luma(c);
    let w = (px / u.size - vec2f(0.5)) * 6.0;
    let sw = sin(w.x + u.time + sin(w.y * 1.3 - u.time)) * 0.5 + 0.5;
    let ph = (l * 1.5 + sw * 0.6 + w.y * 0.1) * 6.2831853;
    let rb = vec3f(0.5) + 0.5 * cos(ph + vec3f(0.0, 2.094, 4.188));
    o = mix(c, clamp(rb * (0.35 + 0.85 * l + 0.15), vec3f(0.0), vec3f(1.0)), amt);
  }
  else if (kind == 13) {
    let len = amt * 0.25 * u.size.x;
    if (len < 1.0) { return org; }
    var acc = vec4f(0.0);
    for (var j = 0; j < 16; j++) {
      let t = (f32(j) + 0.5) / 16.0;
      acc += textureSampleLevel(src, smp, (px + vec2f(-t * len, 0.0)) / u.size, 0.0);
    }
    return acc / 16.0;
  }
  else if (kind == 14) {
    if (amt < 0.02) { return org; }
    let cell = max(2.0, amt * 0.08 * m);
    let f = fract(px / cell);
    let ctr = (floor(px / cell) + vec2f(0.5)) * cell;
    let t = textureSampleLevel(src, smp, ctr / u.size, 0.0);
    let tc = select(vec3f(0.0), t.rgb / max(t.a, 0.0001), t.a > 0.0001);
    let e = 0.18;
    var sh = 1.0;
    if (f.x < e || f.y < e) { sh = 1.35; }
    if (f.x > 1.0 - e || f.y > 1.0 - e) { sh = 0.6; }
    return vec4f(clamp(tc * sh, vec3f(0.0), vec3f(1.0)) * a, a);
  }
  else if (kind == 9) { return org * (1.0 - amt); }
  else if (kind == 10) { let top = vec4f(col.rgb * col.a, col.a) * amt; return top + org * (1.0 - top.a); }
  return vec4f(o * a, a);
}
`;

/**
 * WGSL for one variant. `fxIdx` lists the effect pictures that are wired (0..3); `matte` = a shape mask is wired.
 * Regions are drawn largest first, so the smallest region has the last word where regions overlap.
 */
function shader(kind: 'image' | 'mask', fxIdx: number[], matte: boolean, csWgsl = '', shapes = false): string {
  // A wired effect is laid OVER the original picture, so its see-through parts show the picture (premultiplied over).
  const sampleFx = (k: number) => `over(sampleCrisp(fx${k + 1}, uv, vec2f(textureDimensions(fx${k + 1})) / u.size), org)`;
  const L = ['x', 'y', 'z', 'w'];
  const branches = [0, 1, 2, 3]
    .map((k) => `  if (k == ${k}) { return ${fxIdx.includes(k) ? sampleFx(k) : `builtinFx(i32(u.bk.${L[k]}), u.ba.${L[k]}, col${EFFECTS[k]}_at(uv), org, uv, px)`}; }`)
    .join('\n');
  // A region with an outline is cut to it (the outline is stretched over the grown box); the others fall through to the box shapes below.
  const objectCut = shapes
    ? `
  let si = regExtra(i, 1);
  if (si.x > 0.5) {
    if (abs(p.x) > hs.x || abs(p.y) > hs.y) { return 0.0; }
    let sw = i32(si.y);
    let sh = i32(si.z);
    let sa = regShape(i, sw, sh, p / (2.0 * hs) + vec2f(0.5), shpSoft(2.0 * hs, sw, sh, u.shapeEdge));
    ${matte ? 'return sa * textureSampleLevel(matte, smp, uv, 0.0).r;' : 'return sa;'}
  }`
    : '';
  const head = csWgsl + /* wgsl */ `
${REGION_WGSL}
${shapes ? SHAPE_WGSL : ''}
fn regCov(i: i32, px: vec2f, uv: vec2f) -> f32 {
  let b = regBox(i) * vec4f(u.size, u.size);
  let c = (b.xy + b.zw) * 0.5;
  let full = max(b.zw - b.xy, vec2f(0.0));
  let hs = max(full * (0.5 + u.grow * 0.01), vec2f(0.5));
  let p = px - c;${objectCut}
  var d = 0.0;
  if (u.shape < 0.5) { d = sdBox(p, hs); }
  else if (u.shape < 1.5) { d = sdRoundBox(p, hs, u.round * min(hs.x, hs.y)); }
  else { d = sdEllipse(p, hs); }
  var a = clamp(0.5 - d / u.feather, 0.0, 1.0);
  ${matte ? 'a = a * textureSampleLevel(matte, smp, uv, 0.0).r;' : ''}
  return a;
}`;
  if (kind === 'mask') {
    return /* wgsl */ `${head}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.n);
  var cov = 0.0;
  for (var i = 0; i < n; i++) {
    let a = regCov(i, px, uv);
    if (u.inv > 0.5) { cov = max(cov, a); continue; }
    if (a <= 0.0) { continue; }
    let e = i32(regExtra(i, 0).x);
    cov = mix(cov, select(0.0, 1.0, e >= 0), a);
  }
  if (u.inv > 0.5) { cov = 1.0 - cov; }
  return vec4f(cov, cov, cov, 1.0);
}`;
  }
  return /* wgsl */ `${head}
${BUILTIN_WGSL}
fn effectOf(k: i32, org: vec4f, uv: vec2f, px: vec2f) -> vec4f {
${branches}
  return org;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let org = textureSampleLevel(src, smp, uv, 0.0);
  let n = i32(u.n);
  if (u.inv > 0.5) {
    var un = 0.0;
    for (var i = 0; i < n; i++) { un = max(un, regCov(i, px, uv)); }
    var tgt = org;
    if (u.first >= 0.0) { tgt = effectOf(i32(u.first), org, uv, px); }
    return mix(org, tgt, (1.0 - un) * u.amount);
  }
  var col = org;
  for (var i = 0; i < n; i++) {
    let a = regCov(i, px, uv);
    if (a <= 0.0) { continue; }
    let e = i32(regExtra(i, 0).x);
    var tgt = org;
    if (e >= 0) { tgt = effectOf(e, org, uv, px); }
    col = mix(col, tgt, a);
  }
  return mix(org, col, u.amount);
}`;
}

/** Effect `k` (0..3) as the node sees it: its built-in kind (0 = none) from the params, `wire` marks that a picture is wired into it. */
function builtinOf(params: Record<string, unknown>, k: number): number {
  return BUILTIN_ID[String(params[`fx${EFFECTS[k]}`])] ?? 0;
}

/** Params of effect slots B..D: the row is shown once the effect before it is in use (an old node, with no value stored, shows all of them). */
function slotParams(): Record<string, ParamDef> {
  const out: Record<string, ParamDef> = {};
  EFFECTS.forEach((L, k) => {
    const prev = k > 0 ? `fx${EFFECTS[k - 1]}` : null;
    const shown = (p: Record<string, unknown>) => (prev === null ? true : p[prev] !== 'off' || (p[`fx${L}`] !== undefined && p[`fx${L}`] !== 'off'));
    // effects C and D are the extra slots: shown with the Advanced settings box
    const adv = k >= 2 ? { advanced: true } : {};
    out[`fx${L}`] = {
      ...adv,
      type: 'enum',
      default: k === 0 ? 'pixelate' : 'off',
      absent: 'wire',
      options: FX,
      optionHints: FX_OPTION_HINTS,
      label: `Effect ${L}`,
      ...(k === 0 ? { hint: FX_HINT } : {}),
      visibleIf: shown,
    } as ParamDef;
    out[`amt${L}`] = {
      ...adv,
      type: 'number',
      default: 1,
      min: 0,
      max: 1,
      step: 0.01,
      label: `${L} amount`,
      ...(k === 0 ? { hint: 'How strong the built-in effect is. For Pixelate, Dither and Voxels, how big the blocks are; for Blur and Smear, how far it spreads.' } : {}),
      visibleIf: (p) => shown(p) && !!BUILTIN_ID[String(p[`fx${L}`])],
    } as ParamDef;
    out[`col${L}`] = {
      ...adv,
      type: 'color',
      default: [1, 0.45, 0.15, 1],
      label: `${L} color`,
      perPixel: true,
      visibleIf: (p) => shown(p) && COLOR_FX(p[`fx${L}`]),
    } as ParamDef;
  });
  return out;
}

/** The one-line state shown on the node and in the phone list. */
export function regionFxSummary(p: Record<string, unknown>, wired?: ReadonlySet<string>): string {
  if (wired && !wired.has('image')) return 'Needs a picture: wire one into Picture';
  if (wired && !wired.has('regions')) return 'No regions yet: wire a Detect node into Regions';
  const names: string[] = [];
  EFFECTS.forEach((L, k) => {
    const w = !!wired?.has(`fx${k + 1}`);
    const kind = String(p[`fx${L}`] ?? 'wire');
    const b = BUILTIN_ID[kind] ? FX.find((f) => f.value === kind)!.label.toLowerCase() : '';
    const what = w ? 'your picture' : b;
    if (what) names.push(`${L} ${what}`);
  });
  const give = names.length > 1 ? ` · ${GIVE.find((g) => g.value === p.give)?.label.toLowerCase() ?? ''}` : '';
  if (!names.length) return 'No effect chosen: pick one for Effect A';
  return `${names.join(', ')}${give}${p.cut === 'object' ? ' · cut to each outline' : ''}${p.invert ? ' · everything except the regions' : ''}`;
}

export default defineNode({
  id: 'region-fx',
  title: 'Effects On Regions',
  category: 'track',
  description:
    'Applies an effect only inside the regions (boxes) found by a Detect node: pixelate or blur the moving things, invert the bright ones, and so on. Pick a built-in effect for Effect A and it just works. For anything fancier, build your own effect branch from the same picture and wire it into an Effect picture socket. See-through parts of an effect show the original picture. With several effects, choose which region gets which. Where regions overlap, the smallest one wins.',
  keywords: ['regions', 'effects', 'different', 'each', 'tracked', 'apply', 'per region', 'blobs', 'mask', 'censor', 'dither', '8-bit', 'halftone', 'rainbow', 'iridescent', 'oil slick', 'smear', 'drag', 'streak', 'voxel', 'lego', 'cubes', 'pixelate', 'blur', 'hide', 'moving'],
  guide: {
    does: 'Applies an effect only to the things a Detect node found, such as pixelating everything that moves.',
    steps: [
      'Wire your picture into Picture.',
      'Wire the regions of a Detect node (through Track) into Regions (boxes).',
      'Pick an effect for Effect A. To use your own effect instead, wire it into Effect A picture. See-through parts of your effect show the original picture.',
    ],
    needs: [
      { input: 'image', hint: 'The picture to change.' },
      { input: 'regions', hint: 'The boxes to change: they come from a Detect node.' },
    ],
    seeAlso: ['detect-motion', 'detect-blobs', 'track', 'region-overlay'],
  },
  optionalOutputs: ['mask'],
  inputs: {
    image: { type: 'image', required: true, label: 'Picture' },
    regions: { type: 'regions', required: true, label: 'Regions (boxes)' },
    fx1: { type: 'image', label: 'Effect A picture' },
    fx2: { type: 'image', label: 'Effect B picture' },
    fx3: { type: 'image', label: 'Effect C picture' },
    fx4: { type: 'image', label: 'Effect D picture' },
    matte: { type: 'mask', label: 'Shape mask', hint: 'Optional. The effect shows only where this mask is white AND inside a region box.' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Area' } },
  params: {
    ...slotParams(),
    give: { advanced: true,
      type: 'enum',
      default: 'all',
      options: GIVE,
      optionHints: GIVE_HINTS,
      label: 'Give effects',
      hint: 'How regions are shared out between the effects that are in use. Effects that are not in use are skipped.',
      visibleIf: (p) => p.fxB !== 'off' || p.fxC !== 'off' || p.fxD !== 'off',
    },
    labelsA: { advanced: true, type: 'string', default: '', label: 'Effect A gets', hint: LABEL_HINT, visibleIf: byLabel },
    labelsB: { advanced: true, type: 'string', default: '', label: 'Effect B gets', hint: LABEL_HINT, visibleIf: byLabel },
    labelsC: { advanced: true, type: 'string', default: '', label: 'Effect C gets', hint: LABEL_HINT, visibleIf: byLabel },
    labelsD: { advanced: true, type: 'string', default: '', label: 'Effect D gets', hint: LABEL_HINT, visibleIf: byLabel },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', visibleIf: (p) => p.give === 'random' },
    cut: {
      type: 'enum',
      default: 'auto',
      // a node saved before this setting existed cut to the box
      absent: 'box',
      options: CUTS,
      optionHints: CUT_HINTS,
      label: 'Cut to',
      hint: 'What each effect is cut to: the real outline of the thing, or its box.',
    },
    shapeEdge: { advanced: true, type: 'number', default: 0, min: 0, max: 40, step: 0.5, unit: 'px', label: 'Shape edge', hint: 'Softens the edge of an outline. 0 is as crisp as the screen allows.', visibleIf: (p) => p.cut !== 'box' },
    shape: { type: 'enum', default: 'rect', options: SHAPES, label: 'Box shape', hint: 'The shape used for things that have no outline of their own (and for all of them when Cut to is Box).', visibleIf: (p) => p.cut !== 'object' },
    roundness: { advanced: true, type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Roundness', visibleIf: (p) => p.cut !== 'object' && p.shape === 'rounded' },
    grow: { type: 'number', default: 0, min: -90, max: 300, step: 1, label: 'Grow', hint: 'Makes every region bigger (or smaller when negative), in percent of its own size on each side.' },
    feather: { type: 'number', default: 0, min: 0, max: 300, step: 0.5, unit: 'px', label: 'Feather', hint: 'Softens the edge, centered on the box edge.' },
    invert: { type: 'bool', default: false, label: 'Invert', hint: 'The effect shows everywhere EXCEPT inside the regions. Only Effect A (or the first one in use) is used.' },
    amount: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Mix' },
  },
  summary: (p, wired) => regionFxSummary(p as Record<string, unknown>, wired),
  render(ctx) {
    const p = ctx.params as Record<string, unknown> & typeof ctx.params;
    const img = ctx.in.image;
    const fxs = [ctx.in.fx1, ctx.in.fx2, ctx.in.fx3, ctx.in.fx4];
    const wiredPic = fxs.map((f) => !!f);
    // An effect is in use when a picture is wired into it (that always wins) or it has a built-in effect.
    const builtin = [0, 1, 2, 3].map((k) => (wiredPic[k] ? 0 : builtinOf(p, k)));
    const active = [0, 1, 2, 3].map((k) => wiredPic[k] || builtin[k] > 0) as [boolean, boolean, boolean, boolean];
    const fxIdx = [0, 1, 2, 3].filter((k) => wiredPic[k]);
    const matte = ctx.in.matte ?? null;

    const all = validRegions(ctx.in.regions.items).slice(0, MAX_REGIONS);
    const effects = assignEffects(all, {
      mode: p.give as GiveMode,
      wired: active,
      labels: [p.labelsA, p.labelsB, p.labelsC, p.labelsD],
      seed: p.seed,
    });
    // Largest first, so a small region drawn later keeps its own effect inside a big one.
    const order = all.map((_, i) => i).sort((a, b) => areaOf(all[b].box) - areaOf(all[a].box) || all[a].id - all[b].id || a - b);
    // Outlines (when the regions have them and "Cut to" asks for them): a small extra table, and one more row next to the boxes. Without any, the pass is exactly the old one.
    const table = p.cut === 'box' ? null : regionShapeTable(ctx.gpu, order.map((i) => all[i].shape));
    const regs = regionTable(ctx.gpu, order.map((i) => all[i].box), [order.map((i) => [effects[i], 0, 0, 0]), ...(table ? [table.info] : [])]);
    const shapeTex = table ? { shp: table } : {};

    const uniforms = {
      n: all.length,
      shape: p.shape === 'rect' ? 0 : p.shape === 'rounded' ? 1 : 2,
      round: p.roundness,
      grow: p.grow,
      feather: Math.max(p.feather, 1),
      inv: p.invert,
      amount: p.amount,
      time: ctx.time.phase * 6.283185307, // one full swirl per loop, so it loops by construction
      ...(table ? { shapeEdge: Math.max(p.feather, p.shapeEdge) } : {}),
      first: active.indexOf(true),
      bk: builtin as [number, number, number, number],
      ba: [p.amtA, p.amtB, p.amtC, p.amtD] as [number, number, number, number],
    };
    const matteTex = matte ? { matte } : {};
    const fxTex: Record<string, typeof img> = {};
    for (const k of fxIdx) fxTex[`fx${k + 1}`] = fxs[k]!;

    // only the effects that are not a wired picture use a color
    const cs = colorSources(ctx, [0, 1, 2, 3].filter((k) => !wiredPic[k]).map((k) => `col${EFFECTS[k]}`));
    const image = ctx.gpu.pass({
      label: 'region-fx',
      size: img,
      textures: { src: img, regs, ...shapeTex, ...fxTex, ...matteTex, ...cs.textures },
      uniforms: { ...uniforms, ...cs.uniforms },
      wgsl: shader('image', fxIdx, !!matte, cs.wgsl, !!table),
    });
    const out: Record<string, unknown> = { image };
    if (ctx.wants('mask')) {
      out.mask = ctx.gpu.passMask({
        label: 'region-fx-mask',
        size: img,
        textures: { regs, ...shapeTex, ...matteTex },
        uniforms,
        wgsl: shader('mask', [], !!matte, '', !!table),
      });
    }
    return out;
  },
});
