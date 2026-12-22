/** The block's own samples are read once, and a shift that already cannot win is left early. The motion found, and so the picture, must stay byte for byte the same (old render kept here). */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { pullFrames } from '../../lib/fx-video';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import node from './datamosh.node';

const reference = defineNode({
  ...node,
  id: 'datamosh-reference',
  async render(ctx: any) {
    const p = ctx.params;
    const src = ctx.in.image;
    const gpu = ctx.gpu;
    if (p.holdLength <= 0) return { image: src };
    const t = ctx.time;
    const T = Math.max(1, Math.round(t.loopSeconds * t.fps));
    const f = ((t.frame % T) + T) % T;
    const s = Math.round(p.holdStart * T);
    const L = Math.max(1, Math.round(p.holdLength * T));
    const k = (((f - s) % T) + T) % T;
    if (k >= L) return { image: src };
    const rel = p.refreshEvery > 0 ? k % p.refreshEvery : k;
    const steps = Math.min(rel, Math.round(p.maxFrames));
    if (steps <= 0) return { image: src };

    const frames: ImageValue[] = [];
    for (let j = 0; j <= steps; j++) {
      if (j === steps) frames.push(src);
      else {
        const fr = await pullFrames(ctx as never, 'image', j - steps);
        frames.push(fr && fr.width === src.width && fr.height === src.height ? fr : src);
      }
    }
    const B = Math.max(4, Math.round(p.blockSize));
    const mvSize = { width: Math.ceil(src.width / B), height: Math.ceil(src.height / B), unit: 1 };
    const range = Math.max(1, p.search);
    const stepPx = Math.max(1, range / 6);
    const half = Math.max(1, Math.round(range / stepPx));
    let pic = frames[0];
    for (let j = 1; j <= steps; j++) {
      const mv = gpu.pass({
        label: 'ref-mosh-match',
        size: mvSize,
        format: 'rgba16float',
        textures: { cur: frames[j], prev: frames[j - 1] },
        uniforms: { blk: B, stepPx, half },
        wgsl: /* wgsl */ `
fn lum(t: texture_2d<f32>, q: vec2f) -> f32 { return luma(textureSampleLevel(t, smp, q / vec2f(textureDimensions(t)), 0.0).rgb); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let origin = floor(px) * u.blk;
  var best = 1e9;
  var bestD = vec2f(0.0);
  let n = i32(u.half);
  for (var j = -n; j <= n; j++) {
    for (var i = -n; i <= n; i++) {
      let d = vec2f(f32(i), f32(j)) * u.stepPx;
      var sad = 0.0;
      for (var b = 0; b < 4; b++) {
        for (var a = 0; a < 4; a++) {
          let q = origin + (vec2f(f32(a), f32(b)) + 0.5) * u.blk * 0.25;
          sad += abs(lum(cur, q) - lum(prev, q + d));
        }
      }
      sad += length(d) * 0.0004;   // prefer the smaller motion when it is a tie
      if (sad < best) { best = sad; bestD = d; }
    }
  }
  return vec4f(bestD, best, 1.0);
}`,
      });
      pic = gpu.pass({
        label: 'ref-mosh-warp',
        size: src,
        textures: { pic, mv },
        uniforms: { blk: B, amt: p.smear },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = textureLoad(mv, vec2i(floor(px / u.blk)), 0).xy;
  return textureSampleLevel(pic, smp, clamp(uv + d * u.amt / u.size, vec2f(0.0), vec2f(1.0)), 0.0);
}`,
      });
    }
    return { image: pic };
  },
} as never);

describe('datamosh: same bytes as before', () => {
  it('moving noise, flat parts, a still picture, several block sizes, motion ranges and smear amounts', async () => {
    const t = await harness([reference]);
    const problems: string[] = [];
    const sources = [
      { node: 'noise', params: { evolution: 8, scale: 60 } },
      { node: 'noise', params: { evolution: 8, scale: 6 } },
      { node: 'noise', params: { evolution: 0, scale: 40 } },
    ];
    const project = { width: 160, height: 90, fps: 12, duration: 2, referenceSide: 90 };
    for (const image of sources)
      for (const params of [{}, { blockSize: 8, search: 2 }, { blockSize: 33, search: 48, smear: 2 }, { blockSize: 4, search: 7.5, maxFrames: 3 }, { blockSize: 24, search: 128, smear: 0.5 }]) {
        const got = await t.pixels((await t.run('datamosh', params, { image }, { seconds: 1.1, project })).image as ImageValue);
        const want = await t.pixels((await t.run('datamosh-reference', params, { image }, { seconds: 1.1, project })).image as ImageValue);
        let max = 0;
        for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
        if (max > 0 || got.data.length !== want.data.length) problems.push(`${JSON.stringify(image.params)} ${JSON.stringify(params)}: max diff ${max}`);
      }
    expect(problems).toEqual([]);
  }, 600000);
});
