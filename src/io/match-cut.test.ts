/** Match Cut's Process job: pictures with circles in known places are found, stored, and lined up by the render. */
import { describe, expect, it } from 'vitest';
import { addNode, batchCount, connect, createGraph, disconnect } from '../engine/graph';
import { makeGroup } from '../engine/group';
import { pendingProcesses, withProcessResult } from '../engine/process';
import { setFaceDetectService } from '../engine/lib/face-detect-bridge';
import { findCircle } from '../engine/lib/match-find';
import { setRegionService } from '../engine/lib/match-region-bridge';
import { PATCH } from '../engine/lib/match-region';
import { harness } from '../engine/testing';
import type { AssetInfo, Host, ImageValue, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';
import { matchCutLength } from '../ui/inspector/MatchCutPanel';

const W = 200;
const H = 120;
const RINGS: Record<string, [number, number, number, number]> = { 'a.png': [60, 50, 30, 1], 'b.png': [130, 70, 42, 0.65], 'c.png': [100, 60, 22, 0.85] };

async function setup() {
  const lib = new MemoryProcessLibrary();
  const files = new Map<string, ImageValue>();
  const host: Host = {
    assetInfo: (id): AssetInfo | null => (files.has(id) ? { id, name: id, kind: 'image', width: W, height: H, duration: 0, fps: 0, hasAudio: false } : lib.assetInfo(id)),
    assetFrame: async (id, s) => (files.get(id) ? { texture: files.get(id)!.texture, width: W, height: H } : lib.assetFrame(id, s)),
    assetBytes: (id) => lib.assetBytes(id),
    processLive: (n): ProcessLive | null => rt.live(n),
  };
  const t = await harness([], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  const rt: ProcessRuntime = new ProcessRuntime({
    engine: t.engine,
    gpu: t.gpu,
    registry: t.registry,
    gate: new EvalGate(t.engine),
    library: lib,
    host,
    encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]),
  });
  for (const [name, [cx, cy, r, part]] of Object.entries(RINGS))
    files.set(name, t.fromFn(W, H, (x, y) => {
      const turn = (Math.atan2(y + 0.5 - cy, x + 0.5 - cx) / (2 * Math.PI) + 1) % 1;
      return Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r) < 3 && turn <= part ? [240, 240, 240, 255] : [30, 60, 100, 255];
    }));
  let g = createGraph('mc');
  g = { ...g, project: { ...g.project, width: 160, height: 90, referenceSide: 90, duration: 3 } };
  const media = addNode(g, t.registry, 'media-in', { x: 0, y: 0 }, { assets: Object.keys(RINGS) });
  const node = addNode(media.graph, t.registry, 'match-cut', { x: 0, y: 0 }, { hold: 1, fill: 'black', size: 0.5 });
  const out = addNode(node.graph, t.registry, 'image-out', { x: 0, y: 0 });
  const id = node.node.id;
  let graph = connect(out.graph, t.registry, { node: media.node.id, port: 'image' }, { node: id, port: 'pictures' });
  graph = connect(graph, t.registry, { node: id, port: 'image' }, { node: out.node.id, port: 'image' });
  return { t, rt, graph, id, mediaId: media.node.id, outId: out.node.id, files };
}

describe('match-cut find', () => {
  it('finds every circle, orders them strong to weak and centres them', async () => {
    const { t, rt, graph, id } = await setup();
    // before Process: the pictures as they are, and an export waits
    expect((await t.engine.evaluate({ graph, node: id, seconds: 0 })).errors.size).toBe(0);
    expect(pendingProcesses(graph, t.registry, (n) => rt.status(graph, n)).map((p) => p.node)).toEqual([id]);

    const done = withProcessResult(graph, t.registry, id, await rt.run(graph, id));
    expect(rt.status(done, id)?.state).toBe('done');
    expect(rt.status(done, id)?.result?.meta).toMatchObject({ looked: 3, found: 3, pattern: 'circle' });
    const sizes: number[] = [];
    for (const seconds of [0, 1, 2]) {
      const img = (await t.engine.evaluate({ graph: done, node: id, seconds })).value as ImageValue;
      const px = await t.pixels(img);
      const m = findCircle(px.data, 160, 90)!;
      expect(Math.hypot(m.cx * 160 - 80, m.cy * 90 - 45), `cut ${seconds}`).toBeLessThan(4);
      expect(m.size).toBeCloseTo(0.5, 1);
      sizes.push(m.score);
    }
    expect(sizes[0]).toBeGreaterThan(sizes[2] + 0.15);
    // what Process looked for makes it stale; how it is shown does not
    const edit = (patch: Record<string, unknown>) => ({ ...done, nodes: done.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)) });
    expect(rt.status(edit({ curve: 'peak', hold: 0.5, size: 0.3, spin: 10 }), id)?.state).toBe('done');
    expect(rt.status(edit({ pattern: 'color' }), id)?.state).toBe('stale');
    // Rotate per cut: the second picture lands turned, its pattern still in the middle, and holds still
    const turned = edit({ spin: 90 });
    const shot = async (g: typeof done, seconds: number) => (await t.pixels((await t.engine.evaluate({ graph: g, node: id, seconds })).value as ImageValue)).data;
    const same = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).every((v, i) => v === b[i]);
    expect(same(await shot(turned, 0), await shot(done, 0))).toBe(true);
    const second = await shot(turned, 1);
    expect(same(second, await shot(done, 1))).toBe(false);
    expect(same(second, await shot(turned, 1.5))).toBe(true);
    const at = findCircle(second, 160, 90)!;
    expect(Math.hypot(at.cx * 160 - 80, at.cy * 90 - 45)).toBeLessThan(4);
    // Set length: the project length follows the matches without making them stale
    expect(matchCutLength(rt.status(done, id)!.result!.meta, 0, 0.5)).toEqual({ pictures: 3, seconds: 1.5 });
    expect(matchCutLength(rt.status(done, id)!.result!.meta, 1.01, 0.5).pictures).toBe(0);
    expect(rt.status({ ...done, project: { ...done.project, duration: 1.5 } }, id)?.state).toBe('done');
  });

  it('faces: uses the face finder and keeps the tilt of the eyes; without one it says why', async () => {
    const { t, rt, graph, id } = await setup();
    const faces = { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, pattern: 'face' } } : n)) };
    setFaceDetectService(null);
    await expect(rt.run(faces, id)).rejects.toThrow(/face finder/i);
    setFaceDetectService({
      open: async () => ({
        provider: 'fake',
        detect: async () => [{ score: 0.9, box: [0.2, 0.2, 0.4, 0.6], points: [[0.25, 0.3], [0.35, 0.4], [0.3, 0.4], [0.3, 0.5], [0.3, 0.5]] }],
      }),
    });
    const done = withProcessResult(faces, t.registry, id, await rt.run(faces, id));
    expect((await t.engine.evaluate({ graph: done, node: id, seconds: 0 })).errors.size).toBe(0);
    setFaceDetectService(null);
  });

  it('custom region: needs a box and the model; the reference keeps its drawn box; the viewer copy shows it unmoved', async () => {
    const { t, rt, graph, id } = await setup();
    const set = (patch: Record<string, unknown>, g = graph) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)) });
    // no box yet: an export does not wait for a Process that cannot run
    const bare = set({ pattern: 'region' });
    expect(pendingProcesses(bare, t.registry, (n) => rt.status(bare, n))).toEqual([]);
    expect((await t.engine.evaluate({ graph: bare, node: id, seconds: 0 })).errors.size).toBe(0);
    const drawn = set({ pattern: 'region', refPicture: 2, regionPos: [0.44, 0.23], regionSize: [0.42, 0.7] });
    setRegionService(null);
    await expect(rt.run(drawn, id)).rejects.toThrow(/model runtime/);
    setRegionService({
      modelReady: async () => true,
      open: async () => ({
        provider: 'fake',
        // a patch's vector is its average colour
        features: async (px, width, height) => {
          const w = width / PATCH;
          const h = height / PATCH;
          const data = new Float32Array(w * h * 3);
          for (let c = 0; c < 3; c++) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(((y / PATCH) | 0) * w + ((x / PATCH) | 0)) * 3 + c] += px[c * width * height + y * width + x] / (PATCH * PATCH);
          return { data, w, h, dim: 3 };
        },
      }),
    });
    const done = withProcessResult(drawn, t.registry, id, await rt.run(drawn, id));
    expect(rt.status(done, id)?.result?.meta).toMatchObject({ looked: 3, found: 3, pattern: 'region' });
    expect(rt.status(set({ regionSize: [0.3, 0.3] }, done), id)?.state).toBe('stale');
    // strongest first: the reference itself, with its box's middle held at Position
    const first = (await t.engine.evaluate({ graph: done, node: id, seconds: 0 })).value as ImageValue;
    const m = findCircle((await t.pixels(first)).data, 160, 90)!;
    expect(Math.hypot(m.cx * 160 - 80, m.cy * 90 - 45)).toBeLessThan(6);
    // while drawing: the second picture, fitted and unmoved (its ring is where it is in the file)
    const shown = (await t.engine.evaluate({ graph: set({ showRef: true }, done), node: id, seconds: 0 })).value as ImageValue;
    const r = findCircle((await t.pixels(shown)).data, 160, 90)!;
    expect(Math.hypot(r.cx * 160 - (5 + 130 * 0.75), r.cy * 90 - 70 * 0.75)).toBeLessThan(5);
    setRegionService(null);
  });

  it('stacked cuts leave no black where a picture does not cover the frame', async () => {
    const { t, graph, id } = await setup();
    const small = { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, size: 0.05, fill: 'stack' } } : n)), edges: graph.edges.filter((e) => e.to.node !== id) };
    const img = (await t.engine.evaluate({ graph: small, node: id, seconds: 0 })).value as ImageValue;
    const corner = (await t.pixels(img)).at(1, 1);
    expect(corner[0] + corner[1] + corner[2]).toBeGreaterThan(20);
  });

  it('shows every file of a Media In, pulled for its own batch item, before and after Process', async () => {
    const { t, rt, graph, id } = await setup();
    const ringX = async (g: typeof graph, seconds: number) => {
      const r = await t.engine.evaluate({ graph: g, node: id, seconds });
      expect([...r.errors]).toEqual([]);
      return Math.round(findCircle((await t.pixels(r.value as ImageValue)).data, 160, 90)!.cx * 160);
    };
    // before Process: the three files in turn, fitted (their rings are at different places)
    const plain = [await ringX(graph, 0), await ringX(graph, 1), await ringX(graph, 2)];
    expect(new Set(plain).size).toBe(3);
    // and again (from the cache, and in another order): the same pictures
    expect([await ringX(graph, 2), await ringX(graph, 0), await ringX(graph, 1)]).toEqual([plain[2], plain[0], plain[1]]);
  });

  it('batch: files that only feed Pictures give one run; files that feed something else still batch', async () => {
    const { t, graph, id, mediaId, outId } = await setup();
    expect(batchCount(graph, t.registry)).toBe(1);
    // through an effect on the way
    const fx = addNode(graph, t.registry, 'invert', { x: 0, y: 0 });
    const cut = { ...fx.graph, edges: fx.graph.edges.filter((e) => !(e.from.node === mediaId && e.to.node === id)) };
    const chain = connect(connect(cut, t.registry, { node: mediaId, port: 'image' }, { node: fx.node.id, port: 'image' }), t.registry, { node: fx.node.id, port: 'image' }, { node: id, port: 'pictures' });
    expect(batchCount(chain, t.registry)).toBe(1);
    const r = await t.engine.evaluate({ graph: chain, node: id, seconds: 0 });
    expect([...r.errors]).toEqual([]);
    // the same files also go to an Output of their own
    const second = addNode(graph, t.registry, 'image-out', { x: 0, y: 0 });
    const both = connect(second.graph, t.registry, { node: mediaId, port: 'image' }, { node: second.node.id, port: 'image' });
    expect(batchCount(both, t.registry)).toBe(3);
    // Match Cut not wired at all: Media In batches as ever
    const off = disconnect(graph, graph.edges.find((e) => e.to.node === id)!.id);
    expect(batchCount(off, t.registry)).toBe(3);
    // grouped (Media In itself cannot go in a group): Match Cut alone, and with the effect before it
    for (const [doc, ids] of [[graph, [id]], [chain, [fx.node.id, id]], [chain, [fx.node.id]]] as const) {
      const g = makeGroup(doc, t.registry, ids).graph;
      expect(batchCount(g, t.registry), ids.join()).toBe(1);
      const view = await t.engine.evaluate({ graph: g, node: outId, seconds: 1 });
      expect([...view.errors], ids.join()).toEqual([]);
      expect(view.value, ids.join()).toBeTruthy();
    }
    expect(batchCount(makeGroup(both, t.registry, [id]).graph, t.registry)).toBe(3);
  });

  it('Process follows the wires: nothing wired needs no Process, other wiring makes it stale, effects are seen, a still counts once', async () => {
    const { t, rt, graph, id, mediaId } = await setup();
    const off = { ...graph, edges: graph.edges.filter((e) => e.to.node !== id) };
    expect(rt.status(off, id)).toBeNull();
    expect(pendingProcesses(off, t.registry, (n) => rt.status(off, n))).toEqual([]);
    const done = withProcessResult(graph, t.registry, id, await rt.run(graph, id));
    expect(rt.status(done, id)?.state).toBe('done');
    const fewer = { ...done, nodes: done.nodes.map((n) => (n.id === mediaId ? { ...n, params: { ...n.params, assets: ['a.png', 'b.png'] } } : n)) };
    expect(rt.status(fewer, id)?.state).toBe('stale');
    // a second wire of the same pictures through an effect: its items are looked at too
    const fx = addNode(graph, t.registry, 'invert', { x: 0, y: 0 });
    const two = connect(connect(fx.graph, t.registry, { node: mediaId, port: 'image' }, { node: fx.node.id, port: 'image' }), t.registry, { node: fx.node.id, port: 'image' }, { node: id, port: 'pictures' });
    expect((await rt.run(two, id)).meta).toMatchObject({ looked: 6, found: 6 });
  });

  it('a video wire is looked at every Frame step over its whole length', async () => {
    const { t, rt, graph, id, mediaId, files } = await setup();
    // a 6 s "video" in a 3 s project: the ring moves every second
    const frames = [40, 60, 80, 100, 120, 140].map((cx) => t.fromFn(W, H, (x, y) => (Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - 60) - 30) < 3 ? [240, 240, 240, 255] : [30, 60, 100, 255])));
    files.set('v.mp4', frames[0]);
    const host = t.engine.host;
    const info = host.assetInfo.bind(host);
    const frame = host.assetFrame.bind(host);
    host.assetInfo = (a) => (a === 'v.mp4' ? { id: a, name: a, kind: 'video', width: W, height: H, duration: 6, fps: 8, hasAudio: false } : info(a));
    host.assetFrame = async (a, s, m) => (a === 'v.mp4' ? { texture: frames[Math.min(5, Math.floor(s + 1e-6))].texture, width: W, height: H } : frame(a, s, m));
    const video = { ...graph, nodes: graph.nodes.map((n) => (n.id === mediaId ? { ...n, params: { ...n.params, assets: ['v.mp4'] } } : n)) };
    const result = await rt.run(video, id);
    // 12 moments every 0.5 s, 6 different pictures among them
    expect(result.meta).toMatchObject({ looked: 6, found: 6 });
  });
});
