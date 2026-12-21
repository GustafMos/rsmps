import { defineNode } from '../../define';

/**
 * PAL decode in one pass. A PAL line carries colour as U/V on a subcarrier, and the V part is flipped every other line (Phase Alternating
 * Line). A phase error in the signal path therefore turns the hue one way on even lines and the other way on odd lines. A decoder with a
 * delay line adds each line to the one above, so the two errors cancel (a small loss of colour is all that is left); without it the picture
 * shows the classic Hanover bars. Colour also has far less bandwidth than brightness, and a little of each leaks into the other.
 * Instead of modulating and filtering an actual subcarrier, the pass works with what that does to U and V: a rotation by the (alternating)
 * phase error, a horizontal blur of the chroma, the mix with the line above, and a carrier-frequency leak between luma and chroma.
 */
export default defineNode({
  id: 'pal-decode',
  title: 'PAL Decode',
  category: 'stylize',
  description:
    'Runs the picture through a PAL analog video decoder: the colour phase drifts and flips every other line, so hues shift and bands show up (Hanover bars), colour is smeared sideways, and a little brightness leaks into colour. Turn on Delay Line to see how a real PAL set hides the error.',
  guide: {
    does: 'Simulates a PAL analog video decode. The colour signal gets a phase error that flips every other line, then it is decoded with limited color bandwidth. Delay Line off shows the classic Hanover bars; on averages each line with the one above, which cancels the hue error.',
    steps: [
      'Wire a picture into Image. The colours shift and bars appear right away.',
      'Change Phase Error to tilt the hue further. 0 is a clean signal.',
      'Turn Delay Line on to see the bars melt away, or off to bring them back.',
      'Raise Chroma Bandwidth to smear the colour sideways. Open Advanced settings for line noise, Cross-Color and the line count.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['analog-video', 'chroma-smear', 'crt-display'],
  },
  keywords: ['pal', 'phase alternating line', 'analog', 'vhs', 'chroma', 'glitch', 'color bleed', 'hanover bars', 'tv', 'composite', 'yuv', 'delay line', 'hue shift'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    phaseError: { type: 'number', default: 20, min: -180, max: 180, softMax: 90, softMin: -90, step: 0.5, unit: 'deg', label: 'Phase Error', hint: 'How far the colour phase is off, in degrees. Even lines turn the hue one way and odd lines the other way. 0 is a clean signal.' },
    delayLine: { type: 'bool', default: false, label: 'Delay Line', hint: 'On: each line is averaged with the line above, so the hue errors cancel (colour gets a little weaker and softer up and down). Off: Hanover bars, a hue stripe on every other line.' },
    chromaBw: { type: 'number', default: 6, min: 0, max: 40, softMax: 20, step: 0.1, unit: 'px', label: 'Chroma Bandwidth', hint: 'Colour has far less detail than brightness on an analog signal. Higher smears the colour sideways.' },
    noise: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Line Noise', hint: 'Random phase error that differs from line to line.' },
    crosstalk: { advanced: true, type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Cross-Color', hint: 'Fine detail turns into false color and strong color leaves a fine dot pattern in the brightness.' },
    lines: { advanced: true, type: 'number', default: 288, min: 16, max: 1080, softMax: 576, step: 1, integer: true, label: 'Lines', hint: 'How many colour lines the picture is cut into top to bottom. 288 is one PAL field.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
  },
  summary: (p) => `${p.delayLine ? 'delay line on' : 'no delay line'} · ${p.phaseError}\u00b0`,
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    const unit = src.unit;
    const bw = Math.max(0, p.chromaBw);
    const image = ctx.gpu.pass({
      label: 'pal-decode',
      size: src,
      format: 'rgba16float',
      textures: { src },
      uniforms: {
        rot: (p.phaseError * Math.PI) / 180,
        delay: p.delayLine ? 1 : 0,
        bw,
        noise: p.noise,
        cross: p.crosstalk,
        lines: Math.max(1, Math.round(p.lines)),
        period: 4 * unit,
        seed: p.seed,
      },
      wgsl: /* wgsl */ `
fn h1(a: f32, b: f32) -> f32 {
  return fract(sin(a * 127.1 + b * 311.7) * 43758.5453);
}
fn toYuv(c: vec3f) -> vec3f {
  let y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return vec3f(y, 0.492 * (c.b - y), 0.877 * (c.r - y));
}
fn fromYuv(c: vec3f) -> vec3f {
  return vec3f(c.x + 1.14 * c.z, c.x - 0.395 * c.y - 0.581 * c.z, c.x + 2.032 * c.y);
}
// chroma (U, V) of one line, blurred sideways by the colour bandwidth
fn chromaLine(line: f32, x: f32) -> vec2f {
  let ly = (line + 0.5) / u.lines;
  var acc = vec2f(0.0); var w = 0.0;
  for (var k = -6; k <= 6; k++) {
    let kf = f32(k);
    let wk = exp(-kf * kf / 8.0);
    let s = unpremul(textureSampleLevel(src, smp, vec2f((x + kf * u.bw / 3.0) / u.size.x, ly), 0.0));
    acc += toYuv(s.rgb).yz * wk; w += wk;
  }
  return acc / w;
}
// what the receiver does to a line's chroma: the phase error turns it one way on even lines and the other way on odd ones
fn lineChroma(line: f32, x: f32) -> vec2f {
  let c = chromaLine(line, x);
  let sgn = select(-1.0, 1.0, (i32(line) & 1) == 0);
  let a = sgn * u.rot + (h1(line, u.seed) - 0.5) * 2.0 * u.noise * 0.9;
  let ca = cos(a); let sa = sin(a);
  return vec2f(c.x * ca - c.y * sa, c.x * sa + c.y * ca);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smp, uv, 0.0));
  let yuv = toYuv(s.rgb);
  let line = min(floor(uv.y * u.lines), u.lines - 1.0);
  var c = lineChroma(line, px.x);
  if (u.delay > 0.5) {
    c = 0.5 * (c + lineChroma(max(line - 1.0, 0.0), px.x));
  }
  // cross-color: fine brightness detail leaks into colour, strong colour leaves the carrier pattern in brightness
  let ph = 6.2831853 * floor(px.x) / u.period + 1.5707963 * line;
  let wide = 0.5 * (toYuv(unpremul(textureSampleLevel(src, smp, uv + vec2f(2.0 / u.size.x, 0.0), 0.0)).rgb).x
    + toYuv(unpremul(textureSampleLevel(src, smp, uv - vec2f(2.0 / u.size.x, 0.0), 0.0)).rgb).x);
  let hf = yuv.x - wide;
  c += u.cross * hf * vec2f(cos(ph), sin(ph)) * 2.0;
  let y = yuv.x + u.cross * 0.35 * (c.x * sin(ph) + c.y * cos(ph));
  let rgb = clamp(fromYuv(vec3f(y, c.x, c.y)), vec3f(0.0), vec3f(1.0));
  return vec4f(rgb * s.a, s.a);
}`,
    });
    return { image };
  },
});
