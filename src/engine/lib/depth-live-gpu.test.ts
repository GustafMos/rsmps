import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { harness, type Harness } from '../testing';
import { DEPTH_AI_INPUT } from './depth-ai-bridge';
import { halfToFloat, modelDims, rgbaToInput } from './depth-ai-math';
import { LiveDepthSurface, SAMPLES } from './depth-live-gpu';
import { depthLine, fitLive, steadyDepth } from './depth-live-math';
import { enlargeDepth } from './depth-show';

let t: Harness;
/** Validation errors do not throw: a pass that failed would leave zeros, so they are collected and must be none. */
const errors: string[] = [];
const onError = (e: Event) => errors.push((e as GPUUncapturedErrorEvent).error.message);
beforeAll(async () => {
  t = await harness();
  t.gpu.device.addEventListener('uncapturederror', onError);
});
afterAll(() => {
  t.gpu.device.removeEventListener('uncapturederror', onError);
  expect(errors).toEqual([]);
});

async function floats(buffer: GPUBuffer, size = buffer.size): Promise<Float32Array> {
  const d = t.gpu.device;
  const read = d.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const enc = d.createCommandEncoder();
  enc.copyBufferToBuffer(buffer, 0, read, 0, size);
  d.queue.submit([enc.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const out = new Float32Array(read.getMappedRange().slice(0));
  read.destroy();
  return out;
}

const red = async (texture: GPUTexture) => {
  const half = await t.gpu.readFloat({ texture, width: texture.width, height: texture.height });
  return Float32Array.from({ length: texture.width * texture.height }, (_, i) => halfToFloat(half[i * 4]));
};
const gap = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};

describe('prepare', () => {
  // shrinking, enlarging one side and the same size; alpha from empty to opaque
  for (const [w, h, long] of [
    [61, 35, 42],
    [20, 30, 42],
    [42, 28, 42],
  ]) {
    for (const alpha of [255, -1]) {
      it(`makes the numbers rgbaToInput makes from the read-back (${w}x${h} to long ${long}, ${alpha < 0 ? 'mixed' : 'full'} alpha)`, async () => {
        const img = t.fromFn(w, h, (x, y) => [(x * 37 + y * 11) % 256, (x * 3 + y * 91) % 256, ((x ^ y) * 29) % 256, alpha < 0 ? (x * 53 + y * 7) % 256 : 255]);
        const gpu = t.gpu.facade();
        const dims = modelDims(w, h, long, DEPTH_AI_INPUT.multiple);
        const surface = new LiveDepthSurface();
        const got = await floats(surface.prepare(gpu, img, dims));
        const want = rgbaToInput(await t.gpu.read(img, true), w, h, dims.width, dims.height, DEPTH_AI_INPUT.mean, DEPTH_AI_INPUT.std);
        expect(got.length).toBe(want.length);
        expect(gap(got, want)).toBeLessThan(1e-4);
        surface.destroy(gpu);
      });
    }
  }
});

describe('sample and apply', () => {
  const W = 56;
  const H = 42;
  const raw = (frame: number) => Float32Array.from({ length: W * H }, (_, i) => ((i % W) / W) * (2 + frame) + Math.floor(i / W) / H - 0.5 * frame);
  function buffer(values: Float32Array, half: boolean): GPUBuffer {
    // Float16Array is not everywhere: pack by hand
    const bytes = half ? new Uint16Array(values.length + (values.length % 2)) : values.slice();
    if (half) {
      const f = new Float32Array(1);
      const u = new Uint32Array(f.buffer);
      values.forEach((v, i) => {
        f[0] = v;
        const x = u[0];
        const e = ((x >>> 23) & 255) - 112;
        bytes[i] = ((x >>> 16) & 0x8000) | (e <= 0 ? 0 : (e << 10) | ((x >>> 13) & 1023));
      });
    }
    const b = t.gpu.device.createBuffer({ size: Math.ceil(bytes.byteLength / 16) * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    t.gpu.device.queue.writeBuffer(b, 0, bytes as Float32Array<ArrayBuffer>);
    return b;
  }

  for (const half of [false, true]) {
    it(`writes the steadied depth from a ${half ? 'float16' : 'float32'} output, reading back only the grid`, async () => {
      const gpu = t.gpu.facade();
      const surface = new LiveDepthSurface();
      const type = half ? ('float16' as const) : ('float32' as const);
      const o = (timeMs: number) => ({ timeMs, signature: 's', fresh: false, steady: 0.5 });
      let past: Parameters<typeof fitLive>[0] = null;
      let cpu: ReturnType<typeof steadyDepth> | null = null;
      for (let frame = 0; frame < 3; frame++) {
        const out = { buffer: buffer(raw(frame), half), width: W, height: H, type };
        const samples = await surface.sample(gpu, out);
        expect(samples.length).toBe(SAMPLES * SAMPLES);
        const fit = fitLive(past, samples, out, o(frame * 33));
        const texture = surface.apply(gpu, out, { ...depthLine(fit), keep: fit.keep });
        past = { ref: fit.ref, width: W, height: H, signature: 's', timeMs: frame * 33 };
        cpu = steadyDepth(cpu, { data: raw(frame), width: W, height: H }, o(frame * 33));
        // the grid and the whole picture find nearly the same fit and range
        expect(gap(await red(texture), cpu.depth)).toBeLessThan(0.03);
        out.buffer.destroy();
      }
      surface.destroy(gpu);
    });
  }

  it('uploads a finished depth map and frees everything it made', async () => {
    const gpu = t.gpu.facade();
    const before = t.gpu.stats().categories['depth-live']?.count ?? 0;
    const surface = new LiveDepthSurface();
    const depth = Float32Array.from({ length: 28 * 14 }, (_, i) => (i % 28) / 27);
    expect(gap(await red(surface.upload(gpu, depth, 28, 14)), depth)).toBeLessThan(1e-3);
    surface.upload(gpu, depth.slice(0, 14 * 14), 14, 14); // another size
    surface.destroy(gpu);
    expect(t.gpu.stats().categories['depth-live']?.count ?? 0).toBe(before);
  });
});

describe('edge snap with a size cap', () => {
  it('snaps at the capped size and hands back the picture size', async () => {
    const gpu = t.gpu.facade();
    const pic = t.fromFn(200, 100, (x) => (x < 100 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const depth = gpu.dataTexture(Float32Array.from({ length: 20 * 10 * 4 }, (_, i) => ((i >> 2) % 20 < 10 ? 0.2 : 0.8)), 20, 10);
    const out = t.gpu.scoped(() => {
      const v = enlargeDepth(gpu, depth, { w: 20, h: 10 }, pic, { edge: 1, edgeReach: 1, snapLong: 50 });
      t.gpu.retain(v.texture);
      return v;
    });
    expect([out.width, out.height]).toEqual([200, 100]);
    const px = await red(out.texture);
    expect(px[50 * 200 + 10]).toBeCloseTo(0.2, 2);
    expect(px[50 * 200 + 190]).toBeCloseTo(0.8, 2);
    t.gpu.release(out.texture);
  });
});
