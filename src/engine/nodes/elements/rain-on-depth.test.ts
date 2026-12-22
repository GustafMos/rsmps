/**
 * Rain on a made-up depth map: a far background (0.1), a near bar (0.6) across the middle of the picture and a floor ramp at the bottom.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { clearRainRuns, cycleSeconds, rainPlan, rainRunsOf, type RainSim } from '../../lib/rain-depth/sim';
import { addNode, connect, createGraph } from '../../graph';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const SIM: RainSim = { amount: 2000, wind: 0, gravity: 1, splash: 0.5, grip: 0.3, zFar: 0, zNear: 1, thick: 0.2, seed: 1, maxDrops: 400000 };

describe('rain plan', () => {
  it('fixed steps of at most a 60th of a second; a loop is the cycle of the births', () => {
    expect(rainPlan(SIM, { frame: 5, fps: 30, speed: 1, loopFrames: 0 })).toMatchObject({ sub: 2, dt: 1 / 60, step: 10, M: 65536 });
    const slow = rainPlan(SIM, { frame: 5, fps: 30, speed: 0.25, loopFrames: 90 });
    expect(slow.sub).toBe(1);
    expect(slow.dt).toBeCloseTo(0.25 / 30);
    expect(slow.M).toBe(90);
    // the same frame of the next loop is the same step
    expect(rainPlan(SIM, { frame: 95, fps: 30, speed: 0.25, loopFrames: 90 }).step).toBe(slow.step);
  });
  it('near drops fall faster, so their slot comes round sooner; the amount fills the slots up to Max drops', () => {
    expect(cycleSeconds(1, 1)).toBeLessThan(cycleSeconds(0, 1));
    expect(rainPlan({ ...SIM, amount: 400000 }, { frame: 0, fps: 30, speed: 1, loopFrames: 0 }).drops).toBe(400000);
  });
});

const W = 128;
const H = 128;
/** Bar: x 0.3..0.7, y 0.4..0.5. Floor: from y 0.75 down, far to near. */
const depthAt = (x: number, y: number, barAt = 0.3) => {
  const u = (x + 0.5) / W;
  const v = (y + 0.5) / H;
  if (v > 0.75) return Math.max(0.1, (v - 0.75) / 0.25);
  if (u > barAt && u < barAt + 0.4 && v > 0.4 && v < 0.5) return 0.6;
  return 0.1;
};

let h: Harness;
const scene = async (params: Record<string, unknown>, barAt = 0.3) => {
  h ??= await harness();
  return h.fromFn(W, H, (x, y) => {
    const d = Math.round(depthAt(x, y, barAt) * 255);
    return [d, d, d, 255];
  });
};

/** A graph with one Rain node fed by the depth, so the node keeps its path (and its drops) between evaluations. */
async function rig(params: Record<string, unknown>) {
  const depth = await scene(params);
  const depth2 = await scene(params, 0.55);
  const a = h.source(depth);
  const b = h.source(depth2);
  let g = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const rain = addNode(g, h.registry, 'rain-on-depth', { x: 0, y: 0 }, { amount: 3000, ...params });
  const srcA = addNode(rain.graph, h.registry, a, { x: 0, y: 0 });
  const srcB = addNode(srcA.graph, h.registry, b, { x: 0, y: 0 });
  const wired = (src: string) => connect(srcB.graph, h.registry, { node: src, port: 'out' }, { node: rain.node.id, port: 'depth' });
  const graphs = [wired(srcA.node.id), wired(srcB.node.id)];
  return async (frame: number, which: 0 | 1 = 0) => {
    const out = (await h.evalGraph(graphs[which], rain.node.id, { seconds: frame / 30, port: 'rain' })) as ImageValue;
    const run = rainRunsOf(h.gpu.device)[0];
    return { pixels: await h.pixels(out), drops: await run.read(), run };
  };
}

interface Drop { x: number; y: number; z: number; kind: number }
const list = (a: Float32Array): Drop[] => {
  const out: Drop[] = [];
  for (let i = 0; i < a.length; i += 8) if (a[i + 6] > 0) out.push({ x: a[i], y: a[i + 1], z: a[i + 2], kind: a[i + 6] });
  return out;
};
const count = (d: Drop[], kind: number, x0: number, x1: number, y0: number, y1: number) => d.filter((p) => p.kind === kind && p.x >= x0 && p.x < x1 && p.y >= y0 && p.y < y1).length;
/** Falling drops of a few moments added up. */
async function gather(params: Record<string, unknown>) {
  clearRainRuns(h?.gpu.device ?? (await harness()).gpu.device);
  const at = await rig(params);
  const all: Drop[] = [];
  for (let f = 0; f <= 60; f += 3) all.push(...list((await at(f)).drops));
  return all;
}

const alphaIn = (p: Awaited<ReturnType<Harness['pixels']>>, x0: number, x1: number, y0: number, y1: number) => {
  let s = 0;
  for (let y = Math.round(y0 * H); y < y1 * H; y++) for (let x = Math.round(x0 * W); x < x1 * W; x++) s += p.at(x, y)[3];
  return s;
};

describe('Rain', () => {
  afterAll(() => h && clearRainRuns(h.gpu.device));

  it('alone, it already rains: transparent drops in Rain only, black behind them in Image', async () => {
    h ??= await harness();
    const g = createGraph('t');
    g.project = { ...g.project, width: 160, height: 90, referenceSide: 720 };
    const rain = addNode(g, h.registry, 'rain-on-depth', { x: 0, y: 0 }, {});
    const only = await h.pixels((await h.evalGraph(rain.graph, rain.node.id, { port: 'rain' })) as ImageValue);
    const image = await h.pixels((await h.evalGraph(rain.graph, rain.node.id, { port: 'image' })) as ImageValue);
    let lit = 0;
    for (let i = 3; i < only.data.length; i += 4) if (only.data[i] > 30) lit++;
    expect(lit).toBeGreaterThan(200);
    expect(lit).toBeLessThan(160 * 90 * 0.8);
    for (let i = 3; i < image.data.length; i += 4) expect(image.data[i]).toBe(255);
  });

  it('stops at the bar: few falling drops under it, many beside it; drops slide on its top and pour off its ends', async () => {
    const d = await gather({ zFar: 0.5, zNear: 0.5 });
    const under = count(d, 1, 0.36, 0.64, 0.52, 0.72);
    const beside = count(d, 1, 0.02, 0.26, 0.52, 0.72) + count(d, 1, 0.74, 0.98, 0.52, 0.72);
    // per unit of width
    expect(under / 0.28).toBeLessThan((beside / 0.48) * 0.1);
    expect(beside).toBeGreaterThan(200);
    // sliding drops sit on the top edge of the bar
    const onTop = count(d, 2, 0.28, 0.72, 0.37, 0.43);
    expect(onTop).toBeGreaterThan(200);
    // they run off the ends and fall there, at the bar's own depth
    const rim = d.filter((p) => p.kind === 1 && p.z > 0.55 && ((p.x > 0.24 && p.x < 0.32) || (p.x > 0.68 && p.x < 0.76)) && p.y > 0.44 && p.y < 0.75);
    expect(rim.length).toBeGreaterThan(20);
    // splashes too
    expect(count(d, 3, 0.3, 0.7, 0.36, 0.44)).toBeGreaterThan(30);
  });

  it('rain nearer than the bar passes in front of it', async () => {
    const d = await gather({ zFar: 0.9, zNear: 0.9 });
    const under = count(d, 1, 0.36, 0.64, 0.52, 0.72);
    const beside = count(d, 1, 0.02, 0.3, 0.52, 0.72);
    expect(under).toBeGreaterThan(beside * 0.7);
    expect(count(d, 2, 0.3, 0.7, 0.36, 0.44)).toBe(0);
  });

  it('rain behind everything is not drawn where the depth map is nearer', async () => {
    clearRainRuns(h.gpu.device);
    const at = await rig({ zFar: 0.05, zNear: 0.05, size: 3 });
    const { pixels, drops } = await at(30);
    // the drops are there (they keep falling behind the bar) but the bar and the background (0.1) hide them
    expect(count(list(drops), 1, 0.3, 0.7, 0.4, 0.5)).toBeGreaterThan(10);
    expect(alphaIn(pixels, 0, 1, 0, 1)).toBe(0);
  });

  it('the same frames give the same pictures, played or jumped to', async () => {
    clearRainRuns(h.gpu.device);
    let at = await rig({ wind: 0.3 });
    let played = await at(0);
    for (let f = 1; f <= 12; f++) played = await at(f);
    clearRainRuns(h.gpu.device);
    at = await rig({ wind: 0.3 });
    const jumped = await at(12);
    expect(jumped.run.stepped).toBeGreaterThan(24);
    expect(Buffer.from(jumped.drops.buffer).equals(Buffer.from(played.drops.buffer))).toBe(true);
    expect(Buffer.from(jumped.pixels.data).equals(Buffer.from(played.pixels.data))).toBe(true);
  });

  it('reads the depth map again while playing: move the bar and the rain lands there', async () => {
    clearRainRuns(h.gpu.device);
    const at = await rig({ zFar: 0.5, zNear: 0.5 });
    for (let f = 0; f <= 30; f += 3) await at(f);
    let last = await at(33, 1);
    for (let f = 36; f <= 75; f += 3) last = await at(f, 1);
    // never started again: only the 3 frames x 2 steps since the last ask were stepped on top of the first build
    const d = list(last.drops);
    expect(count(d, 2, 0.75, 0.95, 0.37, 0.43)).toBeGreaterThan(20);
    expect(count(d, 2, 0.3, 0.5, 0.37, 0.43)).toBe(0);
    expect(last.run.stepped).toBe(rainPlan({ ...SIM, amount: 3000, zFar: 0.5, zNear: 0.5 }, { frame: 0, fps: 30, speed: 1, loopFrames: 0 }).warm + 150);
  });
});
