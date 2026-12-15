import { defineNode } from '../../define';
import { polyline, sceneToFrame, validPoints } from '../../lib/path';
import { PATH_WGSL, pointsTexture, thin } from '../../lib/path-gpu';

/** The corner points the mask follows: a wired Path wins over the node's own points. Always picture coordinates 0..1. */
function shapeOf(own: unknown, corners: 'sharp' | 'smooth', wired: { frame?: [number, number][]; pts: number[][] } | null | undefined): [number, number][] {
  if (wired) {
    const f = wired.frame ?? wired.pts.map((q) => sceneToFrame(q));
    return thin(f);
  }
  const pts = validPoints(own);
  if (pts.length < 3) return [];
  return polyline(pts, true, corners, Math.max(2, Math.min(24, Math.floor(1000 / pts.length))));
}

/** A mask from a shape you tap out point by point: sharp or smooth corners, feathered and softened edge, grow or shrink, invert. */
export default defineNode({
  id: 'polygon-mask',
  title: 'Roto Shape',
  category: 'curve',
  description: 'Tap points on the picture to outline anything, and the outline becomes a mask. Soften the edge, grow or shrink it, or flip it.',
  keywords: ['polygon', 'lasso', 'roto', 'rotoscope', 'bezier', 'spline', 'shape mask', 'garbage matte', 'feather', 'outline', 'cutout', 'select', 'pen', 'Polygon Mask'],
  guide: {
    does: 'Turns an outline you tap on the picture into a mask: inside the outline is kept, outside is hidden.',
    steps: [
      'Select this node and tap the picture to place point 1, 2, 3 and so on. Each point joins the one before, and the last one joins back to point 1.',
      'Drag a point to move it. Choose Sharp corners for straight edges or Smooth for a rounded outline.',
      'Use Feather for a soft edge, Softness for how gradual it fades, and Grow / shrink to move the edge.',
      'Plug the Mask output into the Mask socket of any effect to change only that part of the picture.',
    ],
    seeAlso: ['shape-mask', 'draw-path'],
  },
  inputs: {
    reference: { type: 'image', label: 'Size from' },
    path: { type: 'path', label: 'Path' },
  },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    points: {
      type: 'json',
      default: [],
      label: 'Points',
      hint: 'List of [x, y] pairs from 0 to 1, in order around the shape. Tap the picture to place them instead of typing.',
    },
    corners: {
      type: 'enum',
      default: 'sharp',
      options: [
        { value: 'sharp', label: 'Sharp' },
        { value: 'smooth', label: 'Smooth' },
      ],
      label: 'Corners',
    },
    feather: { type: 'number', default: 0, min: 0, max: 1000, softMax: 200, step: 0.5, unit: 'px', label: 'Feather', hint: 'Width of the soft edge.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', hint: '0 fades in a straight ramp, 1 fades gently at both ends. Only matters with Feather.' },
    expand: { type: 'number', default: 0, min: -1000, max: 1000, softMin: -200, softMax: 200, step: 0.5, unit: 'px', label: 'Grow / shrink', hint: 'Positive grows the shape, negative shrinks it.' },
    invert: { type: 'bool', default: false, label: 'Invert' },
  },
  summary: (p) => {
    const n = validPoints(p.points).length;
    if (n < 3) return 'Tap the picture to place points (3 or more)';
    return `${n} points · ${p.corners}${p.feather > 0 ? ' · feathered' : ''}${p.invert ? ' · inverted' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const ref = ctx.in.reference ?? ctx.canvas;
    const shape = shapeOf(p.points, p.corners, ctx.in.path);
    const have = shape.length >= 3;
    const mask = ctx.gpu.passMask({
      label: 'polygon-mask',
      size: { width: ref.width, height: ref.height, unit: ref.unit },
      textures: { pathPts: pointsTexture(ctx.gpu, have ? shape : []) },
      uniforms: { n: have ? shape.length : 0, closed: true, feather: Math.max(p.feather, 1), soft: p.softness, grow: p.expand, inv: p.invert },
      wgsl: /* wgsl */ `${PATH_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var cov = 0.0;
  if (i32(u.n) >= 3) {
    let r = pathSd(px);
    let sd = r.x * r.y - u.grow;
    let t = clamp(0.5 - sd / u.feather, 0.0, 1.0);
    let smoother = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    cov = mix(t, smoother, u.soft);
  }
  if (u.inv > 0.5) { cov = 1.0 - cov; }
  return vec4f(vec3f(cov), 1.0);
}`,
    });
    return { mask };
  },
});
