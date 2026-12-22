import { defineNode } from '../../define';
import { wiredColors } from '../../lib/color-source';
import { rateClock, rateTurns } from '../../lib/rate-clock';

/**
 * Wave Lines: the picture redrawn as wavy lines. Brighter picture = the wiggle runs FASTER (frequency modulation) and taller.
 *
 * How the GPU does it (stays live at 1080p): the phase of a wiggle is an integral of the picture's brightness along its line.
 * Instead of summing per pixel, one small table is built (columns = steps along a line, at most 512; rows = lines):
 *   pass 1  brightness (and picture alpha) along every line,
 *   pass 2  running total of that brightness per line (a prefix sum; every table cell adds up at most 512 values, so the whole
 *           pass costs about lines x 512 x 256 fetches, a few million at most),
 *   pass 3  per output pixel: look at the 3 nearest lines, read the table (interpolated), displace the line by amp * sin(2 pi phase)
 *           and draw it with its slope-corrected distance.
 * Rings and the spiral close every line to a whole number of waves so there is no seam.
 */
const COMMON = /* wgsl */ `
fn dirOf(s: f32) -> vec2f { return vec2f(cos(TAU * s), sin(TAU * s)); }
// position (pixels) of curve i at s in 0..1, and the unit direction across the lines there
fn curvePos(i: f32, s: f32) -> vec2f {
  let c = u.size * 0.5;
  if (u.shape < 0.5) { return vec2f(s * u.size.x, (i + 0.5) * u.sp); }
  if (u.shape < 1.5) { return vec2f((i + 0.5) * u.sp, s * u.size.y); }
  if (u.shape < 2.5) { return c + (i + 0.5) * u.sp * dirOf(s); }
  return c + (i + s) * u.sp * dirOf(s);
}
fn curveNormal(s: f32) -> vec2f {
  if (u.shape < 0.5) { return vec2f(0.0, 1.0); }
  if (u.shape < 1.5) { return vec2f(1.0, 0.0); }
  return dirOf(s);
}
`;

export default defineNode({
  id: 'wave-lines',
  title: 'Wave Lines',
  category: 'filter',
  description:
    'Redraws the picture as wavy lines. Where the picture is bright the waves get faster and taller, where it is dark they slow down and flatten, so the picture appears as a pattern of ripples. Works with nothing wired: it shows a soft test picture so you can see the look at once.',
  guide: {
    does: 'Redraws the picture as wavy lines whose ripples speed up and grow where the picture is bright.',
    steps: [
      'Add the node. It already shows lines over a built-in test picture.',
      'Wire your own picture into Image to see it drawn in lines.',
      'Pick a Shape (straight lines, vertical, rings or a spiral) and raise Wiggle for busier ripples in the bright parts.',
      'Set Lines for finer or coarser drawing, then wire Image out into Output or the next effect.',
    ],
    needs: [],
    seeAlso: ['line-modulation', 'contour-lines', 'halftone'],
  },
  keywords: ['lines', 'wave', 'frequency', 'oscilloscope', 'engraving', 'banknote', 'rings', 'spiral', 'ripple', 'modulation', 'fm', 'wiggle', 'scanline'],
  inputs: { image: { type: 'image', label: 'Image (optional)' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    lines: { type: 'number', default: 40, min: 2, max: 400, softMax: 200, step: 1, integer: true, label: 'Lines', hint: 'How many lines (for the spiral: how many turns).' },
    shape: {
      type: 'enum',
      default: 'straight',
      label: 'Shape',
      options: [
        { value: 'straight', label: 'Straight across' },
        { value: 'vertical', label: 'Straight down' },
        { value: 'rings', label: 'Rings' },
        { value: 'spiral', label: 'Spiral' },
      ],
    },
    wiggle: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Wiggle', hint: 'How much brightness speeds the waves up. 0 = every line waves at the same slow pace.' },
    width: { type: 'number', default: 2.5, min: 0.5, max: 40, softMax: 16, step: 0.1, unit: 'px', label: 'Line width' },
    lineColor: { type: 'color', perPixel: 'new', default: [0.96, 0.95, 0.9, 1], label: 'Line color' },
    background: { type: 'color', perPixel: 'new', default: [0, 0, 0, 1], label: 'Background', hint: 'Set alpha to 0 for a transparent background.' },
    glow: { type: 'number', default: 0.3, min: 0, max: 3, step: 0.01, label: 'Glow' },
    speed: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Drift', hint: 'Waves the ripples travel along the lines, per loop (whole) or per second. 0 = still.' },
  },
  summary: (p) => `${p.lines} lines · ${p.shape}${p.speed ? ' · drifting' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const gpu = ctx.gpu;
    const pic = ctx.in.image;
    const size = pic ?? ctx.canvas;
    const shapeIdx = { straight: 0, vertical: 1, rings: 2, spiral: 3 }[p.shape as 'straight'] ?? 0;
    const N = Math.max(2, Math.round(p.lines));
    const W = size.width;
    const H = size.height;
    const half = Math.hypot(W, H) * 0.5;
    // spacing between lines; rings and the spiral reach the corners
    const sp = shapeIdx === 0 ? H / N : shapeIdx === 1 ? W / N : half / N;
    const along = shapeIdx === 0 ? W : shapeIdx === 1 ? H : Math.PI * 2 * half * 0.5;
    const M = Math.max(64, Math.min(512, Math.round(along / 2)));
    const base = 6;
    const extra = 24 * p.wiggle;
    const uCommon = { shape: shapeIdx, sp, cols: M, rows: N };

    // 1. brightness along every line (columns 0..M, row = line)
    const bright = gpu.pass({
      label: 'wave-lines-bright',
      size: { width: M + 1, height: N, unit: 1 },
      textures: { pic },
      uniforms: { ...uCommon, dims: [W, H] },
      wgsl:
        COMMON.replace(/u\.size/g, 'u.dims') +
        /* wgsl */ `
fn pictureAt(pos: vec2f) -> vec2f {
  let uv = pos / u.dims;
  ${
    pic
      ? 'let c = textureSampleLevel(pic, smp, uv, 0.0); return vec2f(luma(c.rgb), c.a);'
      : 'let d = length((uv - 0.5) * u.dims / min(u.dims.x, u.dims.y)); return vec2f(1.0 - smoothstep(0.0, 0.62, d), 1.0);'
  }
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let m = floor(px.x);
  let i = floor(px.y);
  let s = m / u.cols;
  let pos = curvePos(i, s);
  let n = curveNormal(s);
  var acc = vec2f(0.0);
  for (var k = -1; k <= 1; k++) { acc += pictureAt(pos + n * f32(k) * 0.35 * u.sp); }
  acc = acc / 3.0;
  return vec4f(acc.x, acc.y, 0.0, 1.0);
}`,
    });

    // 2. running total of the brightness along each line = the phase of the waves (hi and lo parts keep precision)
    const phase = gpu.pass({
      label: 'wave-lines-phase',
      size: { width: M + 1, height: N, unit: 1 },
      textures: { bright },
      uniforms: { ...uCommon, base, wig: extra },
      format: 'rgba16float',
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let m = i32(floor(px.x));
  let i = i32(floor(px.y));
  var sum = 0.0;
  var prev = textureLoad(bright, vec2i(0, i), 0).r;
  for (var k = 1; k <= m; k++) {
    let cur = textureLoad(bright, vec2i(k, i), 0).r;
    sum += 0.5 * (prev + cur);
    prev = cur;
  }
  let phi = u.base * f32(m) / u.cols + u.wig * sum / u.cols;
  let here = textureLoad(bright, vec2i(m, i), 0);
  return vec4f(floor(phi), fract(phi), here.r, here.g);
}`,
    });
    gpu.recycle(bright);

    // 3. draw
    const drift = p.speed !== 0 ? rateTurns(rateClock(ctx.time, p, 'speed')) : 0;
    const cs = wiredColors(ctx, ['lineColor', 'background']);
    const image = gpu.pass({
      label: 'wave-lines-draw',
      size,
      textures: { tab: phase, pic, ...cs.textures },
      uniforms: {
        ...uCommon,
        amp: 0.42 * sp,
        halfW: p.width / 2,
        gr: Math.max(1, sp * 0.3),
        glow: p.glow,
        drift,
        lc: p.lineColor,
        bg: p.background,
      },
      wgsl:
        cs.wgsl +
        COMMON +
        /* wgsl */ `
// x = sideways offset of line i at s (pixels), y = brightness, z = alpha
fn tabAt(i: i32, s0: f32) -> vec3f {
  let closed = u.shape > 1.5;
  var s = clamp(s0, 0.0, 1.0);
  if (closed) { s = fract(s0); }
  let x = s * u.cols;
  let m0 = min(i32(floor(x)), i32(u.cols) - 1);
  let f = x - f32(m0);
  let t0 = textureLoad(tab, vec2i(m0, i), 0);
  let t1 = textureLoad(tab, vec2i(m0 + 1, i), 0);
  var phi = mix(t0.x + t0.y, t1.x + t1.y, f);
  if (closed) {
    let tl = textureLoad(tab, vec2i(i32(u.cols), i), 0);
    let total = max(tl.x + tl.y, 0.01);
    phi = phi * max(1.0, round(total)) / total;
  }
  let l = mix(t0.z, t1.z, f);
  let a = mix(t0.w, t1.w, f);
  let d = u.amp * (0.12 + 0.88 * l) * sin(TAU * (phi - u.drift));
  return vec3f(d, l, a);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let bg = ${cs.at('background', 'u.bg')};
  let bgp = vec4f(bg.rgb * bg.a, bg.a);
  var acc = bgp;
  let c = u.size * 0.5;
  let rel = px - c;
  let r = length(rel);
  var s = 0.0;
  var b = 0.0;
  var lenA = 1.0;
  if (u.shape < 0.5) { s = px.x / u.size.x; b = px.y; lenA = u.size.x; }
  else if (u.shape < 1.5) { s = px.y / u.size.y; b = px.x; lenA = u.size.y; }
  else { s = atan2(rel.y, rel.x) / TAU; if (s < 0.0) { s += 1.0; } b = r; }
  var first = 0;
  if (u.shape < 2.5) { first = i32(floor(b / u.sp - 0.5)); }
  else { first = i32(floor(r / u.sp - s)); }
  for (var k = -1; k <= 1; k++) {
    let i = first + k;
    if (i < 0 || i >= i32(u.rows)) { continue; }
    let t = tabAt(i, s);
    var dist = 0.0;
    if (u.shape < 1.5) {
      let ds = 1.5 / lenA;
      let slope = (tabAt(i, s + ds).x - tabAt(i, s - ds).x) / (2.0 * ds * lenA);
      dist = abs(b - (f32(i) + 0.5) * u.sp - t.x) / sqrt(1.0 + slope * slope);
    } else if (u.shape < 2.5) {
      let bi = (f32(i) + 0.5) * u.sp;
      let arc = TAU * max(bi, 2.0);
      let ds = 1.5 / arc;
      let slope = (tabAt(i, s + ds).x - tabAt(i, s - ds).x) / (2.0 * ds * arc);
      dist = abs(r - bi - t.x) / sqrt(1.0 + slope * slope);
    } else {
      let arc = TAU * max(r, 2.0);
      let ds = 1.5 / arc;
      let slope = (u.sp + (tabAt(i, s + ds).x - tabAt(i, s - ds).x) / (2.0 * ds)) / arc;
      dist = abs(r - (f32(i) + s) * u.sp - t.x) / sqrt(1.0 + slope * slope);
    }
    var light = 1.0 - smoothstep(u.halfW - 0.5, u.halfW + 0.5, dist);
    light = light + u.glow * 0.6 * exp(-(dist * dist) / (2.0 * u.gr * u.gr));
    let lc = ${cs.at('lineColor', 'u.lc')};
    let la = clamp(light, 0.0, 1.0) * t.z * lc.a;
    if (la <= 0.002) { continue; }
    acc = vec4f(lc.rgb * la + acc.rgb * (1.0 - la), la + acc.a * (1.0 - la));
  }
  ${pic ? 'acc = acc * textureSampleLevel(pic, smp, uv, 0.0).a;' : ''}
  return clamp(acc, vec4f(0.0), vec4f(1.0));
}`,
    });
    gpu.recycle(phase);
    return { image };
  },
});
