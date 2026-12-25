/**
 * Depth Fire & Smoke on a made-up depth map: a near disc (0.8) on a far background (0.1). Phone quality, small pictures.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { framesNode, setFrames } from '../../lib/depth-gas/test-frames';
import { clearGasRuns, gasBox, gasPlan, gasRunsOf, WARM_STEPS } from '../../lib/depth-gas/sim';
import { addNode, connect, createGraph } from '../../graph';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const W = 96;
const H = 96;
let h: Harness;

async function rig(params: Record<string, unknown>, opts: { mask?: boolean; loop?: number; playing?: boolean; live?: boolean; quality?: 'preview' | 'final' } = {}) {
  h ??= await harness([framesNode]);
  const disc = (cx: number) =>
    h.source(
      h.fromFn(W, H, (x, y) => {
        const d = Math.round((Math.hypot((x + 0.5) / W - cx, (y + 0.5) / H - 0.5) < 0.2 ? 0.8 : 0.1) * 255);
        return [d, d, d, 255];
      }),
    );
  const left = disc(0.35);
  const right = disc(0.65);
  const middle = disc(0.5);
  const half = h.source(h.fromFn(W, H, (x) => (x < W / 2 ? [255, 255, 255, 255] : [0, 0, 0, 255])));
  let g = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: opts.loop ? opts.loop / 30 : 20, loop: !!opts.loop };
  const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: 'phone', background: 'none', fire: 0, ...params });
  g = node.graph;
  const ids: string[] = [];
  for (const src of [middle, left, right, half]) {
    const added = addNode(g, h.registry, src, { x: 0, y: 0 });
    g = added.graph;
    ids.push(added.node.id);
  }
  if (opts.mask) g = connect(g, h.registry, { node: ids[3], port: 'out' }, { node: node.node.id, port: 'mask' });
  const graphs = ids.slice(0, 3).map((id) => connect(g, h.registry, { node: id, port: 'out' }, { node: node.node.id, port: 'depth' }));
  let tick = 0;
  return async (frame: number, which: 0 | 1 | 2 = 0) => {
    let graph = graphs[which];
    // a live source is one the player stamps: a new moment every time
    if (opts.live) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === ids[[0, 1, 2][which]] ? { ...n, params: { ...n.params, liveTick: ++tick } } : n)) };
    const r = await h.engine.evaluate({ graph, node: node.node.id, port: 'image', seconds: frame / 30, playing: opts.playing, quality: opts.quality });
    expect([...r.errors]).toEqual([]);
    return h.pixels(r.value as ImageValue);
  };
}

type Pix = Awaited<ReturnType<Harness['pixels']>>;
const mean = (p: Pix, x0: number, x1: number, y0: number, y1: number, ch = 3) => {
  let s = 0;
  let n = 0;
  for (let y = Math.round(y0 * p.height); y < y1 * p.height; y++)
    for (let x = Math.round(x0 * p.width); x < x1 * p.width; x++, n++) s += p.at(x, y)[ch];
  return s / n;
};
/** Pixels that look like flame: much more red than blue, and bright. */
const orange = (p: Pix) => {
  let n = 0;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const [r, , b, a] = p.at(x, y);
      if (a > 60 && r > 110 && r > b * 1.6) n++;
    }
  return n;
};
const fresh = async () => {
  h ??= await harness([framesNode]);
  clearGasRuns(h.gpu.device);
};

describe('Depth Fire & Smoke: clock and grid', () => {
  it('one step a frame, never longer than a 24th of a second', () => {
    expect(gasPlan({ frame: 7, fps: 30, speed: 1, loopFrames: 0 })).toEqual({ dt: 1 / 30, step: 7 });
    expect(gasPlan({ frame: 7, fps: 12, speed: 0.5, loopFrames: 0 }).dt).toBeCloseTo(1 / 48);
  });

  it('cube cells in steps of 8, at most 9 million', () => {
    for (const detail of ['phone', 'normal', 'high'] as const) {
      const box = gasBox(16 / 9, 1, 0, 2, detail);
      expect(box.n.every((v) => v % 8 === 0)).toBe(true);
      expect(box.n[0] * box.n[1] * box.n[2]).toBeLessThanOrEqual(9_000_000);
      expect(box.size[0] / box.n[0]).toBeCloseTo(box.size[1] / box.n[1]);
    }
  });
});

describe('Depth Fire & Smoke', { timeout: 120_000 }, () => {
  afterAll(() => {
    if (h) clearGasRuns(h.gpu.device);
  });

  it('alone, it already smokes: a bust in the middle on a dark stage', async () => {
    await fresh();
    const g = createGraph('t');
    g.project = { ...g.project, width: 160, height: 90, referenceSide: 720 };
    const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: 'phone' });
    const p = await h.pixels((await h.evalGraph(node.graph, node.node.id, { port: 'image' })) as ImageValue);
    for (let i = 3; i < p.data.length; i += 4) expect(p.data[i]).toBe(255);
    expect(mean(p, 0.42, 0.58, 0.3, 0.7, 0)).toBeGreaterThan(40);
    expect(mean(p, 0, 0.1, 0, 0.3, 0)).toBeLessThan(25);
  });

  it('smoke appears at the body and not over the far background', async () => {
    await fresh();
    const p = await (await rig({}))(2);
    expect(mean(p, 0.42, 0.58, 0.42, 0.58)).toBeGreaterThan(200);
    expect(mean(p, 0, 0.15, 0, 0.5)).toBeLessThan(10);
  });

  it('the side away from the light is darker', async () => {
    const sides = async (lightDir: number) => {
      await fresh();
      const p = await (await rig({ lightDir, lightHeight: 0 }))(2);
      return mean(p, 0.34, 0.46, 0.44, 0.56, 0) - mean(p, 0.54, 0.66, 0.44, 0.56, 0);
    };
    expect(await sides(-75)).toBeGreaterThan(25);
    expect(await sides(75)).toBeLessThan(-25);
  });

  it('Fire 0 has no orange, Fire 1 burns', async () => {
    await fresh();
    expect(orange(await (await rig({ fire: 0 }))(6))).toBe(0);
    await fresh();
    expect(orange(await (await rig({ fire: 1 }))(6))).toBeGreaterThan(100);
  });

  it('Only here: a mask over the left half leaves the right half nearly empty', async () => {
    await fresh();
    const p = await (await rig({}, { mask: true }))(2);
    expect(mean(p, 0.34, 0.46, 0.44, 0.56)).toBeGreaterThan(200);
    expect(mean(p, 0.58, 0.72, 0.44, 0.56)).toBeLessThan(40);
  });

  it('smoke stays behind for a while where the body was', async () => {
    const at = async () => rig({ keepShape: 0.7, life: 4 });
    await fresh();
    let run = await at();
    for (let f = 0; f <= 6; f++) await run(f, 1);
    let p = await run(7, 1);
    // (the same frame with another picture would start over, so it moves on at the next one)
    for (let f = 8; f <= 11; f++) p = await run(f, 2);
    const trail = mean(p, 0.18, 0.34, 0.4, 0.62);
    await fresh();
    run = await at();
    const clean = mean(await run(11, 2), 0.18, 0.34, 0.4, 0.62);
    expect(trail).toBeGreaterThan(clean + 40);
  });

  it('a moving body throws the smoke along: more with more Drag', async () => {
    h ??= await harness([framesNode]);
    const ahead = async (drag: number) => {
      await fresh();
      let g = createGraph('t');
      g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
      const node = addNode(g, h.registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: 'phone', background: 'none', fire: 0, life: 4, drag, keepShape: 0 });
      const discs = Array.from({ length: 11 }, (_, f) =>
        h.fromFn(W, H, (x, y) => {
          const d = Math.round((Math.hypot((x + 0.5) / W - (0.25 + 0.04 * f), (y + 0.5) / H - 0.5) < 0.2 ? 0.8 : 0.1) * 255);
          return [d, d, d, 255];
        }),
      );
      setFrames((f) => discs[f]);
      const s = addNode(node.graph, h.registry, 'test-depth-frames', { x: 0, y: 0 });
      g = connect(s.graph, h.registry, { node: s.node.id, port: 'image' }, { node: node.node.id, port: 'depth' });
      let out: ImageValue | null = null;
      for (let f = 0; f <= 10; f++) out = (await h.evalGraph(g, node.node.id, { seconds: f / 30, port: 'image' })) as ImageValue;
      expect(out).not.toBeNull();
      // where the gas is, left to right, on average
      const { box, data } = await gasRunsOf(h.gpu.device)[0].read();
      let sum = 0;
      let all = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += data[i] * (box.lo[0] + (((i / 4) % box.n[0]) + 0.5) * (box.size[0] / box.n[0]));
        all += data[i];
      }
      return sum / all;
    };
    const still = await ahead(0);
    const thrown = await ahead(3);
    console.log('ahead', still, thrown);
    expect(thrown).toBeGreaterThan(still + 0.02);
  });

  it('playing takes one step a frame, and only the start is warmed up', async () => {
    await fresh();
    const run = await rig({});
    await run(0);
    expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone);
    for (let f = 1; f <= 5; f++) {
      await run(f);
      expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone + f);
    }
  });

  it('the same frame jumped to twice gives the same picture', async () => {
    await fresh();
    const run = await rig({ fire: 0.5 });
    const a = await run(90);
    await run(5);
    const b = await run(90);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });

  for (const [name, how] of [['playing', { playing: true }], ['a live depth picture', { live: true }]] as const) {
    it(`${name}: going over the loop's seam takes one step, no start again`, async () => {
      await fresh();
      const run = await rig({}, { loop: 30, ...how });
      for (let f = 0; f < 30; f++) await run(f);
      expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone + 29);
      await run(0);
      expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone + 30);
      await run(2);
      expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone + 32);
    });
  }

  it('a scrub over the seam starts from empty', async () => {
    await fresh();
    const run = await rig({}, { loop: 30 });
    for (let f = 0; f < 30; f++) await run(f);
    await run(0);
    expect(gasRunsOf(h.gpu.device)[0].stepped).toBe(WARM_STEPS.phone);
  });

  it('two exports of a loop give the same pictures, after playing too', async () => {
    await fresh();
    const playing = await rig({ fire: 0.5 }, { loop: 12, playing: true });
    const film = await rig({ fire: 0.5 }, { loop: 12, quality: 'final' });
    const take = async () => {
      const out = [];
      for (let f = 0; f < 12; f++) out.push(Buffer.from((await film(f)).data));
      return out;
    };
    const first = await take();
    for (let f = 0; f < 14; f++) await playing(f % 12);
    const second = await take();
    expect(first.every((p, i) => p.equals(second[i]))).toBe(true);
  });

  // Mesa 25's software Vulkan (CI) crashed the whole process on the light beam at exactly this tilt: a lamp read in a loop some pixels had left.
  it('draws the light beam from under the floor', async () => {
    await fresh();
    const black = await (await rig({ background: 'studio', tilt: -14.4, beam: 0 }))(0);
    const lit = await (await rig({ background: 'studio', tilt: -14.4, beam: 0.8 }))(0);
    expect(mean(lit, 0, 1, 0, 1, 0)).toBeGreaterThan(mean(black, 0, 1, 0, 1, 0));
  });

  it('clearing the runs frees their memory', async () => {
    await fresh();
    const run = await rig({ fire: 0.5 });
    await run(0);
    const held = h.gpu.stats().totalBytes;
    clearGasRuns(h.gpu.device);
    expect(gasRunsOf(h.gpu.device)).toHaveLength(0);
    // the gas alone is several megabytes even at phone quality
    expect(held - h.gpu.stats().totalBytes).toBeGreaterThan(4_000_000);
  });
});
