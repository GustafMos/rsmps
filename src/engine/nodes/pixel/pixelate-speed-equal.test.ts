/** The shift search, edge map and cell sampling take short cuts. The picture must stay byte for byte what the straightforward shaders gave (kept here as the reference). */
import { describe, expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const REFERENCE_SHIFT = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.sub);
  var best = vec2f(0.0);
  var bestScore = 1e9;
  for (var sy = -2; sy <= 2; sy++) {
    for (var sx = -2; sx <= 2; sx++) {
      let off = vec2f(f32(sx), f32(sy)) * 0.21 * u.align;
      var sum = 0.0;
      for (var j = 0; j < n; j++) {
        for (var i = 0; i < n; i++) {
          let q = px + off + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) * 0.98;
          sum += textureSampleLevel(edge, smpNearest, q / u.size, 0.0).r;
        }
      }
      let score = sum / f32(n * n) + 0.055 * dot(off, off);
      if (score < bestScore) { bestScore = score; best = off; }
    }
  }
  return vec4f(best, 0.0, 1.0);
}`;

const REFERENCE_EDGES = /* wgsl */ `
fn at(uv: vec2f, o: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv + o * u.d, 0.0); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let gx = (at(uv, vec2f(1, -1)) + 2.0 * at(uv, vec2f(1, 0)) + at(uv, vec2f(1, 1))) - (at(uv, vec2f(-1, -1)) + 2.0 * at(uv, vec2f(-1, 0)) + at(uv, vec2f(-1, 1)));
  let gy = (at(uv, vec2f(-1, 1)) + 2.0 * at(uv, vec2f(0, 1)) + at(uv, vec2f(1, 1))) - (at(uv, vec2f(-1, -1)) + 2.0 * at(uv, vec2f(0, -1)) + at(uv, vec2f(1, -1)));
  let mag = sqrt(dot(gx, gx) + dot(gy, gy)) / 4.0;
  let e = smoothstep(u.cutoff * 0.7, u.cutoff * 1.3, mag);
  return vec4f(e, e, e, 1.0);
}`;

const REFERENCE_SAMPLE = /* wgsl */ `
fn tapAt(p: vec2f) -> vec4f { return textureSampleLevel(src, smp, p / u.srcSize, 0.0); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cellSz = u.srcSize / u.size;
  var o = vec2f(0.0);
  __SHIFT__
  let centre = (px + o) * cellSz;
  let span = cellSz * 0.98;
  let nx = i32(u.nx);
  let ny = i32(u.ny);
  var acc = vec4f(0.0);
  for (var j = 0; j < ny; j++) {
    for (var i = 0; i < nx; i++) {
      acc += tapAt(centre + ((vec2f(f32(i), f32(j)) + 0.5) / vec2f(f32(nx), f32(ny)) - 0.5) * span);
    }
  }
  acc = acc / f32(nx * ny);
  var colour = vec3f(0.0);
  if (acc.a > 0.0001) { colour = acc.rgb / acc.a; }

  if (u.blend > 0.0) {
    var cols: array<vec3f, 25>;
    var count = 0;
    let m = i32(u.grid);
    for (var j = 0; j < m; j++) {
      for (var i = 0; i < m; i++) {
        let s = tapAt(centre + ((vec2f(f32(i), f32(j)) + 0.5) / f32(m) - 0.5) * span);
        if (s.a > select(0.06, 0.5, u.crisp > 0.5)) { cols[count] = s.rgb / s.a; count++; }
      }
    }
    var bestN = 0;
    var bestI = 0;
    for (var a = 0; a < count; a++) {
      var n = 0;
      for (var b = 0; b < count; b++) {
        let d = cols[a] - cols[b];
        if (dot(d, d) < 0.01) { n++; }
      }
      if (n > bestN) { bestN = n; bestI = a; }
    }
    if (count > 0) {
      var sum = vec3f(0.0);
      var k = 0.0;
      for (var b = 0; b < count; b++) {
        let d = cols[bestI] - cols[b];
        if (dot(d, d) < 0.01) { sum += cols[b]; k += 1.0; }
      }
      colour = mix(colour, sum / k, u.blend);
    }
  }
  var a = acc.a;
  if (u.crisp > 0.5) { a = select(0.0, 1.0, a >= max(u.cutoff, 0.0001)); }
  else if (a < u.cutoff) { a = 0.0; }
  return premul(vec4f(clamp(colour, vec3f(0.0), vec3f(1.0)), a));
}`;

/** Runs the node with its edge, shift and sample passes swapped for the reference ones. */
async function withReference<T>(t: Harness, run: () => Promise<T>): Promise<T> {
  const original = t.gpu.pass.bind(t.gpu);
  let swapped = 0;
  t.gpu.pass = (o) => {
    const shift = 'o = textureLoad(shifts, vec2i(floor(px)), 0).rg;';
    const wgsl = o.label === 'pixelate-edges' ? REFERENCE_EDGES : o.label === 'pixelate-shift' ? REFERENCE_SHIFT : o.label === 'pixelate' ? REFERENCE_SAMPLE.replace('__SHIFT__', o.textures?.shifts ? shift : '') : null;
    if (wgsl === null) return original(o);
    swapped++;
    return original({ ...o, wgsl });
  };
  try {
    return await run();
  } finally {
    t.gpu.pass = original;
    expect(swapped).toBeGreaterThan(0);
  }
}

describe('pixelate: same bytes as the straightforward shaders', () => {
  it('flat, gradient, noisy and see-through pictures across the edge settings', async () => {
    const t = await harness();
    const mixed = t.fromFn(160, 96, (x, y) => {
      const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3;
      if ((x - 40) ** 2 + (y - 48) ** 2 < 900) return [200, 60, 60, 255];
      if (x > 110) return [h & 255, (h >> 8) & 255, (h >> 16) & 255, y < 20 ? 0 : 255];
      if (y > 70) return [(x * 255) / 160, (x * 255) / 160, 128, 255];
      return [(x >> 5) * 60, 40, 90, x < 20 && y < 20 ? 90 : 255];
    });
    const noisy = t.fromFn(100, 66, (x, y) => {
      const h = (Math.imul(x + 1, 2654435761) ^ Math.imul(y + 7, 40503)) >>> 5;
      return [h & 255, (h >> 8) & 255, (h >> 16) & 255, x < 10 ? (h >> 3) & 255 : 255];
    });
    const pictures = [mixed, t.scene(128, 96), t.checker(96, 96, 7), noisy];
    const settings: Record<string, unknown>[] = [
      { value: 24 },
      { value: 48 },
      { value: 24, alignment: 1, edgeThreshold: 1 },
      { value: 31, alignment: 0.31, edgeThreshold: 0, smoothing: 0 },
      { mode: 'block-size', blockSize: 2.5, smoothing: 4 },
      { value: 30, alignment: 0.68 },
      { value: 30, alignment: 0.05 },
      // These put samples on texel borders, where the shift search keeps sampling instead of reading its cache.
      { value: 30, alignment: 0.5 },
      { value: 30, alignment: 1 },
      // Art grid finer than the picture, small cells without and with colour clustering, big cells, average colour only.
      { value: 130 },
      { value: 70, colorBlend: 0 },
      { value: 9, edges: 'soft', colorBlend: 1 },
      { value: 9, edgeAware: false, colorBlend: 0 },
      { value: 24, edgeAware: false, edges: 'soft' },
    ];
    const problems: string[] = [];
    for (const [i, image] of pictures.entries())
      for (const params of settings) {
        const got = await t.pixels((await t.run('pixelate', params, { image })).image as ImageValue);
        const want = await withReference(t, async () => t.pixels((await t.run('pixelate', params, { image })).image as ImageValue));
        let max = 0;
        for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
        if (max > 0 || got.data.length !== want.data.length) problems.push(`picture ${i} ${JSON.stringify(params)}: max diff ${max}`);
      }
    expect(problems).toEqual([]);
  }, 300000);
});
