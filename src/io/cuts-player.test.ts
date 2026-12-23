/**
 * Cuts and the loop wrap (real Player, lavapipe GPU): the next clip's first frame is asked for once per cut and pass, the audio is told
 * where the clock is at a wrap (not sent back to a frame), and which of a file's two readers decodes a time.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { addNode, connect, createGraph } from '../engine/graph';
import { EvalGate } from './gate';
import { pickReader } from './library';
import { PlayerImpl } from './player';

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

describe('which reader decodes a time', () => {
  it('the one that can go on to it without a seek, else the main one', () => {
    expect(pickReader([null], 3)).toBe(0);
    expect(pickReader([9, 3], 3.2)).toBe(1);
    expect(pickReader([3, 9], 3.2)).toBe(0);
    expect(pickReader([2.5, 3], 3.2)).toBe(1); // both can: the nearer one
    expect(pickReader([9, 3], 5)).toBe(0); // neither: the main one seeks
    expect(pickReader([null, 3], 3)).toBe(1);
  });
});

describe('playing a timeline', () => {
  it('asks for each clip once per pass, two seconds ahead, and syncs the sound at the wrap', async () => {
    const gpu = await testGpu();
    const registry = new Registry();
    registerBuiltins(registry);
    const info = { id: 'x', name: 'x', kind: 'video', width: 64, height: 64, duration: 10, fps: 24 };
    const host: Host = { assetInfo: () => info as never, assetFrame: async () => null, signal: () => 0 };
    const gate = new EvalGate(new Engine(gpu, registry, host));
    const asked: { at: number; asset: string; seconds: number }[] = [];
    const transports: { seconds: number; sync?: boolean; playing: boolean }[] = [];
    const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport: (s: never) => void transports.push(s), setVolume() {}, start: () => sleep(120), stop() {}, meter: () => null };
    const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
    const library = {
      version: 1,
      playing: false,
      assetInfo: () => info,
      assetAudio: async () => null,
      prepareFrame: async (asset: string, seconds: number) => void asked.push({ at: performance.now(), asset, seconds }),
    };
    const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, visibility: null } as never);
    const inner = player as unknown as { canvas: unknown; ctx: unknown };
    const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    inner.canvas = { width: 0, height: 0, style: {} };
    inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
    const clip = (k: number, source: number, start: number, inn: number) => ({ id: 'c' + k, kind: 'video', source, track: 0, start, in: inn, duration: 1.5 });
    const a = addNode(createGraph('cuts'), registry, 'media-in', { x: 0, y: 0 }, { assets: ['x'] });
    const t = addNode(a.graph, registry, 'media-timeline', { x: 0, y: 0 }, { edit: { clips: [clip(0, 0, 0, 2), clip(1, 0, 1.5, 7)] } });
    const o = addNode(t.graph, registry, 'image-out', { x: 0, y: 0 }, {});
    let graph = connect(o.graph, registry, { node: a.node.id, port: 'image' }, { node: t.node.id, port: 'clips' });
    graph = connect(graph, registry, { node: t.node.id, port: 'image' }, { node: o.node.id, port: 'image' });
    graph.project = { ...graph.project, width: 64, height: 64, fps: 24, duration: 3, loop: true };
    player.setView({ graph, node: o.node.id, item: 0, itemCount: 1 });
    await sleep(200);
    expect(asked).toEqual([]); // paused: nothing is prepared
    const start = performance.now();
    player.play();
    await sleep(6600);
    player.pause();
    // the second clip (shows at 1.5 s) at once, 2.5 s and 5.5 s; the first (for the loop wrap) at 1 s and 4 s
    expect(asked.map((x) => x.seconds)).toEqual([7, 2, 7, 2, 7]);
    asked.forEach((x, i) => expect((x.at - start) / 1000).toBeCloseTo(Math.max(0, i * 1.5 - 0.5), 0));
    const wraps = transports.filter((s) => s.sync);
    expect(wraps.length).toBe(2);
    for (const w of wraps) {
      expect(w.playing).toBe(true);
      expect(w.seconds).toBeGreaterThanOrEqual(0);
      expect(w.seconds).toBeLessThan(0.3);
      expect(w.seconds * 24).not.toBe(Math.round(w.seconds * 24)); // the clock's own time, not a frame
    }
    // sound that takes a moment to start joins where the picture is by then, not where Play was pressed
    transports.length = 0;
    player.seek(1);
    (player as unknown as { audioNeeded: boolean }).audioNeeded = true;
    player.play();
    await sleep(300);
    player.pause();
    const joined = transports.find((s) => s.playing && s.seconds > 1);
    expect(joined?.sync).toBeUndefined();
    expect(joined!.seconds).toBeGreaterThan(1.1);
    expect(joined!.seconds).toBeLessThan(1.3);
    transports.length = 0;
    player.seek(1);
    expect(transports).toHaveLength(1);
    expect(transports[0].sync).toBeUndefined();
    expect(transports[0].seconds).toBe(1);
    player.dispose();
  }, 60_000);
});
