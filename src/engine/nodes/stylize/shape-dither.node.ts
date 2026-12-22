import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import type { ImageValue } from '../../types';
import { DEFAULT_BANDS, SHAPE_IDS, STAMP_IDS, normalizeBands, shapeWords, stampsUsed } from './shape-dither-bands';

export default defineNode({
  id: 'shape-dither',
  title: 'Shape Dither',
  category: 'stylize',
  description:
    'Turns the picture into a grid of little shapes. Dark parts get no shape or tiny ones, bright parts get big ones, and you choose which shape each brightness gets: circles, stars, hearts, or a picture of your own.',
  keywords: ['shapes', 'dither', 'hearts', 'stars', 'stamp', 'custom shape', 'pixelate', 'pattern', 'mosaic', 'rotate', 'halftone', 'dots', 'emoji'],
  guide: {
    does: 'Rebuilds the picture out of a grid of shapes. Which shape, and how big, depends on how bright that spot is.',
    steps: [
      'Wire a picture or clip into Image. It looks right straight away: a dark background, small circles in the middle tones, hearts in the bright parts, each in the color of the picture.',
      'Change Cell size for a finer or chunkier grid. Turn up Random rotation for a scattered look.',
      'In Tones, pick a shape for each brightness band. Add band splits one in two, Even out spaces them equally, Reverse swaps dark and light shapes.',
      'To use your own shape, press Use a Shape node on a band (or wire any picture, such as a Shape node, into Shape A) and pick Shape A for that band. Only the drawn part is stamped, cropped to fit the cell.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to turn into shapes.' }],
    seeAlso: ['dot-screen', 'halftone', 'brush-strokes'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    ...Object.fromEntries(
      STAMP_IDS.map((id, i) => [id, { type: 'image' as const, label: `Shape ${'ABCD'[i]}`, visibleIf: (p: Record<string, unknown>) => i <= Math.max(0, ...stampsUsed(normalizeBands(p.bands)).map((k) => k + 1)) }]),
    ),
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  defaultPins: ['cell', 'sizePct', 'colorMode'],
  params: {
    cell: { type: 'number', default: 14, min: 3, max: 160, softMax: 80, step: 0.5, unit: 'px', artPixel: true, label: 'Cell size', hint: 'One shape per square cell of this size, counted from the top left corner. Small = fine, large = chunky. Wire Pixelate\'s Pixel size in, or pick it under Same pixel size as..., to line effects up.' },
    sizePct: { type: 'number', default: 100, min: 10, max: 200, step: 1, unit: '%', label: 'Shape size', hint: 'How big the shapes are compared with their cell. Over 100% lets neighbours overlap.' },
    toneScale: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Tone scaling', hint: '0 = every shape in a tone band has the same size. 1 = inside a band, brighter spots also get bigger shapes.' },
    layout: {
      type: 'enum',
      default: 'square',
      label: 'Layout',
      options: [
        { value: 'square', label: 'Square grid' },
        { value: 'offset', label: 'Offset rows' },
      ],
      optionHints: { offset: 'Every other row is shifted hs a cell, like bricks.' },
    },
    rotation: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Rotation', hint: 'Turns every shape.' },
    jitter: { type: 'number', default: 0, min: 0, max: 180, step: 1, unit: 'deg', label: 'Random rotation', hint: 'Each shape is turned a random amount up to this many degrees either way. It stays the same from frame to frame.' },
    seed: { type: 'number', default: 1, min: 0, max: 999, step: 1, integer: true, label: 'Random seed', hint: 'Change it for a different scatter.', visibleIf: (p) => (p.jitter as number) > 0 },
    feather: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Soft edges', hint: '0 = crisp edges, 1 = blurry, soft shapes.' },
    invert: { type: 'bool', default: false, label: 'Swap dark/light', hint: 'Dark parts of the picture get the big shapes instead.' },
    colorMode: {
      type: 'enum',
      default: 'picture',
      label: 'Colors',
      options: [
        { value: 'picture', label: 'Picture colors' },
        { value: 'one', label: 'One color' },
      ],
    },
    ink: { type: 'color', default: [1, 0.35, 0.55, 1], label: 'Shape color', perPixel: true, visibleIf: (p) => p.colorMode === 'one' },
    background: { type: 'color', default: [0.035, 0.03, 0.05, 1], label: 'Background', perPixel: true, hint: 'Behind the shapes. Lower its alpha to see through.' },
    bands: { type: 'json', default: DEFAULT_BANDS, label: 'Tones', visibleIf: () => false },
  },
  summary: (p, wired) => {
    const bands = normalizeBands(p.bands);
    const missing = stampsUsed(bands).find((k) => !wired?.has(STAMP_IDS[k]));
    if (missing !== undefined && wired) return `Wire a picture into Shape ${'ABCD'[missing]} (circles until then)`;
    return `${p.cell} px cells · ${bands.length} tones · ${shapeWords(bands)}`;
  },
  render(ctx) {
    const p = ctx.params;
    const bands = normalizeBands(p.bands);
    const bu: Record<string, number[]> = {};
    for (let i = 0; i < 8; i++) {
      const b = bands[Math.min(i, bands.length - 1)];
      bu[`b${i}`] = [b.upTo, SHAPE_IDS.indexOf(b.shape), b.size / 100, b.width / 100];
    }
    const stamps = STAMP_IDS.map((id) => ((ctx.in as Record<string, ImageValue | null | undefined>)[id]) ?? null);
    const dummy = ctx.in.image;
    const T = (i: number) => stamps[i] ?? dummy;
    // where the drawn part of each stamp picture is: row 0 box by see-through parts, row 1 box by brightness, row 2 lowest alpha
    const info = ctx.gpu.pass({
      label: 'shape-dither-stamp-box',
      size: { width: 4, height: 3 },
      format: 'rgba16float',
      textures: { sA: T(0), sB: T(1), sC: T(2), sD: T(3) },
      uniforms: { has: stamps.map((s) => (s ? 1 : 0)) as [number, number, number, number] },
      wgsl: /* wgsl */ `
fn stampAt(k: i32, uv: vec2f) -> vec4f {
  if (k == 0) { return textureSampleLevel(sA, smp, uv, 0.0); }
  if (k == 1) { return textureSampleLevel(sB, smp, uv, 0.0); }
  if (k == 2) { return textureSampleLevel(sC, smp, uv, 0.0); }
  return textureSampleLevel(sD, smp, uv, 0.0);
}
fn hasK(k: i32) -> bool { if (k == 0) { return u.has.x > 0.5; } if (k == 1) { return u.has.y > 0.5; } if (k == 2) { return u.has.z > 0.5; } return u.has.w > 0.5; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let k = i32(floor(px.x));
  let row = i32(floor(px.y));
  if (!hasK(k)) { return vec4f(0.0, 0.0, 1.0, 1.0); }
  let N = 160;
  var lo = vec2f(1.0);
  var hi = vec2f(0.0);
  var minA = 1.0;
  for (var j = 0; j < N; j++) {
    for (var i = 0; i < N; i++) {
      let q = (vec2f(f32(i), f32(j)) + 0.5) / f32(N);
      let t = stampAt(k, q);
      minA = min(minA, t.a);
      var m = t.a;
      if (row == 1) { m = luma(unpremul(t).rgb) * t.a; }
      if (m > 0.08) {
        lo = min(lo, vec2f(f32(i), f32(j)) / f32(N));
        hi = max(hi, vec2f(f32(i + 1), f32(j + 1)) / f32(N));
      }
    }
  }
  if (row == 2) { return vec4f(minA, 0.0, 0.0, 1.0); }
  if (hi.x <= lo.x || hi.y <= lo.y) { return vec4f(0.0, 0.0, 1.0, 1.0); }
  return vec4f(lo, hi);
}`,
    });
    const cs = colorSources(ctx, ['ink', 'background']);
    // How far from its cell centre a shape can paint. The shader cuts off at dot(p, p) > 6 in shape units (a stamp ends at sqrt 2), a shape unit
    // is at most `hs` below, `wide` times that sideways. A hair is added so rounding can never clip a pixel.
    const cell = Math.max(2, p.cell);
    const maxTone = 1 - 0.75 * Math.min(0, p.toneScale);
    const reach = bands.reduce((far, b) => {
      const wide = Math.max(b.width / 100, 0.1);
      const hs = Math.min(0.5 * cell * (p.sizePct / 100) * (b.size / 100) * maxTone, (1.5 * cell) / Math.max(1, wide));
      return Math.max(far, hs * Math.sqrt(6) * Math.max(1, wide));
    }, 0) * 1.001 + 0.01;
    const image = ctx.gpu.pass({
      label: 'shape-dither',
      size: ctx.in.image,
      textures: { src: ctx.in.image, sA: T(0), sB: T(1), sC: T(2), sD: T(3), info, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        cell,
        reach,
        sizePct: p.sizePct / 100,
        toneScale: p.toneScale,
        offset: p.layout === 'offset',
        rot: (p.rotation * Math.PI) / 180,
        jitter: (p.jitter * Math.PI) / 180,
        seed: p.seed * 17.31,
        feather: p.feather,
        invert: p.invert,
        oneColor: p.colorMode === 'one',
        count: bands.length,
        has: stamps.map((s) => (s ? 1 : 0)) as [number, number, number, number],
        texAr: stamps.map((s) => (s ? s.width / s.height : 1)) as [number, number, number, number],
        ...bu,
      },
      wgsl: cs.wgsl + /* wgsl */ `
fn bandAt(k: i32) -> vec4f {
  if (k == 0) { return u.b0; }
  if (k == 1) { return u.b1; }
  if (k == 2) { return u.b2; }
  if (k == 3) { return u.b3; }
  if (k == 4) { return u.b4; }
  if (k == 5) { return u.b5; }
  if (k == 6) { return u.b6; }
  return u.b7;
}
fn dot2(v: vec2f) -> f32 { return dot(v, v); }
fn sdBox(p: vec2f, b: vec2f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
}
fn sdTri(p: vec2f, r: f32) -> f32 {
  let k = sqrt(3.0);
  var q = vec2f(abs(p.x) - r, p.y + r / k);
  if (q.x + k * q.y > 0.0) { q = vec2f(q.x - k * q.y, -k * q.x - q.y) / 2.0; }
  q.x -= clamp(q.x, -2.0 * r, 0.0);
  return -length(q) * sign(q.y);
}
fn sdStar5(p0: vec2f, r: f32, rf: f32) -> f32 {
  let k1 = vec2f(0.809016994375, -0.587785252292);
  let k2 = vec2f(-k1.x, k1.y);
  var p = vec2f(abs(p0.x), p0.y);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p = vec2f(abs(p.x), p.y - r);
  let ba = rf * vec2f(-k1.y, k1.x) - vec2f(0.0, 1.0);
  let h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
fn sdStarN(p: vec2f, r: f32, n: f32, m: f32) -> f32 {
  let an = 3.141593 / n;
  let en = 3.141593 / m;
  let acs = vec2f(cos(an), sin(an));
  let ecs = vec2f(cos(en), sin(en));
  let a = atan2(p.x, p.y);
  let bn = a - 2.0 * an * floor(a / (2.0 * an)) - an;
  var q = length(p) * vec2f(cos(bn), abs(sin(bn)));
  q -= r * acs;
  q += ecs * clamp(-dot(q, ecs), 0.0, r * acs.y / ecs.y);
  return length(q) * sign(q.x);
}
fn sdHeart(p0: vec2f) -> f32 {
  let p = vec2f(abs(p0.x), p0.y);
  if (p.y + p.x > 1.0) { return sqrt(dot2(p - vec2f(0.25, 0.75))) - sqrt(2.0) / 4.0; }
  return sqrt(min(dot2(p - vec2f(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
// signed distance (units: 1 = the shape's hs size, y down) of a built-in shape; negative inside
fn shapeD(id: i32, p: vec2f) -> f32 {
  let ay = vec2f(p.x, -p.y);
  if (id == 1) { return length(p) - 1.0; }
  if (id == 2) { return sdBox(p, vec2f(0.86)); }
  if (id == 3) { let q = abs(p) - vec2f(0.56); return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.3; }
  if (id == 4) { return max(max(abs(p.x), abs(p.y)), (abs(p.x) + abs(p.y)) * 0.7071) - 0.93; }
  if (id == 5) { return (abs(p.x) + abs(p.y) - 1.15) * 0.7071; }
  if (id == 6) { return sdTri(vec2f(ay.x, ay.y + 0.29), 1.0); }
  if (id == 7) { return sdStar5(vec2f(ay.x, ay.y + 0.095), 1.0, 0.5); }
  if (id == 8) { return sdStarN(p, 1.1, 4.0, 2.3); }
  if (id == 9) { return min(sdBox(p, vec2f(0.95, 0.3)), sdBox(p, vec2f(0.3, 0.95))); }
  if (id == 10) { return sdHeart(vec2f(p.x * 0.55, 0.55 - p.y * 0.55)) / 0.55; }
  return length(p) - 1.0;
}
fn stampAt(k: i32, uv: vec2f) -> vec4f {
  if (k == 0) { return textureSampleLevel(sA, smp, uv, 0.0); }
  if (k == 1) { return textureSampleLevel(sB, smp, uv, 0.0); }
  if (k == 2) { return textureSampleLevel(sC, smp, uv, 0.0); }
  return textureSampleLevel(sD, smp, uv, 0.0);
}
fn hasK(k: i32) -> bool { if (k == 0) { return u.has.x > 0.5; } if (k == 1) { return u.has.y > 0.5; } if (k == 2) { return u.has.z > 0.5; } return u.has.w > 0.5; }
fn arK(k: i32) -> f32 { if (k == 0) { return u.texAr.x; } if (k == 1) { return u.texAr.y; } if (k == 2) { return u.texAr.z; } return u.texAr.w; }
// coverage of the stamp picture k at shape-space point p (the drawn part of the picture, cropped, fitted into the cell)
fn stampCover(k: i32, p: vec2f) -> f32 {
  let useA = select(1.0, 0.0, textureLoad(info, vec2i(k, 2), 0).x > 0.98);
  let bb = textureLoad(info, vec2i(k, i32(1.0 - useA)), 0);
  let bw = (bb.z - bb.x) * arK(k);
  let bh = bb.w - bb.y;
  let ar = bw / max(bh, 0.0001);
  let ex = select(1.0, ar, ar < 1.0);
  let ey = select(1.0 / ar, 1.0, ar < 1.0);
  let f = vec2f(p.x / ex, p.y / ey) * 0.5 + 0.5;
  if (f.x <= 0.0 || f.x >= 1.0 || f.y <= 0.0 || f.y >= 1.0) { return 0.0; }
  let tx = stampAt(k, bb.xy + f * (bb.zw - bb.xy));
  return clamp(select(luma(unpremul(tx).rgb) * tx.a, tx.a, useA > 0.5), 0.0, 1.0);
}
// straight rgb + coverage of the shape of one cell at this pixel
fn cellHit(ij: vec2f, shift: f32, px: vec2f) -> vec4f {
  let cs = u.cell;
  let c = vec2f((ij.x + 0.5 + shift) * cs, (ij.y + 0.5) * cs);
  // no shape of any band reaches this far from its cell centre: skip the cell before reading the picture
  if (dot2(px - c) > u.reach * u.reach) { return vec4f(0.0); }
  let sc = clamp(c, vec2f(0.5), u.size - vec2f(0.5));
  let h = cs * 0.25;
  var acc = textureSampleLevel(src, smp, sc / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (sc + vec2f(h, h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (sc + vec2f(-h, h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (sc + vec2f(h, -h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (sc + vec2f(-h, -h)) / u.size, 0.0);
  let s = unpremul(acc / 5.0);
  if (s.a < 0.02) { return vec4f(0.0); }
  var L = luma(s.rgb);
  if (u.invert > 0.5) { L = 1.0 - L; }
  let b = L * 255.0;
  let n = i32(u.count);
  var k = 0;
  for (var i = 0; i < 7; i++) {
    if (i >= n - 1) { break; }
    if (b > bandAt(i).x) { k = i + 1; } else { break; }
  }
  let bd = bandAt(k);
  var lo = 0.0;
  if (k > 0) { lo = bandAt(k - 1).x; }
  let t = clamp((b - lo) / max(bd.x - lo, 1.0), 0.0, 1.0);
  var shape = i32(bd.y + 0.5);
  if (shape == 0) { return vec4f(0.0); }
  if (shape >= 11 && !hasK(shape - 11)) { shape = 1; }
  let tone = mix(1.0, 0.25 + 0.75 * t, u.toneScale);
  let wide = max(bd.w, 0.1);
  let hs = min(0.5 * cs * u.sizePct * bd.z * tone, 1.5 * cs / max(1.0, wide));
  if (hs < 0.05) { return vec4f(0.0); }
  let ang = u.rot + (hash21(ij + vec2f(u.seed, u.seed * 0.7)) * 2.0 - 1.0) * u.jitter;
  let ca = cos(ang);
  let sa = sin(ang);
  let d0 = px - c;
  var p = vec2f(ca * d0.x + sa * d0.y, -sa * d0.x + ca * d0.y) / hs;
  p.x = p.x / wide;
  var cov = 0.0;
  if (shape >= 11) {
    cov = stampCover(shape - 11, p);
  } else {
    if (dot2(p) > 6.0) { return vec4f(0.0); }
    let dpx = shapeD(shape, p) * hs * min(1.0, wide);
    let w = mix(1.0, max(1.0, hs * 0.7), u.feather);
    cov = clamp(0.5 - dpx / w, 0.0, 1.0);
    cov = cov * cov * (3.0 - 2.0 * cov);
  }
  var col = s.rgb;
  if (u.oneColor > 0.5) { col = ink_at(px / u.size).rgb; }
  return vec4f(col, cov * s.a);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let bgc = background_at(uv);
  var acc = vec4f(bgc.rgb * bgc.a, bgc.a);
  let j0 = floor(px.y / u.cell);
  for (var dj = -1; dj <= 1; dj++) {
    let j = j0 + f32(dj);
    var shift = 0.0;
    if (u.offset > 0.5 && abs(j % 2.0) > 0.5) { shift = 0.5; }
    let i0 = floor(px.x / u.cell - shift);
    for (var di = -1; di <= 1; di++) {
      let h = cellHit(vec2f(i0 + f32(di), j), shift, px);
      acc = vec4f(h.rgb * h.a + acc.rgb * (1.0 - h.a), h.a + acc.a * (1.0 - h.a));
    }
  }
  let a = textureSampleLevel(src, smpNearest, uv, 0.0).a;
  return acc * a;
}`,
    });
    return { image };
  },
});
