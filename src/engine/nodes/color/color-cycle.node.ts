import { defineNode } from '../../define';
import { paletteTexture } from '../../lib/fx-util';
import { BLEND_THROUGH_MODES, BLEND_THROUGH_PARAM, PICTURE_FIT_PARAM, STOP_PICTURE_MAX, STOP_SOCKETS, stopPictureInputs, stopPlan, stopSummaryNote } from '../../lib/stop-pictures';
import { rateClock, rateTurns } from '../../lib/rate-clock';

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

/** The "Neon bands" colours: flat neon green, lime, pink, violet, blue and orange. Tune them here (also the default of "My colors"). */
export const WRAPPED_NEON: Rgb[] = ['#1ED760', '#C9F31D', '#FF5FD2', '#7C3AED', '#2D46B9', '#FF4632'].map(hex);

/** Ready-made colour sets, one per "Colors" choice. Each one repeats seamlessly (the last colour blends back into the first). */
export const CYCLE_LOOKS: Record<string, Rgb[]> = {
  wrapped: WRAPPED_NEON,
  rainbow: ['#FF2A2A', '#FF9F1A', '#FFE81A', '#2EE86B', '#1AB8FF', '#4B3BFF', '#C03BFF'].map(hex),
  fire: ['#120000', '#8A0A0A', '#FF4A00', '#FFB300', '#FFF2B0', '#FFB300', '#FF4A00', '#8A0A0A'].map(hex),
  ocean: ['#03102B', '#0A3D8F', '#12B5CB', '#9CF5E0', '#12B5CB', '#0A3D8F'].map(hex),
  acid: ['#B6FF00', '#00FFD5', '#FF00E5', '#FFF000', '#7A00FF'].map(hex),
  mono: [[0, 0, 0], [1, 1, 1]],
};

const SOURCES = ['brightness', 'hue', 'saturation', 'red', 'green', 'blue'];

export default defineNode({
  id: 'color-cycle',
  title: 'Color Cycle',
  category: 'color',
  description: 'Paints the picture in colors that repeat in bands, like a looping gradient map. Colors follow brightness (or hue and more) and can flow on their own: neon, rainbow and more looks.',
  keywords: ['colorama', 'color cycle', 'psychedelic', 'wrapped', 'neon', 'rainbow', 'palette cycle', 'gradient map', 'liquid'],
  inputs: { image: { type: 'image', required: true, label: 'Image' }, ...stopPictureInputs('palette') },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  guide: {
    does: 'Repaints the picture in bands of repeating colors that can flow by themselves.',
    steps: [
      'Wire a picture or clip into Image.',
      'Pick Colors. They flow by themselves; set Moves per loop to 0 to hold still.',
      'Bands = how many stripes, Mix = how much of the original shows through. For soft, liquid bands put a Blur before this node.',
      `With My colors, each color is a row on the node. Drag a wire onto the dot at the left of a row to use a picture (or another node's color) there instead; the bands then cycle between your pictures (up to ${STOP_PICTURE_MAX} colors). Under Advanced, Picture fit says what happens to a picture whose shape differs from the frame.`,
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to recolor.' }],
    seeAlso: ['gradient-map', 'blur', 'bloom'],
  },
  params: {
    look: {
      type: 'enum',
      default: 'wrapped',
      label: 'Colors',
      options: [
        { value: 'wrapped', label: 'Neon bands' },
        { value: 'rainbow', label: 'Rainbow' },
        { value: 'fire', label: 'Fire' },
        { value: 'ocean', label: 'Ocean' },
        { value: 'acid', label: 'Acid' },
        { value: 'mono', label: 'Black & white bands' },
        { value: 'custom', label: 'My colors' },
      ],
    },
    palette: {
      type: 'palette',
      default: WRAPPED_NEON,
      label: 'My colors',
      hint: `The last color blends back into the first. Each color has its own opacity (less opacity lets the original show through); wire a picture into the dot on a color's row to use it instead (up to ${STOP_PICTURE_MAX}).`,
      stopSockets: STOP_SOCKETS,
      visibleIf: (p) => p.look === 'custom',
    },
    source: {
      type: 'enum',
      default: 'brightness',
      label: 'Colors follow',
      options: [
        { value: 'brightness', label: 'Brightness' },
        { value: 'hue', label: 'Hue' },
        { value: 'saturation', label: 'Saturation' },
        { value: 'red', label: 'Red' },
        { value: 'green', label: 'Green' },
        { value: 'blue', label: 'Blue' },
      ],
    },
    bands: { type: 'number', default: 2, min: 0.1, max: 32, softMax: 10, step: 0.1, label: 'Bands', hint: 'How many times the colours repeat from dark to light.' },
    shift: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Shift', hint: 'Slides the colours along. Animate or wire it to move them.' },
    speed: { type: 'number', default: 1, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Speed', aka: ['Moves per loop'], hint: 'Colours flow on their own; 0 = still. Whole numbers loop seamlessly.' },
    hard: { type: 'bool', default: true, label: 'Hard bands', hint: 'On = flat poster-like bands. Off = smooth blend.' },
    blend: { ...BLEND_THROUGH_PARAM, visibleIf: (p) => p.hard === false },
    pictureFit: { ...PICTURE_FIT_PARAM, visibleIf: (p) => p.look === 'custom' },
    reverse: { type: 'bool', default: false, label: 'Reverse', group: 'Advanced' },
  },
  summary: (p, wired) => {
    const note = p.look === 'custom' ? stopSummaryNote(p.palette, wired) : '';
    const name = p.look === 'custom' ? 'My colors' : (({ wrapped: 'Neon bands', rainbow: 'Rainbow', fire: 'Fire', ocean: 'Ocean', acid: 'Acid', mono: 'Black & white' }) as Record<string, string>)[p.look] ?? p.look;
    return `${name} · ${p.bands} band${p.bands === 1 ? '' : 's'}${p.speed !== 0 ? ' · moving' : ''}${note ? ` · ${note}` : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const colors = p.look === 'custom' ? p.palette : (CYCLE_LOOKS[p.look] ?? WRAPPED_NEON);
    if (colors.length === 0) return { image: ctx.in.image };
    const motion = p.speed !== 0 ? rateTurns(rateClock(ctx.time, p, 'speed')) : 0; // only read the clock when moving
    const plan = stopPlan(p.look === 'custom' ? colors : [], ctx.in, ctx.gpu, ctx.in.image, p.pictureFit);
    const image = ctx.gpu.pass({
      label: 'color-cycle',
      size: ctx.in.image,
      textures: { src: ctx.in.image, pal: paletteTexture(ctx.gpu, colors), ...plan.textures },
      uniforms: {
        n: colors.length,
        palN: colors.length,
        blendMode: Math.max(0, BLEND_THROUGH_MODES.indexOf(p.blend as (typeof BLEND_THROUGH_MODES)[number])),
        hard: p.hard,
        reverse: p.reverse,
        bands: p.bands,
        offset: p.shift + motion,
        source: Math.max(0, SOURCES.indexOf(p.source)),
      },
      wgsl: /* wgsl */ `${plan.wgsl}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  var v: f32;
  let k = i32(u.source + 0.5);
  if (k == 0) { v = saturate1(luma(s.rgb)); }
  else if (k == 1) { v = rgbToHsv(s.rgb).x; }
  else if (k == 2) { v = rgbToHsv(s.rgb).y; }
  else if (k == 3) { v = s.r; }
  else if (k == 4) { v = s.g; }
  else { v = s.b; }
  if (u.reverse > 0.5) { v = 1.0 - v; }
  let t = fract(v * u.bands + u.offset);
  let n = i32(u.n + 0.5);
  var c: vec4f;
  if (u.hard > 0.5) {
    c = stopAt(min(i32(floor(t * u.n)), n - 1), uv);
  } else {
    let f = t * u.n;
    let i0 = min(i32(floor(f)), n - 1);
    let i1 = (i0 + 1) % n;
    c = stopBlend(stopAt(i0, uv), stopAt(i1, uv), f - f32(i0), px);
  }
  // the stop's opacity says how much of the new color replaces the original
  return premul(vec4f(mix(s.rgb, clamp(c.rgb, vec3f(0.0), vec3f(1.0)), c.a), s.a));
}`,
    });
    plan.release();
    return { image };
  },
});
