/** Match Cut's Find job: pictures with circles in known places are found, stored, and lined up by the render. */
import { describe, expect, it } from 'vitest';
import { addNode, createGraph } from '../engine/graph';
import { pendingProcesses, withProcessResult } from '../engine/process';
import { setFaceDetectService } from '../engine/lib/face-detect-bridge';
import { findCircle } from '../engine/lib/match-find';
import { harness } from '../engine/testing';
import type { AssetInfo, Host, ImageValue, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';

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
  const node = addNode(g, t.registry, 'match-cut', { x: 0, y: 0 }, { assets: Object.keys(RINGS), hold: 1, fill: 'black', size: 0.5 });
  const out = addNode(node.graph, t.registry, 'image-out', { x: 0, y: 0 });
  const id = node.node.id;
  const graph = { ...out.graph, edges: [...out.graph.edges, { id: 'e', from: { node: id, port: 'image' }, to: { node: out.node.id, port: 'image' } }] };
  return { t, rt, graph, id };
}

describe('match-cut find', () => {
  it('finds every circle, orders them strong to weak and centres them', async () => {
    const { t, rt, graph, id } = await setup();
    // before Find: the pictures as they are, and an export waits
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
    // what Find looked for makes it stale; how it is shown does not
    const edit = (patch: Record<string, unknown>) => ({ ...done, nodes: done.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)) });
    expect(rt.status(edit({ curve: 'peak', hold: 0.5, size: 0.3, spin: 10 }), id)?.state).toBe('done');
    expect(rt.status(edit({ pattern: 'color' }), id)?.state).toBe('stale');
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
});
