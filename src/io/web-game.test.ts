/** Web game export: only the media a game uses is packed, the zip holds the runtime and the game, and the runtime loads it back and shows frame 0. */
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { AssetInfo, GraphDoc, Host } from '../engine/types';
import { loadGame } from '../play/runtime';
import { EvalGate } from './gate';
import { Library } from './library';
import { PlayerImpl } from './player';
import { fetchRuntime, gameOutputId, packGame, parseGameFile, publicFilesFor, webGameLiveNodes, zipGame, type AssetSource } from './web-game';
import { burrowGraph, swarmNightGraph } from './templates';

const registry = new Registry();
registerBuiltins(registry);
const info = (id: string, name: string): AssetInfo => ({ id, name, kind: 'image', width: 4, height: 4, duration: 0, fps: 0, hasAudio: false });
const bytes = (...n: number[]) => new Uint8Array(n);
const lib = (records: Record<string, { name: string; data: Uint8Array; frames?: Uint8Array[] }>): AssetSource => ({
  assetRecord: (id) => {
    const r = records[id];
    return r ? { info: info(id, r.name), blob: new Blob([r.data as BlobPart], { type: 'image/png' }), ...(r.frames ? { frames: r.frames.map((f) => new Blob([f as BlobPart], { type: 'image/png' })) } : {}) } : null;
  },
});

/** A game graph with a Media In holding the given asset ids. */
function withMedia(ids: string[]): GraphDoc {
  const g = burrowGraph();
  const inType = registry.list().find((d) => Object.values(d.params).some((p) => (p as { type: string }).type === 'assets'))!.id;
  g.nodes.push({ id: 'media1', type: inType, params: { assets: ids }, position: { x: 0, y: 0 } } as never);
  return g;
}

describe('web game packing', () => {
  it('packs only the media the graph uses, and lists what is missing', async () => {
    const g = withMedia(['a1', 'gone']);
    const library = lib({ a1: { name: 'Kart Sprite.PNG', data: bytes(1, 2, 3) }, unused: { name: 'other.png', data: bytes(9) } });
    const packed = await packGame(g, registry, library, 'Kart');
    expect(Object.keys(packed.media)).toEqual(['media/a1.png']);
    expect([...packed.media['media/a1.png']!]).toEqual([1, 2, 3]);
    expect(packed.missing).toEqual(['gone']);
    expect(packed.game.assets.map((a) => a.info.id)).toEqual(['a1']);
    expect(packed.game.output).toBe(gameOutputId(g, registry));
  });

  it('packs the stills of an image sequence into their own folder', async () => {
    const packed = await packGame(withMedia(['s1']), registry, lib({ s1: { name: 'walk', data: bytes(1), frames: [bytes(1), bytes(2)] } }), 'Walk');
    expect(Object.keys(packed.media)).toEqual(['media/s1/00001.png', 'media/s1/00002.png']);
    expect(packed.game.assets[0]!.frames).toHaveLength(2);
  });

  it('says so when there is no picture output', async () => {
    const g = burrowGraph();
    g.nodes = g.nodes.filter((n) => registry.get(n.type)?.category !== 'output');
    await expect(packGame(g, registry, lib({}), 'x')).rejects.toThrow(/Output/);
  });

  it('the zip has index.html, game.json and media at relative paths, and game.json reads back', async () => {
    const packed = await packGame(withMedia(['a1']), registry, lib({ a1: { name: 'k.png', data: bytes(5, 6) } }), 'Kart');
    const zip = new Uint8Array(await (await zipGame(packed.game, packed.media, { 'index.html': new TextEncoder().encode('<html></html>'), 'assets/play.js': bytes(1) })).arrayBuffer());
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(['assets/play.js', 'game.json', 'index.html', 'media/a1.png']);
    expect(Object.keys(files).every((f) => !f.startsWith('/') && !f.includes('..'))).toBe(true);
    const back = parseGameFile(new TextDecoder().decode(files['game.json']));
    expect(back.title).toBe('Kart');
    expect(back.output).toBe(packed.game.output);
    expect(back.graph.nodes.length).toBe(packed.game.graph.nodes.length);
  });

  it('lists the public files the graph needs: a built-in sky, the animation library, the font', () => {
    const g = burrowGraph();
    expect(publicFilesFor(g)).toEqual(['fonts/PixeloidSans-Bold.ttf']);
    g.nodes.push({ id: 's1', type: 'sky', params: { sky: 'sunset' }, position: { x: 0, y: 0 } } as never, { id: 'w1', type: 'walk-run', params: {}, position: { x: 0, y: 0 } } as never, { id: 'c1', type: 'camera-in', params: {}, position: { x: 0, y: 0 } } as never);
    expect(publicFilesFor(g).sort()).toEqual(['animations/quaternius-ual.bin', 'animations/quaternius-ual.json', 'fonts/PixeloidSans-Bold.ttf', 'skies/venice_sunset_1k.hdr']);
    expect(webGameLiveNodes(g, registry)).toHaveLength(1);
  });

  it('a Screen Wall counts as live only when its Touches are wired', () => {
    const g = burrowGraph();
    g.nodes.push({ id: 'sw', type: 'screen-wall', x: 0, y: 0, params: {} });
    expect(webGameLiveNodes(g, registry)).toEqual([]);
    g.edges.push({ id: 'sw-t', from: { node: 'sw', port: 'touches' }, to: { node: 'x', port: 'points' } });
    expect(webGameLiveNodes(g, registry)).toEqual(['Screen Wall']);
  });

  it('game.json drops the editor-only media bins and MIDI bindings', async () => {
    const g = burrowGraph();
    g.media = { bins: [], assign: {} };
    g.midiMap = {} as never;
    const packed = await packGame(g, registry, lib({}), 'x');
    expect('media' in packed.game.graph).toBe(false);
    expect('midiMap' in packed.game.graph).toBe(false);
  });

  it('fetchRuntime also fetches the extra public files, and tells offline from a missing manifest', async () => {
    const served: Record<string, string> = { 'play-manifest.json': JSON.stringify({ entry: 'play.html', files: ['play.html'] }), 'play.html': '<html>', 'skies/a.hdr': 'h' };
    const fake = (async (url: string) => {
      const key = new URL(url).pathname.replace('/app/', '');
      return key in served ? new Response(served[key]) : new Response('no', { status: 404 });
    }) as unknown as typeof fetch;
    expect(Object.keys(await fetchRuntime('http://x/app/', fake, ['skies/a.hdr'])).sort()).toEqual(['index.html', 'skies/a.hdr']);
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    await expect(fetchRuntime('http://x/app/', offline)).rejects.toThrow(/online/);
  });

  it('fetchRuntime reads the manifest (play.html becomes index.html) and explains a dev copy plainly', async () => {
    const served: Record<string, string> = { 'play-manifest.json': JSON.stringify({ entry: 'play.html', files: ['play.html', 'assets/p.js'] }), 'play.html': '<html>', 'assets/p.js': 'x' };
    const fake = (async (url: string) => {
      const key = new URL(url).pathname.replace('/app/', '');
      return key in served ? new Response(served[key]) : new Response('no', { status: 404 });
    }) as unknown as typeof fetch;
    const rt = await fetchRuntime('http://x/app/', fake);
    expect(Object.keys(rt).sort()).toEqual(['assets/p.js', 'index.html']);
    const dev = (async () => new Response('<!doctype html>')) as unknown as typeof fetch;
    await expect(fetchRuntime('http://x/app/', dev)).rejects.toThrow(/installed or online app/);
  });
});

describe('web game runtime (headless)', () => {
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

  it('loads a packed game from its files and renders frame 0 of a template', async () => {
    const graph = swarmNightGraph();
    const packed = await packGame(graph, registry, lib({}), 'Swarm Night');
    const files = unzipSync(new Uint8Array(await (await zipGame(packed.game, packed.media, {})).arrayBuffer()));
    const fetcher = (async (url: string) => {
      const path = new URL(url).pathname.replace(/^\/game\//, '');
      return files[path] ? new Response(files[path] as BlobPart) : new Response('no', { status: 404 });
    }) as unknown as typeof fetch;

    const gpu = await testGpu();
    const library = new Library(gpu);
    const game = await loadGame('http://x/game/', library, fetcher);
    expect(game.output).toBe(packed.game.output);

    const host: Host = library;
    const engine = new Engine(gpu, registry, host);
    const gate = new EvalGate(engine);
    const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
    const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
    const player = new PlayerImpl({ gpu, gate, registry, audio, library: { version: 1, playing: false, assetAudio: async () => null }, router } as never);
    const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const inner = player as unknown as { canvas: unknown; ctx: unknown };
    inner.canvas = { width: 0, height: 0, style: {} };
    inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
    player.setRunOn(true);
    player.setLean(true);
    player.setView({ graph: game.graph, node: game.output, item: 0, itemCount: 1, activeOutput: game.output });
    for (let i = 0; i < 50 && !player.getState().imageSize; i++) await new Promise((r) => setTimeout(r, 100));
    const st = player.getState();
    expect(st.errors.size).toBe(0);
    expect(st.imageSize?.width).toBe(graph.project.width);
    player.dispose();
  }, 60_000);
});
