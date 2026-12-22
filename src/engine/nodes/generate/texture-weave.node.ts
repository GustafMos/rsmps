import { defineNode } from '../../define';
import { TEX_SEED_PARAM, TEX_SIZE_PARAM, TEX_WGSL, texSize } from '../../lib/gen-texture';

const KINDS = ['plain', 'twill', 'satin', 'knit'] as const;

/**
 * Cloth as threads: warp threads run down (one per column), weft threads across (one per row); where they cross, the weave says which is
 * on top, and each thread dips and rises between crossings. Knit is columns of V stitches. Thread counts are rounded to whole repeats of
 * the weave, so the picture closes.
 */
const WEAVE_WGSL = /* wgsl */ `
struct Yarn { h: f32, warp: f32 }
fn over(i: i32, j: i32) -> f32 {
  let kind = i32(u.kind + 0.5);
  if (kind == 0) { return f32(tw(i + j, 2) == 0); }
  if (kind == 1) { return f32(tw(i - j, 4) < 2); }
  return f32(tw(i * 2 + j, 5) != 0);
}
/** Height of a thread along itself at t (in crossings), from the states of the two crossings around it. */
fn ride(a: f32, b: f32, f: f32) -> f32 { return mix(a, b, f * f * (3.0 - 2.0 * f)); }
/** One yarn seen across: x = -1..1 from its middle, along = its length in thread units. Round, with the twist of its fibres. */
fn yarn(x: f32, along: f32, id: i32, s: i32, len: i32) -> f32 {
  if (abs(x) >= 1.0) { return 0.0; }
  let round = sqrt(1.0 - x * x);
  let twist = 0.5 + 0.5 * sin((along * 3.0 + x * 0.9) * TAU);
  let slub = tvn(vec2f(along * 2.0, f32(id) * 7.0), vec2i(len * 2, 65536), s + 5) - 0.5;
  return round * (0.84 + 0.16 * twist) * (1.0 + slub * 0.25);
}
fn woven(uv: vec2f, n: vec2i, s: i32) -> Yarn {
  let g = uv * vec2f(n);
  let c = vec2i(floor(g));
  let f = g - floor(g);
  let i = tw(c.x, n.x);
  let j = tw(c.y, n.y);
  let thick = 0.35 + 0.65 * u.thick;
  // warp i, at height g.y
  let wy = g.y - 0.5;
  let j0 = i32(floor(wy));
  let zw = ride(over(i, tw(j0, n.y)), over(i, tw(j0 + 1, n.y)), wy - f32(j0));
  // weft j, at g.x: on top where the warp is not
  let fx0 = g.x - 0.5;
  let i0 = i32(floor(fx0));
  let zf = 1.0 - ride(over(tw(i0, n.x), j), over(tw(i0 + 1, n.x), j), fx0 - f32(i0));
  let wx = (f.x - 0.5 + (tvn(vec2f(f32(i) * 5.0, g.y * 2.0), vec2i(65536, n.y * 2), s + 8) - 0.5) * 0.14) * 2.0 / thick;
  let fy = (f.y - 0.5 + (tvn(vec2f(g.x * 2.0, f32(j) * 5.0), vec2i(n.x * 2, 65536), s + 9) - 0.5) * 0.14) * 2.0 / thick;
  let pw = yarn(wx, g.y, i, s, n.y);
  let pf = yarn(fy, g.x, j, s + 31, n.x);
  let hw = select(0.0, pw * (0.45 + 0.55 * zw), pw > 0.0);
  let hf = select(0.0, pf * (0.45 + 0.55 * zf), pf > 0.0);
  return Yarn(max(hw, hf), f32(hw >= hf && hw > 0.0));
}
/** One leg of a stitch: a fat rounded stroke from a to b. */
fn leg(p: vec2f, a: vec2f, b: vec2f, w: f32) -> vec2f {
  let d = b - a;
  let t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
  return vec2f(length(p - a - d * t) / w, t);
}
fn knit(uv: vec2f, n: vec2i, s: i32) -> Yarn {
  let g = uv * vec2f(n);
  let c = vec2i(floor(g));
  let f = g - floor(g);
  let w = (0.18 + 0.14 * u.thick);
  var best = Yarn(0.0, 0.0);
  // a stitch reaches into the row above it
  for (var dy = -1; dy <= 1; dy++) {
    let q = vec2f(f.x, f.y - f32(dy));
    for (var side = 0; side < 2; side++) {
      let m = f32(side) * 2.0 - 1.0;
      let l = leg(q, vec2f(0.5 + m * 0.3, -0.2), vec2f(0.5 + m * 0.07, 0.95), w);
      if (l.x >= 1.0) { continue; }
      let twist = 0.5 + 0.5 * sin((l.y * 4.0 + (q.x - 0.5) * m * 3.0) * TAU);
      let h = sqrt(1.0 - l.x * l.x) * (0.55 + 0.45 * sin(PI * clamp(l.y * 0.85 + 0.08, 0.0, 1.0))) * (0.85 + 0.15 * twist) * (1.0 - 0.12 * f32(dy + 1) * l.y);
      if (h > best.h) { best = Yarn(h, f32(side == 0)); }
    }
  }
  return best;
}
`;

const round = (n: number, m: number): number => Math.max(m, Math.round(n / m) * m);
const REPEAT = { plain: 2, twill: 4, satin: 5, knit: 1 } as const;

export default defineNode({
  id: 'texture-weave',
  title: 'Texture Weave',
  category: 'generate',
  description: 'Cloth that repeats without a seam: plain, twill, satin or knit. Gives a height picture of the threads and a mask of the warp (or one side of a stitch).',
  guide: {
    does: 'Seamless cloth: Plain, Twill (denim), Satin or Knit. Image is the height of the threads, Warp is white on the threads running down.',
    steps: [
      'Pick a Weave and the thread counts.',
      'Wire Image into a Material Height map, with Sheen for soft cloth.',
      'For two thread colors, use Warp as the mask between them into the Color map.',
    ],
    seeAlso: ['texture-noise', 'gradient-map'],
  },
  keywords: ['seamless', 'tileable', 'tiling', 'cloth', 'fabric', 'linen', 'denim', 'canvas', 'knitting', 'wool', 'carbon fiber', 'threads', 'material', 'pbr', 'texture'],
  inputs: {},
  optionalOutputs: ['mask'],
  outputs: {
    image: { type: 'image', label: 'Image' },
    mask: { type: 'mask', label: 'Warp' },
  },
  params: {
    weave: {
      type: 'enum',
      default: 'plain',
      label: 'Weave',
      options: [
        { value: 'plain', label: 'Plain' },
        { value: 'twill', label: 'Twill' },
        { value: 'satin', label: 'Satin' },
        { value: 'knit', label: 'Knit' },
      ],
    },
    threadsX: { type: 'number', default: 24, min: 2, max: 256, softMax: 100, step: 1, integer: true, label: 'Threads across', hint: 'Rounded to whole repeats of the weave.' },
    threadsY: { type: 'number', default: 24, min: 2, max: 256, softMax: 100, step: 1, integer: true, label: 'Threads down' },
    thickness: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Thread thickness' },
    fuzz: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Fuzz', hint: 'Loose fibres.' },
    seed: TEX_SEED_PARAM,
    size: TEX_SIZE_PARAM,
  },
  summary: (p) => `${p.weave} · ${p.threadsX} x ${p.threadsY}`,
  render(ctx) {
    const p = ctx.params;
    const size = texSize(p.size);
    const uniforms = { kind: KINDS.indexOf(p.weave), n: [round(p.threadsX, REPEAT[p.weave]), round(p.threadsY, REPEAT[p.weave])], thick: p.thickness, fuzz: p.fuzz, seed: p.seed };
    const shader = (out: string) => TEX_WGSL + WEAVE_WGSL + /* wgsl */ `
fn fx(uv0: vec2f, px: vec2f) -> vec4f {
  let s = i32(u.seed) * 7919 + 41;
  let n = vec2i(u.n + 0.5);
  // the picture's edges run along the middle of a thread, not along a gap
  var uv = uv0 + 0.5 / vec2f(n);
  // fibres standing off the yarns: the threads are read from a slightly shaken place
  if (u.fuzz > 0.0) { uv = twarp(uv, n * 7, u.fuzz * 0.22 / f32(max(n.x, n.y)), 3, s + 3, 0.0); }
  var y: Yarn;
  if (i32(u.kind + 0.5) == 3) { y = knit(fract(uv), n, s); } else { y = woven(fract(uv), n, s); }
${out}
}`;
    const image = ctx.gpu.pass({
      label: 'texture-weave height',
      size,
      uniforms,
      wgsl: shader(`  let hair = tfbm(uv0, n * 11, 3, 0.7, s + 17, 0.0);
  let v = y.h * (1.0 - 0.2 * u.fuzz) + hair * u.fuzz * 0.3 + 0.04;
  return vec4f(vec3f(clamp(v, 0.0, 1.0)), 1.0);`),
    });
    const mask = ctx.wants('mask') ? ctx.gpu.passMask({ label: 'texture-weave mask', size, uniforms, wgsl: shader('  return vec4f(y.warp);') }) : undefined;
    return { image, ...(mask ? { mask } : {}) };
  },
});
