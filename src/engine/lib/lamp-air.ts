/**
 * "Light in the air" of the 3D Scene: the glow of each lamp along the view ray, up to the surface the picture's depth shows (the same
 * `lampGlow` as Relight, lib/lights.ts), laid over the finished picture in linear light. Pixels with nothing behind them get it too.
 */
import type { CameraValue, ImageValue, NodeGpu } from '../types';
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from './gen-3d';
import { lightCompute } from './light-compute';
import { AIR_GAIN, LAMP_EXTRA_WGSL, LAMP_WGSL, LIGHT_FLOATS, packLamps, type LightSpec } from './lights';

const AIR = /* wgsl */ `
struct U { size: vec2f, proj: f32, fovTan: f32, camPos: vec3f, fovRad: f32, camRight: vec3f, orthoHalf: f32, camUp: vec3f, pixK: f32, camFwd: vec3f, air: f32, shift: vec2f, pad: vec2f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> lights: array<vec4f>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;
@group(0) @binding(3) var outTex: texture_storage_2d<rgba16float, write>;
const PI: f32 = 3.14159265;
${RAY_WGSL}
${FRAME_WGSL}
${LAMP_WGSL}
${LAMP_EXTRA_WGSL}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (f32(id.x) >= u.size.x || f32(id.y) >= u.size.y) { return; }
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  var glow = vec3f(0.0);
  if (rayAt(vec2f(id.xy) + 0.5, &ro, &rd)) {
    let d = textureLoad(depthTex, vec2i(id.xy), 0);
    let far = select(1e4, d.r, d.a > 0.5);
    for (var i = 0u; i < u32(lights[0].x); i++) { glow += lampGlow(lampAt(i), ro, rd, far); }
  }
  textureStore(outTex, vec2i(id.xy), vec4f(glow * u.air * ${AIR_GAIN}, 1.0));
}
`;

/** Lay the glow over a premultiplied sRGB picture: added in linear light, filling what room is left below white; it covers empty pixels too. */
const OVER = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let src = textureSampleLevel(S, smpNearest, uv, 0.0);
  let g = 1.0 - exp(-textureSampleLevel(G, smpNearest, uv, 0.0).rgb);
  let most = max(g.r, max(g.g, g.b));
  if (most <= 0.001) { return src; }
  let lin = srgbToLinear(unpremul(src).rgb);
  // over nothing the glow itself is the picture: as see-through as it is faint (premultiplied, in display values)
  let a = src.a + (1.0 - src.a) * linearToSrgb(vec3f(most)).r;
  let rgb = linearToSrgb(clamp(g + lin * src.a * (1.0 - g), vec3f(0.0), vec3f(1.0)));
  return vec4f(min(rgb, vec3f(a)), a);
}
`;

/** A new picture: `image` with the lamps' glow in the air. `depth` = distance from the camera, a = 1 on a hit (the 3D Scene's depth). */
export function addLampAir(gpu: NodeGpu, image: ImageValue, depth: ImageValue, camera: CameraValue, lamps: readonly LightSpec[], air: number): ImageValue {
  const { width, height, unit } = image;
  const c = cameraUniforms(camera, width, height) as Record<string, number & number[]>;
  const uniforms = new Float32Array([
    width, height, c.proj, c.fovTan, ...c.camPos, c.fovRad, ...c.camRight, c.orthoHalf, ...c.camUp, c.pixK, ...c.camFwd, Math.min(1, Math.max(0, air)), ...c.shift, 0, 0,
  ]);
  const data = new Float32Array(LIGHT_FLOATS);
  packLamps(data, lamps, 0, null);
  const glow = gpu.alloc(width, height, unit, 'rgba16float');
  lightCompute(gpu, { label: 'lamp air', code: AIR, uniforms, lamps: data, textures: [depth], outputs: [glow], size: { width, height } });
  const out = gpu.pass({ label: 'lamp air over', size: { width, height, unit }, textures: { S: image, G: glow }, wgsl: OVER });
  gpu.recycle(glow);
  return out;
}
