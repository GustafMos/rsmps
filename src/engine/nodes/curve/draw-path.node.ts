import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { rgba } from '../../lib/gen-common';
import { pathFromFrame, validPoints } from '../../lib/path';
import { PATH_WGSL, pointsTexture, thin } from '../../lib/path-gpu';

/** Tap points on the picture to draw a line or a loop. Gives the line as a picture and as a Path wire. */
export default defineNode({
  id: 'draw-path',
  title: 'Draw Path',
  category: 'curve',
  description: 'Tap points on the picture to draw a curve or a loop. The line shows as a picture, and the same shape goes out as a Path that other nodes can follow.',
  keywords: ['path', 'curve', 'line', 'spline', 'bezier', 'draw', 'trajectory', 'route', 'track', 'motion', 'pen', 'polyline'],
  guide: {
    does: 'Draws a line through points you tap on the picture. The line is a picture you can see at once, and also a Path other nodes can follow.',
    steps: [
      'Select this node and tap the picture to add points one after another. Drag a point to move it.',
      'Tap point 1 again (or tick "Close the loop") to join the end back to the start. Choose Smooth or Sharp corners.',
      'Wire the Image output on top of your picture to see the line, or wire the Path output into a node that follows paths.',
    ],
    seeAlso: ['polygon-mask', 'keyframes-xy'],
  },
  inputs: { reference: { type: 'image', label: 'Size from' } },
  outputs: {
    image: { type: 'image', label: 'Line' },
    path: { type: 'path', label: 'Path' },
  },
  params: {
    points: {
      type: 'json',
      default: [
        [0.15, 0.7],
        [0.38, 0.28],
        [0.62, 0.72],
        [0.85, 0.3],
      ],
      label: 'Points',
      hint: 'List of [x, y] pairs from 0 to 1. Tap the picture to place them instead of typing.',
    },
    closed: { type: 'bool', default: false, label: 'Close the loop', hint: 'The last point flows back to the first.' },
    corners: {
      type: 'enum',
      default: 'smooth',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'sharp', label: 'Sharp' },
      ],
      label: 'Corners',
    },
    color: { type: 'color', perPixel: true, default: [1, 0.82, 0.29, 1], label: 'Line color', hint: 'Wire a picture to color the line pixel by pixel. Less opacity makes the line see-through.' },
    width: { type: 'number', default: 4, min: 0.5, max: 200, softMax: 40, step: 0.5, unit: 'px', label: 'Line width' },
  },
  summary: (p) => {
    const n = validPoints(p.points).length;
    if (n === 0) return 'No points yet: tap the picture';
    if (n === 1) return '1 point: tap again to continue';
    return `${n} points${p.closed && n >= 3 ? ' · closed' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const ref = ctx.in.reference ?? ctx.canvas;
    const raw = validPoints(p.points);
    const path = pathFromFrame(raw, p.closed, p.corners);
    const poly = thin(raw.length >= 2 ? (path.frame ?? []) : []);
    const cs = colorSources(ctx, ['color']);
    const image = ctx.gpu.pass({
      label: 'draw-path',
      size: { width: ref.width, height: ref.height, unit: ref.unit },
      textures: { pathPts: pointsTexture(ctx.gpu, poly), ...cs.textures },
      uniforms: { ...cs.uniforms, n: poly.length, closed: path.closed, c: rgba(p.color), half: Math.max(p.width, 0.5) * 0.5 },
      wgsl: cs.wgsl + /* wgsl */ `${PATH_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = pathSd(px).x;
  let c = color_at(uv);
  let a = clamp(0.5 + u.half - d, 0.0, 1.0) * c.a;
  return vec4f(c.rgb * a, a);
}`,
    });
    return { image, path };
  },
});
