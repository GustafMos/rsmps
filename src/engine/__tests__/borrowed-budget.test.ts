import { describe, expect, it } from 'vitest';
import { MemoryGovernor, type GovernorTargets } from '../../io/memory';
import { Engine } from '../engine';
import { addNode, connect, createGraph } from '../graph';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc } from '../types';

/**
 * A picture that needs more than the engine's share of the budget, but less than the budget: the memory governor lends the engine what
 * the others do not use (src/io/memory.ts), so nothing is drawn again. When the budget really cannot hold it, it says so.
 */

const MB = 1024 * 1024;
const SIZE = 1024; // 4 MB a picture
const LAYERS = 30;

let layerRenders = 0;
const layer: AnyNodeDef = {
  id: 'bb-layer',
  title: 'l',
  category: 'generate',
  description: 'static generator',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { v: { type: 'number', default: 0.5 } },
  render: (ctx) => {
    layerRenders++;
    return { image: ctx.gpu.pass({ size: { width: SIZE, height: SIZE, unit: 1 }, uniforms: { v: Number(ctx.params.v) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, 0.2, 0.3, 0.5); }' }) };
  },
};
const moving: AnyNodeDef = {
  id: 'bb-moving',
  title: 'm',
  category: 'generate',
  description: 'time-varying generator',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ size: { width: SIZE, height: SIZE, unit: 1 }, uniforms: { f: ctx.time.frame }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.f / 255.0, 0.1, 0.1, 1.0); }' }) }),
};

async function scene() {
  const t = await harness([layer, moving]);
  let g: GraphDoc = createGraph('b');
  g = { ...g, project: { ...g.project, width: SIZE, height: SIZE, fps: 10, duration: 1, loop: true } };
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  let top = add('bb-moving');
  for (let i = 0; i < LAYERS; i++) {
    const l = add('bb-layer', { v: (i + 1) / 20 });
    const m = add('merge');
    g = connect(g, t.registry, { node: top, port: 'image' }, { node: m, port: 'background' });
    g = connect(g, t.registry, { node: l, port: 'image' }, { node: m, port: 'foreground' });
    top = m;
  }
  const engine = new Engine(t.gpu, t.registry, t.engine.host);
  const targets: GovernorTargets = {
    gpu: t.gpu,
    exclusive: async (fn) => fn(),
    setEngineBudget: (b) => void (engine.cacheBudget = b),
    clearEngine: async () => engine.clear(),
    setPlayerBudget: () => undefined,
    dropPlayerFrames: () => undefined,
    setMediaBudget: () => undefined,
    dropMediaFrames: () => undefined,
    isPlaying: () => true,
    engineBytes: () => engine.cachedBytes,
    workingDrops: () => engine.workingDrops,
  };
  const play = async (frames: number, governor?: MemoryGovernor) => {
    for (let f = 0; f < frames; f++) {
      await engine.evaluate({ graph: g, node: top, seconds: (f % 10) / 10, playing: true });
      if (governor && f % 3 === 2) await governor.enforce();
    }
  };
  return { t, engine, targets, play };
}

describe('the engine borrows what the budget has left', () => {
  it('rebuilds nothing when the picture fits the budget but not the share', async () => {
    const { engine, targets, play } = await scene();
    // before: the share alone (25 % of 384 MB while playing) throws the layers out and draws them again
    engine.cacheBudget = 96 * MB;
    await play(5);
    layerRenders = 0;
    await play(10);
    const before = layerRenders;
    expect(before).toBeGreaterThan(LAYERS);

    engine.clear();
    const governor = new MemoryGovernor(targets, 384 * MB, null);
    governor.enter('playing');
    expect(engine.cacheBudget).toBeGreaterThan(96 * MB);
    await play(5, governor);
    layerRenders = 0;
    await play(10, governor);
    console.log(`layer renders over 10 pictures: ${before} at the share, ${layerRenders} with borrowing (budget ${Math.round(engine.cacheBudget / MB)} MB)`);
    expect(layerRenders).toBe(0);
    expect(governor.snapshot().full).toBe(false);
    engine.clear();
  });

  it('brings the allocation back under the budget when others take it, and reports a picture that does not fit', async () => {
    const { t, engine, targets, play } = await scene();
    const governor = new MemoryGovernor(targets, 384 * MB, null);
    governor.enter('playing');
    await play(6, governor);
    // another part takes 244 MB of the card
    const other = [0, 1].map(() => t.gpu.createTexture({ size: [4096, 8000], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING }));
    expect(t.gpu.allocatedBytes).toBeGreaterThan(384 * MB);
    await governor.enforce();
    expect(engine.cacheBudget).toBe(96 * MB); // the loan is called in
    await play(12, governor);
    await governor.enforce();
    console.log(`allocated after: ${Math.round(t.gpu.allocatedBytes / MB)} of 384 MB`);
    expect(t.gpu.allocatedBytes).toBeLessThanOrEqual(384 * MB);
    expect(governor.snapshot().full).toBe(true); // 244 MB + a 100 MB picture does not fit
    for (const tex of other) t.gpu.destroyTexture(tex);
    engine.clear();
  });
});
