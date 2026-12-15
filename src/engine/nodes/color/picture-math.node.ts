import { defineNode } from '../../define';

const OPS = [
  { value: 'add', label: 'A + B' },
  { value: 'subtract', label: 'A − B' },
  { value: 'multiply', label: 'A × B' },
  { value: 'divide', label: 'A ÷ B' },
  { value: 'difference', label: 'Difference' },
  { value: 'smaller', label: 'Smaller of A, B' },
  { value: 'larger', label: 'Larger of A, B' },
  { value: 'power', label: 'A ^ B' },
  { value: 'average', label: 'Average' },
] as const;
const SIGN: Record<string, string> = { add: '+', subtract: '−', multiply: '×', divide: '÷', power: '^' };

/**
 * Image Math: combine two pictures (or a picture and a number) pixel by pixel. Not a blend-mode node: no layering, no opacity.
 * Maths runs on un-premultiplied colour; the result keeps A's alpha unless "Affect alpha" is on.
 */
export default defineNode({
  id: 'picture-math',
  title: 'Image Math',
  category: 'color',
  description: 'Combine two pictures, or a picture and a number, pixel by pixel: add, subtract, multiply, divide, difference, smaller, larger, power or average.',
  guide: {
    does: 'Combine two pictures, or a picture and a number, pixel by pixel.',
    steps: [
      'Wire a picture into A.',
      'Wire a second picture into B, or leave B empty and set B value.',
      'Pick the Operation. Difference shows where two pictures are not the same.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture into A.' }],
    seeAlso: ['merge', 'compare-pictures', 'channels'],
  },
  keywords: ['math', 'add', 'subtract', 'multiply', 'divide', 'difference', 'combine', 'pixel', 'picture math', 'maths', 'calculate'],
  inputs: {
    image: { type: 'image', required: true, label: 'A' },
    b: { type: 'image', label: 'B' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    op: { type: 'enum', default: 'multiply', options: OPS, label: 'Operation' },
    amount: { type: 'number', default: 1, min: -16, max: 16, step: 0.01, label: 'B value', hint: 'Used when nothing is wired into B. A × 1 leaves the picture as it is.' },
    alpha: { type: 'bool', default: false, label: 'Affect alpha', aka: ['Also change alpha'], hint: 'Off: the result keeps the see-through parts of A.' },
    clamp: { type: 'bool', default: true, label: 'Clamp', aka: ['Keep from 0 to 1'] },
  },
  summary: (p, wired) => {
    const b = wired?.has('b') ? 'B' : String(Math.round(p.amount * 100) / 100);
    if (p.op === 'difference') return `Difference of A and ${b}`;
    if (p.op === 'smaller') return `Smaller of A, ${b}`;
    if (p.op === 'larger') return `Larger of A, ${b}`;
    if (p.op === 'average') return `Average of A and ${b}`;
    return `A ${SIGN[p.op] ?? '×'} ${b}`;
  },
  render(ctx) {
    const p = ctx.params;
    const { image, b } = ctx.in;
    const op = OPS.findIndex((o) => o.value === p.op);
    if (!b && !p.alpha && p.op === 'multiply' && p.amount === 1) return { image };
    const out = ctx.gpu.pass({
      label: 'picture-math',
      size: image,
      textures: { texA: image, texB: b ?? image },
      uniforms: { op: Math.max(op, 0), amount: p.amount, hasB: !!b, alpha: p.alpha, clamp: p.clamp },
      wgsl: /* wgsl */ `
fn apply(a: vec4f, b: vec4f) -> vec4f {
  let o = i32(u.op);
  var bb = b;
  if (o == 3) { bb = select(b, vec4f(1e-4) * sign(b + vec4f(1e-9)), abs(b) < vec4f(1e-4)); }
  switch (o) {
    case 0: { return a + b; }
    case 1: { return a - b; }
    case 2: { return a * b; }
    case 3: { return a / bb; }
    case 4: { return abs(a - b); }
    case 5: { return min(a, b); }
    case 6: { return max(a, b); }
    case 7: { return pow(max(a, vec4f(0.0)), b); }
    default: { return (a + b) * 0.5; }
  }
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = unpremul(textureSampleLevel(texA, smp, uv, 0.0));
  var b = vec4f(u.amount);
  if (u.hasB > 0.5) { b = unpremul(textureSampleLevel(texB, smp, uv, 0.0)); }
  var r = apply(a, b);
  if (u.clamp > 0.5) { r = clamp(r, vec4f(0.0), vec4f(1.0)); }
  var alpha = a.a;
  if (u.alpha > 0.5) { alpha = clamp(r.a, 0.0, 1.0); }
  return premul(vec4f(r.rgb, alpha));
}`,
    });
    return { image: out };
  },
});
