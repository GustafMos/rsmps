import { defineNode } from '../../define';
import { WHEEL_SCALE, WORKING_ID, type V3, tfDecode, tfEncode, transferIndex, wheelVec } from '../../lib/color-math';
import { COLOR_WGSL } from '../../lib/color-wgsl';
import { colorSources, wiredColor } from '../../lib/color-source';

/** The wheel color with its opacity applied: 50% opacity pulls it halfway to its own gray, which has no tint. */
const tintOf = (c: ArrayLike<number>): number[] => {
  const a = c[3] ?? 1;
  const m = (c[0] + c[1] + c[2]) / 3;
  return a >= 1 ? [c[0], c[1], c[2]] : [m + (c[0] - m) * a, m + (c[1] - m) * a, m + (c[2] - m) * a];
};

const NEUTRAL: [number, number, number, number] = [0.5, 0.5, 0.5, 1];

export default defineNode({
  id: 'color-wheels',
  title: 'Color Wheels',
  category: 'color',
  description:
    'Tint and brighten the dark parts, the middle and the bright parts of a picture with four color wheels (Lift, Gamma, Gain and Offset in grading apps), then adjust contrast and saturation. A second mode takes ASC CDL values (slope, offset, power, saturation) typed in from other software.',
  guide: {
    does: 'Tints and brightens the dark parts, the middle and the bright parts of a picture with color wheels, like the grading tools of a video editor.',
    steps: [
      'Wire a picture into Image.',
      'Drag the dot in Shadows toward a color to tint the dark parts. Midtones is the middle, Highlights the bright parts, Everything the whole picture. The farther you drag the dot from the middle, the stronger the tint.',
      'Drag the Brightness bar under a wheel to make that part darker or brighter.',
      'Double-tap a wheel (or a bar) to reset it, or press Reset all wheels.',
      'Use the Image output: wire it into the next effect, or into Output to see the result. Contrast and Saturation are below the wheels.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['curves', 'color-adjust', 'color-space'],
  },
  keywords: ['grade', 'lift', 'gamma', 'gain', 'offset', 'wheels', 'primary', 'asc cdl', 'cdl', 'slope', 'power', 'contrast', 'pivot', 'color balance', 'color balance', 'resolve'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    mode: {
      type: 'enum',
      default: 'lgg',
      label: 'Mode',
      options: [
        { value: 'lgg', label: 'Color wheels' },
        { value: 'cdl', label: 'ASC CDL' },
      ],
      hint: 'LGG per channel x in the working space: x1 = x^(1/gamma); x2 = x1 * gain; x3 = x2 * (1 - lift) + lift; x4 = x3 + offset; out = (x4 - pivot) * contrast + pivot. Black goes to lift (+offset), white to gain (+offset), gamma bends the mid-tones without moving either. ASC CDL: out = max(x * slope + offset, 0)^power, then saturation about Rec.709 luma (as the CDL spec).',
    },
    space: {
      type: 'enum',
      default: 'display',
      label: 'Working space',
      options: [
        { value: 'display', label: 'Display' },
        { value: 'linear', label: 'Linear light' },
        { value: 'log', label: 'Cineon log' },
      ],
      hint: 'The space the formula runs in. Display is what colorists expect from display-referred footage (and what CDL values from video-gamma pipelines assume). Linear makes gain behave like exposure. Log makes offset a uniform brightness shift in stops.',
    },
    liftColor: { type: 'color', perPixel: true, default: NEUTRAL, label: 'Lift color', group: 'Lift', visibleIf: (p) => p.mode === 'lgg', hint: 'Pick a color: only its difference from gray matters (neutral gray = no tint).' },
    liftMaster: { type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Lift master', group: 'Lift', visibleIf: (p) => p.mode === 'lgg' },
    gammaColor: { type: 'color', perPixel: true, default: NEUTRAL, label: 'Gamma color', group: 'Gamma', visibleIf: (p) => p.mode === 'lgg' },
    gammaMaster: { type: 'number', default: 0, min: -0.9, max: 3, softMax: 1, step: 0.005, label: 'Gamma master', group: 'Gamma', visibleIf: (p) => p.mode === 'lgg', hint: 'Gamma value = 1 + master. Positive brightens the mid-tones.' },
    gainColor: { type: 'color', perPixel: true, default: NEUTRAL, label: 'Gain color', group: 'Gain', visibleIf: (p) => p.mode === 'lgg' },
    gainMaster: { type: 'number', default: 0, min: -1, max: 3, softMax: 1, step: 0.005, label: 'Gain master', group: 'Gain', visibleIf: (p) => p.mode === 'lgg', hint: 'Gain = 1 + master (a multiplier of white).' },
    offsetColor: { advanced: true, type: 'color', perPixel: true, default: NEUTRAL, label: 'Offset color', group: 'Offset', visibleIf: (p) => p.mode === 'lgg' },
    offsetMaster: { advanced: true, type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Offset master', group: 'Offset', visibleIf: (p) => p.mode === 'lgg' },
    contrast: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Contrast', group: 'Contrast', visibleIf: (p) => p.mode === 'lgg', hint: 'Linear slope about the pivot, in the working space.' },
    pivot: { advanced: true, type: 'number', default: 0.435, min: 0.01, max: 0.99, step: 0.005, label: 'Pivot', group: 'Contrast', visibleIf: (p) => p.mode === 'lgg', hint: 'The display value that contrast leaves unchanged (converted into the working space). 0.435 is the DaVinci Resolve default.' },
    slopeR: { advanced: true, type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.001, label: 'Slope R', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    slopeG: { advanced: true, type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.001, label: 'Slope G', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    slopeB: { advanced: true, type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.001, label: 'Slope B', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    cdlOffsetR: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.001, label: 'Offset R', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    cdlOffsetG: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.001, label: 'Offset G', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    cdlOffsetB: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.001, label: 'Offset B', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    powerR: { advanced: true, type: 'number', default: 1, min: 0.05, max: 4, softMax: 3, step: 0.001, label: 'Power R', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    powerG: { advanced: true, type: 'number', default: 1, min: 0.05, max: 4, softMax: 3, step: 0.001, label: 'Power G', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    powerB: { advanced: true, type: 'number', default: 1, min: 0.05, max: 4, softMax: 3, step: 0.001, label: 'Power B', group: 'ASC CDL', visibleIf: (p) => p.mode === 'cdl' },
    saturation: { type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Saturation', hint: 'Scales color about Rec.709 luma of the working-space values (the ASC CDL definition). Use the Saturation node for luminance-exact results.' },
  },
  summary: (p) => (p.mode === 'cdl' ? 'ASC CDL' : `LGG · ${p.space}`),
  render(ctx) {
    const p = ctx.params;
    const ws = WORKING_ID[p.space as 'display' | 'linear' | 'log'];
    // a wheel color's opacity says how much of its tint is used (50% = half the tint)
    const lift = wheelVec(tintOf(p.liftColor), p.liftMaster, WHEEL_SCALE.lift);
    const gam = wheelVec(tintOf(p.gammaColor), p.gammaMaster, WHEEL_SCALE.gamma).map((v) => 1 + v);
    const gain = wheelVec(tintOf(p.gainColor), p.gainMaster, WHEEL_SCALE.gain).map((v) => 1 + v);
    const offset = wheelVec(tintOf(p.offsetColor), p.offsetMaster, WHEEL_SCALE.offset);
    // a wired picture is read pixel by pixel: the same arithmetic runs in the shader for that wheel only
    const keys = ['liftColor', 'gammaColor', 'gainColor', 'offsetColor'].filter((k) => wiredColor(ctx, k));
    const cs = colorSources(ctx, keys);
    const wired = (k: string) => keys.includes(k);
    const pivot = tfEncode(ws, tfDecode('srgb', p.pivot));
    const image = ctx.gpu.pass({
      label: 'color-wheels',
      size: ctx.in.image,
      textures: { src: ctx.in.image, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        liftM: p.liftMaster,
        gammaM: p.gammaMaster,
        gainM: p.gainMaster,
        offsetM: p.offsetMaster,
        cdl: p.mode === 'cdl',
        ws: transferIndex(ws),
        lift: lift as V3,
        invGamma: gam.map((g) => 1 / Math.max(g, 0.01)),
        gain,
        offset,
        slope: [p.slopeR, p.slopeG, p.slopeB],
        cdlOffset: [p.cdlOffsetR, p.cdlOffsetG, p.cdlOffsetB],
        power: [p.powerR, p.powerG, p.powerB],
        contrast: p.contrast,
        pivot,
        sat: p.saturation,
      },
      wgsl: cs.wgsl + /* wgsl */ `${COLOR_WGSL}
fn wheelV(c: vec4f, master: f32, scale: f32) -> vec3f {
  let t = mix(vec3f((c.r + c.g + c.b) / 3.0), c.rgb, c.a);
  return vec3f(master) + (t - vec3f((t.r + t.g + t.b) / 3.0)) * scale;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  ${wired('liftColor') ? `let lift = wheelV(liftColor_at(uv), u.liftM, ${WHEEL_SCALE.lift});` : 'let lift = u.lift;'}
  ${wired('gammaColor') ? `let invGamma = vec3f(1.0) / max(vec3f(1.0) + wheelV(gammaColor_at(uv), u.gammaM, ${WHEEL_SCALE.gamma}), vec3f(0.01));` : 'let invGamma = u.invGamma;'}
  ${wired('gainColor') ? `let gain = vec3f(1.0) + wheelV(gainColor_at(uv), u.gainM, ${WHEEL_SCALE.gain});` : 'let gain = u.gain;'}
  ${wired('offsetColor') ? `let offset = wheelV(offsetColor_at(uv), u.offsetM, ${WHEEL_SCALE.offset});` : 'let offset = u.offset;'}
  let x = cg_enc(cg_dec(s.rgb, 0.0), u.ws);
  var y: vec3f;
  if (u.cdl > 0.5) {
    y = pow(max(x * u.slope + u.cdlOffset, vec3f(0.0)), u.power);
  } else {
    y = pow(max(x, vec3f(0.0)), invGamma) * gain;
    y = y * (vec3f(1.0) - lift) + lift + offset;
    y = (y - vec3f(u.pivot)) * u.contrast + vec3f(u.pivot);
  }
  let l = cg_luma(y);
  y = vec3f(l) + u.sat * (y - vec3f(l));
  let lin = clamp(cg_dec(y, u.ws), vec3f(0.0), vec3f(1.0));
  return premul(vec4f(cg_enc(lin, 0.0), s.a));
}`,
    });
    return { image };
  },
});
