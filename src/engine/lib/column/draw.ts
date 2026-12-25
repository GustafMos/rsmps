/**
 * Picture Column, drawn: one pass, one quad per picture on screen, each with its own soft shadow below. Render pipelines only, so a
 * live web page runs it (WebGL2).
 */
import { uvFit } from '../gallery/draw';
import { Frame, pipe, type Draw, type Tex } from '../fall/gpu';
import type { ImageValue, NodeGpu } from '../../types';
import type { Box } from './layout';

const CARD = /* wgsl */ `
struct U {
  view: vec4f,  // canvas width, height
  box: vec4f,   // left, top, width, height
  crop: vec4f,  // part of the picture: size, shift
  look: vec4f,  // alpha, shadow strength, shadow blur, shadow drop
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var pic: texture_2d<f32>;

struct V { @builtin(position) pos: vec4f, @location(0) at: vec2f }

@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  let grow = select(0.0, u.look.z + u.look.w, u.look.y > 0.0);
  let p = u.box.xy - grow + c * (u.box.zw + 2.0 * grow);
  o.at = p - u.box.xy;
  o.pos = vec4f(p.x / u.view.x * 2.0 - 1.0, 1.0 - p.y / u.view.y * 2.0, 0.0, 1.0);
  return o;
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let uv = v.at / u.box.zw;
  let t = textureSample(pic, smp, (uv - 0.5) * u.crop.xy + 0.5 + u.crop.zw);
  // (sharp corners: how much of this pixel the picture covers)
  let cover = clamp(min(v.at, u.box.zw - v.at) + 0.5, vec2f(0.0), vec2f(1.0));
  let c = t * (cover.x * cover.y);
  let half = u.box.zw * 0.5;
  let d = abs(v.at - half - vec2f(0.0, u.look.w)) - half;
  let out = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
  // only round the picture, and only as much as its edge is solid: a cut-out gets no grey panel
  let rim = (clamp(uv, vec2f(0.02), vec2f(0.98)) - 0.5) * u.crop.xy + 0.5 + u.crop.zw;
  let solid = textureSampleLevel(pic, smp, rim, 4.0).a;
  let shade = (1.0 - smoothstep(-u.look.z, u.look.z, out)) * u.look.y * solid;
  let a = shade * (1.0 - cover.x * cover.y);
  return (c + vec4f(vec3f(0.03, 0.02, 0.015) * a, a)) * u.look.x;
}
`;

export interface Drawn extends Box {
  tex: Tex;
  aspect: number;
  /** Where its subject is: the crop keeps it in view. */
  at: readonly [number, number];
  alpha: number;
}

/** The shadow's blur and drop in pixels, for a canvas of this size. */
export const shadowReach = (W: number, H: number): { blur: number; drop: number } => ({ blur: 0.035 * Math.min(W, H), drop: 0.018 * Math.min(W, H) });

export function drawColumn(gpu: NodeGpu, size: { width: number; height: number; unit: number }, cards: readonly Drawn[], shadow: number): ImageValue {
  const { width: W, height: H } = size;
  const image = gpu.alloc(W, H, size.unit);
  const p = pipe(gpu, { key: 'column card', code: CARD, vs: 'vs', fs: 'fs', format: image.texture.format, textures: 1, blend: true, topology: 'triangle-strip' });
  const { blur, drop } = shadowReach(W, H);
  const draws: Draw[] = cards.map((c) => ({
    pipe: p,
    uniforms: new Float32Array([W, H, 0, 0, c.x, c.y, c.w, c.h, ...uvFit(c.aspect, c.w / c.h, true, c.at), c.alpha, shadow * 0.9, blur, drop]),
    textures: [c.tex],
    verts: 4,
  }));
  const frame = new Frame(gpu);
  frame.pass({ texture: image.texture }, draws);
  frame.submit();
  return image;
}
