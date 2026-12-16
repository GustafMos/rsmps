/**
 * Flag, Cape and Cloth with Solver = Neural, end to end through the real process runtime (a cheap stand-in stepper instead of the network,
 * which has its own tests): the picture shows XPBD until the "Cache simulation" job has stored the cloth, then plays the stored frames;
 * a changed setting makes it out of date; the export waits for the job only while Solver is Neural; the Live warning goes when cached.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, setParam } from '../engine/graph';
import { pendingProcesses, withProcessResult } from '../engine/process';
import { clearClothRuns } from '../engine/lib/cloth/run';
import { forceNeuralClothForTests } from '../engine/lib/cloth/neural/flag';
import { setNeuralJobStepperForTests } from '../engine/lib/cloth/neural/node-solver';
import { setNedoWeightsService } from '../engine/lib/cloth/neural/weights-bridge';
import type { ClothStepper } from '../engine/lib/cloth/stepper';
import type { ClothSettings } from '../engine/lib/cloth/types';
import { liveNote } from '../engine/lib/work-mode';
import { harness } from '../engine/testing';
import type { GraphDoc, Host, ModelValue, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';

/** A cloth that is cheap and visibly not XPBD: every point sits 1 m above where the sheet starts, plus 1 cm a frame. */
class Fake implements ClothStepper {
  readonly count: number;
  readonly pos: Float32Array;
  private frame = 0;
  constructor(s: ClothSettings) {
    this.count = s.nx * s.ny;
    this.pos = new Float32Array(this.count * 3);
  }
  reset(p: ArrayLike<number>): void {
    for (let k = 0; k < this.pos.length; k++) this.pos[k] = Number(p[k]) + (k % 3 === 1 ? 1 : 0);
  }
  step(): void {
    this.frame++;
    for (let k = 1; k < this.pos.length; k += 3) this.pos[k] += 0.01;
  }
}

const FPS = 12;
let stepperCalls = 0;
beforeEach(() => {
  clearClothRuns();
  forceNeuralClothForTests(true);
  setNedoWeightsService({ ready: async () => true, load: async () => new Float32Array(0) });
  setNeuralJobStepperForTests((s) => (stepperCalls++, new Fake(s)));
});
afterEach(() => {
  forceNeuralClothForTests(null);
  setNedoWeightsService(null);
  setNeuralJobStepperForTests(null);
});

async function setup(build: (g: GraphDoc, t: Awaited<ReturnType<typeof harness>>) => { graph: GraphDoc; node: string }) {
  const lib = new MemoryProcessLibrary();
  const host: Host = { assetInfo: (id) => lib.assetInfo(id), assetFrame: (id, s) => lib.assetFrame(id, s), assetBytes: (id) => lib.assetBytes(id), processLive: (n): ProcessLive | null => rt.live(n) };
  const t = await harness([], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
  let g: GraphDoc = createGraph('cc');
  g = { ...g, project: { ...g.project, width: 64, height: 48, fps: FPS, duration: 0.5, loop: false } };
  const { graph, node } = build(g, t);
  const model = async (gr: GraphDoc, frame: number) => {
    const r = await t.engine.evaluate({ graph: gr, node, port: 'model', seconds: frame / FPS, quality: 'final' });
    expect(r.errors.size).toBe(0);
    const m = r.value as ModelValue;
    return { positions: Array.from(m.parts[node === 'flag' || m.parts[0]?.name === 'Flag' ? 0 : m.parts.length - 1].mesh.positions), note: r.provisional?.get(node) ?? r.notes?.get(node) ?? '' };
  };
  return { t, rt, graph, node, model, cache: async (gr: GraphDoc) => withProcessResult(gr, t.registry, node, await rt.run(gr, node)) };
}

const flagGraph = (neural: boolean) => (g: GraphDoc, t: Awaited<ReturnType<typeof harness>>) => {
  const a = addNode(g, t.registry, 'flag');
  const graph = setParam(setParam(a.graph, a.node.id, 'quality', 'phone'), a.node.id, 'solver', neural ? 'neural' : 'xpbd');
  return { graph, node: a.node.id };
};

describe('Cache simulation on Flag, Cape and Cloth', () => {
  it('Flag: XPBD shows until the job has run, then the stored frames play; a changed setting makes them out of date', { timeout: 120_000 }, async () => {
    const x = await setup(flagGraph(false));
    const xpbd = await x.model(x.graph, 2);
    const n = await setup(flagGraph(true));
    // nothing stored: exactly the XPBD cloth, and the note says what to press
    const before = await n.model(n.graph, 2);
    expect(before.positions).toEqual(xpbd.positions);
    expect(before.note).toMatch(/^XPBD shown · press Cache simulation \(about /);
    expect(stepperCalls).toBe(0);
    expect(n.rt.pending(n.graph, [n.node]).map((p) => p.title)).toEqual(['Cache simulation']); // an export would wait for it
    expect(x.rt.pending(x.graph, [x.node])).toEqual([]); // XPBD needs nothing
    // run it
    const cached = await n.cache(n.graph);
    expect(stepperCalls).toBe(1);
    expect(n.rt.pending(cached, [n.node])).toEqual([]);
    const f0 = await n.model(cached, 0);
    const f3 = await n.model(cached, 3);
    expect(f0.note).toBe('Neural · cached, 6 frames');
    expect(f0.positions).not.toEqual(xpbd.positions);
    expect(f3.positions).not.toEqual(f0.positions);
    expect(n.t.engine && f3.positions.length).toBe(f0.positions.length);
    // a setting that changes the cloth: out of date, XPBD again
    const edited = setParam(cached, n.node, 'wind', 7);
    const stale = await n.model(edited, 2);
    expect(stale.note).toMatch(/settings changed, press Cache simulation again/);
    expect(stale.positions).not.toEqual(f0.positions);
    // a setting that only changes the look does not
    const look = setParam(cached, n.node, 'width', 1.5);
    expect((await n.model(look, 0)).note).toBe('Neural · cached, 6 frames');
    // back to XPBD: the stored frames are not used, nothing waits for them
    const back = setParam(cached, n.node, 'solver', 'xpbd');
    expect((await n.model(back, 2)).positions).toEqual(xpbd.positions);
    expect(n.rt.pending(setParam(edited, n.node, 'solver', 'xpbd'), [n.node])).toEqual([]);
  });

  it('the Live warning goes when the cloth is cached; Live does not ask XPBD cloth for the job', async () => {
    const n = await setup(flagGraph(true));
    const def = n.t.registry.get('flag')!;
    const node = n.graph.nodes.find((q) => q.id === n.node)!;
    expect(liveNote(node, def, { state: 'none', result: null, referenced: false, current: '', live: null, key: '' })).toBe('Neural cloth is worked out ahead of time and will not keep up live. Pick XPBD.');
    expect(liveNote(node, def, { state: 'done', result: null, referenced: true, current: '', live: null, key: '' })).toBeNull();
    const x = await setup(flagGraph(false));
    const xn = x.graph.nodes.find((q) => q.id === x.node)!;
    expect(liveNote(xn, def, { state: 'none', result: null, referenced: false, current: '', live: null, key: '' })).toBeNull();
    expect(pendingProcesses(x.graph, x.t.registry, (id) => x.rt.status(x.graph, id), [x.node])).toEqual([]);
  });

  it('Cloth: the sheet shows XPBD, then plays the stored frames (own ball, nothing wired)', { timeout: 120_000 }, async () => {
    const build = (neural: boolean) => (g: GraphDoc, t: Awaited<ReturnType<typeof harness>>) => {
      const a = addNode(g, t.registry, 'cloth');
      return { graph: setParam(setParam(a.graph, a.node.id, 'quality', 'phone'), a.node.id, 'solver', neural ? 'neural' : 'xpbd'), node: a.node.id };
    };
    const x = await setup(build(false));
    const xpbd = await x.model(x.graph, 2);
    const n = await setup(build(true));
    const before = await n.model(n.graph, 2);
    expect(before.positions).toEqual(xpbd.positions);
    expect(before.note).toMatch(/press Cache simulation/);
    const cached = await n.cache(n.graph);
    const after = await n.model(cached, 2);
    expect(after.note).toBe('Neural · cached, 6 frames');
    expect(after.positions).not.toEqual(xpbd.positions);
    expect((await n.model(setParam(cached, n.node, 'drop', 1), 2)).note).toMatch(/settings changed/);
  });

  it('Cape: the job pulls the character for every frame; the cape shows XPBD, then the stored frames', { timeout: 180_000 }, async () => {
    const build = (neural: boolean) => (g: GraphDoc, t: Awaited<ReturnType<typeof harness>>) => {
      const c = addNode(g, t.registry, 'character-3d');
      const a = addNode(c.graph, t.registry, 'cape');
      let gr = connect(a.graph, t.registry, { node: c.node.id, port: 'model' }, { node: a.node.id, port: 'character' });
      gr = setParam(setParam(gr, a.node.id, 'quality', 'phone'), a.node.id, 'solver', neural ? 'neural' : 'xpbd');
      return { graph: gr, node: a.node.id };
    };
    const x = await setup(build(false));
    const xpbd = await x.model(x.graph, 2);
    const n = await setup(build(true));
    const before = await n.model(n.graph, 2);
    expect(before.positions).toEqual(xpbd.positions);
    expect(before.note).toMatch(/press Cache simulation/);
    const cached = await n.cache(n.graph);
    const after = await n.model(cached, 2);
    expect(after.note).toBe('Neural · cached, 6 frames');
    expect(after.positions).not.toEqual(xpbd.positions);
  });
});
