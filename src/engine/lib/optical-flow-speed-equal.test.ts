/**
 * The window sum is written out: each sample of the previous frame is read once per pixel. Kept here: the old solver.
 * Not bit for bit (a sample position can round the other way by one unit in the last place), so this asserts the flow numbers stay
 * within 2 half-float steps and every picture made from them within 1/255.
 */
import { describe, expect, it, vi } from 'vitest';
import { harness } from '../testing';
import type { ImageValue, NodeGpu } from '../types';
import { flowFromLuma, flowGrid, lumaGrid, usableLevels, type FlowOptions } from './optical-flow';

const state = vi.hoisted(() => ({ old: null as null | ((...a: unknown[]) => unknown) }));
vi.mock('./optical-flow', async (load) => {
  const real = await load<typeof import('./optical-flow')>();
  return { ...real, flowBetween: (...a: Parameters<typeof real.flowBetween>) => (state.old ? state.old(...a) : real.flowBetween(...a)) };
});

function downsample(gpu: NodeGpu, fine: ImageValue): ImageValue {
  return gpu.pass({
    label: 'flow-down',
    size: { width: Math.ceil(fine.width / 2), height: Math.ceil(fine.height / 2), unit: 1 },
    format: 'rgba16float',
    textures: { fine },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return vec4f(0.0, 0.0, textureSampleLevel(fine, smp, uv, 0.0).b, 1.0);
}`,
  });
}

/** Level 0 = the flow grid luma itself (not owned: never recycled here), then `levels - 1` downsamples (owned by the caller). */
function pyramid(gpu: NodeGpu, base: ImageValue, levels: number): ImageValue[] {
  const out = [base];
  for (let l = 1; l < levels; l++) out.push(downsample(gpu, out[l - 1]));
  return out;
}

/**
 * Flow between two luma grids (see `lumaGrid`): `cur` is the current frame, `prev` the previous one. Returns the flow image in the
 * encoding above. All intermediates are recycled; the two inputs are left alone.
 */
function reference(gpu: NodeGpu, cur: ImageValue, prev: ImageValue, o: FlowOptions): ImageValue {
  const grid = { width: cur.width, height: cur.height, unit: cur.unit };
  const L = usableLevels(grid, o.levels);
  const A = pyramid(gpu, cur, L);
  const B = pyramid(gpu, prev, L);
  const iters = Math.max(1, Math.round(o.iterations));
  const R = Math.max(1, Math.min(6, Math.round(o.window)));
  let est: ImageValue | null = null;
  for (let l = L - 1; l >= 0; l--) {
    for (let it = 0; it < iters; it++) {
      const last = l === 0 && it === iters - 1;
      const next: ImageValue = gpu.pass({
        label: 'ref-flow-lk',
        size: A[l],
        format: 'rgba16float',
        textures: { cur: A[l], prev: B[l], est },
        uniforms: { gscale: it === 0 ? 2 : 1, rad: R, last },
        wgsl: /* wgsl */ `
fn tap(t: texture_2d<f32>, q: vec2f) -> f32 {
  return textureSampleLevel(t, smp, q / vec2f(textureDimensions(t)), 0.0).b;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${est ? 'let v0 = textureSampleLevel(est, smp, uv, 0.0).rg * u.gscale;' : 'let v0 = vec2f(0.0);'}
  let n = i32(u.rad);
  let sig = max(1.0, u.rad * 0.6);
  var sw = 0.0; var gxx = 0.0; var gxy = 0.0; var gyy = 0.0; var bx = 0.0; var by = 0.0;
  for (var j = -n; j <= n; j++) {
    for (var i = -n; i <= n; i++) {
      let o = vec2f(f32(i), f32(j));
      let w = exp(-dot(o, o) / (2.0 * sig * sig));
      let q = px + o;
      let pw = q + v0;
      let ix = (tap(prev, pw + vec2f(1.0, 0.0)) - tap(prev, pw - vec2f(1.0, 0.0))) * 0.5;
      let iy = (tap(prev, pw + vec2f(0.0, 1.0)) - tap(prev, pw - vec2f(0.0, 1.0))) * 0.5;
      let r = tap(prev, pw) - tap(cur, q);
      sw += w; gxx += w * ix * ix; gxy += w * ix * iy; gyy += w * iy * iy; bx += w * ix * r; by += w * iy * r;
    }
  }
  gxx = gxx / sw + 0.0001; gyy = gyy / sw + 0.0001; gxy = gxy / sw; bx = bx / sw; by = by / sw;
  let det = gxx * gyy - gxy * gxy;
  var d = vec2f(-(gyy * bx - gxy * by), -(gxx * by - gxy * bx)) / det;
  d = clamp(d, vec2f(-2.0), vec2f(2.0));
  let v = v0 + d;
  if (u.last > 0.5) {
    // backward vector v (current pixel came from prev + v)  ->  forward motion in fractions of the image size
    return vec4f(-v.x / u.size.x, -v.y / u.size.y, tap(cur, px), 1.0);
  }
  return vec4f(v, 0.0, 1.0);
}`,
      });
      if (est) gpu.recycle(est);
      est = next;
    }
  }
  for (let l = 1; l < L; l++) {
    gpu.recycle(A[l]);
    gpu.recycle(B[l]);
  }
  return est as ImageValue;
}

/** `flowBetween` as the nodes call it, on the old solver. */
function oldBetween(gpu: NodeGpu, cur: ImageValue, prev: ImageValue | null, _prevLuma: ImageValue | null, o: FlowOptions): ImageValue {
  const grid = flowGrid(cur, o.scale);
  const a = lumaGrid(gpu, cur, grid);
  return reference(gpu, a, prev && prev !== cur ? lumaGrid(gpu, prev, grid) : a, o);
}

const hash = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3) >>> 0;

describe('optical flow: the same result as before', () => {
  it('flow numbers: shifted and turned pictures, every window, level and iteration count, odd sizes', async () => {
    const t = await harness();
    const smooth = (x: number, y: number) => 127 + 60 * Math.sin(x / 7) * Math.cos(y / 5) + 50 * Math.sin((x + y) / 13);
    const pairs: ((w: number, h: number) => [ImageValue, ImageValue])[] = [
      (w, h) => [t.fromFn(w, h, (x, y) => [smooth(x + 3, y - 1), smooth(x, y), 0, 255]), t.fromFn(w, h, (x, y) => [smooth(x, y), smooth(x - 3, y + 1), 0, 255])],
      (w, h) => [t.fromFn(w, h, (x, y) => [hash(x + 2, y) & 255, 90, 0, 255]), t.fromFn(w, h, (x, y) => [hash(x, y) & 255, 90, 0, 255])],
      (w, h) => [t.checker(w, h, 9), t.scene(w, h)],
    ];
    const problems: string[] = [];
    for (const [w, h] of [[128, 72], [101, 67], [640, 360]] as const)
      for (const [pi, pair] of pairs.entries()) {
        const [cur, prev] = pair(w, h);
        for (const o of [{ window: 3, levels: 3, iterations: 2 }, { window: 1, levels: 1, iterations: 4 }, { window: 2, levels: 3, iterations: 2 }, { window: 4, levels: 2, iterations: 2 }, { window: 5, levels: 4, iterations: 1 }, { window: 6, levels: 2, iterations: 3 }]) {
          if (w === 640 && o.window !== 3) continue;
          const opts: FlowOptions = { scale: 0.5, ...o, fixedWindow: true };
          t.gpu.begin();
          const gpu = t.gpu as unknown as NodeGpu;
          const grid = { width: Math.round(w / 2), height: Math.round(h / 2), unit: 0.5 };
          const a = lumaGrid(gpu, cur, grid);
          const b = lumaGrid(gpu, prev, grid);
          const got = await t.gpu.readFloat(flowFromLuma(gpu, a, b, opts));
          const want = await t.gpu.readFloat(reference(gpu, a, b, opts));
          t.gpu.end();
          let max = 0;
          for (let k = 0; k < want.length; k++) max = Math.max(max, Math.abs(got[k] - want[k]));
          if (max > 2 || got.length !== want.length) problems.push(`${w}x${h} pair ${pi} ${JSON.stringify(o)}: up to ${max} half-float steps`);
        }
      }
    expect(problems).toEqual([]);
  }, 600000);

  it('pictures: motion blur and motion smear within 1/255', async () => {
    const project = { width: 192, height: 108, fps: 12, duration: 2, referenceSide: 108 };
    const problems: string[] = [];
    let worst = 0;
    for (const source of [{ node: 'noise', params: { evolution: 8, scale: 60 } }, { node: 'noise', params: { evolution: 8, scale: 8 } }])
      for (const [type, params] of [['motion-blur', { method: 'vectors', shutter: 360 }], ['motion-smear', {}]] as const) {
        const render = async (old: boolean) => {
          state.old = old ? (oldBetween as never) : null;
          const t = await harness();
          const out = await t.run(type, params, type === 'motion-smear' ? { image: source, source } : { image: source }, { seconds: 1.45, project });
          const pictures: Uint8ClampedArray[] = [];
          for (const v of Object.values(out)) if (v && typeof v === 'object' && 'texture' in v) pictures.push(await t.gpu.read(v as ImageValue, false));
          state.old = null;
          return pictures;
        };
        const got = await render(false);
        const want = await render(true);
        let max = 0;
        want.forEach((w, i) => w.forEach((v, k) => (max = Math.max(max, Math.abs(got[i][k] - v)))));
        worst = Math.max(worst, max);
        if (max > 1 || got.length !== want.length || !want.length) problems.push(`${type} ${source.params.scale}: max diff ${max}`);
      }
    console.log('flow pictures worst diff', worst);
    expect(problems).toEqual([]);
  }, 600000);
});
