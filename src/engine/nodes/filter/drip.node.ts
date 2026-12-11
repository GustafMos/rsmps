import { defineNode } from '../../define';

/**
 * Drip: pulls the picture down in uneven streaks, like wet paint or a melting screen. One GPU pass.
 * The picture is cut into vertical streaks `width` wide. Each streak has its own length (from a seeded hash). A pixel looks UP its streak,
 * as far as the streak is long, takes the strongest (brightest, or darkest) colour it finds there, and shows it if it beats its own colour.
 * The streak's length tapers to nothing at its sides, so every drip ends in a round tip.
 */
export default defineNode({
  id: 'drip',
  title: 'Drip',
  category: 'filter',
  description:
    'Pulls the picture down in uneven streaks, like wet paint running or a screen melting. The streaks grow over the loop by default; switch that off for a still picture. Optionally wire a mask so it drips more where the mask is white.',
  guide: {
    does: 'Pulls the picture down in uneven streaks, like wet paint or a melting screen.',
    steps: [
      'Wire a picture (or the result of any effect) into Image.',
      'Raise Length for longer drips and Unevenness for a more ragged look. Streak width sets how fat each drip is.',
      'The drips grow from nothing to full length over the loop. Speed changes how fast; a negative Speed runs it backwards, so the drips flow back up into the picture. Turn off "Grow over the loop" for a still picture.',
      'Optional: wire a mask into "Where it drips more". White parts drip more, black parts do not drip.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['wave-warp', 'liquid-warp', 'pixel-sort'],
  },
  keywords: ['melt', 'melting', 'wet', 'paint', 'run', 'streak', 'ooze', 'smear', 'down', 'liquid', 'drop'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    amount: { type: 'mask', label: 'Where it drips more' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: false,
  params: {
    length: { type: 'number', default: 120, min: 0, max: 2000, softMax: 600, step: 1, unit: 'px', label: 'Length', hint: 'How far the longest drips run.' },
    unevenness: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Unevenness', hint: '0 = all drips the same length, 1 = very ragged.' },
    streakWidth: { type: 'number', default: 14, min: 1, max: 200, softMax: 80, step: 1, unit: 'px', label: 'Streak width' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
    grow: { type: 'bool', default: true, label: 'Grow over the loop', hint: 'The drips grow from nothing at the start of the loop to full length at the end. Off = still, full length.' },
    speed: { type: 'number', default: 1, min: -4, max: 4, step: 0.05, label: 'Speed', hint: 'How fast the drips grow over the loop. Negative runs it backwards: the drips flow back up and the loop ends on the clean picture.' },
    from: {
      advanced: true,
      type: 'enum',
      default: 'light',
      label: 'Drips come from',
      options: [
        { value: 'light', label: 'Light parts' },
        { value: 'dark', label: 'Dark parts' },
      ],
    },
  },
  summary: (p) => `${p.length} px drips${p.grow ? ' · growing over the loop' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    if (p.length <= 0) return { image: src };
    const speed = p.speed ?? 1;
    const k = speed >= 0 ? ctx.time.phase * speed : 1 + ctx.time.phase * speed;
    const grow = p.grow ? Math.min(1, Math.max(0, k)) : 1;
    const mask = ctx.in.amount;
    const image = ctx.gpu.pass({
      label: 'drip',
      size: src,
      textures: { src, amt: mask },
      uniforms: { len: p.length * grow, unev: p.unevenness, wid: Math.max(1, p.streakWidth), seed: p.seed * 3.917, dark: p.from === 'dark' },
      wgsl: /* wgsl */ `
fn score(c: vec4f) -> f32 {
  let l = luma(unpremul(c).rgb);
  return select(l, 1.0 - l, u.dark > 0.5) * c.a;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let own = textureSampleLevel(src, smpNearest, uv, 0.0);
  let cellF = px.x / u.wid;
  let cell = floor(cellF);
  let t = cellF - cell;
  // this streak's length: even, or ragged (many short, a few long)
  let h = hash21(vec2f(cell, u.seed));
  let lenK = u.len * mix(1.0, 0.08 + 0.92 * pow(h, 1.6), u.unev);
  let round = pow(max(0.0, 1.0 - (2.0 * t - 1.0) * (2.0 * t - 1.0)), 0.45);
  let len = lenK * round;
  if (len < 0.5) { return own; }
  let cx = (cell + 0.5) * u.wid;
  var best = own;
  var bestScore = score(own);
  let steps = 48;
  for (var i = 0; i <= steps; i++) {
    let j = len * f32(i) / f32(steps);
    let sy = px.y - j;
    if (sy < 0.0) { break; }
    let suv = vec2f(cx, sy) / u.size;
    var reach = 1.0;
    ${mask ? 'reach = 2.0 * textureSampleLevel(amt, smp, suv, 0.0).r; if (j > len * reach) { continue; }' : ''}
    let c = textureSampleLevel(src, smpNearest, suv, 0.0);
    let sc = score(c) * (1.0 - 0.3 * j / max(len, 1.0));
    if (sc > bestScore + 0.02) { best = c; bestScore = sc; }
  }
  return best;
}`,
    });
    return { image };
  },
});
