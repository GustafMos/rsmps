/**
 * The colours of the air around a picture, read on the graphics card (no readback): a 5 x 1 texture holding
 * 0: the picture's brightness (r), 1: deep light, 2: deep dark, 3: pale light, 4: pale dark.
 * The colourful parts of the picture count most.
 */
import type { NodeGpu } from '../../types';
import { Frame, keptTexture, pipe, type Tex } from './gpu';

const CODE = /* wgsl */ `
struct U { a: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
fn lumOf(c: vec3f) -> f32 { return dot(c, vec3f(0.3, 0.6, 0.1)); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  var n = 0.0;
  var bright = 0.0;
  for (var y = 0; y < 16; y++) {
    for (var x = 0; x < 24; x++) {
      let s = textureSampleLevel(src, smp, (vec2f(f32(x), f32(y)) + 0.5) / vec2f(24.0, 16.0), u.a.x);
      let c = s.rgb / max(s.a, 0.001);
      let chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
      let k = 0.04 + chroma * chroma;
      sum += c * k;
      n += k;
      bright += lumOf(c);
    }
  }
  let mean = sum / n;
  let L = bright / 384.0;
  let l = lumOf(mean);
  let sat = max(vec3f(0.0), vec3f(l) + (mean - l) * 1.45);
  let unit = sat / max(l, 0.04);
  let deepL = clamp(L * 0.6, 0.1, 0.34);
  let i = i32(pos.x);
  if (i == 0) { return vec4f(L, 0.0, 0.0, 1.0); }
  if (i == 1) { return vec4f(clamp(unit * deepL * 1.45, vec3f(0.0), vec3f(1.0)), 1.0); }
  if (i == 2) { return vec4f(clamp(unit * deepL * 0.34, vec3f(0.0), vec3f(1.0)), 1.0); }
  if (i == 3) { return vec4f(mix(vec3f(0.865, 0.838, 0.868), clamp(unit * 0.8, vec3f(0.0), vec3f(1.0)), 0.14), 1.0); }
  return vec4f(mix(vec3f(0.55, 0.52, 0.645), clamp(unit * 0.52, vec3f(0.0), vec3f(1.0)), 0.2), 1.0);
}
`;

/** `picture` must have mips, level 0 submitted. */
export function tintTexture(gpu: NodeGpu, frame: Frame, picture: Tex): Tex {
  const t = keptTexture(gpu, 5, 1, 'rgba16float');
  const lod = Math.max(0, Math.log2(Math.max(picture.width / 24, picture.height / 16)));
  const p = pipe(gpu, { key: 'fall tint', code: CODE, vs: 'vs', fs: 'fs', format: 'rgba16float', textures: 1 });
  frame.pass({ texture: t }, [{ pipe: p, uniforms: new Float32Array([lod, 0, 0, 0]), textures: [picture], verts: 3 }]);
  return t;
}
