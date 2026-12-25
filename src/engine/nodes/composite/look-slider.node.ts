import { defineNode } from '../../define';
import { traceAll } from '../../lib/device-class';
import { seamAt } from '../../lib/look-slider';
import { once } from '../../lib/fall/gpu';
import { VISITOR_HINT } from '../../lib/visitor';
import type { ImageValue, Spot } from '../../types';

const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);

export default defineNode({
  id: 'look-slider',
  title: 'Look Slider',
  category: 'composite',
  family: 'combine',
  description:
    'Several looks of the same picture, wiped sideways like photo filters, with a seam like a thin glass lens. Only the look or two looks you can see are worked out.',
  keywords: ['filters', 'swipe', 'wipe', 'compare', 'before and after', 'looks', 'styles', 'slide', 'sideways', 'web', 'page', 'lens'],
  guide: {
    does: 'Swipes between several looks of one picture, like the filters of a camera app.',
    steps: [
      'Wire the plain picture into Looks, then one more wire for each look, such as the same picture through Dither.',
      'Drag Index: 0 is the first look, 0.5 is half way to the second.',
      'On a web page wire Page Input Visitor in: sideways swipes turn the looks.',
    ],
    needs: [{ input: 'images', hint: 'Wire pictures here: the plain one first.' }],
    seeAlso: ['page-input', 'stack', 'picture-column'],
  },
  visitor: { index: 'side', open: 'open' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    images: { type: 'image', multi: true, lazy: true, label: 'Looks', addLabel: 'Add a look' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['index'],
  params: {
    index: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 3, step: 0.01, label: 'Index', hint: 'Which look: 0 is the first wire. In between, the next one comes in from the right. It wraps round.' },
    edge: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Seam', hint: 'How much the seam looks like a thin glass lens. None at whole numbers.' },
    tilt: { type: 'number', default: 6, min: -30, max: 30, step: 0.5, label: 'Seam tilt', hint: 'Degrees.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Back to plain', hint: 'Fades back to the first look, such as while a project is open.' },
  },
  summary: (p) => `look ${Math.round(num(p.index) * 100) / 100}`,
  async render(ctx) {
    const p = ctx.params;
    const n = ctx.wires('images');
    if (!n) {
      ctx.note('Wire pictures into Looks: the plain one first.');
      return { image: null };
    }
    const at = seamAt(num(p.index), n);
    const open = n > 1 ? Math.min(1, Math.max(0, num(p.open))) : 0;
    const look = async (wire: number): Promise<ImageValue | null> => (await ctx.pull('images', { wire })) as ImageValue | null;
    // the export's trace looks at every look, so the page holds their shaders
    if (traceAll(ctx.gpu.device)) for (let i = 0; i < n; i++) await look(i);

    const plain = open > 0 ? await look(0) : null;
    let a: ImageValue | null = null;
    let b: ImageValue | null = null;
    if (open < 1) {
      a = await look(at.a);
      b = at.f > 0 ? await look(at.b) : null;
    }
    // (a look that gives nothing: the other stands alone)
    const left = a ?? b;
    const right = b ?? a;
    const frame = left ?? plain;
    if (!frame) return { image: null };

    const seam = (l: ImageValue, r: ImageValue, f: number): ImageValue =>
      ctx.gpu.pass({
        label: 'look-slider',
        size: frame,
        textures: { a: l, b: r, c: plain ?? frame },
        uniforms: { f, edge: Math.min(1, Math.max(0, num(p.edge, 0.5))), lean: Math.tan((num(p.tilt) * Math.PI) / 180), back: open },
        wgsl: SEAM,
      });
    let image: ImageValue;
    if (open >= 1) image = plain!;
    else if (open <= 0 && (at.f <= 0 || left === right)) image = left!;
    else image = seam(left ?? frame, right ?? frame, left === right ? 0 : at.f);
    // (and the seam itself, which only shows while the visitor swipes)
    if (traceAll(ctx.gpu.device) && n > 1) ctx.gpu.recycle(seam(frame, frame, 0.5));

    // what can be clicked: that of the look covering most; where an effect lost it, that of the plain look
    const seen = open >= 0.5 ? plain : at.f < 0.5 ? left : right;
    const memory = once<{ clicks: boolean }>(ctx.gpu, `look slider ${ctx.nodeId}`, () => ({ clicks: false }));
    const atPlain = (open >= 0.5 && plain) || (open < 0.5 && (at.f < 0.5 ? at.a : at.b) === 0);
    if (atPlain) memory.clicks = !!seen?.spots?.length;
    let spots: Spot[] | undefined = seen?.spots;
    // (the plain look is only worked out for this when it is known to have things to click)
    if (!spots?.length && !atPlain && memory.clicks) spots = (plain ?? (await look(0)))?.spots;
    const { spots: _old, ...bare } = image;
    return { image: spots?.length ? { ...bare, spots } : bare };
  },
});

const SEAM = /* wgsl */ `
/** One of the two looks at uv, bent towards the seam: red, green and blue by a little different amounts. */
fn bent(t: texture_2d<f32>, uv: vec2f, shift: f32) -> vec4f {
  let g = textureSampleLevel(t, smp, uv + vec2f(shift, 0.0), 0.0);
  let r = textureSampleLevel(t, smp, uv + vec2f(shift * 0.6, 0.0), 0.0);
  let bl = textureSampleLevel(t, smp, uv + vec2f(shift * 1.4, 0.0), 0.0);
  return vec4f(min(r.r, g.a), g.g, min(bl.b, g.a), g.a);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var out = textureSampleLevel(a, smp, uv, 0.0);
  if (u.f > 0.0) {
    let aspect = u.size.y / u.size.x;
    // the seam runs from just past the right edge to just past the left one, the lean included
    let past = abs(u.lean) * 0.5 * aspect;
    let seam = (1.0 - u.f) * (1.0 + 2.0 * past) - past + u.lean * (0.5 - uv.y) * aspect;
    let dx = uv.x - seam;
    // the lens comes on just after a whole number and is gone just before the next
    let amp = u.edge * smoothstep(0.0, 0.08, min(u.f, 1.0 - u.f));
    let half = 0.015;
    let near = max(0.0, 1.0 - abs(dx) / half);
    let side = select(-1.0, 1.0, dx >= 0.0);
    let shift = side * near * near * half * 1.6 * amp;
    // (one pixel of softness across the seam)
    let over = clamp(dx * u.size.x + 0.5, 0.0, 1.0);
    out = mix(bent(a, uv, shift), bent(b, uv, shift), over);
    let line = (1.0 - smoothstep(0.4, 1.6, abs(dx) * u.size.x / max(1.0, u.size.x / 900.0))) * min(1.0, amp * 1.7) * 0.85;
    out = out + (vec4f(out.a) - out) * line;
  }
  if (u.back > 0.0) { out = mix(out, textureSampleLevel(c, smp, uv, 0.0), u.back); }
  return out;
}
`;
