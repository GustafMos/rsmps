/**
 * Feeds per Output (real Player, lavapipe GPU): `setNodeFeed` / `nodeFeedCanvas` render one Output into a steady canvas of its own
 * (a Display window), next to the program feed (the active Output) that Go live and the virtual camera use.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { GraphDoc, Host } from '../engine/types';
import { addNode, connect, createGraph, removeNodes } from '../engine/graph';
import { EvalGate } from './gate';
import { PlayerImpl } from './player';
import { ManualVisibility } from './visibility';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const g = globalThis as unknown as Record<string, unknown>;
const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };
beforeAll(() => {
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 4) as unknown as number;
  g.cancelAnimationFrame = (h: number) => clearTimeout(h as never);
});
afterAll(() => {
  g.requestAnimationFrame = saved.raf;
  g.cancelAnimationFrame = saved.caf;
});
afterEach(() => vi.unstubAllGlobals());

interface FakeCanvas {
  width: number;
  height: number;
  removed: boolean;
  style: { cssText: string };
  setAttribute(): void;
  remove(): void;
  getContext(kind: string): unknown;
}

async function setup() {
  const gpu = await testGpu();
  const canvases: FakeCanvas[] = [];
  vi.stubGlobal('navigator', { gpu: { getPreferredCanvasFormat: () => 'rgba8unorm' } });
  vi.stubGlobal('document', {
    body: { appendChild: () => undefined },
    createElement: () => {
      const c: FakeCanvas = {
        width: 300,
        height: 150,
        removed: false,
        style: { cssText: '' },
        setAttribute() {},
        remove() {
          c.removed = true;
        },
        getContext: () => ({
          configure() {},
          unconfigure() {},
          getCurrentTexture: () => gpu.device.createTexture({ size: [c.width, c.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING }),
        }),
      };
      canvases.push(c);
      return c;
    },
  });
  const registry = new Registry();
  registerBuiltins(registry);
  const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
  const engine = new Engine(gpu, registry, host);
  const gate = new EvalGate(engine);
  const evals: string[] = [];
  const evaluate = gate.evaluateHeld.bind(gate);
  gate.evaluateHeld = (req) => {
    evals.push(req.node);
    return evaluate(req);
  };
  const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
  const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
  const library = { version: 1, playing: false, assetAudio: async () => null };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined, visibility: new ManualVisibility(true) } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  // two pictures, two Outputs: A (noise) is the active Output, B (a shape) has its own frame
  const n = addNode(createGraph('feeds'), registry, 'noise', { x: 0, y: 0 }, {});
  const s = addNode(n.graph, registry, 'shape', { x: 0, y: 0 }, { kind: 'ellipse', width: 0.5, height: 0.5, fill: [1, 0, 0, 1] });
  const a = addNode(s.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  const b = addNode(a.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  let graph: GraphDoc = connect(b.graph, registry, { node: n.node.id, port: 'image' }, { node: a.node.id, port: 'image' });
  graph = connect(graph, registry, { node: s.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  graph.project = { ...graph.project, width: 320, height: 180, fps: 24, duration: 1, loop: true };
  player.setViewerTarget({ cssWidth: 160, cssHeight: 90, dpr: 1 });
  const view = (gr: GraphDoc, node: string | null = n.node.id) => player.setView({ graph: gr, node, item: 0, itemCount: 1, activeOutput: a.node.id });
  view(graph);
  await sleep(300);
  return { player, canvases, evals, graph, view, a: a.node.id, b: b.node.id, n: n.node.id, registry };
}

async function until(fn: () => boolean, ms = 20_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(40);
  }
  return fn();
}

describe('feeds per Output', () => {
  it('an Output renders into a canvas of its own, whatever the viewer shows; off = no canvas', async () => {
    const { player, canvases, evals, b } = await setup();
    expect(player.nodeFeedCanvas(b)).toBeNull();
    player.setNodeFeed(b, true, 'window', 160);
    const c = player.nodeFeedCanvas(b)!;
    expect(c).toBe(canvases[0]);
    expect(await until(() => c.width === 160)).toBe(true); // 320x180 frame at most 160 px on the long side
    expect(c.height).toBe(90);
    expect(evals).toContain(b);
    expect(player.nodeFeedCanvas(b)).toBe(c); // steady: always the same canvas
    expect(player.programCanvas()).toBeNull(); // the program feed is a different thing and stays off
    player.setNodeFeed(b, false, 'window');
    expect(player.nodeFeedCanvas(b)).toBeNull();
    expect((c as unknown as FakeCanvas).removed).toBe(true);
  });

  it('playing: a big feed that copies the viewer\'s picture is not held to the small viewer\'s size', async () => {
    const { player, graph, view, a } = await setup();
    view(graph, a); // the viewer shows the Output: its 160 px picture caps a 320x180 frame at half size while playing
    player.play();
    const state = () => player.getState().proxy;
    expect(await until(() => state() < 1)).toBe(true);
    const before = (player as unknown as { ctl: { ceiling: number } }).ctl.ceiling;
    expect(before).toBe(0.5);
    player.setNodeFeed(a, true, 'window', 960);
    expect((player as unknown as { ctl: { ceiling: number } }).ctl.ceiling).toBe(1);
    player.setNodeFeed(a, false, 'window');
    expect((player as unknown as { ctl: { ceiling: number } }).ctl.ceiling).toBe(0.5);
    player.pause();
  });

  it('a feed of another output of a node (Screen Wall: the wall picture) is its own feed, sized by the node, apart from the main one', async () => {
    const { player, graph, view, n, registry } = await setup();
    const w = addNode(graph, registry, 'screen-wall', { x: 0, y: 0 }, { aspect: 2, quality: '1280', fit: 'fill' });
    const g = connect(w.graph, registry, { node: n, port: 'image' }, { node: w.node.id, port: 'image' });
    g.project = { ...graph.project };
    view(g);
    player.setNodeFeed(w.node.id, true, 'wall:test', 1280, 'wall');
    const c = player.nodeFeedCanvas(w.node.id, 'wall')!;
    expect(c).toBeTruthy();
    expect(player.nodeFeedCanvas(w.node.id)).toBeNull(); // the main output has no feed
    expect(await until(() => c.width === 1280)).toBe(true);
    expect(c.height).toBe(640); // the wall's shape (2:1), not the project's 16:9
    player.setNodeFeed(w.node.id, true, 'main', 160);
    const m = player.nodeFeedCanvas(w.node.id)!;
    expect(m).not.toBe(c);
    player.setNodeFeed(w.node.id, false, 'wall:test', 1280, 'wall');
    expect(player.nodeFeedCanvas(w.node.id, 'wall')).toBeNull();
    expect(player.nodeFeedCanvas(w.node.id)).toBe(m); // stopping one leaves the other
    player.setNodeFeed(w.node.id, false, 'main');
  });

  it('counts holders: it stays on while any of them wants it', async () => {
    const { player, b } = await setup();
    player.setNodeFeed(b, true, 'window');
    player.setNodeFeed(b, true, 'other');
    const c = player.nodeFeedCanvas(b);
    player.setNodeFeed(b, false, 'window');
    expect(player.nodeFeedCanvas(b)).toBe(c);
    player.setNodeFeed(b, false, 'other');
    expect(player.nodeFeedCanvas(b)).toBeNull();
  });

  it('two Outputs, two feeds, two canvases; the program feed (active Output) is its own third', async () => {
    const { player, a, b } = await setup();
    player.setProgramFeed(true, 'stream', 64);
    player.setNodeFeed(a, true, 'window', 96);
    player.setNodeFeed(b, true, 'window', 128);
    const ca = player.nodeFeedCanvas(a)!;
    const cb = player.nodeFeedCanvas(b)!;
    const cp = player.programCanvas()!;
    expect(new Set([ca, cb, cp]).size).toBe(3);
    expect(await until(() => cp.width === 64 && ca.width === 96 && cb.width === 128)).toBe(true);
    player.setProgramFeed(false, 'stream');
    expect(player.programCanvas()).toBeNull();
    expect(player.nodeFeedCanvas(a)).toBe(ca); // Go live ending does not touch a Display window
  });

  it('the active Output in a feed and in the program feed is drawn once per frame, not twice', async () => {
    const { player, evals, a } = await setup();
    player.setProgramFeed(true, 'stream', 96);
    const cp = player.programCanvas()!;
    expect(await until(() => cp.width === 96)).toBe(true);
    player.setNodeFeed(a, true, 'window', 96);
    const ca = player.nodeFeedCanvas(a)!;
    expect(await until(() => ca.width === 96)).toBe(true); // it got the picture
    await sleep(200);
    const before = evals.filter((e) => e === a).length;
    for (let f = 1; f <= 5; f++) {
      player.seek(f / 24);
      await sleep(250);
    }
    const drawn = evals.filter((e) => e === a).length - before;
    expect(drawn).toBeGreaterThanOrEqual(5);
    expect(drawn).toBeLessThanOrEqual(6); // 10 would be two renders a frame
  });

  it('a feed whose Output is deleted stops itself', async () => {
    const { player, graph, view, b, registry } = await setup();
    player.setNodeFeed(b, true, 'window', 96);
    const c = player.nodeFeedCanvas(b)!;
    expect(await until(() => c.width === 96)).toBe(true);
    view(removeNodes(graph, registry, [b]));
    expect(await until(() => player.nodeFeedCanvas(b) === null)).toBe(true);
    expect((c as unknown as FakeCanvas).removed).toBe(true);
    player.setNodeFeed(b, false, 'window'); // harmless afterwards
  });
});

describe('Go live while the viewer shows the Output', () => {
  it('the stream gets its own size, not the small preview; off = the chosen quality again; other holders change nothing', async () => {
    const { player, graph, view, a } = await setup(); // 320x180, the viewer 160 px wide
    player.setProxy(0.25);
    view(graph, a);
    const width = () => player.getState().renderedSize?.width;
    expect(await until(() => width() === 80)).toBe(true);
    player.setProgramFeed(true, 'window', 320);
    const cp = player.programCanvas()!;
    expect(await until(() => cp.width === 80)).toBe(true);
    player.setProgramFeed(true, 'stream', 320);
    expect(await until(() => cp.width === 320 && width() === 320)).toBe(true);
    player.setProgramFeed(false, 'stream');
    player.seek(2 / 24); // a fresh frame (the one on show may stay sharp from the RAM cache)
    expect(await until(() => cp.width === 80 && width() === 80)).toBe(true);
    expect(player.getState().proxy).toBe(0.25);
    player.setProgramFeed(false, 'window');
  }, 60_000);

  it('never goes below the chosen quality, also while playing', async () => {
    const { player, graph, view, a } = await setup();
    player.setProxy(0.5);
    view(graph, a);
    player.setProgramFeed(true, 'stream', 80); // the stream needs less than what was chosen
    const cp = player.programCanvas()!;
    expect(await until(() => cp.width === 160)).toBe(true);
    player.play();
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      await sleep(50);
      seen.push(player.getState().proxy);
    }
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.5);
    player.pause();
    player.setProgramFeed(false, 'stream');
  }, 60_000);
});
