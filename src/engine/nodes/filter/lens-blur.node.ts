import { defineNode } from '../../define';
import { depthFor } from '../../lib/layers';

const SIDES: Record<string, number> = { circle: 0, hexagon: 6, octagon: 8 };
const QUALITY: Record<string, number> = { draft: 64, normal: 160, high: 288 };
/** Largest radius (in texels) the gather pass ever works at; bigger blurs are done on a smaller copy and upsampled. */
const WORK_RADIUS = 4;

/**
 * Clean edges, the last step: a pixel just outside something sharp still holds a part of it (the antialiased outline reaches further
 * than the one depth per pixel says). How big a part is read from the colours across the outline; that part stays on top of the blur.
 */
const EDGE_WGSL = /* wgsl */ `let here = textureSampleLevel(src, smpNearest, uv, 0.0);
  var out = mix(here, blur, k);
  if (k < 0.5) { return out; }
  let texel = 1.0 / vec2f(textureDimensions(src));
  var sharpest = coc;
  var off = vec2f(0.0);
  let around = array<vec2f, 8>(vec2f(1.0, 0.0), vec2f(-1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(-1.0, -1.0));
  for (var i = 0; i < 8; i++) {
    let n = textureSampleLevel(depth, smp, uv + around[i] * texel, 0.0).r;
    let c = clamp((abs(n - u.focus) - u.range) / u.denom, 0.0, 1.0);
    if (c < sharpest) { sharpest = c; off = around[i]; }
  }
  let kn = smoothstep(0.0, 1.5, sharpest * u.radius);
  if (kn >= 0.5) { return out; }
  let front = textureSampleLevel(src, smpNearest, uv + off * texel, 0.0);
  let behind = textureSampleLevel(src, smpNearest, uv - off * texel, 0.0);
  let span = front - behind;
  let part = clamp(dot(here - behind, span) / max(dot(span, span), 0.0005), 0.0, 0.5);
  return mix(out, front, part * (1.0 - kn));`;

export default defineNode({
  id: 'lens-blur',
  title: 'Defocus',
  category: 'filter',
  description:
    'Out-of-focus blur with a real camera look: the blur is a disc or polygon (bokeh), bright lights bloom into visible discs, and an optional depth map keeps the in-focus band sharp.',
  guide: {
    does: 'Out-of-focus blur with a real camera look: the blur is a disc or polygon (bokeh), bright lights bloom into visible discs, and an optional depth map keeps the in-focus band sharp.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a picture into Depth and a mask into Mask (optional). A picture that carries a Depth layer (Attach Layer) is used without wiring Depth.',
      'Change Max blur, Bokeh shape and Iris rotation in the panel until it looks right. Max blur: Radius of the out-of-focus disc.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['blur', 'directional-blur', 'displace-map'],
  },
  keywords: ['bokeh', 'defocus', 'out of focus', 'depth of field', 'dof', 'camera', 'aperture', 'iris', 'tilt shift', 'Lens Blur'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    depth: { type: 'image', label: 'Depth (optional)' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    radius: { type: 'number', default: 14, min: 0, max: 300, softMax: 80, step: 0.5, unit: 'px', label: 'Max blur', aka: ['Blur size'], hint: 'Radius of the out-of-focus disc.' },
    shape: {
      type: 'enum',
      default: 'circle',
      label: 'Bokeh shape',
      group: 'Aperture',
      options: [
        { value: 'circle', label: 'Circle' },
        { value: 'hexagon', label: 'Hexagon' },
        { value: 'octagon', label: 'Octagon' },
      ],
    },
    rotation: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Iris rotation', aka: ['Blade rotation'], group: 'Aperture', visibleIf: (p) => p.shape !== 'circle' },
    highlightThreshold: { type: 'number', default: 0.75, min: 0, max: 1, step: 0.01, label: 'Threshold', aka: ['Highlight cutoff'], group: 'Highlights', hint: 'Areas brighter than this bloom into bokeh discs.' },
    highlightGain: { type: 'number', default: 4, min: 0, max: 12, softMax: 8, step: 0.1, label: 'Highlight gain', aka: ['Highlight boost'], group: 'Highlights', hint: '0 = plain even blur.' },
    quality: {
      type: 'enum',
      default: 'normal',
      label: 'Quality',
      group: 'Quality',
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    focus: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Focal distance', aka: ['Focus depth'], group: 'Depth map', hint: 'Depth value (0..1) that stays sharp. Only used when a depth image is wired.' },
    range: { type: 'number', default: 0.1, min: 0, max: 0.95, step: 0.01, label: 'Depth of field', aka: ['In-focus range'], group: 'Depth map', hint: 'Depth band around the focus that stays fully sharp.' },
    smooth: { type: 'bool', default: true, absent: false, label: 'Smooth falloff', aka: ['No blocks'], group: 'Depth map', hint: 'A large Max blur stays smooth where the blur is only slight. Only used with a depth picture.' },
    cleanEdges: { type: 'bool', default: true, absent: false, label: 'Clean edges', aka: ['No halo'], group: 'Depth map', hint: 'What is sharp stays out of the blur behind it: no glowing rim or bright specks along its outline. Only used with a depth picture.' },
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p) => (p.quality === 'high' ? 'High quality Defocus may stutter live. Pick Normal or Draft.' : null),
  },
  summary: (p) => `${p.radius} px ${p.shape}`,
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const depth = depthFor(ctx.in.depth, src);
    if (depth && !ctx.in.depth) ctx.note("Using the picture's Depth layer");
    if (p.radius < 0.5) return { image: src };
    const gpu = ctx.gpu;

    const taps = Math.round(QUALITY[p.quality] * (ctx.quality === 'preview' ? 0.5 : 1));
    const depthUniforms = { focus: p.focus, range: p.range, denom: Math.max(Math.max(p.focus, 1 - p.focus) - p.range, 0.05) };

    // Clean edges: how blurred every pixel is, with the sharp ones grown by a pixel (an antialiased outline pixel mixes both sides, and
    // none of that mix may be smeared into the background). The blur below then takes only from what is itself out of focus.
    const clean = !!depth && p.cleanEdges;
    const coc = clean
      ? gpu.pass({
          label: 'lens-coc',
          size: src,
          format: 'rgba16float',
          textures: { depth },
          uniforms: depthUniforms,
          wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let texel = 1.0 / vec2f(textureDimensions(depth));
  var m = 1.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let d = textureSampleLevel(depth, smp, uv + vec2f(f32(i), f32(j)) * texel, 0.0).r;
      m = min(m, clamp((abs(d - u.focus) - u.range) / u.denom, 0.0, 1.0));
    }
  }
  return vec4f(m, 0.0, 0.0, 1.0);
}`,
        })
      : null;

    // With a depth picture and a large Max blur the slightly blurred places cannot come from the small copy the widest blur is made on
    // (they would show its blocks). Smooth falloff gathers once per halving of the radius and hands each place the finest that reaches it.
    const caps = [p.radius];
    if (depth && p.smooth) while (caps[caps.length - 1] > WORK_RADIUS) caps.push(Math.max(WORK_RADIUS, caps[caps.length - 1] / 2));

    const hasDepth = !!depth;
    const gatherAt = (cap: number) => {
    const down = Math.max(1, Math.ceil(cap / WORK_RADIUS));
    const low = { width: Math.max(1, Math.round(src.width / down)), height: Math.max(1, Math.round(src.height / down)), unit: src.unit / down };
    // 1. linear-light premultiplied copies at working resolution (box filtered): boost-weighted colour+alpha, and the weights.
    //    Weighting is done per full-resolution texel, so small bright lights keep their punch after downsampling.
    const prepWgsl = (out: string) => /* wgsl */ `
fn boost(c: vec4f) -> f32 {
  if (u.gain <= 0.0 || c.a <= 0.0001) { return 1.0; }
  let l = luma(c.rgb / c.a);
  return 1.0 + u.gain * smoothstep(u.thr, u.thr + 0.12 * (1.0 - u.thr) + 0.02, l);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let texel = 1.0 / vec2f(textureDimensions(src));
  var acc = vec4f(0.0);
  var wacc = 0.0;${clean ? '\n  var cacc = 0.0;' : ''}
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let s = unpremul(textureSampleLevel(src, smp, uv + vec2f(f32(i), f32(j)) * u.step * texel, 0.0));
      let c = vec4f(srgbToLinear(s.rgb) * s.a, s.a);
      ${
        clean
          ? `let k = textureSampleLevel(coc, smpNearest, uv + vec2f(f32(i), f32(j)) * u.step * texel, 0.0).r;
      let w = boost(c) * max(clamp(k * u.radius, 0.0, 1.0), 0.001);
      cacc += w * k;`
          : 'let w = boost(c);'
      }
      acc += c * w;
      wacc += w;
    }
  }
  ${out}
}`;
    const prepOpts = { size: low, format: 'rgba16float' as const, textures: { src, coc: coc ?? null }, uniforms: { step: down / 3, gain: p.highlightGain, thr: Math.pow(p.highlightThreshold, 2.2), radius: p.radius } };
    const lin = gpu.pass({ ...prepOpts, label: 'lens-prep', wgsl: prepWgsl('return acc / 9.0;') });
    const wts = gpu.pass({ ...prepOpts, label: 'lens-weights', wgsl: prepWgsl(clean ? 'return vec4f(wacc, cacc, 0.0, 0.0) / 9.0;' : 'return vec4f(wacc / 9.0);') });

    // 2. bounded gather: golden-angle spiral over a disc/polygon, weights boost highlights (and respect depth)
    const gathered = gpu.pass({
      label: 'lens-gather',
      size: low,
      format: 'rgba16float',
      textures: { lin, wts, depth: depth ?? null },
      uniforms: {
        radius: p.radius / down,
        cap: cap / down,
        taps,
        sides: SIDES[p.shape],
        rot: (p.rotation * Math.PI) / 180,
        ...depthUniforms,
      },
      wgsl: /* wgsl */ `
${clean ? `
fn cocOf(w: vec4f) -> f32 { return w.g / max(w.r, 0.000001); }` : ''}
fn polyScale(theta: f32) -> f32 {
  if (u.sides < 1.0) { return 1.0; }
  let seg = TAU / u.sides;
  let a = (theta - u.rot) - seg * floor((theta - u.rot) / seg) - seg * 0.5;
  return cos(PI / u.sides) / cos(a);
}
${hasDepth ? `
fn cocAt(uv: vec2f) -> f32 {
  let d = textureSampleLevel(depth, smp, uv, 0.0).r;
  return clamp((abs(d - u.focus) - u.range) / u.denom, 0.0, 1.0);
}` : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let texel = 1.0 / vec2f(textureDimensions(lin));
  let centre = textureSampleLevel(lin, smp, uv, 0.0);
  ${
    clean
      ? `let own = textureSampleLevel(wts, smp, uv, 0.0);
  // nothing here is out of focus, yet the pixels of an outline beside it need the background that goes on behind: gather it
  let rad = min(select(u.radius * cocOf(own), u.radius, own.r < 0.05), u.cap);
  if (rad < 0.35) { return centre / max(own.r, 0.000001); }`
      : `${hasDepth ? 'let rad = min(u.radius * cocAt(uv), u.cap);' : 'let rad = u.radius;'}
  if (rad < 0.35) { return centre / max(textureSampleLevel(wts, smp, uv, 0.0).r, 0.0001); }`
  }
  var acc = centre;
  var wsum = textureSampleLevel(wts, smp, uv, 0.0).r;
  let n = i32(clamp(u.taps, 8.0, 320.0));
  for (var i = 0; i < n; i++) {
    let t = (f32(i) + 0.5) / f32(n);
    let theta = f32(i) * 2.39996323;
    let ps = polyScale(theta);
    let r = sqrt(t) * ps;
    let off = vec2f(cos(theta), sin(theta)) * r * rad;
    let tuv = uv + off * texel;
    let c = textureSampleLevel(lin, smp, tuv, 0.0);
    var wt = ps * ps;
    ${
      clean
        ? `let tw = textureSampleLevel(wts, smp, tuv, 0.0);
    wt = wt * clamp(u.radius * cocOf(tw) - length(off) + 1.0, 0.0, 1.0);
    acc += c * wt; wsum += tw.r * wt;`
        : `${hasDepth ? 'wt = wt * clamp(u.radius * cocAt(tuv) - length(off) + 1.0, 0.0, 1.0);' : ''}
    acc += c * wt; wsum += textureSampleLevel(wts, smp, tuv, 0.0).r * wt;`
    }
  }
  return acc / ${clean ? 'max(wsum, 0.000001)' : 'wsum'};
}`,
    });

    return gathered;
    };

    let gathered = gatherAt(caps[0]);
    for (const cap of caps.slice(1)) {
      const fine = gatherAt(cap);
      gathered = gpu.pass({
        label: 'lens-levels',
        size: fine,
        format: 'rgba16float',
        textures: { fine, wide: gathered, depth: depth! },
        uniforms: { radius: p.radius, cap, ...depthUniforms },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = textureSampleLevel(depth, smp, uv, 0.0).r;
  let r = clamp((abs(d - u.focus) - u.range) / u.denom, 0.0, 1.0) * u.radius;
  return mix(textureSampleLevel(fine, smp, uv, 0.0), textureSampleLevel(wide, smp, uv, 0.0), smoothstep(0.6 * u.cap, u.cap, r));
}`,
      });
    }

    // 3. back to sRGB premultiplied at full size; with depth, blend the sharp original back in where in focus
    const image = gpu.pass({
      label: 'lens-resolve',
      size: src,
      textures: { src, blurred: gathered, depth: depth ?? null },
      uniforms: { radius: p.radius, ...depthUniforms },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let b = textureSampleLevel(blurred, smp, uv, 0.0);
  let straight = select(vec3f(0.0), b.rgb / b.a, b.a > 0.0001);
  let blur = premul(vec4f(clamp(linearToSrgb(straight), vec3f(0.0), vec3f(1.0)), clamp(b.a, 0.0, 1.0)));
  ${
    hasDepth
      ? `let d = textureSampleLevel(depth, smp, uv, 0.0).r;
  let coc = clamp((abs(d - u.focus) - u.range) / u.denom, 0.0, 1.0);
  let k = smoothstep(0.0, 1.5, coc * u.radius);
  ${clean ? EDGE_WGSL : 'return mix(textureSampleLevel(src, smpNearest, uv, 0.0), blur, k);'}`
      : 'return blur;'
  }
}`,
    });
    return { image };
  },
});
