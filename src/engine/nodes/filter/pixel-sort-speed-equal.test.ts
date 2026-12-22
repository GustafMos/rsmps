/** The sorting network is only as long as the line needs (next power of two), not always 2048. Same order, so the same bytes as the old node (its render is kept here). */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { assertTextureSize } from '../../lib/pixel-gpu';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import node from './pixel-sort.node';

const KEYS = ['brightness', 'hue', 'saturation', 'red', 'green', 'blue'];
const SPANS = ['brightness', 'edges', 'random', 'mask'];
const CHUNK = 2048;

const reference = defineNode({
  ...node,
  id: 'pixel-sort-reference',
  render(ctx: any) {
    const p = ctx.params;
    const src = ctx.in.image;
    const gpu = ctx.gpu;
    const tilt = p.angle !== 0;
    const rad = (p.angle * Math.PI) / 180;
    const vertical = p.direction === 'vertical';
    const sweep = p.spans === 'brightness' && p.sweepCycles > 0 ? p.sweepAmount * Math.cos(ctx.time.phase * Math.PI * 2 * Math.round(p.sweepCycles)) : 0;
    const low = Math.max(0, Math.min(1, p.low + sweep));
    const high = Math.max(low, Math.min(1, p.high + sweep));

    // 0. optional tilt: resample into a rotated canvas so the sort direction is a row
    let base: ImageValue = src;
    let mask: ImageValue | { texture: GPUTexture } | null = ctx.in.spanMask ?? null;
    const rot = (img: ImageValue | { texture: GPUTexture }, w: number, h: number, a: number, fromSize: { width: number; height: number }) =>
      gpu.pass({
        label: 'ref-pixel-sort-rotate',
        size: { width: w, height: h, unit: src.unit },
        textures: { tex: img },
        uniforms: { a, dims: [fromSize.width, fromSize.height] },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = px - u.size * 0.5;
  let c = cos(u.a); let s = sin(u.a);
  let q = vec2f(c * d.x - s * d.y, s * d.x + c * d.y) + u.dims * 0.5;
  if (q.x < 0.0 || q.y < 0.0 || q.x >= u.dims.x || q.y >= u.dims.y) { return vec4f(0.0); }
  return textureSampleLevel(tex, smpNearest, q / u.dims, 0.0);
}`,
      });
    let w = src.width;
    let h = src.height;
    if (tilt) {
      const d = Math.ceil(Math.hypot(src.width, src.height));
      w = d;
      h = d;
      base = rot(src, d, d, rad, src);
      if (mask) mask = rot(mask, d, d, rad, src);
    }
    const axisLen = vertical && !tilt ? h : w;
    const lineCount = vertical && !tilt ? w : h;
    const chunks = Math.ceil(axisLen / CHUNK);
    const lines = lineCount * chunks;
    assertTextureSize(gpu, CHUNK, lines, 'Pixel Sort');
    const vert = vertical && !tilt;
    const flip = p.mode === 'smear-back';
    const spanIdx = SPANS.indexOf(p.spans);
    const hasMask = spanIdx === 3 && !!mask;
    const common = `
fn srcCoord(idx: i32, line: i32) -> vec2i {
  let chunk = line % i32(u.chunks);
  let row = line / i32(u.chunks);
  var pos = chunk * ${CHUNK} + idx;
  if (u.flip > 0.5) { pos = i32(u.len) - 1 - pos; }
  return select(vec2i(pos, row), vec2i(row, pos), u.vert > 0.5);
}
fn inRange(idx: i32, line: i32) -> bool {
  let chunk = line % i32(u.chunks);
  return chunk * ${CHUNK} + idx < i32(u.len);
}
fn load(idx: i32, line: i32) -> vec4f { return textureLoad(src, srcCoord(idx, line), 0); }
fn lumaOf(c: vec4f) -> f32 { return luma(unpremul(c).rgb); }
fn keyOf(c: vec4f) -> f32 {
  let s = unpremul(c);
  var k = luma(s.rgb);
  switch (i32(u.key)) {
    case 1: { k = rgbToHsv(s.rgb).x; }
    case 2: { k = rgbToHsv(s.rgb).y; }
    case 3: { k = s.r; }
    case 4: { k = s.g; }
    case 5: { k = s.b; }
    default: {}
  }
  return select(k, 1.0 - k, u.reverse > 0.5);
}`;
    const uniforms = { chunks, len: axisLen, vert, flip, key: Math.max(0, KEYS.indexOf(p.key)), reverse: p.reverse, spanMode: spanIdx, low, high, invert: p.invertWindow, edge: p.edgeThreshold, avg: Math.max(2, p.spanLength), seed: p.seed * 3.7 };
    const size = { width: CHUNK, height: lines, unit: 1 };

    // 1. records: (span start candidate, key, original index)
    let rec = gpu.pass({
      label: 'ref-pixel-sort-init',
      size,
      format: 'rgba16float',
      textures: { src: base, spanMask: hasMask ? mask : null },
      uniforms,
      wgsl: /* wgsl */ `${common}
fn sortable(idx: i32, line: i32) -> bool {
  let c = load(idx, line);
  if (c.a < 0.01) { return false; }
  if (u.spanMode > 2.5) {
    ${hasMask ? 'return textureLoad(spanMask, srcCoord(idx, line), 0).r > 0.5;' : 'return true;'}
  }
  if (u.spanMode > 0.5) { return true; }
  let l = lumaOf(c);
  return (l >= u.low && l <= u.high) != (u.invert > 0.5);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let idx = i32(floor(px.x));
  let line = i32(floor(px.y));
  if (!inRange(idx, line)) { return vec4f(f32(idx), 0.0, f32(idx), 0.0); }
  let c = load(idx, line);
  var start = idx == 0 || !sortable(idx, line) || !sortable(idx - 1, line);
  if (!start && u.spanMode > 0.5 && u.spanMode < 1.5) {
    start = abs(lumaOf(c) - lumaOf(load(idx - 1, line))) > u.edge;
  }
  if (!start && u.spanMode > 1.5 && u.spanMode < 2.5) {
    start = hash21(vec2f(f32(idx) + u.seed, f32(line) * 1.37 + u.seed)) < 1.0 / u.avg;
  }
  let r = select(f32(idx - 1), f32(idx), start);
  let k = select(0.0, keyOf(c), sortable(idx, line));
  return vec4f(r, k, f32(idx), 1.0);
}`,
    });

    // 2. pointer jumping: every pixel learns the start of its span (11 doublings cover 2048)
    for (let i = 0; i < 11; i++) {
      const prev = rec;
      rec = gpu.pass({
        label: 'ref-pixel-sort-jump',
        size,
        format: 'rgba16float',
        textures: { rec },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let me = textureLoad(rec, vec2i(floor(px)), 0);
  let r = max(i32(me.r + 0.5), 0);
  let jump = textureLoad(rec, vec2i(r, i32(floor(px.y))), 0);
  return vec4f(jump.r, me.g, me.b, me.a);
}`,
      });
      gpu.recycle(prev); // ping-pong: without this all 78 passes of the network stay alive until the render ends (5 GB at 4K)
    }

    // 3. bitonic sorting network over (start, key, index)
    if (p.mode === 'sort') {
      for (let k = 2; k <= CHUNK; k *= 2) {
        for (let j = k / 2; j >= 1; j = Math.floor(j / 2)) {
          const prev = rec;
          rec = gpu.pass({
            label: 'ref-pixel-sort-bitonic',
            size,
            format: 'rgba16float',
            textures: { rec },
            uniforms: { k, j },
            wgsl: /* wgsl */ `
fn less(a: vec4f, b: vec4f) -> bool {
  if (a.r != b.r) { return a.r < b.r; }
  if (a.g != b.g) { return a.g < b.g; }
  return a.b < b.b;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let i = i32(floor(px.x));
  let line = i32(floor(px.y));
  let l = i ^ i32(u.j);
  let a = textureLoad(rec, vec2i(i, line), 0);
  let b = textureLoad(rec, vec2i(l, line), 0);
  let up = (i & i32(u.k)) == 0;
  let lower = i < l;
  let wantMin = lower == up;
  let aLess = less(a, b);
  var r = a;
  if (wantMin) { if (!aLess) { r = b; } } else { if (aLess) { r = b; } }
  return r;
}`,
          });
          gpu.recycle(prev);
        }
      }
    }

    // 4. gather the colours back (sorted: from the original index; smear: from the span start)
    const sorted = gpu.pass({
      label: 'ref-pixel-sort-gather',
      size: { width: w, height: h, unit: src.unit },
      textures: { src: base, rec },
      uniforms: { ...uniforms, smear: p.mode !== 'sort' },
      wgsl: /* wgsl */ `${common}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let xy = vec2i(floor(px));
  let pos0 = select(xy.x, xy.y, u.vert > 0.5);
  let row = select(xy.y, xy.x, u.vert > 0.5);
  let pos = select(pos0, i32(u.len) - 1 - pos0, u.flip > 0.5);
  let chunk = pos / ${CHUNK};
  let idx = pos - chunk * ${CHUNK};
  let line = row * i32(u.chunks) + chunk;
  let e = textureLoad(rec, vec2i(idx, line), 0);
  var fromIdx = i32(e.b + 0.5);
  if (u.smear > 0.5) { fromIdx = i32(e.r + 0.5); }
  return load(fromIdx, line);
}`,
    });

    gpu.recycle(rec);
    if (tilt) {
      gpu.recycle(base);
      if (mask) gpu.recycle(mask as { texture: GPUTexture });
    }
    if (!tilt) return { image: sorted };
    // 5. rotate back
    const image = gpu.pass({
      label: 'ref-pixel-sort-unrotate',
      size: src,
      textures: { tex: sorted },
      uniforms: { a: -rad, dims: [w, h] },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = px - u.size * 0.5;
  let c = cos(u.a); let s = sin(u.a);
  let q = vec2f(c * d.x - s * d.y, s * d.x + c * d.y) + u.dims * 0.5;
  return textureSampleLevel(tex, smpNearest, q / u.dims, 0.0);
}`,
    });
    return { image };
  },
} as never);

describe('pixel sort: same bytes as the full-length network', () => {
  it('rows, columns, tilt, smears, every span source, line lengths around powers of two and past one chunk', async () => {
    const t = await harness([reference]);
    const hash = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3) >>> 0;
    const picture = (w: number, h: number) =>
      t.fromFn(w, h, (x, y) => [hash(x, y) & 255, (hash(x, y) >> 8) & 255, (x * 3) & 255, hash(y, x) % 29 === 0 ? 0 : x < w / 5 ? 128 : 255]);
    const problems: string[] = [];
    const check = async (w: number, h: number, params: Record<string, unknown>) => {
      const image = picture(w, h);
      const spanMask = t.maskFn(w, h, (x, y) => ((x >> 3) ^ (y >> 2)) & 1);
      const inputs: Record<string, typeof image | typeof spanMask> = { image };
      if (params.spans === 'mask') inputs.spanMask = spanMask;
      const got = await t.pixels((await t.run('pixel-sort', params, inputs)).image as ImageValue);
      const want = await t.pixels((await t.run('pixel-sort-reference', params, inputs)).image as ImageValue);
      let max = 0;
      for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
      if (max > 0 || got.data.length !== want.data.length) problems.push(`${w}x${h} ${JSON.stringify(params)}: max diff ${max}`);
    };
    for (const [w, h] of [[1, 5], [2, 3], [3, 4], [64, 36], [65, 33], [128, 20], [300, 9], [1024, 4], [1025, 4], [2049, 3], [40, 300]] as const) {
      await check(w, h, {});
      await check(w, h, { direction: 'vertical', spans: 'edges', key: 'hue', reverse: true });
    }
    for (const params of [
      { spans: 'random', spanLength: 17, key: 'saturation' },
      { spans: 'mask', key: 'red' },
      { low: 0, high: 1, key: 'blue' },
      { invertWindow: true, key: 'green' },
      { mode: 'smear', spans: 'edges' },
      { mode: 'smear-back', low: 0, high: 1 },
      { angle: 33 },
      { angle: -90, direction: 'vertical', spans: 'random' },
    ]) {
      await check(101, 67, params);
      await check(513, 20, params);
    }
    expect(problems).toEqual([]);
  }, 600000);
});
