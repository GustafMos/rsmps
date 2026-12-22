import { defineNode } from '../../define';
import { rgba } from '../../lib/gen-common';
import { pathPointAt, pathTangentAt } from '../../lib/path';
import { MAX_GPU_POINTS, pointsTexture, thin } from '../../lib/path-gpu';
import { frameCamera, projectPoints } from '../../lib/path-preview';
import { liftPath, parsePathPoints, pathOf, pointsPath, shapePoints, tiltAndLift, type PathShape } from '../../lib/path-shapes';
import type { CameraValue, PathValue, Vec3 } from '../../types';
import { wiredColors } from '../../lib/color-source';

const SHAPES: { value: PathShape; label: string }[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'oval', label: 'Oval' },
  { value: 'eight', label: 'Figure eight' },
  { value: 'spiral', label: 'Rising spiral' },
  { value: 'wave', label: 'Wave line' },
  { value: 'line', label: 'Straight line' },
  { value: 'square', label: 'Rounded square' },
  { value: 'points', label: 'Points' },
];
// a quarter pipe 2 high: straight down at the top, flat at the bottom, then out along the floor
const QUARTER_PIPE = '0, 2, 0\n0.27, 1, 0\n1, 0.27, 0\n2, 0, 0\n3, 0, 0';
const preset = (p: Record<string, unknown>) => p.shape !== 'points';
const ARROWS = 3;

/** A ready-made curve in 3D space, drawn as a line so you see it at once. Also lifts a path drawn on the picture up into 3D. */
export default defineNode({
  id: 'path-3d',
  title: '3D Path',
  category: 'curve',
  description: 'A ready-made curve in 3D space (circle, oval, figure eight, spiral, wave, line, square, or your own points). Shows the curve as a picture with its start and direction, and sends it out as a Path for Follow Path or Path Camera.',
  keywords: ['path', 'curve', 'spline', 'bezier', 'circle', 'orbit', 'spiral', 'helix', 'figure eight', 'wave', 'rail', 'track', 'ramp', 'quarter pipe', 'half pipe', 'waypoints', 'points', 'motion path', 'camera path', 'fly through', 'route', '3d'],
  guide: {
    does: 'Gives you a curve in 3D space to travel along. The picture shows the curve with a dot where it starts and arrows for the direction.',
    steps: [
      'Pick a shape. The picture shows it from a viewing angle; Size, Height and Tilt reshape it. Points takes your own rows of x, y, z.',
      'Wire the Path output into Follow Path (to move an object along it) or Path Camera (to fly a camera along it).',
      'Already drew a line with Draw Path? Wire it into Path (the input) and this node lifts it into 3D: Size scales it and Raise lifts it off the ground.',
      'Optional: wire a 3D Camera into Camera to see the curve from that viewpoint.',
    ],
    seeAlso: ['follow-path', 'path-camera', 'draw-path'],
  },
  inputs: {
    path: { type: 'path', label: 'Lift a drawn path' },
    camera: { type: 'camera', label: 'View from' },
    reference: { type: 'image', label: 'Size from' },
  },
  outputs: {
    path: { type: 'path', label: 'Path' },
    image: { type: 'image', label: 'Preview' },
  },
  previewOutput: 'image',
  params: {
    shape: { type: 'enum', default: 'circle', options: SHAPES, label: 'Shape', hint: 'Ignored while a drawn path is wired in.' },
    size: { type: 'number', default: 3, min: 0.1, max: 40, softMax: 12, step: 0.05, label: 'Size', hint: 'How wide it is, in scene units. For a drawn path, 4 keeps it as drawn.', visibleIf: preset },
    points: { type: 'string', multiline: true, default: QUARTER_PIPE, label: 'Points', hint: 'One point per row: x, y, z in scene units (y is up, z goes away from the camera). Up to 512 points, in the order you travel.', visibleIf: (p) => !preset(p) },
    closed: { type: 'bool', default: false, label: 'Closed', hint: 'Joins the last point back to the first.', visibleIf: (p) => !preset(p) },
    smooth: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Smooth', hint: '0 = straight lines and corners, 1 = a smooth curve through the points.', visibleIf: (p) => !preset(p) },
    height: { type: 'number', default: 1.5, min: -20, max: 20, softMin: -6, softMax: 6, step: 0.05, label: 'Height', hint: 'Spiral and line: how far they climb. Wave: how tall the waves are. ', visibleIf: (p) => p.shape === 'spiral' || p.shape === 'wave' || p.shape === 'line' },
    turns: { type: 'number', default: 3, min: 0.25, max: 20, step: 0.25, label: 'Turns', hint: 'Spiral: how many turns. Wave: how many waves.', visibleIf: (p) => p.shape === 'spiral' || p.shape === 'wave' },
    tilt: { type: 'number', default: 0, min: -90, max: 90, step: 1, unit: 'deg', label: 'Tilt', hint: 'Leans the whole curve forward or back.', visibleIf: preset },
    lift: { type: 'number', default: 0, min: -20, max: 20, softMin: -6, softMax: 6, step: 0.05, label: 'Raise', hint: 'Lifts the whole curve up (also lifts a drawn path off the ground).', visibleIf: preset },
    color: { type: 'color', perPixel: 'new', default: [0.62, 0.56, 1, 1], label: 'Line color' },
    width: { type: 'number', default: 8, min: 0.5, max: 100, softMax: 30, step: 0.5, unit: 'px', label: 'Line width' },
  },
  summary: (p, wired) => {
    if (wired?.has('path')) return `Lifted drawn path · ${p.size} wide`;
    if (p.shape === 'points') {
      const n = parsePathPoints(p.points).length;
      return n < 2 ? 'Type at least two points: x, y, z' : `${n} points${p.closed ? ' · closed' : ''}`;
    }
    return `${SHAPES.find((s) => s.value === p.shape)?.label ?? p.shape} · ${p.size} wide`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.path as PathValue | null;
    let path: PathValue;
    if (src && src.pts.length > 0) path = liftPath(src, p.size, p.lift);
    else if (p.shape === 'points') path = pointsPath(parsePathPoints(p.points), p.closed, p.smooth);
    else {
      const raw = shapePoints(p.shape as PathShape, { size: p.size, height: p.height, turns: p.turns, tilt: p.tilt, lift: p.lift });
      path = pathOf(tiltAndLift(raw.pts, p.tilt, p.lift), raw.closed);
    }
    if (src && src.pts.length > 0 && p.tilt !== 0) path = pathOf(tiltAndLift(path.pts, p.tilt, 0), path.closed);

    // the preview: the line seen from the wired camera, or from a 3/4 view that frames it
    const ref = ctx.in.reference ?? ctx.canvas;
    const cam: CameraValue = ctx.in.camera ?? frameCamera(path.pts);
    const { uv } = projectPoints(thin(path.pts, MAX_GPU_POINTS), cam, ref.width, ref.height);
    const arrows: [number, number][] = [];
    const dirs: [number, number][] = [];
    if (path.length > 0) {
      for (let k = 0; k < ARROWS; k++) {
        const t = path.closed ? (k + 0.5) / ARROWS : (k + 1) / (ARROWS + 1);
        const a = pathPointAt(path, t);
        const b: Vec3 = [a[0] + pathTangentAt(path, t)[0] * 0.05, a[1] + pathTangentAt(path, t)[1] * 0.05, a[2] + pathTangentAt(path, t)[2] * 0.05];
        const q = projectPoints([a, b], cam, ref.width, ref.height).uv;
        const dx = (q[1][0] - q[0][0]) * ref.width;
        const dy = (q[1][1] - q[0][1]) * ref.height;
        const l = Math.hypot(dx, dy) || 1;
        arrows.push(q[0]);
        dirs.push([dx / l, dy / l]);
      }
    }
    const start = path.pts.length ? projectPoints([path.pts[0]], cam, ref.width, ref.height).uv[0] : [0.5, 0.5];
    const cs = wiredColors(ctx, ['color']);
    const ink = cs.at('color', 'u.c');
    const image = ctx.gpu.pass({
      label: 'path-3d',
      size: { width: ref.width, height: ref.height, unit: ref.unit },
      textures: { pathPts: pointsTexture(ctx.gpu, uv), arrowPos: pointsTexture(ctx.gpu, arrows), arrowDir: pointsTexture(ctx.gpu, dirs), ...cs.textures },
      uniforms: { n: uv.length, closed: path.closed, na: arrows.length, c: rgba(p.color), half: Math.max(p.width, 0.5) * 0.5, unit: ref.unit, start: [start[0], start[1]] },
      wgsl:
        cs.wgsl +
        /* wgsl */ `
fn pathPt(i: i32) -> vec2f {
  let t = textureLoad(pathPts, vec2i(i, 0), 0);
  return (t.xy + t.zw) * u.size;
}
fn dist2line(px: vec2f) -> f32 {
  let n = i32(u.n);
  let segs = select(n - 1, n, u.closed > 0.5);
  var d = 1e20;
  for (var i = 0; i < segs; i++) {
    let a = pathPt(i);
    let b = pathPt((i + 1) % n);
    let e = b - a;
    let w = px - a;
    let h = clamp(dot(w, e) / max(dot(e, e), 1e-9), 0.0, 1.0);
    d = min(d, length(w - e * h));
  }
  return d;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var col = vec3f(0.0);
  var a = 0.0;
  if (u.n >= 2.0) {
    let cov = clamp(0.5 + u.half - dist2line(px), 0.0, 1.0);
    let lc = ${ink};
    col = lc.rgb;
    a = cov * lc.a;
  }
  // arrow heads: a small triangle pointing the way the path goes
  let s = 9.0 * u.unit + u.half * 3.0;
  var arrow = 0.0;
  for (var k = 0; k < i32(u.na); k++) {
    let ap = textureLoad(arrowPos, vec2i(k, 0), 0);
    let ad = textureLoad(arrowDir, vec2i(k, 0), 0);
    let c = (ap.xy + ap.zw) * u.size;
    let d = normalize(ad.xy + ad.zw + vec2f(1e-6, 0.0));
    let r = px - c;
    let along = dot(r, d);
    let side = abs(dot(r, vec2f(-d.y, d.x)));
    let inside = (s - along) * 0.55 - side;
    let inA = clamp(inside + 0.5, 0.0, 1.0) * clamp(along + s + 0.5, 0.0, 1.0);
    arrow = max(arrow, inA);
  }
  col = mix(col, vec3f(1.0), arrow);
  a = max(a, arrow);
  // the start: a green dot with a white ring
  if (u.n >= 2.0) {
    let ds = length(px - u.start * u.size);
    let rr = 8.0 * u.unit + u.half * 2.0;
    let ring = clamp(rr + 2.0 * u.unit + 0.5 - ds, 0.0, 1.0);
    let dot_ = clamp(rr + 0.5 - ds, 0.0, 1.0);
    col = mix(col, vec3f(1.0), ring);
    col = mix(col, vec3f(0.25, 0.85, 0.45), dot_);
    a = max(a, ring);
  }
  return vec4f(col * a, a);
}`,
    });
    return { path, image };
  },
});
