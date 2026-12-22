import { defineNode } from '../../define';
import { wiredColors } from '../../lib/color-source';

const KINDS = { grid: 0, bars: 1, ramp: 2, white: 3, pixels: 4 } as const;
const NAMES: Record<keyof typeof KINDS, string> = { grid: 'Alignment Grid', bars: 'Color Bars', ramp: 'Grey Ramp', white: 'Full White', pixels: 'Pixel Check' };

/** A picture for lining up and checking a projector or a screen. Shows something the moment it is added. */
export default defineNode({
  id: 'test-pattern',
  title: 'Test Pattern',
  category: 'generate',
  description: 'A chart for setting up a projector or a screen: alignment grid, color bars, grey ramp, full white or a pixel check.',
  keywords: ['alignment grid', 'calibration', 'color bars', 'colour bars', 'crosshair', 'chart', 'projector setup', 'focus', 'convergence', 'grey ramp', 'gray ramp', 'smpte', 'test card', 'lineup'],
  guide: {
    does: 'Makes a chart for setting up a projector or a screen. The Alignment Grid shows whether the picture is cropped, stretched or crooked.',
    steps: [
      'It already shows the Alignment Grid on its own. To match another picture\'s size, wire that picture into Size from.',
      'Pick a Pattern: Alignment Grid for position and shape, Color Bars for color, Grey Ramp for brightness, Pixel Check for focus and scaling.',
      'Wire it into Output (or Corner Pin first) and open the Output window on the projector.',
    ],
    seeAlso: ['corner-pin', 'edge-blend', 'pattern'],
  },
  inputs: { reference: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    pattern: {
      type: 'enum',
      default: 'grid',
      label: 'Pattern',
      options: (Object.keys(KINDS) as (keyof typeof KINDS)[]).map((value) => ({ value, label: NAMES[value] })),
      hint: 'Alignment Grid: lines from the centre, circle, diagonals and a 1 pixel outline at the very edge. Color Bars: 8 bars at full strength. Grey Ramp: smooth above, 16 steps below. Pixel Check: single-pixel checkerboard and lines, to judge focus and scaling.',
    },
    cell: { type: 'number', default: 120, min: 8, max: 1000, step: 1, unit: 'px', label: 'Cell', hint: 'Distance between grid lines, counted from the centre.', visibleIf: (p) => p.pattern === 'grid' },
    line: { type: 'number', default: 2, min: 1, max: 40, step: 1, unit: 'px', label: 'Line', hint: 'Thickness of the grid lines. The centre cross is twice as thick.', visibleIf: (p) => p.pattern === 'grid' },
    color: { type: 'color', perPixel: 'new', default: [1, 1, 1, 1], label: 'Line Color', hint: 'Color of the grid lines.', visibleIf: (p) => p.pattern === 'grid' },
  },
  summary: (p, wired) => {
    const name = NAMES[p.pattern as keyof typeof KINDS] ?? 'Alignment Grid';
    return `${name}${p.pattern === 'grid' ? ` · ${Math.round(p.cell)} px` : ''}${wired?.has('reference') ? ' · size of the wired picture' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const size = ctx.in.reference ?? ctx.canvas;
    const kind = (p.pattern as keyof typeof KINDS) in KINDS ? (p.pattern as keyof typeof KINDS) : 'grid';
    const cs = wiredColors(ctx, ['color']);
    const image = ctx.gpu.pass({
      label: 'test-pattern',
      textures: cs.textures,
      size,
      uniforms: { kind: KINDS[kind], cell: Math.max(2, p.cell), lw: Math.max(1, p.line), col: p.color },
      wgsl: cs.wgsl + /* wgsl */ `
fn cov(d: f32, hw: f32) -> f32 { return clamp(hw + 0.5 - d, 0.0, 1.0); }

fn barColor(i: i32) -> vec3f {
  if (i == 0) { return vec3f(1.0, 1.0, 1.0); }
  if (i == 1) { return vec3f(1.0, 1.0, 0.0); }
  if (i == 2) { return vec3f(0.0, 1.0, 1.0); }
  if (i == 3) { return vec3f(0.0, 1.0, 0.0); }
  if (i == 4) { return vec3f(1.0, 0.0, 1.0); }
  if (i == 5) { return vec3f(1.0, 0.0, 0.0); }
  if (i == 6) { return vec3f(0.0, 0.0, 1.0); }
  return vec3f(0.0);
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let sz = u.size;
  let kind = i32(u.kind);
  if (kind == 1) { return vec4f(barColor(clamp(i32(floor(uv.x * 8.0)), 0, 7)), 1.0); }
  if (kind == 2) {
    var v = uv.x;
    if (uv.y >= 0.5) { v = floor(uv.x * 16.0) / 15.0; }
    return vec4f(vec3f(clamp(v, 0.0, 1.0)), 1.0);
  }
  if (kind == 3) { return vec4f(1.0); }
  if (kind == 4) {
    let ix = i32(floor(px.x));
    let iy = i32(floor(px.y));
    var v = 0.0;
    if (px.x < sz.x * 0.5) { v = f32((ix + iy) & 1); } else { v = f32(ix & 1); }
    return vec4f(vec3f(v), 1.0);
  }
  // Alignment Grid: everything is measured from the centre, so the centre cross is exact
  let r = px - sz * 0.5;
  let hw = u.lw * 0.5;
  var m = 0.0;
  let cx = abs(r.x - u.cell * round(r.x / u.cell));
  let cy = abs(r.y - u.cell * round(r.y / u.cell));
  m = max(m, max(cov(cx, hw), cov(cy, hw)));
  // thicker centre cross
  m = max(m, max(cov(abs(r.x), u.lw), cov(abs(r.y), u.lw)));
  // circle touching top and bottom
  m = max(m, cov(abs(length(r) - sz.y * 0.5), hw));
  // both diagonals, corner to corner
  let hyp = length(sz);
  m = max(m, cov(abs(r.x * sz.y - r.y * sz.x) / hyp, hw));
  m = max(m, cov(abs(r.x * sz.y + r.y * sz.x) / hyp, hw));
  // triangles in the four corners, right angle in the corner
  let a = min(px.x, sz.x - px.x);
  let b = min(px.y, sz.y - px.y);
  let tl = max(16.0, min(sz.x, sz.y) * 0.05);
  m = max(m, clamp(tl - (a + b), 0.0, 1.0));
  // outline, exactly one pixel at the very edge of the frame
  if (px.x < 1.0 || px.y < 1.0 || px.x > sz.x - 1.0 || px.y > sz.y - 1.0) { m = 1.0; }
  let col = ${cs.at('color', 'u.col')};
  return vec4f(col.rgb * (m * col.a), 1.0);
}`,
    });
    return { image };
  },
});
