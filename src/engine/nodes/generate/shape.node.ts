import { defineNode } from '../../define';
import { rgba } from '../../lib/gen-common';

const KINDS = { rectangle: 0, ellipse: 1, polygon: 2, star: 3, line: 4, ring: 5 } as const;

const KIND_LABEL: Record<string, string> = { rectangle: 'rectangle', ellipse: 'ellipse', polygon: 'polygon', star: 'star', line: 'line', ring: 'ring' };
const COMBINE = { off: 0, join: 1, cut: 2, overlap: 3, exclude: 4 } as const;

export default defineNode({
  id: 'shape',
  title: 'Shape',
  category: 'generate',
  description:
    'A crisp vector shape (rectangle, ellipse, polygon, star, line or ring) with fill, outline and soft edge. "Cut or join" adds a second shape to cut out of it, join to it or overlap it. Wire number nodes into any setting to animate it.',
  keywords: ['rectangle', 'rect', 'square', 'circle', 'ellipse', 'polygon', 'triangle', 'hexagon', 'star', 'line', 'ring', 'sdf', 'vector', 'boolean', 'cut', 'subtract', 'union', 'intersect', 'combine', 'hole', 'csg'],
  guide: {
    does: 'Draws one clean shape. Under "Cut or join" you can add a second shape and cut it out of the first, join the two, or keep only the overlap.',
    steps: [
      'Pick a shape and set where it sits and how big it is.',
      'Open "Cut or join" and choose "Cut out" to bite a second shape out of the first. Move and resize the second shape there.',
      'Raise "Round the seam" to soften the corner where the shapes meet.',
      'To cut with a picture, text or any other node, use the Combine Shapes node instead.',
    ],
    seeAlso: ['combine-shapes', 'mask-combine'],
  },
  inputs: { size: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    kind: {
      type: 'enum',
      default: 'rectangle',
      label: 'Shape',
      options: [
        { value: 'rectangle', label: 'Rectangle' },
        { value: 'ellipse', label: 'Ellipse / circle' },
        { value: 'polygon', label: 'Polygon' },
        { value: 'star', label: 'Star' },
        { value: 'line', label: 'Line' },
        { value: 'ring', label: 'Ring' },
      ],
    },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position X', group: 'Placement' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Position Y', group: 'Placement' },
    width: { type: 'number', default: 0.5, min: 0, max: 3, step: 0.005, unit: 'norm', label: 'Width', group: 'Placement', hint: 'As a fraction of the frame’s shorter side.' },
    height: { type: 'number', default: 0.5, min: 0, max: 3, step: 0.005, unit: 'norm', label: 'Height', group: 'Placement', hint: 'As a fraction of the frame’s shorter side. Not used by lines.' },
    rotation: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Rotation', group: 'Placement' },
    cornerRadius: { type: 'number', default: 24, min: 0, max: 1000, unit: 'px', label: 'Corner radius', group: 'Shape', visibleIf: (p) => p.kind === 'rectangle' },
    sides: { type: 'number', default: 5, min: 3, max: 24, step: 1, integer: true, label: 'Sides / points', group: 'Shape', visibleIf: (p) => p.kind === 'polygon' || p.kind === 'star' },
    sharpness: { type: 'number', default: 0.55, min: 0, max: 1, step: 0.01, label: 'Point sharpness', group: 'Shape', visibleIf: (p) => p.kind === 'star' },
    thickness: { type: 'number', default: 24, min: 0, max: 1000, unit: 'px', label: 'Thickness', group: 'Shape', hint: 'Ring thickness or line thickness.', visibleIf: (p) => p.kind === 'ring' || p.kind === 'line' },
    combine: {
      type: 'enum',
      default: 'off',
      label: 'Cut or join',
      group: 'Cut or join',
      hint: 'Add a second shape and cut it out, join it on, or keep only the overlap.',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'join', label: 'Join' },
        { value: 'cut', label: 'Cut out' },
        { value: 'overlap', label: 'Keep overlap' },
        { value: 'exclude', label: 'Keep non-overlap' },
      ],
    },
    kind2: { type: 'enum', default: 'ellipse', label: 'Second shape', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off',
      options: [
        { value: 'rectangle', label: 'Rectangle' },
        { value: 'ellipse', label: 'Ellipse / circle' },
        { value: 'polygon', label: 'Polygon' },
        { value: 'star', label: 'Star' },
        { value: 'line', label: 'Line' },
        { value: 'ring', label: 'Ring' },
      ],
    },
    x2: { type: 'number', default: 0.68, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Second X', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' },
    y2: { type: 'number', default: 0.38, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Second Y', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' },
    width2: { type: 'number', default: 0.32, min: 0, max: 3, step: 0.005, unit: 'norm', label: 'Second width', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' },
    height2: { type: 'number', default: 0.32, min: 0, max: 3, step: 0.005, unit: 'norm', label: 'Second height', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' },
    rotation2: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Second rotation', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' },
    sides2: { type: 'number', default: 5, min: 3, max: 24, step: 1, integer: true, label: 'Second sides / points', group: 'Cut or join', visibleIf: (p) => p.combine !== 'off' && (p.kind2 === 'polygon' || p.kind2 === 'star') },
    smooth: { type: 'number', default: 0, min: 0, max: 500, unit: 'px', label: 'Round the seam', group: 'Cut or join', hint: '0 = sharp corner where the shapes meet', visibleIf: (p) => p.combine !== 'off' },
    fill: { type: 'color', default: [1, 0.55, 0.25, 1], label: 'Fill color', group: 'Look' },
    stroke: { type: 'color', default: [1, 1, 1, 1], label: 'Outline color', group: 'Look' },
    strokeWidth: { type: 'number', default: 0, min: 0, max: 500, unit: 'px', label: 'Outline width', group: 'Look', hint: 'Centerd on the shape edge. 0 = no outline.' },
    soft: { type: 'number', default: 0, min: 0, max: 500, unit: 'px', label: 'Soft edge', group: 'Look', hint: '0 = a crisp 1px antialiased edge.' },
  },
  summary: (p) => {
    const base = `${p.kind}${p.kind === 'polygon' || p.kind === 'star' ? ` (${p.sides})` : ''} at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;
    if (p.combine === 'off') return base;
    const verb = { join: 'joined with', cut: 'cut by', overlap: 'overlapping', exclude: 'except overlap with' }[p.combine as string] ?? 'with';
    return `${p.kind} ${verb} ${KIND_LABEL[p.kind2] ?? p.kind2}`;
  },
  render(ctx) {
    const p = ctx.params;
    const size = ctx.in.size ?? ctx.canvas;
    const image = ctx.gpu.pass({
      label: 'shape',
      size,
      uniforms: {
        kind: KINDS[p.kind as keyof typeof KINDS] ?? 0,
        kind2: KINDS[p.kind2 as keyof typeof KINDS] ?? 1,
        mode: COMBINE[p.combine as keyof typeof COMBINE] ?? 0,
        pos2: [p.x2, p.y2],
        dim2: [Math.max(0, p.width2), Math.max(0, p.height2)],
        rot2: p.rotation2,
        sides2: Math.max(3, Math.round(p.sides2)),
        seam: p.smooth,
        pos: [p.x, p.y],
        dim: [Math.max(0, p.width), Math.max(0, p.height)],
        rot: p.rotation,
        radius: p.cornerRadius,
        sides: Math.max(3, Math.round(p.sides)),
        sharp: Math.min(1, Math.max(0, p.sharpness)),
        thick: p.thickness,
        sw: p.strokeWidth,
        soft: p.soft,
        fillC: rgba(p.fill),
        strokeC: rgba(p.stroke),
      },
      wgsl: /* wgsl */ `
fn sdEllipse(p: vec2f, b: vec2f) -> f32 {
  let k0 = length(p / b);
  let k1 = length(p / (b * b));
  if (k1 < 1e-6) { return -min(b.x, b.y); }
  return k0 * (k0 - 1.0) / k1;
}
// regular polygon, circumradius 1, one vertex pointing up
fn sdPoly(p: vec2f, n: f32) -> f32 {
  let an = TAU / n;
  let ang = atan2(p.x, -p.y);
  let bn = ((ang % an) + an) % an - an * 0.5;
  let apo = cos(an * 0.5);
  var q = length(p) * vec2f(cos(bn), abs(sin(bn)));
  q.x -= apo;
  q.y -= clamp(q.y, 0.0, apo * tan(an * 0.5));
  return length(q) * sign(q.x);
}
// star with n points, circumradius 1, one point up; m in [2, n] = sharpness
fn sdStar(pin: vec2f, n: f32, m: f32) -> f32 {
  let an = PI / n;
  let en = PI / m;
  let acs = vec2f(cos(an), sin(an));
  let ecs = vec2f(cos(en), sin(en));
  let ang = atan2(pin.x, -pin.y);
  let bn = ((ang % (2.0 * an)) + 2.0 * an) % (2.0 * an) - an;
  var p = length(pin) * vec2f(cos(bn), abs(sin(bn)));
  p -= acs;
  p += ecs * clamp(-dot(p, ecs), 0.0, acs.y / ecs.y);
  return length(p) * sign(p.x);
}
fn cov(d: f32, w: f32) -> f32 { return clamp(0.5 - d / w, 0.0, 1.0); }

fn shapeD(kind: i32, px: vec2f, pos: vec2f, dim: vec2f, rot: f32, sides: f32) -> f32 {
  let short = min(u.size.x, u.size.y);
  let a = radians(rot);
  let c = cos(a); let s = sin(a);
  let p0 = px - pos * u.size;
  let p = vec2f(c * p0.x + s * p0.y, -s * p0.x + c * p0.y);
  let b = max(dim * short * 0.5, vec2f(0.001));
  var d = 0.0;
  if (kind == 0) {
    let r = min(u.radius, min(b.x, b.y));
    let q = abs(p) - b + vec2f(r);
    d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  } else if (kind == 1) {
    d = sdEllipse(p, b);
  } else if (kind == 2) {
    d = sdPoly(p / b, sides) * min(b.x, b.y);
  } else if (kind == 3) {
    d = sdStar(p / b, sides, mix(2.0, sides, u.sharp)) * min(b.x, b.y);
  } else if (kind == 4) {
    d = length(vec2f(p.x - clamp(p.x, -b.x, b.x), p.y)) - u.thick * 0.5;
  } else {
    d = abs(sdEllipse(p, b) + u.thick * 0.5) - u.thick * 0.5;
  }
  return d;
}
fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn smax(a: f32, b: f32, k: f32) -> f32 { return -smin(-a, -b, k); }

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var d = shapeD(i32(u.kind), px, u.pos, u.dim, u.rot, u.sides);
  let mode = i32(u.mode);
  if (mode > 0) {
    let e = shapeD(i32(u.kind2), px, u.pos2, u.dim2, u.rot2, u.sides2);
    let k = u.seam;
    if (mode == 1) {
      if (k > 0.0) { d = smin(d, e, k); } else { d = min(d, e); }
    } else if (mode == 2) {
      if (k > 0.0) { d = smax(d, -e, k); } else { d = max(d, -e); }
    } else if (mode == 3) {
      if (k > 0.0) { d = smax(d, e, k); } else { d = max(d, e); }
    } else {
      var un = min(d, e);
      var it = max(d, e);
      if (k > 0.0) { un = smin(d, e, k); it = smax(d, e, k); }
      d = max(un, -it);
    }
  }
  let w = max(1.0, u.soft);
  let fillCov = cov(d, w) * u.fillC.a;
  let fillCol = vec4f(u.fillC.rgb * fillCov, fillCov);
  var out = fillCol;
  if (u.sw > 0.0) {
    let sc = cov(abs(d) - u.sw * 0.5, w) * u.strokeC.a;
    out = vec4f(u.strokeC.rgb * sc, sc) + fillCol * (1.0 - sc);
  }
  return out;
}`,
    });
    return { image };
  },
});
