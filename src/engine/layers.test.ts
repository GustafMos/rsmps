/**
 * Extra layers on a picture (ImageValue.layers), engine side: carry through `layers: 'keep'` nodes, drop everywhere else, texture lifetime
 * (the pool's own count through `texturesOf`), bytes counted once across cache entries, never in the RAM tier. GPU tests.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, createGraph } from './graph';
import { sameGeometry, withLayers, layersOf } from './lib/layers';
import { harness, type Harness } from './testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from './types';

let t: Harness;
let engine: Engine;
let produced: ImageValue[] = [];
let returned: ImageValue[] = [];

const host = { assetInfo: () => null, assetFrame: async () => null };

const SIDE = 16;

/** A picture with a depth layer; both textures come from the pool and are retained by the engine through texturesOf. */
const layerSource: AnyNodeDef = {
  id: 'test-layer-src',
  title: 'test layer src',
  category: 'input',
  description: 'test',
  inputs: {},
  outputs: { out: { type: 'image' } },
  params: { side: { type: 'number', default: SIDE, min: 1, max: 64 } },
  render: (ctx: any) => {
    const side = ctx.params.side as number;
    const img = ctx.gpu.alloc(side, side, 1);
    const depth = ctx.gpu.alloc(side, side, 1, 'rgba16float');
    const v = { ...img, layers: { depth: { texture: depth.texture, format: 'rgba16float' } }, spots: [{ item: 0, quad: [0, 0, 1, 0, 1, 1, 0, 1] }] } as ImageValue;
    produced.push(v);
    return { out: v };
  },
} as never;

/** Copies its input (a new picture, optionally of another size). `keep` makes it carry layers. */
const copyDef = (id: string, keep: boolean): AnyNodeDef =>
  ({
    id,
    title: id,
    category: 'color',
    description: 'test',
    inputs: { image: { type: 'image', required: true } },
    outputs: { image: { type: 'image' } },
    params: { scale: { type: 'number', default: 1, min: 0.1, max: 4 } },
    ...(keep ? { layers: 'keep' } : {}),
    limitable: false,
    render: (ctx: any) => {
      const src = ctx.in.image as ImageValue;
      const s = ctx.params.scale as number;
      const out = ctx.gpu.pass({ label: id, size: { width: Math.round(src.width * s), height: Math.round(src.height * s) }, textures: { t: src }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(t, smpNearest, uv, 0.0); }' }) as ImageValue;
      returned.push(out);
      return { image: out };
    },
  }) as never;

beforeAll(async () => {
  t = await harness([layerSource, copyDef('test-keep', true), copyDef('test-drop', false)]);
  engine = new Engine(t.gpu, t.registry, host);
});

interface Chain {
  graph: GraphDoc;
  ids: string[];
}
/** layer source -> steps... */
function chain(steps: { type: string; params?: Record<string, unknown>; bypass?: boolean }[], srcParams?: Record<string, unknown>): Chain {
  let graph = createGraph('layers');
  graph.project = { ...graph.project, width: SIDE, height: SIDE, referenceSide: SIDE };
  const s = addNode(graph, t.registry, 'test-layer-src', { x: 0, y: 0 }, srcParams);
  graph = s.graph;
  const ids = [s.node.id];
  let from = { node: s.node.id, port: 'out' };
  for (const st of steps) {
    const a = addNode(graph, t.registry, st.type, { x: 0, y: 0 }, st.params);
    graph = connect(a.graph, t.registry, from, { node: a.node.id, port: 'image' });
    if (st.bypass) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, bypass: true } : n)) };
    from = { node: a.node.id, port: 'image' };
    ids.push(a.node.id);
  }
  return { graph, ids };
}

const refsOf = (tex: GPUTexture): number => ((t.gpu as unknown as { refs: Map<GPUTexture, number> }).refs.get(tex) ?? 0);
const priv = (e: Engine) => e as unknown as { cache: Map<string, { key: string; bytes: number; outputs: Record<string, unknown>; renderMs: number }>; cacheBytes: number; releaseEntry(e: unknown): void; layerRefs: Map<unknown, number>; coldEligible(e: unknown): unknown; demote(e: unknown): boolean; tick: number };
const run = async (c: Chain, i = c.ids.length - 1, opts: { proxy?: number } = {}) => {
  const r = await engine.evaluate({ graph: c.graph, node: c.ids[i], port: i === 0 ? 'out' : 'image', proxy: opts.proxy });
  expect(r.errors.size).toBe(0);
  return r.value as ImageValue;
};

describe('layer helpers', () => {
  it('withLayers builds a new value and drops the key when empty', () => {
    const base = { kind: 'image', texture: {} as GPUTexture, width: 2, height: 2, unit: 1 } as ImageValue;
    const layer = { texture: {} as GPUTexture, format: 'rgba16float' as GPUTextureFormat };
    const a = withLayers(base, { depth: layer });
    expect(a).not.toBe(base);
    expect(base.layers).toBeUndefined();
    expect(layersOf(a).depth).toBe(layer);
    const b = withLayers(a, {});
    expect('layers' in b).toBe(false);
    expect(layersOf(b)).toEqual({});
    expect(sameGeometry(base, { ...base })).toBe(true);
    expect(sameGeometry(base, { ...base, cell: 4 })).toBe(false);
    expect(sameGeometry(base, { ...base, width: 3 })).toBe(false);
  });
});

describe('carry', () => {
  it('a keep node carries the same layer texture, without writing onto what the node returned', async () => {
    produced = [];
    returned = [];
    engine.clear();
    const c = chain([{ type: 'test-keep' }]);
    const out = await run(c);
    expect(out.layers?.depth?.texture).toBe(produced[0].layers!.depth!.texture);
    expect(out.layers?.depth?.format).toBe('rgba16float');
    expect(out).not.toBe(returned[0]);
    expect(returned[0].layers).toBeUndefined();
    expect(out.texture).toBe(returned[0].texture);
  });

  it('clickable spots travel like layers: through a keep node, not through one that drops them', async () => {
    engine.clear();
    expect((await run(chain([{ type: 'test-keep' }]))).spots).toHaveLength(1);
    engine.clear();
    expect((await run(chain([{ type: 'test-drop' }]))).spots).toBeUndefined();
  });

  it('a chain of keep nodes keeps the layer to the end, and a real colour node (Exposure) keeps it too', async () => {
    produced = [];
    engine.clear();
    const c = chain([{ type: 'test-keep' }, { type: 'exposure', params: { stops: 1 } }, { type: 'test-keep' }]);
    const out = await run(c);
    expect(out.layers?.depth?.texture).toBe(produced[0].layers!.depth!.texture);
  });

  it('a node that is not keep drops the layers', async () => {
    engine.clear();
    expect(layersOf(await run(chain([{ type: 'test-drop' }]))).depth).toBeUndefined();
    expect('layers' in (await run(chain([{ type: 'test-drop' }])))).toBe(false);
    // Blur is a real node without keep
    expect('layers' in (await run(chain([{ type: 'blur', params: { radius: 2 } }])))).toBe(false);
  });

  it('layers do not come back after a dropping node', async () => {
    engine.clear();
    const out = await run(chain([{ type: 'test-drop' }, { type: 'test-keep' }]));
    expect(out.layers).toBeUndefined();
  });

  it('a keep node whose output size differs drops the layers', async () => {
    engine.clear();
    const out = await run(chain([{ type: 'test-keep', params: { scale: 0.5 } }]));
    expect(out.width).toBe(SIDE / 2);
    expect(out.layers).toBeUndefined();
  });

  it('a bypassed node passes the input value, layers included', async () => {
    produced = [];
    engine.clear();
    const out = await run(chain([{ type: 'test-drop', bypass: true }]));
    expect(out.layers?.depth?.texture).toBe(produced[0].layers!.depth!.texture);
  });

  it('layers follow the proxy size of the evaluation like the picture', async () => {
    engine.clear();
    const c = chain([{ type: 'test-keep' }], { side: 32 });
    const out = await run(c, 1, { proxy: 0.5 });
    expect(out.layers?.depth).toBeDefined();
    expect(out.layers!.depth!.texture.width).toBe(out.width);
    expect(out.layers!.depth!.texture.height).toBe(out.height);
  });

  it('Only affect on a keep node still carries (the mixed result is a new pass output)', async () => {
    produced = [];
    engine.clear();
    const out = await run(chain([{ type: 'exposure', params: { stops: 1, onlyR: false } }]));
    expect(out.layers?.depth?.texture).toBe(produced[0].layers!.depth!.texture);
  });
});

describe('lifetime', () => {
  it('the layer is held while any entry holds it, and is free and reusable after the cache is cleared', async () => {
    produced = [];
    engine.clear();
    const c = chain([{ type: 'test-keep' }, { type: 'test-keep' }]);
    await run(c);
    const depth = produced[0].layers!.depth!.texture;
    // source entry + two keep entries
    expect(refsOf(depth)).toBe(3);
    // while held, the pool never hands it out
    for (let i = 0; i < 6; i++) {
      t.gpu.begin('probe');
      const probe = t.gpu.alloc(SIDE, SIDE, 1, 'rgba16float');
      expect(probe.texture).not.toBe(depth);
      t.gpu.end();
    }
    engine.clear();
    expect(refsOf(depth)).toBe(0);
    t.gpu.begin('probe');
    const again = t.gpu.alloc(SIDE, SIDE, 1, 'rgba16float');
    t.gpu.retain(again.texture);
    expect(again.texture).toBe(depth); // recycled into the pool, and reusable
    t.gpu.release(again.texture);
    t.gpu.end();
  });

  it('dropping entries one by one lowers the count one by one, to 0 at the last', async () => {
    produced = [];
    engine.clear();
    const c = chain([{ type: 'test-keep' }, { type: 'test-keep' }, { type: 'test-keep' }]);
    await run(c);
    const depth = produced[0].layers!.depth!.texture;
    const p = priv(engine);
    const entries = [...p.cache.values()];
    expect(refsOf(depth)).toBe(entries.length);
    let left = entries.length;
    for (const e of entries) {
      p.cache.delete(e.key);
      p.cacheBytes -= e.bytes;
      p.releaseEntry(e);
      left--;
      expect(refsOf(depth)).toBe(left);
      expect(p.cacheBytes).toBeGreaterThanOrEqual(0);
    }
    expect(p.cacheBytes).toBe(0);
    expect(p.layerRefs.size).toBe(0);
  });
});

describe('bytes', () => {
  it('a chain of keep nodes counts the shared layer once, and the bytes go with the last entry', async () => {
    produced = [];
    engine.clear();
    const c = chain([{ type: 'test-keep' }, { type: 'test-keep' }, { type: 'test-keep' }]);
    await run(c);
    const p = priv(engine);
    const own = SIDE * SIDE * 4;
    const layer = SIDE * SIDE * 8; // rgba16float
    expect(p.cache.size).toBe(4);
    expect(p.cacheBytes).toBe(4 * own + layer);
    const entries = [...p.cache.values()];
    let expected = p.cacheBytes;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      p.cache.delete(e.key);
      p.cacheBytes -= e.bytes;
      p.releaseEntry(e);
      expected -= own + (i === entries.length - 1 ? layer : 0);
      expect(p.cacheBytes).toBe(expected);
    }
    expect(p.cacheBytes).toBe(0);
  });

  it('real eviction ends at zero bytes', async () => {
    engine.clear();
    await run(chain([{ type: 'test-keep' }, { type: 'test-keep' }]));
    const p = priv(engine);
    const budget = engine.cacheBudget;
    engine.cacheBudget = 0;
    (engine as unknown as { evict(): void }).evict();
    engine.cacheBudget = budget;
    expect(p.cache.size).toBe(0);
    expect(p.cacheBytes).toBe(0);
    expect(p.layerRefs.size).toBe(0);
  });
});

describe('RAM tier', () => {
  it('an entry whose picture has layers is never demoted; the same picture without layers is eligible', async () => {
    engine.clear();
    engine.setColdStore({ put: () => true, get: async () => null, delete: () => undefined, has: () => false }, { minRenderMs: 0 });
    try {
      const p = priv(engine);
      await run(chain([{ type: 'test-keep' }]));
      const withL = [...p.cache.values()].filter((e) => Object.values(e.outputs).some((v) => (v as ImageValue)?.layers));
      expect(withL.length).toBe(2);
      for (const e of withL) {
        e.renderMs = 1e6;
        expect(p.coldEligible(e)).toBeNull();
        expect(p.demote(e)).toBe(false);
      }
      const bare = await run(chain([{ type: 'test-drop' }]));
      const entry = [...p.cache.values()].find((e) => Object.values(e.outputs).includes(bare))!;
      entry.renderMs = 1e6;
      expect(p.coldEligible(entry)).not.toBeNull();
    } finally {
      engine.setColdStore(null);
      engine.clear();
    }
  });

  it('a live history counts a layer in its own share, and gives it all back when dropped', async () => {
    engine.clear();
    const c = chain([]);
    const v = await run(c, 0);
    const e = engine as unknown as { liveWanted: Map<string, unknown>; rootFrame: number; liveBytes: number; cacheBytes: number; liveRecord(rk: string, scope: unknown, r: unknown): void; dropAllLive(): void; layerRefs: Map<unknown, number> };
    const before = { live: e.liveBytes, cache: e.cacheBytes };
    e.liveWanted.set('test-ring', { depth: 4, prevDepth: 0, tick: 0 });
    e.rootFrame = 0;
    engine.playbackHistory = 'nearest'; // the stand-in scope below has no graph tables for the exact-frame stamp
    e.liveRecord('test-ring', { frame: 0, graph: c.graph, nodes: new Map() }, { key: 'k-live', outputs: { out: v }, tv: true });
    const picture = SIDE * SIDE * 4;
    const depth = SIDE * SIDE * 8;
    expect(e.liveBytes - before.live).toBe(picture + depth); // the share sees the layer
    expect(e.cacheBytes - before.cache).toBe(picture); // the layer is already counted once through the cache entry that holds it
    engine.playbackHistory = 'exact';
    e.dropAllLive();
    expect(e.liveBytes).toBe(0);
    expect(e.cacheBytes).toBe(before.cache);
    engine.clear();
    expect(e.cacheBytes).toBe(0);
    expect(e.layerRefs.size).toBe(0);
    expect(refsOf(v.layers!.depth!.texture)).toBe(0);
  });
});
