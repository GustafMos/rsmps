/**
 * Paint Out on the real GPU: a textured background with a block moving over it (camera still, and a moving camera with a plane wired in).
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { borrowFrames, borrowOffsets } from '../../lib/paint-out';
import { scene } from '../../lib/stabilize-testkit';
import { applyH, homography, invert3, UNIT_QUAD, type M3, type Pt } from '../../lib/warp';
import { harness } from '../../testing';
import type { GraphDoc, ImageValue, MaskValue, PlaneValue } from '../../types';

const W = 160;
const H = 90;
const FPS = 12;
const N = 12;

/** What happens in one test: background brightness, camera, block. */
interface Shot {
  /** Corners of the surface (the whole picture on frame 0) in frame i; absent = the camera stands still. */
  corners?: (i: number) => Pt[];
  gain?: (i: number) => number;
  /** Left edge of the block (texels) in frame i, or null when it is not there. */
  block: (i: number) => number | null;
}
let shot: Shot = { block: () => null };

const BOX = { w: 24, y0: 30, y1: 60 };
const inBlock = (i: number, x: number, y: number) => {
  const left = shot.block(i);
  return left !== null && x >= left && x < left + BOX.w && y >= BOX.y0 && y < BOX.y1;
};
const inverseAt = (i: number): M3 => (shot.corners ? invert3(homography(UNIT_QUAD, shot.corners(i))!)! : [1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** The clean background of frame i (no block), straight grey bytes. */
function clean(i: number): Uint8ClampedArray {
  const inv = inverseAt(i);
  const gain = shot.gain?.(i) ?? 1;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const [a, b] = applyH(inv, [(x + ox) / W, (y + oy) / H]);
        sum += scene(a, (b * H) / W, 3);
      }
      const g = (sum / 4) * 0.6 * gain;
      out.set([g, g, g, 255], (y * W + x) * 4);
    }
  }
  return out;
}

const video = defineNode({
  id: 'po-video',
  title: 'video',
  category: 'generate',
  description: 'background with a block',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { k: { type: 'number', default: 0 } },
  render(ctx) {
    const i = ctx.time.frame;
    const d = clean(i);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inBlock(i, x, y)) d.set([255, 20, 20, 255], (y * W + x) * 4);
    return { image: ctx.gpu.upload(d, W, H, 1) };
  },
});
const blockMask = defineNode({
  id: 'po-mask',
  title: 'block mask',
  category: 'generate',
  description: 'white over the block',
  inputs: {},
  outputs: { mask: { type: 'mask' } },
  params: { k: { type: 'number', default: 0 } },
  render(ctx) {
    const i = ctx.time.frame;
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set(inBlock(i, x, y) ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * W + x) * 4);
    return { mask: { ...ctx.gpu.upload(d, W, H, 1), kind: 'mask' } as MaskValue };
  },
});
const planeSrc = defineNode({
  id: 'po-plane',
  title: 'plane',
  category: 'generate',
  description: 'the known camera movement',
  inputs: {},
  outputs: { plane: { type: 'plane' } },
  params: { k: { type: 'number', default: 0 } },
  render(ctx) {
    const i = ctx.time.frame;
    const corners = shot.corners!(i);
    const plane: PlaneValue = { kind: 'plane', h: homography(UNIT_QUAD, corners)!, refCorners: UNIT_QUAD, corners, confidence: 1, refFrame: 0, key: `po|${i}` };
    return { plane };
  },
});

let seq = 0;
async function setup(s: Shot, params: Record<string, unknown> = {}, plane = false, loop = false) {
  shot = s;
  const t = await harness([video, blockMask, planeSrc]);
  let g: GraphDoc = createGraph('paint');
  g = { ...g, project: { ...g.project, width: W, height: H, fps: FPS, duration: N / FPS, loop } };
  const add = (type: string, p: Record<string, unknown> = {}) => {
    const r = addNode(g, t.registry, type, { x: 0, y: 0 }, p);
    g = r.graph;
    return r.node.id;
  };
  const k = ++seq; // the sources read the shot, which the engine cannot see: a new number keeps its cache honest
  const v = add('po-video', { k });
  const m = add('po-mask', { k });
  const p = add('paint-out', { grow: 2, feather: 1, ...params });
  g = connect(g, t.registry, { node: v, port: 'image' }, { node: p, port: 'image' });
  g = connect(g, t.registry, { node: m, port: 'mask' }, { node: p, port: 'mask' });
  if (plane) {
    const from = add('po-plane', { k });
    g = connect(g, t.registry, { node: from, port: 'plane' }, { node: p, port: 'plane' });
  }
  const run = async (frame: number) => {
    const at = { seconds: frame / FPS, quality: 'final' as const };
    const image = (await t.evalGraph(g, p, { ...at, port: 'image' })) as ImageValue;
    const out = await t.pixels(image);
    const missing = await t.pixels((await t.evalGraph(g, p, { ...at, port: 'missing' })) as MaskValue);
    let holes = 0;
    for (let i = 0; i < missing.data.length; i += 4) holes += missing.data[i] > 8 ? 1 : 0;
    return { out: out.data, holes };
  };
  return { t, run };
}

/** Mean absolute grey difference inside the block of `frame`. */
function errorInBlock(a: Uint8ClampedArray, b: Uint8ClampedArray, frame: number): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!inBlock(frame, x, y)) continue;
      for (let c = 0; c < 3; c++) sum += Math.abs(a[(y * W + x) * 4 + c] - b[(y * W + x) * 4 + c]);
      n += 3;
    }
  }
  return sum / n;
}

const passing = (i: number) => 4 + i * 11;

describe('paint-out frame choice', () => {
  it('spreads over both sides, denser near now, nearest first', () => {
    expect(borrowOffsets(30, 8)).toEqual([-4, 4, -11, 11, -19, 19, -30, 30]);
    expect(borrowOffsets(2, 8)).toEqual([-1, 1, -2, 2]);
    expect(borrowOffsets(30, 2)).toEqual([-30, 30]);
  });
  it('wraps round the loop or stays inside the range, each frame once and never now', () => {
    expect(borrowFrames(0, [-1, 1, -2, 2], 12, true)).toEqual([11, 1, 10, 2]);
    expect(borrowFrames(0, [-1, 1, -2, 2], 12, false)).toEqual([1, 2]);
    expect(borrowFrames(0, [-1, 1, -2, 2], 3, true)).toEqual([2, 1]);
  });
});

describe('paint-out', () => {
  it('a locked shot: a block that passes leaves the clean background', async () => {
    const { run } = await setup({ block: passing });
    const r = await run(6);
    const err = errorInBlock(r.out, clean(6), 6);
    console.log(`locked shot error ${err.toFixed(3)}`);
    expect(err).toBeLessThan(1);
    expect(r.holes).toBe(0);
  });

  it('a moving camera with a plane: much better than filling from the surroundings', async () => {
    const corners = (i: number): Pt[] => [[-0.02 * i, 0], [1 + 0.015 * i, -0.01 * i], [1 + 0.01 * i, 1], [-0.01 * i, 1 + 0.008 * i]];
    const s: Shot = { block: passing, corners };
    const withPlane = await setup(s, { matchLight: false }, true);
    const a = errorInBlock((await withPlane.run(6)).out, clean(6), 6);
    const still = await setup(s, { reach: 0.04, samples: 2 });
    const truth = clean(6);
    const blind = errorInBlock((await still.run(6)).out, truth, 6);
    const inpaint = await setup(s);
    const src = inpaint.t.fromFn(W, H, (x, y) => (inBlock(6, x, y) ? [255, 20, 20, 255] : [truth[(y * W + x) * 4], truth[(y * W + x) * 4], truth[(y * W + x) * 4], 255]));
    const mask = inpaint.t.maskFn(W, H, (x, y) => (inBlock(6, x, y) ? 1 : 0));
    const filled = await inpaint.t.pixels((await inpaint.t.run('inpaint', { grow: 2, feather: 1 }, { image: src, mask })).image as ImageValue);
    const only = errorInBlock(filled.data, truth, 6);
    console.log(`moving camera error ${a.toFixed(3)}, without the plane ${blind.toFixed(2)}, Inpaint alone ${only.toFixed(2)}`);
    expect(a).toBeLessThan(5);
    expect(a * 3).toBeLessThan(only);
  });

  it('a block that never moves is all missing, and Not shown does what it says', async () => {
    const s: Shot = { block: () => 70 };
    const results: Record<string, Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['run']>>> = {};
    for (const rest of ['fill', 'leave', 'clear']) results[rest] = await (await setup(s, { rest, grow: 0, feather: 0 })).run(6);
    const at = (d: Uint8ClampedArray) => [...d.slice((45 * W + 80) * 4, (45 * W + 80) * 4 + 4)];
    for (const r of Object.values(results)) expect(r.holes).toBe(BOX.w * (BOX.y1 - BOX.y0));
    expect(at(results.leave.out)).toEqual([255, 20, 20, 255]);
    expect(at(results.clear.out)[3]).toBe(0);
    const f = at(results.fill.out);
    expect(f[3]).toBe(255);
    expect(Math.abs(f[0] - f[1])).toBeLessThan(30);
  });

  it('match light follows a brightness change', async () => {
    const s: Shot = { block: passing, gain: (i) => (i === 6 ? 1 : 0.8) };
    const on = errorInBlock((await (await setup(s)).run(6)).out, clean(6), 6);
    const off = errorInBlock((await (await setup(s, { matchLight: false })).run(6)).out, clean(6), 6);
    console.log(`light: matched ${on.toFixed(2)}, unmatched ${off.toFixed(2)}`);
    expect(on).toBeLessThan(off / 4);
  });

  it('outside the grown and feathered mask the picture is the source, byte for byte', async () => {
    for (const rest of ['fill', 'leave']) {
      const { run } = await setup({ block: passing, gain: (i) => 1 - 0.01 * i }, { rest });
      const { out } = await run(6);
      const truth = clean(6);
      const margin = 10;
      let checked = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (x >= passing(6) - margin && x < passing(6) + BOX.w + margin && y >= BOX.y0 - margin && y < BOX.y1 + margin) continue;
          for (let c = 0; c < 4; c++) if (out[(y * W + x) * 4 + c] !== truth[(y * W + x) * 4 + c]) throw new Error(`changed at ${x},${y}`);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(W * H / 2);
    }
  });

  it('with Loop on, the first frame borrows from the last ones', async () => {
    // the block is there for the first half of the clip only
    const s: Shot = { block: (i) => (i < 6 ? 70 : null) };
    const params = { reach: 0.34, samples: 8 };
    const off = await (await setup(s, params, false, false)).run(0);
    const on = await (await setup(s, params, false, true)).run(0);
    expect(off.holes).toBeGreaterThan(500);
    expect(on.holes).toBe(0);
    expect(errorInBlock(on.out, clean(0), 0)).toBeLessThan(1);
  });

  it('a still picture goes straight to the fill, and says so', async () => {
    const t = await harness();
    const img = t.solid(64, 64, [90, 90, 90, 255]);
    const mask = t.maskFn(64, 64, (x, y) => (x > 20 && x < 40 && y > 20 && y < 40 ? 1 : 0));
    const out = await t.run('paint-out', {}, { image: img, mask });
    expect((await t.pixels(out.missing as MaskValue)).at(30, 30)[0]).toBe(255);
    expect((await t.pixels(out.image as ImageValue)).at(30, 30)[0]).toBeGreaterThan(80);
  });

  it('the pool does not grow while frame after frame is made', async () => {
    const { t, run } = await setup({ block: passing }, {}, false, true);
    for (let i = 0; i < 30; i++) await run(i % N);
    const before = t.gpu.stats().totalBytes;
    for (let i = 0; i < 30; i++) await run(i % N);
    expect(t.gpu.stats().totalBytes).toBeLessThanOrEqual(before * 1.02);
  });
});
