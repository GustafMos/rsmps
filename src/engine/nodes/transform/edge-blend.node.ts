import { defineNode } from '../../define';

/** The sides that are faded, as percent numbers (0 = not faded). */
export function blendSides(p: { left?: number; right?: number; top?: number; bottom?: number }): { name: string; pct: number }[] {
  return [
    { name: 'Left', pct: p.left ?? 0 },
    { name: 'Right', pct: p.right ?? 0 },
    { name: 'Top', pct: p.top ?? 0 },
    { name: 'Bottom', pct: p.bottom ?? 0 },
  ].filter((s) => s.pct > 0);
}

/** The fade at position t of a blend zone (0 = outer edge, 1 = inner end), in LINEAR light. A ramp and its mirror add up to 1. */
export function blendCurve(t: number, curve: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 0.5 * Math.pow(2 * x, curve) : 1 - 0.5 * Math.pow(2 * (1 - x), curve);
}

/** Fades the chosen edges of a picture so that two overlapping projectors do not add up to a brighter band. */
export default defineNode({
  id: 'edge-blend',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Edge Blend',
  category: 'transform',
  description: 'Fades the edges of a picture so that where two projectors overlap, the overlap is not twice as bright.',
  keywords: ['soft edge', 'projector overlap', 'blend zone', 'multi projector', 'seam', 'fade edge', 'projection mapping', 'feather', 'edge feather'],
  guide: {
    does: 'Fades the chosen edges of the picture to black along a curve that is corrected for the projector, so two projectors that overlap give one smooth picture.',
    steps: [
      'Overlap the two projectors by about the same amount you set here (15% of the width is a good start).',
      'On the left projector\'s picture, give the node a Right fade. On the right projector\'s picture, give another one a Left fade of the same size.',
      'Switch on Show Guides: the line at the inner end of each zone should sit where the other projector\'s picture begins. Line the two up on the wall.',
      'If the overlap looks darker than the rest, raise Gamma; if it looks brighter, lower it. Switch the guides off when you are done.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture for one projector here.' }],
    seeAlso: ['corner-pin', 'test-pattern'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    right: { type: 'number', default: 15, min: 0, max: 100, step: 0.5, unit: '%', label: 'Right', hint: 'How far the right edge fades, as a percent of the picture width.' },
    left: { type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: '%', label: 'Left', hint: 'How far the left edge fades, as a percent of the picture width.' },
    top: { type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: '%', label: 'Top', hint: 'How far the top edge fades, as a percent of the picture height.' },
    bottom: { type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: '%', label: 'Bottom', hint: 'How far the bottom edge fades, as a percent of the picture height.' },
    curve: { type: 'number', default: 2, min: 0.5, max: 4, step: 0.05, label: 'Curve', hint: 'Shape of the fade. Higher is steeper in the middle and softer at both ends.' },
    gamma: { type: 'number', default: 2.2, min: 1, max: 3, step: 0.05, label: 'Gamma', hint: 'Match the projector. Raise it if the overlap looks dark, lower it if it looks bright.' },
    blackLevel: { type: 'number', default: 0, min: 0, max: 0.2, step: 0.005, advanced: true, label: 'Black Level', hint: 'Lifts black OUTSIDE the overlap so it matches the overlap, where two projectors\' black adds up. Raise it until the blend zone no longer shows a darker or lighter band in a black picture.' },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws a line at the inner end of every blend zone and a fainter line at its middle into the picture, to line the projectors up.' },
  },
  summary: (p) => {
    const s = blendSides(p);
    if (!s.length) return 'No edge is faded: raise a side';
    return s.map((x) => `${x.name} ${Math.round(x.pct * 10) / 10}%`).join(' · ');
  },
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    if (!blendSides(p).length && !p.guides) return { image: src };
    const image = ctx.gpu.pass({
      label: 'edge-blend',
      size: { width: src.width, height: src.height, unit: src.unit },
      textures: { src },
      uniforms: {
        zone: [p.left / 100, p.right / 100, p.top / 100, p.bottom / 100],
        curve: p.curve,
        invGamma: 1 / Math.max(0.01, p.gamma),
        black: p.blackLevel,
        guides: p.guides,
      },
      wgsl: /* wgsl */ `
// fade in linear light at t (0 = outer edge, 1 = inner end of the zone); a ramp and its mirror add up to 1
fn ramp(t: f32) -> f32 {
  let x = clamp(t, 0.0, 1.0);
  return select(1.0 - 0.5 * pow(2.0 * (1.0 - x), u.curve), 0.5 * pow(2.0 * x, u.curve), x < 0.5);
}
fn side(pos: f32, w: f32) -> f32 { // pos = distance from this edge as 0..1 of the picture
  if (w <= 0.0) { return 1.0; }
  return ramp(pos / w);
}
fn line(d: f32, hw: f32) -> f32 { return clamp(hw + 0.5 - abs(d), 0.0, 1.0); }

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  // linear-light fade of every faded side; sides multiply together in the corners
  let f = side(uv.x, u.zone.x) * side(1.0 - uv.x, u.zone.y) * side(uv.y, u.zone.z) * side(1.0 - uv.y, u.zone.w);
  let g = pow(f, u.invGamma);
  // black level: the projector's own black adds up in an overlap, so black outside it is lifted by what the overlap would add (1 outside, 0 at the edge)
  let lift = u.black * f * s.a;
  var rgb = max(s.rgb * g, vec3f(lift));
  var c = vec4f(rgb, s.a);
  if (u.guides > 0.5) {
    let k = max(1.0, u.size.y / 540.0);
    var ga = 0.0;
    let gc = vec4f(1.0, 0.82, 0.29, 1.0);
    // inner end (strong) and middle (faint) of every zone, measured in pixels
    if (u.zone.x > 0.0) { ga = max(ga, line(px.x - u.zone.x * u.size.x, 0.75 * k)); ga = max(ga, 0.4 * line(px.x - u.zone.x * 0.5 * u.size.x, 0.75 * k)); }
    if (u.zone.y > 0.0) { ga = max(ga, line(u.size.x - px.x - u.zone.y * u.size.x, 0.75 * k)); ga = max(ga, 0.4 * line(u.size.x - px.x - u.zone.y * 0.5 * u.size.x, 0.75 * k)); }
    if (u.zone.z > 0.0) { ga = max(ga, line(px.y - u.zone.z * u.size.y, 0.75 * k)); ga = max(ga, 0.4 * line(px.y - u.zone.z * 0.5 * u.size.y, 0.75 * k)); }
    if (u.zone.w > 0.0) { ga = max(ga, line(u.size.y - px.y - u.zone.w * u.size.y, 0.75 * k)); ga = max(ga, 0.4 * line(u.size.y - px.y - u.zone.w * 0.5 * u.size.y, 0.75 * k)); }
    c = gc * ga + c * (1.0 - ga);
  }
  return c;
}`,
    });
    return { image };
  },
});
