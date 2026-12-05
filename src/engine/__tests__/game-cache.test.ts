import { beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { Engine } from '../engine';
import type { Gpu } from '../gpu/gpu';
import { addNode, connect, createGraph, setParam } from '../graph';
import { registerBuiltins } from '../nodes';
import { RenderTally, testGpu } from '../testing';
import type { GraphDoc, Host } from '../types';

let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

function setup() {
  const registry = new Registry();
  registerBuiltins(registry);
  let rasters = 0;
  const host: Host = {
    assetInfo: () => null,
    assetFrame: async () => null,
    signal: () => 0, // nothing pressed
    rasterizeText: (o) => {
      rasters++;
      return { width: 40, height: 20, data: new Uint8ClampedArray(40 * 20 * 4).fill(255), ...{ text: o.text } };
    },
  };
  const engine = new Engine(gpu, registry, host);
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: 64, height: 36, fps: 60, duration: 10, loop: false };
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  const wire = (from: string, fp: string, to: string, tp: string) => {
    g = connect(g, registry, { node: from, port: fp }, { node: to, port: tp });
  };
  /** One frame like the player does it: the live nodes carry a new tick. */
  const frame = async (f: number, out: string, tick: number, live: string[] = []) => {
    const doc = { ...g, nodes: g.nodes.map((n) => (live.includes(n.id) ? { ...n, params: { ...n.params, liveTick: String(tick) } } : n)) };
    const res = await engine.evaluate({ graph: doc, node: out, seconds: f / 60, proxy: 1, quality: 'preview' });
    if (res.errors.size) throw new Error([...res.errors].join('; '));
    if (res.value && typeof res.value === 'object' && 'texture' in res.value) gpu.retain(res.value.texture);
    return res;
  };
  return { registry, engine, add, wire, frame, graph: () => g, edit: (id: string, k: string, v: unknown) => (g = setParam(g, id, k, v)), rasters: () => rasters };
}

describe('game frames: only what really changed renders', () => {
  it('a Controller with unchanged values (live, re-rendered every frame) leaves everything downstream cached', async () => {
    const t = setup();
    const ctl = t.add('game-controller');
    const score = t.add('score-text', { text: 'Lap {a}' });
    const sky = t.add('gradient');
    const hud = t.add('merge');
    t.wire(ctl, 'steer', score, 'a');
    t.wire(sky, 'image', hud, 'background');
    t.wire(score, 'image', hud, 'foreground');
    const tally = new RenderTally();
    for (let f = 0; f < 8; f++) tally.add(await t.frame(f, hud, f + 1, [ctl]));
    expect(tally.get(ctl)).toBe(8); // the live node reads again every frame
    expect(tally.get(score)).toBe(1);
    expect(tally.get(hud)).toBe(1);
    expect(tally.get(sky)).toBe(1);
    expect(t.rasters()).toBe(1);
  });

  it('Score Text: a number that changes without changing the words is a cache hit, new words are drawn once', async () => {
    const t = setup();
    const score = t.add('score-text', { text: 'Time {a} s', a: 3.001 });
    const tally = new RenderTally();
    tally.add(await t.frame(0, score, 1));
    t.edit(score, 'a', 3.002); // still "3"
    tally.add(await t.frame(1, score, 2));
    expect(tally.get(score)).toBe(1);
    t.edit(score, 'a', 4);
    tally.add(await t.frame(2, score, 3));
    tally.add(await t.frame(3, score, 4));
    expect(tally.get(score)).toBe(2);
    expect(t.rasters()).toBe(2);
  });
});
