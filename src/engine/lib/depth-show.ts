/**
 * Showing a small model depth map at picture size, shared by AI Depth and Live Depth: edge-guided enlarging, the level remap,
 * and the quick stand-in both show before their model can run.
 */
import { fitTo } from './mask-util';
import { depthHeuristicDefaults, renderDepthHeuristic, type DepthHeuristicCtx } from './depth-heuristic';
import type { ImageValue, NodeGpu } from '../types';

/** Edge detail: how different two picture colours may be (0..1 per channel) and still count as the same surface. */
const EDGE_COLOUR = 0.04;
/** Edge detail: depth change per 1/518 of the long side above which a place counts as "on a soft edge" and is trusted less. */
const EDGE_CALM = 0.02;

/**
 * Edge detail: enlarge the stored depth to the picture's size with the PICTURE as the guide (a joint bilateral filter).
 *
 * Every output pixel is a weighted average of the depth around it, where a neighbour counts when (a) it is close, (b) the picture has
 * about the same colour there as here, so depth is not averaged across a visible edge and the depth edge lands on the picture's edge, and
 * (c) the depth map is calm there: the model's own edges are a soft ramp a few texels wide, and the values ON that ramp belong to neither
 * side. Without (c) the ramp survives as a glow around every object; with it both sides take their value from just beyond the ramp.
 *
 * A pixel is moved only when the picture explains why: there is a picture edge within reach, and the pixel's depth lies between its
 * own side and the far side of that edge. Elsewhere the depth is left as it is.
 *
 * Because the result is always an average of depth values, a flat surface stays flat whatever is printed on it: the picture decides only
 * the weights, its brightness never enters the depth.
 */
function refine(gpu: NodeGpu, tex: { texture: GPUTexture }, meta: { w: number; h: number }, src: ImageValue, p: { edge: number; edgeReach: number }): ImageValue {
  // depth and how steep it is, at the stored size. Steepness is measured per 1/518 of the long side, so a tiled (larger) map is judged alike.
  const grad = gpu.pass({
    label: 'ai depth steepness',
    size: { width: meta.w, height: meta.h, unit: 1 },
    format: 'rgba16float',
    textures: { dp: tex },
    uniforms: { k: Math.max(meta.w, meta.h) / 518 },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = 1.0 / u.size;
  let c = textureSampleLevel(dp, smp, uv, 0.0).r;
  let gx = textureSampleLevel(dp, smp, uv + vec2f(t.x, 0.0), 0.0).r - textureSampleLevel(dp, smp, uv - vec2f(t.x, 0.0), 0.0).r;
  let gy = textureSampleLevel(dp, smp, uv + vec2f(0.0, t.y), 0.0).r - textureSampleLevel(dp, smp, uv - vec2f(0.0, t.y), 0.0).r;
  return vec4f(c, 0.5 * length(vec2f(gx, gy)) * u.k, 0.0, 1.0);
}`,
  });
  const out = gpu.pass({
    label: 'ai depth edge detail',
    size: src,
    format: 'rgba16float',
    textures: { dp: grad, pic: src },
    uniforms: { amount: p.edge, reach: p.edgeReach / 100, colour: 1 / (2 * EDGE_COLOUR * EDGE_COLOUR), calm: 1 / (EDGE_CALM * EDGE_CALM) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let here = textureSampleLevel(pic, smp, uv, 0.0).rgb;
  let d0 = textureSampleLevel(dp, smp, uv, 0.0).r;
  // 9 x 9 taps spread over the reach (a share of the long side, so a preview at a smaller size looks like the export)
  let tap = u.reach * max(u.size.x, u.size.y) / 4.0 / u.size;
  var acc = 0.0;
  var ws = 0.0;
  var across = 0.0;
  var wa = 0.0;
  var wn = 0.0;
  for (var j = -4; j <= 4; j++) {
    for (var i = -4; i <= 4; i++) {
      let o = vec2f(f32(i), f32(j));
      let q = uv + o * tap;
      let dc = textureSampleLevel(pic, smp, q, 0.0).rgb - here;
      let s = textureSampleLevel(dp, smp, q, 0.0);
      let close = exp(-dot(o, o) / 8.0);
      let alike = exp(-dot(dc, dc) * u.colour);
      let w = close * alike * (1.0 / (1.0 + s.g * s.g * u.calm) + 0.001);
      acc += w * s.r;
      ws += w;
      // what lies on the OTHER side of the picture's edges around here, and how much of the surroundings that is
      across += close * (1.0 - alike) * s.r;
      wa += close * (1.0 - alike);
      wn += close;
    }
  }
  let mine = acc / max(ws, 1e-6);
  let other = across / max(wa, 1e-6);
  // Move this pixel only when the picture explains it: its depth must lie BETWEEN its own side and what is across a picture edge, which
  // is what a soft edge in the wrong place looks like. A thin dark leg before a dark wall is not that: around it the picture shows no
  // edge (or only edges to things that are just as far), so nothing says the leg is a mistake, and averaging would dissolve it.
  let between = smoothstep(0.0, 0.00002, (d0 - mine) * (other - d0));
  let edge = smoothstep(0.03, 0.15, wa / wn);
  let v = clamp(mix(d0, mine, u.amount * edge * between), 0.0, 1.0);
  return vec4f(v, v, v, 1.0);
}`,
  });
  gpu.recycle(grad);
  return out;
}

/** One-pass level remap shared by the served result and the stand-in: near / far levels and invert. */
export function remap(gpu: NodeGpu, depth: ImageValue, p: { nearLevel: number; farLevel: number; invert: boolean }): ImageValue {
  if (p.nearLevel === 1 && p.farLevel === 0 && !p.invert) return depth;
  const out = gpu.pass({
    label: 'ai depth levels',
    size: depth,
    format: 'rgba16float',
    textures: { src: depth },
    uniforms: { nearLevel: p.nearLevel, farLevel: p.farLevel, inv: p.invert },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var v = mix(u.farLevel, u.nearLevel, clamp(textureSampleLevel(src, smp, uv, 0.0).r, 0.0, 1.0));
  if (u.inv > 0.5) { v = 1.0 - v; }
  return vec4f(v, v, v, 1.0);
}`,
  });
  gpu.recycle(depth);
  return out;
}

/** A depth texture stretched to the picture's size, smooth. */
function stretch(gpu: NodeGpu, tex: { texture: GPUTexture }, src: ImageValue): ImageValue {
  return gpu.pass({
    label: 'ai depth enlarge',
    size: src,
    format: 'rgba16float',
    textures: { dp: tex },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let v = clamp(textureSampleLevel(dp, smp, uv, 0.0).r, 0.0, 1.0);
  return vec4f(v, v, v, 1.0);
}`,
  });
}

/**
 * A stored / fresh 0..1 depth texture at the picture's size: edge snapped to the picture when `edge` is above 0, else plainly enlarged.
 * With `snapLong` the snapping runs at most at that long side and the rest is a plain stretch (for live use: it costs 81 reads a pixel).
 */
export function enlargeDepth(gpu: NodeGpu, tex: { texture: GPUTexture }, meta: { w: number; h: number }, src: ImageValue, p: { edge: number; edgeReach: number; snapLong?: number }): ImageValue {
  if (!(p.edge > 0)) return stretch(gpu, tex, src);
  if (!p.snapLong || Math.max(src.width, src.height) <= p.snapLong) return refine(gpu, tex, meta, src, p);
  const snapped = refine(gpu, tex, meta, fitTo(gpu, src, p.snapLong), p);
  const out = stretch(gpu, snapped, src);
  gpu.recycle(snapped);
  return out;
}

/** The stand-in: the quick estimate from Depth from Image (shared code, its default cues). The caller applies its own levels. */
export async function quickDepth(ctx: Pick<DepthHeuristicCtx, 'gpu' | 'nodeId' | 'item' | 'inputSignature' | 'inputVaries' | 'pull'>, src: ImageValue): Promise<ImageValue> {
  const est = await renderDepthHeuristic({ ...ctx, wants: () => false, in: { image: src } }, depthHeuristicDefaults());
  return est.depth;
}
