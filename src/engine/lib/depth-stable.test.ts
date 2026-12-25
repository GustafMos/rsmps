import { beforeAll, describe, expect, it } from 'vitest';
import { clearStableRuns, stableRun, type StableInput } from './depth-stable';
import { headDepth, headPixel } from './smoke-depth/test-head';
import { harness } from './mask-test';
import type { Harness } from '../testing';
import type { NodeGpu } from '../types';

const W = 192;
const H = 144;
const FPS = 30;
let t: Harness;
const gpu = () => t.gpu as unknown as NodeGpu;
beforeAll(async () => {
  t = await harness();
});

const half = (h: number) => {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : e === 31 ? Infinity : (1 + m / 1024) * 2 ** (e - 15);
  return h & 0x8000 ? -v : v;
};

/** An rgba16float texture as floats. */
async function floats(tex: GPUTexture) {
  const { device } = t.gpu;
  const row = Math.ceil((tex.width * 8) / 256) * 256;
  const buf = device.createBuffer({ size: row * tex.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row }, [tex.width, tex.height]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const u = new Uint16Array(buf.getMappedRange().slice(0));
  buf.destroy();
  const data = new Float32Array(tex.width * tex.height * 4);
  for (let y = 0; y < tex.height; y++) for (let x = 0; x < tex.width * 4; x++) data[y * tex.width * 4 + x] = half(u[(y * row) / 2 + x]);
  return { data, width: tex.width, height: tex.height, at: (x: number, y: number, c = 0) => data[(y * tex.width + x) * 4 + c] };
}

const grey = (fn: (x: number, y: number) => number, w = W, h = H) =>
  t.fromFn(w, h, (x, y) => {
    const v = Math.round(Math.min(1, Math.max(0, fn(x, y))) * 255);
    return [v, v, v, 255];
  });

/** A disc (radius in picture heights) on a flat background; its middle in pixels. */
const disc = (cx: number, cy: number, near = 0.8, bg = 0.2, r = 0.18) => grey((x, y) => (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r * H ? near : bg));

const input = (depth: StableInput['depth'], frame: number, extra: Partial<StableInput> = {}): StableInput => ({
  depth,
  grid: { width: W, height: H },
  aspect: W / H,
  near: 1,
  far: 0.1,
  steady: 0.7,
  fillHoles: true,
  frame,
  dt: 1 / FPS,
  live: false,
  still: false,
  sig: 'a',
  ...extra,
});

describe('depth-stable', () => {
  it('calms the flicker of a noisy still head at least three times', async () => {
    const run = stableRun(gpu(), 'flicker');
    let lastStable: Float32Array | null = null;
    let lastRaw: Float32Array | null = null;
    let stable = 0;
    let raw = 0;
    for (let f = 0; f < 12; f++) {
      const out = run.advance(input(t.fromFn(W, H, headPixel(W, H, 0.03, f)), f));
      const d = await floats(out.depth);
      if (f >= 6) {
        for (let i = 0; i < d.data.length; i += 4) {
          stable += Math.abs(d.data[i] - lastStable![i]);
          raw += Math.abs(d.data[i + 3] - lastRaw![i + 3]);
        }
      }
      lastStable = lastRaw = d.data;
    }
    console.log('flicker: raw / stable =', (raw / stable).toFixed(2));
    expect(raw / stable).toBeGreaterThanOrEqual(3);
    // and the head is still where and what it was
    const d = await floats(stableRun(gpu(), 'flicker').advance(input(t.fromFn(W, H, headPixel(W, H, 0.03, 12)), 12)).depth);
    let err = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) err += Math.abs(d.at(x, y) - headDepth((x + 0.5 - W / 2) / H, (y + 0.5) / H - 0.5));
    console.log('head mean error', (err / (W * H)).toFixed(4));
    expect(err / (W * H)).toBeLessThan(0.015);
    // noise is not motion
    const m = await floats(stableRun(gpu(), 'flicker').advance(input(t.fromFn(W, H, headPixel(W, H, 0.03, 13)), 13)).motion);
    let side = 0;
    let z = 0;
    for (let i = 0; i < m.data.length; i += 4) {
      side += Math.hypot(m.data[i], m.data[i + 1]);
      z += Math.abs(m.data[i + 2]);
    }
    const n = m.data.length / 4;
    console.log('noisy still head: mean speed', (side / n).toFixed(4), 'heights/s, mean |z|', (z / n).toFixed(4), 'depth/s');
    expect(side / n).toBeLessThan(0.1);
    expect(z / n).toBeLessThan(0.1);
  });

  it('leaves no ghost where a disc was before it jumped', async () => {
    const run = stableRun(gpu(), 'jump');
    for (let f = 0; f < 5; f++) run.advance(input(disc(50, 72), f, { steady: 0.9 }));
    const d = await floats(run.advance(input(disc(140, 72), 5, { steady: 0.9 })).depth);
    let worst = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < 100; x++) worst = Math.max(worst, Math.abs(d.at(x, y) - 0.2));
    console.log('ghost: worst leftover', worst.toFixed(4));
    expect(worst).toBeLessThan(0.02);
    expect(d.at(140, 72)).toBeGreaterThan(0.77);
    expect(run.stepped).toBe(6);
  });

  const speed = async (key: string, vx: number, vy: number) => {
    // pixels per frame -> picture heights per second
    const run = stableRun(gpu(), key);
    let out!: ReturnType<typeof run.advance>;
    const frames = 8;
    for (let f = 0; f < frames; f++) out = run.advance(input(disc(60 + vx * f, 50 + vy * f), f));
    const m = await floats(out.motion);
    const d = await floats(out.depth);
    let sx = 0;
    let sy = 0;
    let sw = 0;
    let bg = 0;
    for (let y = 0; y < m.height; y++)
      for (let x = 0; x < m.width; x++) {
        const w = m.at(x, y, 3);
        if (d.at(x * 4 + 2, y * 4 + 2) > 0.6) {
          sx += m.at(x, y, 0) * w;
          sy += m.at(x, y, 1) * w;
          sw += w;
        }
        if (x * 4 > 170 && y * 4 > 125) bg = Math.max(bg, Math.hypot(m.at(x, y, 0), m.at(x, y, 1)));
      }
    return { x: sx / sw, y: sy / sw, bg, wantX: (vx / H) * FPS, wantY: (vy / H) * FPS };
  };

  for (const [name, vx, vy] of [
    ['right and down', 3, 1.5],
    ['left and up', -3, -1.5],
    ['fast', 8, 0],
  ] as const) {
    it(`measures the motion of a disc going ${name}`, async () => {
      const s = await speed(`move-${name}`, vx, vy);
      console.log(`motion ${name}: got ${s.x.toFixed(3)}, ${s.y.toFixed(3)} heights/s, want ${s.wantX.toFixed(3)}, ${s.wantY.toFixed(3)}; far background ${s.bg.toFixed(3)}`);
      expect(Math.abs(s.x - s.wantX)).toBeLessThan(0.3 * Math.abs(s.wantX));
      expect(Math.abs(s.y - s.wantY)).toBeLessThan(Math.max(0.3 * Math.abs(s.wantY), 0.05));
      expect(s.bg).toBeLessThan(0.05);
    });
  }

  it('gives a positive z for a disc coming nearer', async () => {
    const run = stableRun(gpu(), 'near');
    let out!: ReturnType<typeof run.advance>;
    for (let f = 0; f < 8; f++) out = run.advance(input(disc(96, 72, 0.5 + 0.03 * f), f));
    const m = await floats(out.motion);
    const d = await floats(out.depth);
    const z = m.at(24, 18, 2);
    console.log(`near: z ${z.toFixed(3)} depth/s, want ${(0.03 * FPS).toFixed(3)}; stable ${d.at(96, 72).toFixed(3)} of 0.71`);
    expect(z).toBeGreaterThan(0.45);
    expect(z).toBeLessThan(1.35);
    expect(m.at(24, 18, 3)).toBeGreaterThan(0.5);
  });

  it('keeps motion going, decaying, while the depth does not change', async () => {
    const run = stableRun(gpu(), 'slow-model');
    let out!: ReturnType<typeof run.advance>;
    const sizes: number[] = [];
    // a model that updates every third frame
    for (let f = 0; f < 12; f++) {
      out = run.advance(input(disc(50 + 9 * Math.floor(f / 3), 72), f));
      if (f >= 6) {
        const m = await floats(out.motion);
        sizes.push(m.at(Math.round((50 + 9 * Math.floor(f / 3) + 0.18 * H) / 4) - 1, 18, 0));
      }
    }
    console.log('every third frame, vx at the outline:', sizes.map((v) => v.toFixed(2)).join(' '), 'want', ((3 / H) * FPS).toFixed(2));
    for (const v of sizes) expect(v).toBeGreaterThan(0.25);
  });

  it('fills black holes inside a disc and not the background', async () => {
    const holes = grey((x, y) => {
      if (Math.hypot(x - 96, y - 72) >= 40) return 0;
      if (Math.hypot(x - 96, y - 72) < 8 || Math.hypot(x - 76, y - 66) < 4 || (x === 110 && y === 90)) return 0;
      return 0.7;
    });
    const d = await floats(stableRun(gpu(), 'holes').advance(input(holes, 0)).depth);
    for (const [x, y] of [[96, 72], [90, 72], [76, 66], [110, 90]]) {
      expect(d.at(x, y, 1), `valid ${x},${y}`).toBe(1);
      expect(d.at(x, y)).toBeCloseTo(0.7, 1);
    }
    let filled = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 96, y - 72) > 42 && d.at(x, y, 1) > 0) filled++;
    expect(filled).toBe(0);
    const open = await floats(stableRun(gpu(), 'holes-off').advance(input(holes, 0, { fillHoles: false })).depth);
    expect(open.at(96, 72, 1)).toBe(0);
    // a camera that shows near as black: holes stay holes, the rest is turned over
    const flipped = await floats(stableRun(gpu(), 'holes-black').advance(input(holes, 0, { nearBlack: true })).depth);
    expect(flipped.at(96, 100)).toBeCloseTo(0.3, 1);
    expect(flipped.at(5, 5, 1)).toBe(0);
  });

  it('carries the mask, and makes normals that face the viewer and lean outward', async () => {
    const mask = t.maskFn(W, H, (x) => (x < 96 ? 1 : 0));
    const ball = grey((x, y) => {
      const r = Math.hypot(x - 96, y - 72) / 50;
      return r < 1 ? 0.4 + 0.4 * Math.sqrt(1 - r * r) : 0.1;
    });
    const out = stableRun(gpu(), 'normals').advance(input(ball, 0, { mask, normals: true }));
    const d = await floats(out.depth);
    expect(d.at(10, 10, 2)).toBe(1);
    expect(d.at(150, 10, 2)).toBe(0);
    const n = await floats(out.normals!);
    expect(n.at(96, 72, 2)).toBeGreaterThan(0.95);
    expect(n.at(120, 72, 0)).toBeGreaterThan(0.55);
    expect(n.at(72, 72, 0)).toBeLessThan(0.45);
    expect(n.at(96, 48, 1)).toBeGreaterThan(0.55);
  });

  it('gives the same bytes for the same frames, and again when asked twice', async () => {
    const play = async (key: string) => {
      const run = stableRun(gpu(), key);
      let out!: ReturnType<typeof run.advance>;
      for (let f = 0; f < 4; f++) out = run.advance(input(disc(60 + 4 * f, 72), f));
      const first = [(await floats(out.depth)).data, (await floats(out.motion)).data];
      const made = run.made;
      out = run.advance(input(disc(72, 72), 3));
      expect(run.made).toBe(made);
      expect((await floats(out.depth)).data).toEqual(first[0]);
      return first;
    };
    const a = await play('same-a');
    const b = await play('same-b');
    expect(a[0]).toEqual(b[0]);
    expect(a[1]).toEqual(b[1]);
  });

  it('starts over after a jump in frame, follows over the loop seam, and works out a still once', async () => {
    const run = stableRun(gpu(), 'jumps');
    for (let f = 0; f < 5; f++) run.advance(input(disc(60 + 4 * f, 72), f));
    expect(run.stepped).toBe(5);
    const jumped = await floats(run.advance(input(disc(90, 72), 40)).motion);
    expect(run.stepped).toBe(1);
    expect(Math.max(...jumped.data.map(Math.abs))).toBe(0);
    run.advance(input(disc(92, 72), 10));
    expect(run.stepped).toBe(1);

    const loop = stableRun(gpu(), 'loop');
    loop.advance(input(disc(60, 72), 22, { loopFrames: 24 }));
    loop.advance(input(disc(63, 72), 23, { loopFrames: 24 }));
    loop.advance(input(disc(66, 72), 0, { loopFrames: 24 }));
    expect(loop.stepped).toBe(3);

    const still = stableRun(gpu(), 'still');
    for (const f of [0, 1, 2, 50]) still.advance(input(disc(60, 72), f, { still: true }));
    expect(still.made).toBe(1);
    still.advance(input(disc(70, 72), 51, { still: true, sig: 'b' }));
    expect(still.made).toBe(2);
  });

  it('frees its textures', () => {
    clearStableRuns(t.gpu.device);
    const before = t.gpu.stats().categories['depth-stable']?.count ?? 0;
    const run = stableRun(gpu(), 'free');
    run.advance(input(disc(60, 72), 0, { normals: true }));
    expect(t.gpu.stats().categories['depth-stable']!.count).toBeGreaterThan(before);
    run.dispose();
    expect(t.gpu.stats().categories['depth-stable']?.count ?? 0).toBe(before);
    expect(() => run.advance(input(disc(60, 72), 1))).toThrow();
    for (let i = 0; i < 12; i++) stableRun(gpu(), `lru-${i}`).advance(input(disc(60, 72), 0));
    expect(t.gpu.stats().categories['depth-stable']!.count).toBeLessThanOrEqual(6 * 5);
    clearStableRuns(t.gpu.device);
    expect(t.gpu.stats().categories['depth-stable']?.count ?? 0).toBe(0);
  });
});
