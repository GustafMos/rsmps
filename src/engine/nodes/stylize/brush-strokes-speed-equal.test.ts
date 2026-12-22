/** Cells whose stroke cannot reach the pixel are skipped before their work. The picture must stay byte for byte the same as before (old shader kept here). */
import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, NodeGpu } from '../../types';
import { gaussianBlur } from '../filter/blur.node';
import { kuwaharaFilter } from './kuwahara.node';

function reference(gpu: NodeGpu, src: ImageValue, p: Record<string, number>): ImageValue {
    
    const passes = Math.max(1, Math.min(4, Math.round(p.passes)));
    
    const fine = gaussianBlur(gpu, src, 1);
    // Per-pixel gradient products (needs smoothing before it gives a direction).
    const grad = gpu.pass({
      label: 'ref-brush-grad',
      size: src,
      textures: { fine },
      wgsl: /* wgsl */ `
fn lm(uv: vec2f) -> f32 { let s = textureSampleLevel(fine, smp, uv, 0.0); return luma(unpremul(s).rgb) * s.a; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = 1.0 / u.size;
  let a = lm(uv + vec2f(-o.x, -o.y)); let b = lm(uv + vec2f(0.0, -o.y)); let c = lm(uv + vec2f(o.x, -o.y));
  let d = lm(uv + vec2f(-o.x, 0.0));                                       let f = lm(uv + vec2f(o.x, 0.0));
  let g = lm(uv + vec2f(-o.x, o.y));  let h = lm(uv + vec2f(0.0, o.y));  let i = lm(uv + vec2f(o.x, o.y));
  let gx = ((c + 2.0 * f + i) - (a + 2.0 * d + g)) * 0.25;
  let gy = ((g + 2.0 * h + i) - (a + 2.0 * b + c)) * 0.25;
  return vec4f(gx * gx, gy * gy, gx * gy, 1.0);
}`,
    });
    let canvas = kuwaharaFilter(gpu, src, Math.max(2, Math.min(40, p.size * Math.pow(p.growth, passes - 1) * 0.5)));
    for (let k = 0; k < passes; k++) {
      const cell = Math.min(200, Math.max(2.5, p.size * Math.pow(p.growth, passes - 1 - k)));
      const hl = cell * p.length * 0.5;
      const hw = Math.min(hl, cell * p.width * 0.5);
      const R = Math.max(1, Math.min(3, Math.ceil(hl / cell + 0.4)));
      const tensor = gaussianBlur(gpu, grad, cell * 0.7);
      const soft = gaussianBlur(gpu, src, cell * 0.3);
      const last = k === passes - 1;
      canvas = gpu.pass({
        label: `ref-brush-pass-${k}`,
        size: src,
        textures: { src, base: canvas, soft, tensor },
        uniforms: {
          cell, hl, hw, R, sharp: p.sharpness, edge: p.edges, tex: p.texture,
          seed: p.seed * 1.37 + k * 17.3, first: k === 0 ? 1 : 0, 
        },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = textureSampleLevel(src, smpNearest, uv, 0.0);
  let prev = unpremul(textureSampleLevel(base, smp, uv, 0.0));
  let here = unpremul(textureSampleLevel(soft, smp, uv, 0.0)).rgb;
  let cell = floor(px / u.cell);
  let R = i32(u.R);
  var bestKey = -1.0; var bestCol = vec3f(0.0); var bestCov = 0.0;
  for (var j = -R; j <= R; j++) {
    for (var i = -R; i <= R; i++) {
      let cc = cell + vec2f(f32(i), f32(j));
      let h = hash22(cc + u.seed + 3.1);
      let sp = (cc + 0.5 + (h - 0.5) * 0.8) * u.cell;
      let uvs = clamp(sp, vec2f(0.0), u.size - 1.0) / u.size;
      let t = textureSampleLevel(tensor, smp, uvs, 0.0).rgb;
      let coh = sqrt((t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z) / (t.x + t.y + 1e-4);
      let h2 = hash21(cc + u.seed + 7.7);
      let h3 = hash21(cc + u.seed + 19.1);
      let eang = 0.5 * atan2(2.0 * t.z, t.x - t.y) + 1.5708;
      var edir = vec2f(cos(eang), sin(eang));
      let base = vec2f(cos(0.6), sin(0.6));
      if (dot(edir, base) < 0.0) { edir = -edir; }
      let cw = clamp(coh * 2.0, 0.0, 1.0);
      let ang0 = atan2(mix(base.y, edir.y, cw), mix(base.x, edir.x, cw));
      let ang = ang0 + (1.0 - clamp(coh, 0.0, 1.0)) * (h3 - 0.5) * 1.0;
      let dir = vec2f(cos(ang), sin(ang));
      let d = px - sp;
      let uu = dot(d, dir);
      let vv = dot(d, vec2f(-dir.y, dir.x));
      let e = max(u.hl - u.hw, 0.0);
      let sdf = length(vec2f(max(abs(uu) - e, 0.0), vv)) - u.hw;
      let aa = mix(u.hw * 0.7, 0.75, u.sharp);
      var cov = clamp(0.5 - sdf / (2.0 * aa), 0.0, 1.0);
      if (cov <= 0.0) { continue; }
      let seedCol = unpremul(textureSampleLevel(soft, smp, uvs, 0.0)).rgb;
      let dc = length(here - seedCol);
      cov *= 1.0 - smoothstep(0.1, 0.28, dc * (0.2 + 2.5 * u.edge));
      let streak = vnoise(vec2f(uu / (u.hl * 2.5 + 1.0) + h.x * 40.0, vv / max(1.0, u.hw * 0.18) + h.y * 40.0));
      let tail = smoothstep(0.55, 1.0, abs(uu) / max(u.hl, 1.0));
      cov *= 1.0 - tail * u.tex * (1.0 - streak) * (1.0 - u.sharp * 0.5);
      let col = seedCol * (1.0 + (streak - 0.5) * u.tex * 0.8);
      let key = h2 + 2.0 * step(0.5, cov);
      if (cov > 0.02 && key > bestKey) { bestKey = key; bestCol = col; bestCov = cov; }
    }
  }
  var w = 1.0;
  if (u.first < 0.5) {
    let tt = textureSampleLevel(tensor, smp, uv, 0.0).rgb;
    let detail = smoothstep(0.01, 0.07, sqrt(tt.x + tt.y));
    w = mix(0.5, detail, clamp(u.edge, 0.0, 1.0));
  }
  var rgb = prev.rgb;
  if (bestKey >= 0.0) { rgb = mix(prev.rgb, bestCol, bestCov * w); }
  rgb = clamp(rgb, vec3f(0.0), vec3f(1.0));
  return premul(vec4f(rgb, o.a));
}`,
      });
    }
    return canvas;
}

const DEFAULTS = { size: 12, sharpness: 0.6, passes: 2, edges: 0.6, length: 2.2, width: 0.8, growth: 2, texture: 0.5, seed: 0 };

describe('brush strokes: same bytes as before', () => {
  it('short, long, wide, thin, soft and crisp brushes, noisy, edged and see-through pictures, odd sizes', async () => {
    const t = await harness();
    const hash = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3) >>> 0;
    const pictures = [
      t.fromFn(128, 72, (x, y) => [hash(x, y) & 255, (hash(x, y) >> 8) & 255, (x * 2) & 255, x < 30 ? (y * 7) & 255 : 255]),
      t.scene(101, 67),
      t.checker(96, 64, 11),
    ];
    const variants: Record<string, number>[] = [
      {},
      { size: 3, passes: 4, sharpness: 1 },
      { size: 24, passes: 1, sharpness: 0, length: 3.5, width: 1.5, edges: 0 },
      { size: 7.5, passes: 3, length: 0.8, width: 0.3, texture: 1, growth: 1, seed: 1234, edges: 1 },
      { size: 40, passes: 2, growth: 3, width: 1.5, length: 0.8 },
    ];
    const problems: string[] = [];
    for (const image of pictures)
      for (const v of variants) {
        const params = { ...DEFAULTS, ...v };
        const got = await t.pixels((await t.run('brush-strokes', params, { image })).image as ImageValue);
        t.gpu.begin();
        const want = await t.gpu.read(reference(t.gpu as unknown as NodeGpu, image, params), true);
        t.gpu.end();
        let max = 0;
        for (let k = 0; k < want.length; k++) max = Math.max(max, Math.abs(got.data[k] - want[k]));
        if (max > 0 || got.data.length !== want.length) problems.push(`${image.width}x${image.height} ${JSON.stringify(v)}: max diff ${max}`);
      }
    expect(problems).toEqual([]);
  }, 300000);
});
