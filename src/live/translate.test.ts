/** The shader translator of the live page export: GLSL ES 3.00 out, with what the WebGL2 device needs to bind it. */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { hashText, shaderKey } from './hash';
import { loadTranslator, type Translator } from './translate';

let translate: Translator;
beforeAll(async () => {
  translate = await loadTranslator(readFileSync('public/live/rsmps-shaders.wasm'));
});

const WGSL = `
struct U { size: vec2f, k: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var near: sampler;
@group(0) @binding(3) var src: texture_2d<f32>;
@group(0) @binding(4) var list: texture_2d_array<f32>;
fn through(t: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f { return textureSampleLevel(t, s, uv, 0.0); }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i), 0.0, 0.0, 1.0); }
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  return through(src, smp, p.xy) + through(src, near, p.xy) + textureSample(list, smp, p.xy, 1) + textureLoad(src, vec2i(0), 0) * u.k;
}`;

describe('translate', () => {
  it('writes GLSL ES 3.00 and says where each uniform block and texture comes from', () => {
    const fs = translate({ wgsl: WGSL, entry: 'fs', stage: 'fragment' });
    expect(fs.glsl.startsWith('#version 300 es')).toBe(true);
    expect(fs.uniforms.map((u) => [u.group, u.binding])).toEqual([[0, 0]]);
    expect(fs.glsl).toContain(fs.uniforms[0].name);
    for (const t of fs.textures) expect(fs.glsl).toContain(t.name);
    // one texture read through two samplers becomes two GLSL uniforms, both pointing at the same texture
    const src = fs.textures.filter((t) => t.texture.binding === 3);
    expect(src.map((t) => t.sampler?.binding).sort()).toEqual([1, 2]);
    expect(fs.textures.filter((t) => t.texture.binding === 4).map((t) => t.sampler?.binding)).toEqual([1]);
  });

  it('turns clip space over, so that textures lie as they do under WebGPU', () => {
    expect(translate({ wgsl: WGSL, entry: 'vs', stage: 'vertex' }).glsl).toContain('-gl_Position.y');
  });

  it('says in words what WebGL2 cannot do', () => {
    const storage = `@group(0) @binding(0) var<storage, read> a: array<f32>;
@fragment fn fs() -> @location(0) vec4f { return vec4f(a[0]); }`;
    expect(() => translate({ wgsl: storage, entry: 'fs', stage: 'fragment' })).toThrow(/storage/);
    expect(() => translate({ wgsl: '@compute @workgroup_size(1) fn main() {}', entry: 'main', stage: 'compute' })).toThrow(/compute/);
    expect(() => translate({ wgsl: 'not a shader', entry: 'fs', stage: 'fragment' })).toThrow(/WGSL/);
  });
});

describe('shader keys', () => {
  it('are the same for the same text and differ with code, entry point and constants', () => {
    const a = { code: 'fn a() {}', entry: 'main' };
    expect(shaderKey(a, a)).toBe(shaderKey({ ...a }, { ...a }));
    expect(shaderKey(a, null)).not.toBe(shaderKey(a, a));
    expect(shaderKey(a, a)).not.toBe(shaderKey(a, { ...a, entry: 'other' }));
    expect(shaderKey(a, a)).not.toBe(shaderKey(a, { ...a, constants: { n: 2 } }));
    expect(hashText('ab')).not.toBe(hashText('ba'));
  });
});
