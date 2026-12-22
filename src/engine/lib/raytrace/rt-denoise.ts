/**
 * Raytraced 3D Scene, layer 1: resolve and denoise (design.md sections 5 and 11, Brief C).
 *
 * `resolveAndDenoise` turns the sum buffer (`accum`) and the two guide textures of pass 0 into the finished picture:
 *   1. resolve (one compute pass): sum / passes, divided by the coverage (`cover` / passes) and by the first-hit albedo, plus a per-pixel
 *      variance estimate; the coverage itself goes to a second small picture (the sum already holds colour x coverage, so a see-through
 *      background gets no dark fringe);
 *   2. five a-trous rounds (5x5 B-spline, step 1, 2, 4, 8, 16) with `gpu.pass`, edge-stopped by normal, depth and variance; pixels with no
 *      surface are filtered among themselves (by brightness against the variance only), and the coverage picture gets the same rounds;
 *   3. tone: albedo multiplied back, tone curve, premultiplied by the coverage -> RGBA8 sRGB `ImageValue`;
 *   4. depth picture in the raster convention (rgba16float, r = g = b = distance from the camera, a = 1 on a hit).
 * The filter fades with the pass count (about 1/sqrt(passes)) and is off from RT_DENOISE_OFF_PASSES: the picture is then the plain average.
 * No model weights, nothing global; all numbers in uniforms (ENGINE rule 24).
 */
import type { ImageValue, NodeGpu } from '../../types';
import { RT_ACCUM_BYTES, RT_COVER_BYTES } from './rt-layout';

/** From this many passes on the grain is gone and the picture is returned unfiltered. */
export const RT_DENOISE_OFF_PASSES = 256;
/** The a-trous step of each round. */
export const RT_DENOISE_STEPS = [1, 2, 4, 8, 16] as const;

export interface RtAccumInput {
  /** `RT_ACCUM_BYTES` per pixel, row-major, row 0 = top: rgb sum, brightness-squared sum. */
  buffer: GPUBuffer;
  /** `RT_COVER_BYTES` per pixel: how many of the passes ended the first segment on a surface (or on the Sky behind). */
  cover: GPUBuffer;
  width: number;
  height: number;
}

export interface RtGuides {
  /** rgba16float: rgb = first-hit normal, a = depth (0 = nothing hit). */
  normalDepth: { texture: GPUTexture };
  /** rgba16float: rgb = first-hit albedo (linear), a = coverage. */
  albedo: { texture: GPUTexture };
}

export interface RtDenoiseOptions {
  /** A Sky is wired: use `toneWgsl` (the filmic curve). Else plain sRGB. */
  sky: boolean;
  /**
   * WGSL defining `fn skyToDisplay(c: vec3f) -> vec3f` (linear HDR in, display 0..1 out): the curve of `model-render.ts` `TONE_WGSL`.
   * It is a parameter so the maths is not copied here; when missing the plain sRGB curve is used.
   */
  toneWgsl?: string;
  /** Filter strength 0..1 (default 1); the pass count scales it further. 0 = no filtering. */
  strength?: number;
  /** A pass that was cut part way: pixels above row `y`, and the pixels of the band `y` to `y + band` left of column `x`, carry one more pass than `passes`. */
  partial?: { y: number; band: number; x: number } | null;
  /** Kept for callers that pass it: the coverage now comes from `accum.cover`, which is 1 everywhere when Sky behind is on. */
  skyBehind?: boolean;
  unit?: number;
  /** Antialiasing: a pixel at an outline or a colour border keeps more of what was sampled (the filter would turn its blend into a step). */
  keepEdges?: boolean;
}

/** How much of the filtered picture is used: 1 at 16 passes or fewer, falling like 1/sqrt(passes), 0 from 256 passes. */
export function rtDenoiseAmount(passes: number, strength = 1): number {
  if (!(passes > 0)) return 0;
  const a = Math.min(1, Math.max(0, 8 / Math.sqrt(passes) - 0.5));
  return a * Math.min(1, Math.max(0, strength));
}

const RESOLVE_WGSL = /* wgsl */ `
struct U { size: vec2<u32>, passes: f32, extraRows: f32, bandEnd: f32, xCut: f32, pad0: f32, pad1: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> accum: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> cover: array<f32>;
@group(0) @binding(3) var alb: texture_2d<f32>;
@group(0) @binding(4) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var outAlpha: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.size.x || id.y >= u.size.y) { return; }
  let idx = id.y * u.size.x + id.x;
  let a = accum[idx];
  // pixels above extraRows, and in the cut band left of xCut, already have one more pass than u.passes (a pass that was cut: see RtTraceOptions.stop)
  let fy = f32(id.y);
  let extra = fy < u.extraRows || (fy < u.bandEnd && f32(id.x) < u.xCut);
  let n = max(select(u.passes, u.passes + 1.0, extra), 1.0);
  let alpha = clamp(cover[idx] / n, 0.0, 1.0);
  // the sum holds colour x coverage: dividing by the coverage gives the colour of the thing itself (0 where nothing was ever hit)
  var mean = vec3<f32>(0.0);
  if (alpha > 0.0) { mean = a.rgb / n / max(alpha, 1.0 / n); }
  let g = textureLoad(alb, vec2<i32>(id.xy), 0);
  var albedo = vec3<f32>(1.0);
  if (g.a > 0.5) { albedo = max(g.rgb, vec3<f32>(0.03)); }
  let lum = dot(mean, vec3<f32>(0.2126, 0.7152, 0.0722));
  let sampleVar = max(a.w / n - lum * lum * alpha * alpha, 0.0);
  let albL = dot(albedo, vec3<f32>(0.2126, 0.7152, 0.0722));
  let v = sampleVar / n / (albL * albL);
  textureStore(outTex, vec2<i32>(id.xy), vec4<f32>(clamp(mean / albedo, vec3<f32>(0.0), vec3<f32>(1.0e4)), min(v, 1.0e8)));
  // coverage and its variance (a pass either covers the pixel or not: alpha (1 - alpha) / passes), filtered by its own rounds
  textureStore(outAlpha, vec2<i32>(id.xy), vec4<f32>(alpha, alpha, alpha, alpha * (1.0 - alpha) / n));
}
`;

/** Shared by the filter and tone passes (the passes get PRELUDE + PASS_PRELUDE before it). */
const GUIDE_WGSL = /* wgsl */ `
fn gDims() -> vec2<i32> { return vec2<i32>(i32(u.size.x), i32(u.size.y)); }
fn gAt(p: vec2<i32>) -> vec2<i32> { return clamp(p, vec2<i32>(0), gDims() - vec2<i32>(1)); }
fn albedoAt(p: vec2<i32>) -> vec3<f32> {
  let g = textureLoad(alb, gAt(p), 0);
  return select(vec3<f32>(1.0), max(g.rgb, vec3<f32>(0.03)), g.a > 0.5);
}
`;

const ATROUS_WGSL = /* wgsl */ `
${GUIDE_WGSL}
fn lumOf(c: vec3<f32>) -> f32 { return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)); }
fn kern(i: i32) -> f32 {
  let a = abs(i);
  if (a == 0) { return 0.375; }
  if (a == 1) { return 0.25; }
  return 0.0625;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let stp = i32(u.stp);
  let c = textureLoad(src, p, 0);
  let g0 = textureLoad(nd, p, 0);
  let a0 = textureLoad(alb, p, 0);
  let hit0 = a0.a > 0.5;
  // not a surface at the centre (the Sky, smoke in front of nothing, an edge pixel whose centre just missed): filtered with the other
  // pixels that have no surface, steered by brightness against the variance only (a clean Sky has none, so it stays sharp)
  // variance of the centre, smoothed over 3x3 (single pixels are too noisy to steer the filter)
  var v3 = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { v3 += textureLoad(src, gAt(p + vec2<i32>(i, j)), 0).a; } }
  v3 = v3 / 9.0;
  let l0 = lumOf(c.rgb);
  let sigL = u.sigL * sqrt(max(v3, 0.0)) + 1.0e-4;
  // depth slope at the centre, so tilted planes are not cut apart
  var gz = 0.0;
  if (hit0) {
    let gx = textureLoad(nd, gAt(p + vec2<i32>(1, 0)), 0);
    let gy = textureLoad(nd, gAt(p + vec2<i32>(0, 1)), 0);
    let hx = textureLoad(alb, gAt(p + vec2<i32>(1, 0)), 0).a > 0.5;
    let hy = textureLoad(alb, gAt(p + vec2<i32>(0, 1)), 0).a > 0.5;
    gz = max(select(0.0, abs(gx.a - g0.a), hx), select(0.0, abs(gy.a - g0.a), hy));
  }
  var sum = vec3<f32>(0.0);
  var vsum = 0.0;
  var wsum = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = p + vec2<i32>(i, j) * stp;
      if (q.x < 0 || q.y < 0 || q.x >= i32(u.size.x) || q.y >= i32(u.size.y)) { continue; }
      let s = textureLoad(src, q, 0);
      let gq = textureLoad(nd, q, 0);
      let hitq = textureLoad(alb, q, 0).a > 0.5;
      var w = kern(i) * kern(j);
      if (i != 0 || j != 0) {
        if (hitq != hit0) { continue; }
        if (hit0) {
          let wn = pow(max(dot(g0.rgb, gq.rgb), 0.0), 64.0);
          let dist = length(vec2<f32>(f32(i * stp), f32(j * stp)));
          let wz = exp(-abs(g0.a - gq.a) / (gz * dist + 0.01 * g0.a + 1.0e-4));
          w = w * wn * wz;
        }
        w = w * exp(-abs(lumOf(s.rgb) - l0) / sigL);
      }
      sum += s.rgb * w;
      vsum += s.a * w * w;
      wsum += w;
    }
  }
  wsum = max(wsum, 1.0e-6);
  return vec4<f32>(sum / wsum, vsum / (wsum * wsum));
}
`;

/** The coverage picture (r = coverage, a = its variance) through the same rounds: same guides, same steps, steered by the coverage against its own variance. */
const COVER_ATROUS_WGSL = /* wgsl */ `
${GUIDE_WGSL}
fn kern(i: i32) -> f32 {
  let a = abs(i);
  if (a == 0) { return 0.375; }
  if (a == 1) { return 0.25; }
  return 0.0625;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let stp = i32(u.stp);
  let c = textureLoad(src, p, 0);
  let g0 = textureLoad(nd, p, 0);
  let hit0 = textureLoad(alb, p, 0).a > 0.5;
  var v3 = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { v3 += textureLoad(src, gAt(p + vec2<i32>(i, j)), 0).a; } }
  v3 = v3 / 9.0;
  let sig = u.sigL * sqrt(max(v3, 0.0)) + 1.0e-4;
  var gz = 0.0;
  if (hit0) {
    let gx = textureLoad(nd, gAt(p + vec2<i32>(1, 0)), 0);
    let gy = textureLoad(nd, gAt(p + vec2<i32>(0, 1)), 0);
    let hx = textureLoad(alb, gAt(p + vec2<i32>(1, 0)), 0).a > 0.5;
    let hy = textureLoad(alb, gAt(p + vec2<i32>(0, 1)), 0).a > 0.5;
    gz = max(select(0.0, abs(gx.a - g0.a), hx), select(0.0, abs(gy.a - g0.a), hy));
  }
  var sum = 0.0;
  var vsum = 0.0;
  var wsum = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = p + vec2<i32>(i, j) * stp;
      if (q.x < 0 || q.y < 0 || q.x >= i32(u.size.x) || q.y >= i32(u.size.y)) { continue; }
      let s = textureLoad(src, q, 0);
      var w = kern(i) * kern(j);
      if (i != 0 || j != 0) {
        let gq = textureLoad(nd, q, 0);
        let hitq = textureLoad(alb, q, 0).a > 0.5;
        if (hitq != hit0) { continue; }
        if (hit0) {
          let wn = pow(max(dot(g0.rgb, gq.rgb), 0.0), 64.0);
          let dist = length(vec2<f32>(f32(i * stp), f32(j * stp)));
          let wz = exp(-abs(g0.a - gq.a) / (gz * dist + 0.01 * g0.a + 1.0e-4));
          w = w * wn * wz;
        }
        w = w * exp(-abs(s.r - c.r) / sig);
      }
      sum += s.r * w;
      vsum += s.a * w * w;
      wsum += w;
    }
  }
  wsum = max(wsum, 1.0e-6);
  let r = sum / wsum;
  return vec4<f32>(r, r, r, vsum / (wsum * wsum));
}
`;

const SRGB_ONLY = /* wgsl */ `
fn skyToDisplay(c: vec3f) -> vec3f {
  let x = clamp(c, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, x * 12.92, x <= vec3f(0.0031308));
}
`;

const toneWgsl = (curve: string): string => /* wgsl */ `
${GUIDE_WGSL}
${curve}
// 1 = something else starts next to this pixel: nothing there, another depth, another side or another colour
fn edgeAt(p: vec2<i32>) -> f32 {
  let g0 = textureLoad(nd, p, 0);
  let a0 = textureLoad(alb, p, 0);
  var e = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let q = gAt(p + vec2<i32>(i, j));
      let g = textureLoad(nd, q, 0);
      let a = textureLoad(alb, q, 0);
      if ((a.a > 0.5) != (a0.a > 0.5)) { return 1.0; }
      if (a0.a <= 0.5) { continue; }
      let c = abs(a.rgb - a0.rgb);
      e = max(e, smoothstep(0.08, 0.2, max(c.r, max(c.g, c.b))));
      e = max(e, smoothstep(0.1, 0.3, 1.0 - dot(g.rgb, g0.rgb)));
      e = max(e, smoothstep(0.02, 0.06, abs(g.a - g0.a) / max(g0.a, 1.0e-4)));
    }
  }
  return e;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let o = textureLoad(orig, p, 0).rgb;
  let f = textureLoad(filt, p, 0).rgb;
  var amount = u.amount;
  if (u.keepEdges > 0.5 && amount > 0.0) { amount = amount * (1.0 - 0.6 * edgeAt(p)); }
  let col = clamp(mix(o, f, amount) * albedoAt(p), vec3<f32>(0.0), vec3<f32>(1.0e4));
  let cov = clamp(mix(textureLoad(cvg, p, 0).r, textureLoad(cvgF, p, 0).r, amount), 0.0, 1.0);
  return vec4<f32>(skyToDisplay(col) * cov, cov);
}
`;

const DEPTH_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let g = textureLoad(nd, p, 0);
  let a = textureLoad(alb, p, 0).a;
  var d = g.a;
  // antialiasing keeps the nearest depth of the pixel beside the hit flag (1 = none kept)
  if (a > 1.0) { d = a - 1.0; }
  if (a < 0.0) { d = -a; }
  let hit = d > 0.0 && (a > 0.5 || a < 0.0);
  return select(vec4<f32>(0.0), vec4<f32>(d, d, d, 1.0), hit);
}
`;

/**
 * The finished picture and its depth. `passes` = how many passes `accum` holds. All textures made here are recycled except the two returned;
 * `accum` and `guides` stay the caller's.
 */
export function resolveAndDenoise(
  gpu: NodeGpu,
  accum: RtAccumInput,
  guides: RtGuides,
  passes: number,
  opts: RtDenoiseOptions,
): { image: ImageValue; depth: ImageValue } {
  const { width, height } = accum;
  const unit = opts.unit ?? 1;
  const device = gpu.device;

  // 1. resolve (compute): demodulated mean + variance
  const resolved = gpu.alloc(width, height, unit, 'rgba16float');
  const coverage = gpu.alloc(width, height, unit, 'rgba16float');
  {
    const pipe = gpu.computePipeline('rt resolve', RESOLVE_WGSL);
    const ub = gpu.scratch(32, GPUBufferUsage.UNIFORM, 'rt resolve');
    const u = new ArrayBuffer(32);
    new Uint32Array(u, 0, 2).set([width, height]);
    const cut = opts.partial;
    new Float32Array(u, 8, 4).set([passes, cut ? cut.y : 0, cut ? cut.y + cut.band : 0, cut ? cut.x : 0]);
    device.queue.writeBuffer(ub, 0, u);
    const enc = device.createCommandEncoder({ label: 'rt resolve' });
    const cp = enc.beginComputePass();
    cp.setPipeline(pipe);
    cp.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: ub, size: 32 } },
          { binding: 1, resource: { buffer: accum.buffer, size: width * height * RT_ACCUM_BYTES } },
          { binding: 2, resource: { buffer: accum.cover, size: Math.max(16, width * height * RT_COVER_BYTES) } },
          { binding: 3, resource: gpu.view(guides.albedo.texture) },
          { binding: 4, resource: gpu.view(resolved.texture) },
          { binding: 5, resource: gpu.view(coverage.texture) },
        ],
      }),
    );
    cp.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
    cp.end();
    device.queue.submit([enc.finish()]);
    gpu.releaseScratch(ub);
  }

  // 2. a-trous rounds
  const amount = rtDenoiseAmount(passes, opts.strength);
  const size = { width, height, unit };
  const guideTex = { nd: guides.normalDepth, alb: guides.albedo };
  let filtered: ImageValue = resolved;
  if (amount > 0.001) {
    for (const stp of RT_DENOISE_STEPS) {
      const prev = filtered;
      filtered = gpu.pass({ label: 'rt a-trous', size, format: 'rgba16float', textures: { src: prev, ...guideTex }, uniforms: { stp, sigL: 4 }, wgsl: ATROUS_WGSL });
      if (prev !== resolved) gpu.recycle(prev);
    }
  }

  // the coverage goes through the same rounds (a shadow on a see-through floor lives only here)
  let coverFiltered: ImageValue = coverage;
  if (amount > 0.001) {
    for (const stp of RT_DENOISE_STEPS) {
      const prev = coverFiltered;
      coverFiltered = gpu.pass({ label: 'rt a-trous coverage', size, format: 'rgba16float', textures: { src: prev, ...guideTex }, uniforms: { stp, sigL: 4 }, wgsl: COVER_ATROUS_WGSL });
      if (prev !== coverage) gpu.recycle(prev);
    }
  }

  // 3. tone, albedo back, coverage
  const curve = opts.sky && opts.toneWgsl ? opts.toneWgsl : SRGB_ONLY;
  const image = gpu.pass({
    label: 'rt tone',
    size,
    textures: { orig: resolved, filt: filtered, cvg: coverage, cvgF: coverFiltered, ...guideTex },
    uniforms: { amount: filtered === resolved ? 0 : amount, keepEdges: opts.keepEdges ? 1 : 0 },
    wgsl: toneWgsl(curve),
  });
  if (filtered !== resolved) gpu.recycle(filtered);
  if (coverFiltered !== coverage) gpu.recycle(coverFiltered);
  gpu.recycle(resolved);
  gpu.recycle(coverage);

  // 4. depth in the raster convention
  const depth = gpu.pass({ label: 'rt depth', size, format: 'rgba16float', textures: guideTex, wgsl: DEPTH_WGSL });
  return { image, depth };
}
