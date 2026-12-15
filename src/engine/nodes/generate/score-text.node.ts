import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { formatScore } from '../../lib/pickups';

export default defineNode({
  id: 'score-text',
  title: 'Score Text',
  category: 'game',
  madeFor: ['game'],
  description:
    'Shows numbers from your game as words on the screen, like "Lap 2 / 3   Stars 7". Write {a}, {b} and {c} in the text where the numbers should go, and wire numbers into A, B and C. Needs the app to draw fonts (empty in headless runs).',
  guide: {
    does: 'Puts game numbers on the screen as text, in a corner, readable over anything.',
    steps: [
      'Wire numbers into A, B and C (for example a Lap Counter\'s Lap and a Pickups\' Collected).',
      'Write your text, with {a}, {b} and {c} where the numbers go.',
      'Pick a corner, then Merge this Image on top of your game picture.',
    ],
    seeAlso: ['lap-counter', 'pickups', 'text'],
  },
  keywords: ['score', 'text', 'hud', 'lap', 'counter', 'game', 'label', 'number', 'display', 'points'],
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image', hint: 'The words, see-through everywhere else.' } },
  params: {
    text: { type: 'string', multiline: true, default: 'Lap {a} / {b}   Stars {c}', label: 'Text', hint: '{a}, {b} and {c} are replaced by the numbers wired into A, B and C.' },
    a: { type: 'number', default: 0, min: -1e9, max: 1e9, label: 'A', hint: 'Shown where the text says {a}.' },
    b: { type: 'number', default: 0, min: -1e9, max: 1e9, label: 'B', hint: 'Shown where the text says {b}.' },
    c: { type: 'number', default: 0, min: -1e9, max: 1e9, label: 'C', hint: 'Shown where the text says {c}.' },
    fontSize: { type: 'number', default: 48, min: 8, max: 400, unit: 'px', label: 'Size' },
    color: { type: 'color', perPixel: true, default: [1, 1, 1, 1], label: 'Color', hint: 'Wire a picture to fill the letters with it, stretched over the frame.' },
    position: {
      type: 'enum',
      default: 'top-left',
      label: 'Where',
      options: [
        { value: 'top-left', label: 'Top left' },
        { value: 'top-center', label: 'Top centre' },
        { value: 'top-right', label: 'Top right' },
        { value: 'bottom-left', label: 'Bottom left' },
        { value: 'bottom-right', label: 'Bottom right' },
      ],
    },
    shadow: { type: 'bool', default: true, label: 'Outline and shadow', hint: 'A dark edge so the words can be read over busy pictures.' },
  },
  // The words are what get drawn: a number that changes without changing the words (a timer shown in whole seconds) is a cache hit.
  keyParams: (p) => ({ ...p, a: 0, b: 0, c: 0, text: formatScore(String(p.text), { a: Number(p.a), b: Number(p.b), c: Number(p.c) }) }),
  summary: (p) => {
    const first = p.text.split('\n')[0] ?? '';
    return `“${first.length > 30 ? `${first.slice(0, 30)}…` : first}” · ${p.position.replace('-', ' ')}`;
  },
  render(ctx) {
    const p = ctx.params;
    const size = ctx.canvas;
    const blank = () => ctx.gpu.pass({ label: 'score-blank', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
    const shown = formatScore(p.text, { a: p.a, b: p.b, c: p.c });
    if (!shown.trim() || !ctx.host.rasterizeText) return { image: blank() };
    const align = p.position.endsWith('right') ? 'right' : p.position.endsWith('center') ? 'center' : 'left';
    const bmp = ctx.host.rasterizeText({ text: shown, font: 'sans-serif', sizePx: Math.max(1, p.fontSize), weight: 800, italic: false, align, lineHeight: 1.2, maxWidthPx: size.width });
    if (!bmp || bmp.width < 1 || bmp.height < 1) return { image: blank() };

    const edge = p.shadow ? Math.max(2, Math.round(p.fontSize * 0.09)) : 0;
    const soft = p.shadow ? Math.round(p.fontSize * 0.2) : 0;
    const pad = edge + soft + 2;
    const w = bmp.width + pad * 2;
    const h = bmp.height + pad * 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < bmp.height; y++) data.set(bmp.data.subarray(y * bmp.width * 4, (y + 1) * bmp.width * 4), ((y + pad) * w + pad) * 4);
    const tex = ctx.gpu.upload(data, w, h, size.unit ?? 1, true);

    const margin = Math.round(Math.min(size.width, size.height) * 0.04);
    const ox = Math.round(p.position.endsWith('right') ? size.width - margin - w + pad : p.position.endsWith('center') ? (size.width - w) / 2 : margin - pad);
    const oy = Math.round(p.position.startsWith('bottom') ? size.height - margin - h + pad : margin - pad);
    const cs = colorSources(ctx, ['color']);
    const image = ctx.gpu.pass({
      label: 'score-text',
      size,
      textures: { tx: tex, ...cs.textures },
      uniforms: { ...cs.uniforms, tsize: [w, h], origin: [ox, oy], edge, soft },
      wgsl: cs.wgsl + /* wgsl */ `
fn cov(q: vec2f) -> f32 {
  if (q.x < 0.0 || q.y < 0.0 || q.x > u.tsize.x || q.y > u.tsize.y) { return 0.0; }
  return textureSampleLevel(tx, smp, q / u.tsize, 0.0).a;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = px - u.origin;
  // the picture of the words has room for the edge and the shadow: outside it there is nothing (a full-size pass would do 70 samples per pixel for nothing)
  if (q.x < 0.0 || q.y < 0.0 || q.x > u.tsize.x || q.y > u.tsize.y) { return vec4f(0.0); }
  var g = vec4f(0.0);
  if (q.x >= 0.0 && q.y >= 0.0 && q.x <= u.tsize.x && q.y <= u.tsize.y) { g = textureSampleLevel(tx, smp, q / u.tsize, 0.0); }
  let col = color_at(uv);
  let ta = g.a * col.a;
  var out = vec4f(g.rgb * col.rgb * col.a, ta);
  if (u.edge > 0.0) {
    var o = 0.0;
    for (var k = 1; k <= 3; k++) {
      let r = u.edge * f32(k) / 3.0;
      for (var i = 0; i < 16; i++) {
        let a = f32(i) * (TAU / 16.0);
        o = max(o, cov(q + r * vec2f(cos(a), sin(a))));
      }
    }
    o = max(o, cov(q));
    // a soft shadow: the same shape, shifted down and to the right, blurred
    var s = 0.0;
    let off = vec2f(u.soft * 0.25, u.soft * 0.35);
    for (var i = 0; i < 12; i++) {
      let a = f32(i) * (TAU / 12.0);
      s += cov(q - off + u.soft * 0.5 * vec2f(cos(a), sin(a)));
      s += cov(q - off + u.soft * 0.25 * vec2f(cos(a), sin(a)));
    }
    s = min(1.0, s / 12.0) * 0.6;
    let dark = vec3f(0.04, 0.0, 0.12);
    let oa = max(o, s) * 0.95;
    out = out + vec4f(dark * oa, oa) * (1.0 - ta);
  }
  return out;
}`,
    });
    return { image };
  },
});
