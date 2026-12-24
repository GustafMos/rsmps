import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { drawTitle } from '../../lib/title-draw';
import { composeLetters, layoutLetters } from '../../lib/letters';
import type { LettersValue } from '../../types';

export default defineNode({
  id: 'text',
  defaultPins: ['text', 'font', 'fontSize', 'color'],
  title: 'Text',
  category: 'generate',
  description: 'Draws text on a transparent image, with optional outline. Needs the app to rasterize fonts (empty in headless runs).',
  guide: {
    does: 'Draws text on a transparent image, with optional outline. Needs the app to rasterize fonts (empty in headless runs).',
    steps: [
      'It already works on its own. To feed it, wire a picture into Size from.',
      'Change Text, Font and Size in the panel until it looks right. Font: Pick a font, or type the name of any font installed on this computer.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    seeAlso: ['subtitles'],
  },
  keywords: ['title', 'caption', 'label', 'font', 'typography', 'type', 'words'],
  inputs: { size: { type: 'image', label: 'Size from' }, letters: { type: 'letters', label: 'Letter effects' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    text: { type: 'string', multiline: true, default: 'Hello', label: 'Text' },
    font: { type: 'string', kind: 'font', default: 'sans-serif', label: 'Font', hint: 'Pick a font, or type the name of any font installed on this computer.' },
    fontSize: { type: 'number', default: 96, min: 1, max: 2000, unit: 'px', label: 'Size' },
    weight: { type: 'number', default: 700, min: 100, max: 900, step: 100, integer: true, label: 'Weight', hint: '400 = regular, 700 = bold.' },
    italic: { type: 'bool', default: false, label: 'Italic' },
    fontFile: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', label: 'Font files', hint: 'Your own .woff2 or .ttf, used instead of Font. It goes along with the project and onto a live page. Up to 4.', batch: false },
    perLine: { type: 'bool', default: false, label: 'One word per line', hint: 'Each line of Text is shown on its own, chosen by Word number.' },
    index: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 8, step: 0.01, label: 'Word number', visibleIf: (p) => p.perLine === true, hint: '0 is the first line. In between, one fades into the next.' },
    align: {
      type: 'enum',
      default: 'center',
      label: 'Alignment',
      options: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Center' },
        { value: 'right', label: 'Right' },
      ],
    },
    letterSpacing: { type: 'number', default: 0, min: -0.5, max: 3, softMax: 1, step: 0.01, label: 'Letter spacing', hint: 'Extra gap between letters, as a share of the size. 0.1 = a bit wider, negative = tighter.' },
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Color', perPixel: true },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position X', group: 'Placement', hint: 'Anchor point; left/center/right alignment decides which side of the text sits here.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position Y', group: 'Placement', hint: 'Vertical center of the text block.' },
    lineHeight: { type: 'number', default: 1.2, min: 0.5, max: 3, step: 0.05, label: 'Line height', group: 'Placement' },
    fitWidth: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Fit width', group: 'Placement', hint: 'Shrinks the words until they are no wider than this share of the picture: one line, on a tall screen as many as Tall: lines. 0 = off. Letter effects are left out.' },
    anchor: { advanced: true, type: 'enum', default: 'middle', label: 'Position marks', group: 'Placement', visibleIf: (p) => (p.fitWidth as number) > 0 || p.perLine === true, options: [{ value: 'middle', label: 'Middle of the text' }, { value: 'top', label: 'Top of the text' }] },
    tallSize: { advanced: true, type: 'number', default: 0, min: 0, max: 2000, unit: 'px', label: 'Tall: size', group: 'Placement', visibleIf: (p) => (p.fitWidth as number) > 0, hint: 'The size on a tall screen (a phone). 0 = as Size.' },
    tallY: { advanced: true, type: 'number', default: -1, min: -1, max: 1.5, step: 0.005, label: 'Tall: position Y', group: 'Placement', visibleIf: (p) => (p.fitWidth as number) > 0, hint: '-1 = as Position Y.' },
    tallLines: { advanced: true, type: 'number', default: 2, min: 1, max: 6, step: 1, integer: true, label: 'Tall: lines', group: 'Placement', visibleIf: (p) => (p.fitWidth as number) > 0 },
    wordSpacing: { type: 'number', default: 0, min: -0.5, max: 3, softMax: 1, step: 0.01, label: 'Word spacing', advanced: true, group: 'Placement', hint: 'Extra gap between words, as a share of the size.' },
    outline: { type: 'number', default: 0, min: 0, max: 200, unit: 'px', label: 'Outline width', group: 'Outline' },
    outlineColor: { type: 'color', default: [0, 0, 0, 1], label: 'Outline color', perPixel: true, group: 'Outline' },
  },
  summary: (p) => {
    const first = p.text.split('\n')[0] ?? '';
    return `“${first.length > 24 ? `${first.slice(0, 24)}…` : first}” · ${p.font} ${Math.round(p.fontSize)}px`;
  },
  async render(ctx) {
    const p = ctx.params;
    const size = ctx.in.size ?? ctx.canvas;
    const blank = () => ctx.gpu.pass({ label: 'text-blank', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });

    // Headless runs (no canvas available) or empty text: nothing to draw.
    if (!p.text.trim() || !ctx.host.rasterizeText) return { image: blank() };
    // your own font file, loaded before anything is measured: never a moment in another font
    let face = p.font || 'sans-serif';
    if (p.fontFile.length && ctx.host.fontFamily) {
      const family = await ctx.host.fontFamily(p.fontFile.slice(0, 4));
      if (family) face = `"${family}", sans-serif`;
    }
    if (p.perLine || p.fitWidth > 0) return { image: drawTitle(ctx, p, face, size) };
    const effects = (ctx.in.letters as LettersValue | undefined)?.effects ?? [];
    const perLetter = effects.length > 0 || p.letterSpacing !== 0 || p.wordSpacing !== 0;
    let composed: ReturnType<typeof composeLetters> = null;
    if (perLetter) {
      const layout = layoutLetters((s) => ctx.host.rasterizeText!(s), {
        text: p.text, font: face, sizePx: Math.max(1, p.fontSize), weight: p.weight, italic: p.italic,
        align: p.align as 'left' | 'center' | 'right', lineHeight: p.lineHeight, maxWidthPx: size.width,
        letterSpacing: p.letterSpacing * p.fontSize, wordSpacing: p.wordSpacing * p.fontSize,
      });
      composed = layout ? composeLetters(layout, effects, { sizePx: Math.max(1, p.fontSize) }) : null;
      if (!composed) return { image: blank() };
    }
    const bmp = composed ?? ctx.host.rasterizeText({
      text: p.text,
      font: face,
      sizePx: Math.max(1, p.fontSize),
      weight: p.weight,
      italic: p.italic,
      align: p.align as 'left' | 'center' | 'right',
      lineHeight: p.lineHeight,
      maxWidthPx: size.width,
    });
    if (!bmp || bmp.width < 1 || bmp.height < 1) return { image: blank() };

    // Pad the bitmap so the outline has room beyond the glyph edges.
    const pad = Math.ceil(Math.max(0, p.outline)) + 2;
    const w = bmp.width + pad * 2;
    const h = bmp.height + pad * 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < bmp.height; y++) {
      data.set(bmp.data.subarray(y * bmp.width * 4, (y + 1) * bmp.width * 4), ((y + pad) * w + pad) * 4);
    }
    const tex = ctx.gpu.upload(data, w, h, size.unit ?? 1, true);

    const ax = p.x * size.width;
    const ox = Math.round(composed ? ax - pad - composed.ax : p.align === 'left' ? ax - pad : p.align === 'right' ? ax - w + pad : ax - w / 2);
    const oy = Math.round(composed ? p.y * size.height - pad - composed.ay : p.y * size.height - h / 2);
    const ringCount = Math.max(1, Math.min(8, Math.ceil(p.outline)));
    const cs = colorSources(ctx, ['color', 'outlineColor']);
    const image = ctx.gpu.pass({
      label: 'text',
      size,
      textures: { tx: tex, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        tsize: [w, h],
        origin: [ox, oy],
        outline: Math.max(0, p.outline),
        rings: ringCount,
      },
      wgsl: cs.wgsl + /* wgsl */ `
fn cov(q: vec2f) -> f32 {
  if (q.x < 0.0 || q.y < 0.0 || q.x > u.tsize.x || q.y > u.tsize.y) { return 0.0; }
  return textureSampleLevel(tx, smp, q / u.tsize, 0.0).a;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = px - u.origin;
  // The glyphs are drawn white, so tinting by the color gives plain text its color; an emoji keeps its own colors (the color tints it).
  let c = color_at(uv);
  var g = vec4f(0.0);
  if (q.x >= 0.0 && q.y >= 0.0 && q.x <= u.tsize.x && q.y <= u.tsize.y) { g = textureSampleLevel(tx, smp, q / u.tsize, 0.0); }
  let ta = g.a * c.a;
  var out = vec4f(g.rgb * c.rgb * c.a, ta);
  if (u.outline > 0.0) {
    var o = 0.0;
    for (var k = 1; k <= 8; k++) {
      if (f32(k) > u.rings) { break; }
      let r = u.outline * f32(k) / u.rings;
      for (var i = 0; i < 24; i++) {
        let a = f32(i) * (TAU / 24.0);
        o = max(o, cov(q + r * vec2f(cos(a), sin(a))));
      }
    }
    o = max(o, cov(q));
    let oc = outlineColor_at(uv);
    let oa = o * oc.a;
    out = out + vec4f(oc.rgb * oa, oa) * (1.0 - ta);
  }
  return out;
}`,
    });
    return { image };
  },
});
