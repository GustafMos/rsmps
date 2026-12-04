import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { GLYPH_H, GLYPH_W, builtinGlyph } from '../../lib/fx-ascii-font';
import { gaussianBlur } from '../filter/blur.node';

const MAX_CHARS = 48;

/** Both labels in one row-pair bitmap: rows 0..7 = top label, rows 8..15 = bottom label, one 6x8 cell per character. */
function labelBitmap(a: string, b: string): { data: Float32Array; width: number; na: number; nb: number } {
  const clean = (s: string) => Array.from(s.toUpperCase().slice(0, MAX_CHARS));
  const A = clean(a);
  const B = clean(b);
  const n = Math.max(1, A.length, B.length);
  const width = n * GLYPH_W;
  const data = new Float32Array(width * GLYPH_H * 2 * 4);
  [A, B].forEach((chars, row) => {
    chars.forEach((ch, i) => {
      const g = builtinGlyph(ch) ?? builtinGlyph('?');
      if (!g) return;
      for (let y = 0; y < GLYPH_H; y++) for (let x = 0; x < GLYPH_W; x++) data[((row * GLYPH_H + y) * width + i * GLYPH_W + x) * 4] = g[y * GLYPH_W + x];
    });
  });
  return { data, width, na: A.length, nb: B.length };
}

export default defineNode({
  id: 'screen-frame',
  title: 'Screen Frame',
  category: 'stylize',
  description:
    'Draws a thin technical frame over the picture: corner brackets, a dotted border with tick marks, small crosshairs and two short labels in blocky letters. Works on its own too, on a see-through background.',
  keywords: ['hud', 'frame', 'border', 'brackets', 'viewfinder', 'sci-fi', 'label', 'overlay', 'interface', 'crosshair', 'ticks'],
  guide: {
    does: 'Adds a sci-fi display frame with two small text labels on top of your picture.',
    steps: [
      'Wire a picture after the node you want it on, or wire nothing to get just the frame.',
      'Type your own words in Top right text and Bottom left text.',
      'Change Line color, Margin and Line thickness to fit your picture.',
      'Turn Glow up for a neon look.',
    ],
    seeAlso: ['dot-screen', 'bloom', 'text'],
  },
  inputs: { image: { type: 'image', label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    labelTop: { type: 'string', default: 'SIGNAL // 01', label: 'Top right text', hint: 'Capital letters, digits and the usual symbols. Empty = no text.' },
    labelBottom: { type: 'string', default: 'LIVE FEED', label: 'Bottom left text' },
    color: { type: 'color', default: [0.45, 0.95, 1, 1], label: 'Line color', perPixel: true },
    margin: { type: 'number', default: 28, min: 0, max: 300, softMax: 120, step: 1, unit: 'px', label: 'Margin', hint: 'Space between the picture edge and the frame.' },
    thickness: { type: 'number', default: 2, min: 1, max: 12, step: 0.5, unit: 'px', label: 'Line thickness' },
    cornerLength: { type: 'number', default: 0.12, min: 0, max: 0.5, step: 0.005, label: 'Corner length', hint: 'As a fraction of the shorter side.' },
    edge: {
      type: 'enum',
      default: 'dotted',
      label: 'Border line',
      options: [
        { value: 'dotted', label: 'Dotted' },
        { value: 'solid', label: 'Solid' },
        { value: 'none', label: 'None' },
      ],
    },
    ticks: { type: 'bool', default: true, label: 'Tick marks' },
    double: { type: 'bool', default: false, label: 'Double corners' },
    cross: {
      type: 'enum',
      default: 'one',
      label: 'Crosshairs',
      options: [
        { value: 'none', label: 'None' },
        { value: 'one', label: 'One in the middle' },
        { value: 'four', label: 'Four at the thirds' },
      ],
    },
    textSize: { type: 'number', default: 24, min: 7, max: 120, softMax: 60, step: 1, unit: 'px', label: 'Text size', hint: 'Height of the letters.' },
    glow: { type: 'number', default: 0.6, min: 0, max: 3, step: 0.01, label: 'Glow' },
  },
  summary: (p) => `${p.labelTop || p.labelBottom ? 'text · ' : ''}${p.edge} border${p.ticks ? ' · ticks' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const base = ctx.in.image;
    const size = base ?? ctx.canvas;
    const bmp = labelBitmap(p.labelTop, p.labelBottom);
    const txt = ctx.gpu.dataTexture(bmp.data, bmp.width, GLYPH_H * 2);
    const t = Math.max(1, p.thickness);
    const frame = ctx.gpu.pass({
      label: 'screen-frame-lines',
      size,
      textures: { txt },
      uniforms: {
        m: p.margin,
        t,
        corner: p.cornerLength,
        edge: p.edge === 'dotted' ? 0 : p.edge === 'solid' ? 1 : 2,
        ticks: p.ticks,
        dbl: p.double,
        cross: p.cross === 'none' ? 0 : p.cross === 'one' ? 1 : 2,
        textPx: Math.max(4, p.textSize) / 7,
        nTop: bmp.na,
        nBot: bmp.nb,
      },
      wgsl: /* wgsl */ `
fn boxc(p: vec2f, c: vec2f, h: vec2f) -> f32 {
  let d = abs(p - c) - h;
  return clamp(0.5 - max(d.x, d.y), 0.0, 1.0);
}
fn dotted(across: f32, along: f32, period: f32, t: f32, solid: f32) -> f32 {
  if (solid > 0.5) { return clamp(0.5 - (abs(across) - t * 0.5), 0.0, 1.0); }
  let c = (floor(along / period) + 0.5) * period;
  return clamp(0.5 - (length(vec2f(across, along - c)) - t * 0.5), 0.0, 1.0);
}
fn glyphAt(local: vec2f, row: i32, n: f32) -> f32 {
  if (local.x < 0.0 || local.y < 0.0 || local.y >= 7.0 || local.x >= n * 6.0) { return 0.0; }
  let gx = i32(floor(local.x));
  let gy = i32(floor(local.y)) + row * 8;
  if (local.x - floor(local.x / 6.0) * 6.0 >= 5.0) { return 0.0; }
  return textureLoad(txt, vec2i(gx, gy), 0).r;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = u.t;
  let sz = u.size;
  let short = min(sz.x, sz.y);
  let lo = vec2f(u.m);
  let hi = sz - vec2f(u.m);
  let dx = min(px.x - lo.x, hi.x - px.x);
  let dy = min(px.y - lo.y, hi.y - px.y);
  let inX = clamp(0.5 - max(lo.x - px.x, px.x - hi.x), 0.0, 1.0);
  let inY = clamp(0.5 - max(lo.y - px.y, px.y - hi.y), 0.0, 1.0);
  var cov = 0.0;

  // corner brackets (thicker than the border line)
  let L = max(u.corner * short, 0.0);
  let tc = t * 2.0;
  if (L > 0.5) {
    cov = max(cov, boxc(vec2f(dx, dy), vec2f(0.0, L * 0.5 - tc * 0.25), vec2f(tc * 0.5, L * 0.5 + tc * 0.25)));
    cov = max(cov, boxc(vec2f(dx, dy), vec2f(L * 0.5 - tc * 0.25, 0.0), vec2f(L * 0.5 + tc * 0.25, tc * 0.5)));
    if (u.dbl > 0.5) {
      let o = tc * 1.8;
      let L2 = L * 0.62;
      cov = max(cov, boxc(vec2f(dx, dy), vec2f(o, L2 * 0.5 + o * 0.5), vec2f(t * 0.5, L2 * 0.5)));
      cov = max(cov, boxc(vec2f(dx, dy), vec2f(L2 * 0.5 + o * 0.5, o), vec2f(L2 * 0.5, t * 0.5)));
    }
  }

  // border line
  if (u.edge < 1.5) {
    let period = t * 3.0;
    let v = dotted(dx, px.y, period, t, u.edge) * inY;
    let hz = dotted(dy, px.x, period, t, u.edge) * inX;
    cov = max(cov, max(v, hz));
  }

  // tick marks: small ones at regular steps, longer ones crossing the line at the middle of each side
  if (u.ticks > 0.5) {
    let step = max(short / 22.0, t * 6.0);
    let tl = t * 3.0 + 3.0;
    let ay = (floor((px.y - lo.y) / step + 0.5)) * step + lo.y;
    let ax = (floor((px.x - lo.x) / step + 0.5)) * step + lo.x;
    // only on the sides, and not on top of the corner brackets
    var vt = boxc(vec2f(dx, px.y), vec2f(tl * 0.5, ay), vec2f(tl * 0.5, t * 0.5)) * inY;
    var ht = boxc(vec2f(dy, px.x), vec2f(tl * 0.5, ax), vec2f(tl * 0.5, t * 0.5)) * inX;
    vt = vt * select(1.0, 0.0, dy < L + step * 0.5);
    ht = ht * select(1.0, 0.0, dx < L + step * 0.5);
    cov = max(cov, max(vt, ht) * 0.85);
    let mid = (lo + hi) * 0.5;
    let ml = t * 9.0 + 6.0;
    let mv = boxc(vec2f(dx, px.y), vec2f(0.0, mid.y), vec2f(ml * 0.5, t * 0.75));
    let mh = boxc(vec2f(dy, px.x), vec2f(0.0, mid.x), vec2f(ml * 0.5, t * 0.75));
    cov = max(cov, max(mv, mh));
  }

  // crosshairs
  if (u.cross > 0.5) {
    let arm = t * 3.5 + 3.0;
    let mid = (lo + hi) * 0.5;
    var cp = array<vec2f, 4>(mid, mid, mid, mid);
    var n = 1;
    if (u.cross > 1.5) {
      let q = (hi - lo) / 6.0;
      cp[0] = lo + q * vec2f(2.0, 2.0);
      cp[1] = lo + q * vec2f(4.0, 2.0);
      cp[2] = lo + q * vec2f(2.0, 4.0);
      cp[3] = lo + q * vec2f(4.0, 4.0);
      n = 4;
    }
    for (var i = 0; i < n; i++) {
      cov = max(cov, boxc(px, cp[i], vec2f(arm, t * 0.5)));
      cov = max(cov, boxc(px, cp[i], vec2f(t * 0.5, arm)));
    }
  }

  // labels: top right and bottom left, inside the frame
  let s = u.textPx;
  let pad = t * 4.0 + 8.0;
  let wTop = u.nTop * 6.0 * s;
  let oTop = vec2f(hi.x - pad - wTop + s, lo.y + pad);
  cov = max(cov, glyphAt((px - oTop) / s, 0, u.nTop));
  let oBot = vec2f(lo.x + pad, hi.y - pad - 7.0 * s);
  cov = max(cov, glyphAt((px - oBot) / s, 1, u.nBot));

  let a = clamp(cov, 0.0, 1.0);
  return vec4f(a, a, a, a);
}`,
    });
    const tight = gaussianBlur(ctx.gpu, frame, Math.max(2, t * 2.5));
    const wide = gaussianBlur(ctx.gpu, frame, Math.max(6, t * 9));
    // the lines are drawn white; the line color (or wired picture) is applied here, so the glow takes it too
    const cs = colorSources(ctx, ['color']);
    const image = ctx.gpu.pass({
      label: 'screen-frame-final',
      size,
      textures: { src: base, frame, tight, wide, ...cs.textures },
      uniforms: { ...cs.uniforms, glow: p.glow },
      wgsl: cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${base ? 'let s = textureSampleLevel(src, smpNearest, uv, 0.0);' : 'let s = vec4f(0.0);'}
  let lc = color_at(uv).rgb;
  let f0 = textureSampleLevel(frame, smpNearest, uv, 0.0);
  let f = vec4f(lc * f0.a, f0.a);
  let g0 = (textureSampleLevel(tight, smp, uv, 0.0) * 0.5 + textureSampleLevel(wide, smp, uv, 0.0) * 1.2) * u.glow;
  let g = vec4f(lc * g0.a, g0.a);
  let over = f + s * (1.0 - f.a);
  let rgb = over.rgb + g.rgb;
  let a = min(max(over.a, g.a), 1.0);
  return vec4f(min(rgb, vec3f(a)), a);
}`,
    });
    return { image };
  },
});
