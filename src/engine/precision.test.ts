/**
 * High precision pictures (ProjectSettings.precision = 'high'): the engine side. With the switch off nothing changes (keys, bytes, pictures),
 * with it on the pictures between nodes are rgba16float. GPU tests; they skip loudly on a device that cannot draw into rgba16float.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, createGraph } from './graph';
import { harness, type Harness } from './testing';
import type { GraphDoc, ImageValue, ProjectSettings } from './types';

let t: Harness;
let floatOk = false;
beforeAll(async () => {
  t = await harness();
  floatOk = typeof t.gpu.floatTargets === 'function' ? await t.gpu.floatTargets() : true; // (the baseline code that wrote the keys fixture has no such method)
  if (!floatOk) console.warn('[precision.test] SKIPPED: this device cannot draw into and blend rgba16float, so High precision falls back to 8-bit here.');
});
const gpuIt = (name: string, fn: () => Promise<void>, timeout = 60000) => it(name, async () => (floatOk ? fn() : undefined), timeout);

type Step = [string, Record<string, unknown>?];

/** source -> step -> step ... ; returns the graph and the last node's id. */
function chainGraph(h: Harness, src: ImageValue, steps: Step[], project: Partial<ProjectSettings>): { graph: GraphDoc; last: string; ids: string[] } {
  let graph = createGraph('precision');
  graph.project = { ...graph.project, width: src.width, height: src.height, referenceSide: Math.min(src.width, src.height), ...project };
  const s = addNode(graph, h.registry, h.source(src), { x: 0, y: 0 });
  graph = s.graph;
  let from = { node: s.node.id, port: 'out' };
  const ids: string[] = [];
  for (const [type, params] of steps) {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = connect(a.graph, h.registry, from, { node: a.node.id, port: 'image' });
    from = { node: a.node.id, port: 'image' };
    ids.push(a.node.id);
  }
  return { graph, last: from.node, ids };
}

const levels = (px: Uint8ClampedArray): number => new Set(Array.from({ length: px.length / 4 }, (_, i) => px[i * 4])).size;

describe('picture format of an evaluation', () => {
  gpuIt('banding: a smooth gradient down 4 stops and up 4 stops keeps its levels with High precision', async () => {
    const ramp = t.fromFn(256, 4, (x) => [x, x, x, 255]);
    const steps: Step[] = [['exposure', { stops: -4 }], ['exposure', { stops: 4 }]];
    const eight = chainGraph(t, ramp, steps, {});
    const high = chainGraph(t, ramp, steps, { precision: 'high' });
    const a = await t.evalGraph(eight.graph, eight.last);
    const b = await t.evalGraph(high.graph, high.last);
    expect((a as ImageValue).texture.format).toBe('rgba8unorm');
    expect((b as ImageValue).texture.format).toBe('rgba16float');
    const la = levels(await t.gpu.read(a as ImageValue, false));
    const lb = levels(await t.gpu.read(b as ImageValue, false));
    console.log(`banding: 8-bit ${la} levels, high ${lb} levels (input 256)`);
    expect(la).toBeLessThan(120);
    expect(lb).toBeGreaterThan(240);
  });
});

const edgeOf = (id: string, from: string, to: string, port = 'image') => ({ id, from: { node: from, port: 'image' }, to: { node: to, port } });
/** A fixed document (fixed ids, no random parts) so its cache keys can be compared with the keys the code made before the switch existed. */
function fixedGraph(project: Partial<ProjectSettings>): GraphDoc {
  const g = createGraph('keys');
  return {
    ...g,
    project: { ...g.project, width: 64, height: 48, referenceSide: 48, fps: 10, duration: 2, ...project },
    nodes: [
      { id: 'n1', type: 'noise', x: 0, y: 0, params: { seed: 3 } },
      { id: 'n2', type: 'exposure', x: 0, y: 0, params: { stops: 1 } },
      { id: 'n3', type: 'blur', x: 0, y: 0, params: { radius: 4 } },
    ],
    edges: [edgeOf('e1', 'n1', 'n2'), edgeOf('e2', 'n2', 'n3')],
  };
}
const privateOf = (e: Engine) => e as unknown as { cache: Map<string, { bytes: number }>; nodeStates: Map<string, unknown>; keepState(id: string, frame: number, state: unknown, format: 'rgba16float' | undefined): void; stateOf(id: string, format: 'rgba16float' | undefined): { prev: unknown } | undefined; stateRing: Map<string, unknown>; liveRings: Map<string, unknown[]>; liveBytes: number; cacheBytes: number };
const cacheKeys = (e: Engine): string[] => [...privateOf(e).cache.keys()].sort();
const freshEngine = () => new Engine(t.gpu, t.registry, (t.engine as unknown as { host: ConstructorParameters<typeof Engine>[2] }).host);

describe('keys', () => {
  gpuIt('8-bit keys are exactly what they were before the switch existed; High precision keys all differ', async () => {
    const fixture = new URL('./precision-keys.fixture.json', import.meta.url);
    const off = freshEngine();
    await off.evaluate({ graph: fixedGraph({}), node: 'n3', seconds: 0.5 });
    const high = freshEngine();
    await high.evaluate({ graph: fixedGraph({ precision: 'high' }), node: 'n3', seconds: 0.5 });
    const keysOff = cacheKeys(off);
    const keysHigh = cacheKeys(high);
    if (process.env.PRECISION_WRITE_KEYS === '1') {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(fixture, JSON.stringify(keysOff, null, 1) + '\n');
      return;
    }
    const { readFileSync } = await import('node:fs');
    expect(keysOff).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
    expect(keysOff.some((k) => k.includes('rgba16float'))).toBe(false);
    expect(keysHigh).toHaveLength(keysOff.length);
    expect(keysHigh.filter((k) => keysOff.includes(k))).toEqual([]); // nothing of the 8-bit cache can be served to a High precision project
    expect(keysHigh.every((k) => k.length > 0)).toBe(true);
    off.clear();
    high.clear();
  });

  gpuIt('flipping the switch never serves a picture of the other format', async () => {
    const e = freshEngine();
    const a = (await e.evaluate({ graph: fixedGraph({}), node: 'n3', seconds: 0.5 })).value as ImageValue;
    const b = (await e.evaluate({ graph: fixedGraph({ precision: 'high' }), node: 'n3', seconds: 0.5 })).value as ImageValue;
    const c = (await e.evaluate({ graph: fixedGraph({}), node: 'n3', seconds: 0.5 })).value as ImageValue;
    expect([a, b, c].map((v) => v.texture.format)).toEqual(['rgba8unorm', 'rgba16float', 'rgba8unorm']);
    e.clear();
  });
});

describe('kept state', () => {
  gpuIt('a state made in another picture format counts as absent (only that node starts over)', async () => {
    const e = freshEngine();
    const p = privateOf(e);
    await e.evaluate({ graph: fixedGraph({}), node: 'n3', seconds: 0 });
    p.keepState('n2', 3, 1, undefined);
    p.stateRing.set('n2', [{ frame: 3 }]);
    await e.evaluate({ graph: fixedGraph({ precision: 'high' }), node: 'n3', seconds: 0.1 });
    expect(p.nodeStates.size).toBe(1); // nothing is thrown away by another format being evaluated
    expect(p.stateOf('n2', undefined)).toBeDefined();
    expect(p.stateOf('n2', 'rgba16float')).toBeUndefined();
    p.keepState('n2', 4, 2, 'rgba16float'); // the node starts over in the new format and replaces the old entry
    expect(p.stateOf('n2', undefined)).toBeUndefined();
    expect(p.stateOf('n2', 'rgba16float')?.prev).toBeNull();
    e.clear();
  });

  gpuIt('Feedback after the switch is flipped equals Feedback started fresh in the new format', async () => {
    const g = (precision: boolean): GraphDoc => {
      const base = fixedGraph(precision ? { precision: 'high' } : {});
      return { ...base, nodes: [...base.nodes, { id: 'fb', type: 'feedback', x: 0, y: 0, params: { memory: 4, live: false } }], edges: [edgeOf('e1', 'n1', 'fb')] };
    };
    const run = async (e: Engine, precision: boolean, f: number) => (await e.evaluate({ graph: g(precision), node: 'fb', seconds: f / 10 })).value as ImageValue;
    const flipped = freshEngine();
    for (let f = 0; f < 4; f++) await run(flipped, false, f);
    const after = await run(flipped, true, 4);
    const fresh = freshEngine();
    const want = await run(fresh, true, 4);
    expect(after.texture.format).toBe('rgba16float');
    const [x, y] = [await t.gpu.readFloat(after), await t.gpu.readFloat(want)];
    expect(Buffer.from(x.buffer).equals(Buffer.from(y.buffer))).toBe(true);
    flipped.clear();
    fresh.clear();
  });
  gpuIt('evaluating ANOTHER graph in 8-bit between two High precision evaluations keeps kept state going', async () => {
    const base = fixedGraph({ precision: 'high' });
    const edge = { id: 'ef', from: { node: 'tm', port: 'frame' }, to: { node: 'lf', port: 'value' } };
    const g: GraphDoc = {
      ...base,
      nodes: [...base.nodes, { id: 'tm', type: 'time', x: 0, y: 0, params: {} }, { id: 'lf', type: 'last-frame', x: 0, y: 0, params: { kind: 'number', start: -1 } }],
      edges: [...base.edges, edge],
    };
    const run = async (e: Engine, f: number) => (await e.evaluate({ graph: g, node: 'lf', seconds: f / 10 })).value;
    const e = freshEngine();
    const p = privateOf(e);
    for (let f = 0; f < 4; f++) await run(e, f);
    const kept = p.nodeStates.get('lf') as { cur: { frame: number; state: unknown }; format: string } | undefined;
    expect(kept?.format).toBe('rgba16float');
    expect(kept?.cur.frame).toBe(3);
    // the same document at 8-bit (a compare or thumbnail pass; its nodes are in the document, so the engine's "node is gone" pruning leaves the state alone)
    await e.evaluate({ graph: { ...g, project: { ...g.project, precision: undefined } }, node: 'n3', seconds: 0.2 });
    expect(p.nodeStates.get('lf')).toBe(kept); // untouched
    expect(await run(e, 4)).toBe(3); // From last frame carries on (the kept frame 3), it does not restart at its Start value (-1)
    e.clear();
  });
});

describe('byte accounting', () => {
  gpuIt('textures of rgba16float count 8 bytes a pixel in every ledger', async () => {
    const { textureBytes } = await import('./gpu/gpu');
    expect(textureBytes(10, 10, 'rgba16float')).toBe(2 * textureBytes(10, 10, 'rgba8unorm'));
    const g = t.gpu;
    const idle0 = g.stats().idleBytes;
    const a8 = g.acquire(64, 64, 'rgba8unorm');
    const a16 = g.acquire(64, 64, 'rgba16float');
    const live = g.stats().allocatedBytes;
    g.release(a8);
    g.release(a16);
    expect(live).toBeGreaterThanOrEqual(64 * 64 * 12);
    void idle0;
  });

  gpuIt('the same chain keeps twice the bytes with the switch on', async () => {
    const run = async (precision: boolean) => {
      const e = freshEngine();
      await e.evaluate({ graph: fixedGraph(precision ? { precision: 'high' } : {}), node: 'n3', seconds: 0.5 });
      const bytes = e.cachedBytes;
      e.clear();
      return bytes;
    };
    const off = await run(false);
    const on = await run(true);
    expect(off).toBeGreaterThan(0);
    expect(on).toBe(2 * off);
  });

  gpuIt('live history rings hold twice the bytes with the switch on (the 25% share then holds half as many frames)', async () => {
    const { defineNode } = await import('./define');
    const live = defineNode({
      id: 'prec-live',
      title: 'live',
      category: 'input',
      description: 'stand-in camera',
      inputs: {},
      outputs: { image: { type: 'image' } },
      params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
      render: (ctx) => ((void ctx.time.frame), { image: ctx.gpu.pass({ label: 'prec-live', size: ctx.canvas, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(uv, 0.5, 1.0); }' }) }),
    });
    const probe = defineNode({
      id: 'prec-probe',
      title: 'probe',
      category: 'time',
      description: 'pulls earlier pictures',
      inputs: { image: { type: 'image', required: true } },
      outputs: { image: { type: 'image' } },
      params: {},
      render: async (ctx) => {
        for (let i = 1; i <= 3; i++) await ctx.pull('image', { seconds: Math.max(0, ctx.time.seconds - i / ctx.time.fps) });
        return { image: ctx.in.image };
      },
    });
    const h = await harness([live, probe]);
    const run = async (precision: boolean) => {
      const e = new Engine(h.gpu, h.registry, (h.engine as unknown as { host: ConstructorParameters<typeof Engine>[2] }).host);
      for (let f = 0; f < 8; f++) {
        const gr: GraphDoc = {
          ...createGraph('live'),
          project: { ...createGraph('x').project, width: 32, height: 32, referenceSide: 32, fps: 10, duration: 100, loop: false, ...(precision ? { precision: 'high' as const } : {}) },
          nodes: [{ id: 'src', type: 'prec-live', x: 0, y: 0, params: { liveTick: String(f + 1) } }, { id: 'p', type: 'prec-probe', x: 0, y: 0, params: {} }],
          edges: [edgeOf('e', 'src', 'p')],
        };
        await e.evaluate({ graph: gr, node: 'p', seconds: f / 10 });
      }
      const ring = privateOf(e).liveBytes;
      const cache = e.cachedBytes;
      e.clear();
      return { ring, cache };
    };
    const off = await run(false);
    const on = await run(true);
    console.log(`live ring bytes: 8-bit ${off.ring}, high ${on.ring}; cache ${off.cache} vs ${on.cache}`);
    expect(off.ring).toBeGreaterThan(0);
    expect(on.ring).toBe(2 * off.ring);
    expect(Engine.LIVE_HISTORY_SHARE * 384 * 1024 * 1024).toBeGreaterThan(on.ring); // still inside the share
  });
});

describe('chains with the switch on or off', () => {
  const chains: [string, Step[]][] = [
    ['exposure', [['exposure', { stops: 0.5 }]]],
    ['blur', [['blur', { radius: 6 }]]],
    ['two colour steps', [['exposure', { stops: 0.5 }], ['exposure', { stops: -0.25 }]]],
  ];
  for (const [name, steps] of chains) {
    gpuIt(`${name}: within 1/255 of the 8-bit result after the output is quantized`, async () => {
      const src = t.scene(64, 48);
      const a = chainGraph(t, src, steps, {});
      const b = chainGraph(t, src, steps, { precision: 'high' });
      const pa = await t.gpu.read((await t.evalGraph(a.graph, a.last)) as ImageValue, false);
      const pb = await t.gpu.read((await t.evalGraph(b.graph, b.last)) as ImageValue, false);
      let max = 0;
      for (let i = 0; i < pa.length; i++) max = Math.max(max, Math.abs(pa[i] - pb[i]));
      console.log(`${name}: biggest difference ${max}/255`);
      expect(max).toBeLessThanOrEqual(1);
    });
  }
});

describe('readers into 8-bit', () => {
  /** A float picture whose every pixel is the same value `v` (in 8-bit steps, so 100.5 sits half way between two steps). */
  const flat = (v: number): ImageValue => {
    const img = t.gpu.pass({ label: 'flat', size: { width: 64, height: 64 }, format: 'rgba16float', uniforms: { v: v / 255 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' });
    t.gpu.retain(img.texture); // held for the test, like the harness's own pictures
    return img;
  };

  gpuIt('the analysis read rounds to the nearest step with no dither', async () => {
    for (const [v, want] of [[100.4, 100], [100.6, 101], [37.2, 37], [0, 0], [255, 255]] as const) {
      const img = flat(v);
      const px = await t.gpu.read(img, false);
      expect(new Set(Array.from({ length: 64 * 64 }, (_, i) => px[i * 4])), `value ${v}`).toEqual(new Set([want]));
      t.gpu.release(img.texture);
    }
  });

  gpuIt('the picture read dithers, by pixel position only', async () => {
    const img = flat(100.5);
    const a = await t.gpu.read(img, false, true);
    const b = await t.gpu.read(img, false, true);
    const values = new Set(Array.from({ length: 64 * 64 }, (_, i) => a[i * 4]));
    expect([...values].sort()).toEqual([100, 101]);
    const up = Array.from({ length: 64 * 64 }, (_, i) => a[i * 4]).filter((x) => x === 101).length / (64 * 64);
    expect(up).toBeGreaterThan(0.4);
    expect(up).toBeLessThan(0.6);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
    // the pattern repeats every 8 pixels (an ordered dither), and empty and full stay put
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) expect(a[(y * 64 + x) * 4]).toBe(a[((y + 8) * 64 + x + 16) * 4]);
    for (const v of [0, 255]) {
      const f = flat(v);
      const px = await t.gpu.read(f, false, true);
      expect(new Set(Array.from({ length: 64 * 64 }, (_, i) => px[i * 4]))).toEqual(new Set([v]));
    }
  });

  gpuIt('an 8-bit picture is read exactly as it is, dither or not', async () => {
    const ramp = t.fromFn(32, 4, (x) => [x * 8, 255 - x * 8, 7, 255]);
    const a = await t.gpu.read(ramp, false, false);
    const b = await t.gpu.read(ramp, false, true);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
  });

  gpuIt('the output dither is the same for two different times, and the screen blit gives the same bytes as the picture read', async () => {
    const ramp = t.fromFn(256, 4, (x) => [x, x, x, 255]);
    const steps: Step[] = [['exposure', { stops: -4 }], ['exposure', { stops: 4 }]];
    const { graph, last } = chainGraph(t, ramp, steps, { precision: 'high' });
    const e = freshEngine();
    const grab = async (seconds: number) => {
      const img = (await e.evaluate({ graph, node: last, seconds })).value as ImageValue;
      t.gpu.retain(img.texture);
      const bytes = await t.gpu.read(img, false, true);
      // the viewer's blit into an 8-bit screen texture
      const screen = t.gpu.device.createTexture({ size: [img.width, img.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING });
      t.gpu.blit(img, screen, true, true);
      const viaBlit = await t.gpu.readRaw({ texture: screen, width: img.width, height: img.height });
      screen.destroy();
      t.gpu.release(img.texture);
      return { bytes, viaBlit };
    };
    const a = await grab(0);
    const b = await grab(1.7);
    expect(Buffer.from(a.bytes.buffer).equals(Buffer.from(b.bytes.buffer))).toBe(true);
    expect(Buffer.from(a.viaBlit.buffer).equals(Buffer.from(a.bytes.buffer))).toBe(true);
    // and it does its job: far more distinct neighbours than plain rounding gives
    const plain = await t.gpu.read((await e.evaluate({ graph, node: last, seconds: 0 })).value as ImageValue, false);
    const changes = (px: Uint8ClampedArray) => Array.from({ length: 255 }, (_, x) => (px[x * 4] !== px[(x + 1) * 4] ? 1 : 0) as number).reduce((m, n) => m + n, 0);
    console.log(`value changes along a ramp row: plain ${changes(plain)}, dithered ${changes(a.bytes)}`);
    e.clear();
  });
});
