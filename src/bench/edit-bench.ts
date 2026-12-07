/**
 * Editing benchmark: what does adding a node, adding a wire or changing a parameter cost while the player runs a big project?
 *
 * Headless: the real Editor store (src/ui/store/editor.ts) makes the edits, the real engine renders, and a small stand-in for the player's
 * render loop does what Player.setView / Player.execute do per edit and per frame (the render key, the live-source stamp, one evaluation).
 * The browser parts (drawing the graph editor, painting the picture) are not here; see docs/SPEED.md.
 *
 * Reported per edit: time of the edit in the store, time of the player's per-edit bookkeeping, time from the edit to the next finished frame,
 * the frames that were lost on the way, and which nodes the engine really rendered (cache hits do not count) against which it should have.
 */
import { performance } from 'node:perf_hooks';
import { downstream } from './downstream';
import { BENCH_LIVE_TYPE, benchLiveDef, bigGraph, type BigGraph, type BigGraphOptions } from './big-graph';
import { harness, type Harness } from '../engine/testing';
import type { GraphDoc } from '../engine/types';
import type { Io } from '../io/api';
import { feedsFromLive, liveNodeIds, shootNodeIds, stampLive, withoutIdleStopMotionInputs } from '../io/live-stamp';
import { pictureTapIds } from '../io/picture-tap';
import { renderHash } from '../io/util';

export interface EditResult {
  /** What was done. */
  name: string;
  /** Time the Editor store took to make the edit (ms). */
  editMs: number;
  /** Time of what the player does when the document changed: render key, live sources, picture taps (ms). */
  playerMs: number;
  /** First frame after the edit: render time until the engine returned and the graphics card was done (ms). */
  frameMs: number;
  /** Edit to next finished frame (ms). */
  latencyMs: number;
  /** Frames the picture missed because of it: (latency - a normal frame) / a normal frame, rounded down. */
  lostFrames: number;
  /** Nodes the engine rendered for that frame. */
  rendered: number;
  /** Rendered nodes that are neither rendered every frame anyway nor downstream of what was edited: should be 0. */
  unneeded: string[];
  /** Pipelines / shaders / textures the graphics layer had to create for it. */
  pipelinesCreated: number;
  shadersCreated: number;
}

export interface EditBenchReport {
  mode: 'live' | 'still';
  structMemo: boolean;
  nodes: number;
  wires: number;
  size: string;
  /** A normal frame (median of the warm-up frames, ms) and the nodes that render in it. */
  steadyMs: number;
  steadyRendered: number;
  results: EditResult[];
}

export interface EditBenchOptions extends BigGraphOptions {
  /** Frames rendered before an edit, to warm the caches and give the median (default 8). */
  warm?: number;
  still?: boolean;
  /** Engine memory of static nodes across document objects (default on; off = how it was before). */
  structMemo?: boolean;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** The headless stand-in for the player's loop: the same functions, called in the same order. */
class SimPlayer {
  private tick = 0;
  private live = new Set<string>();
  private liveGraph: GraphDoc | null = null;
  private key = '';
  frame = 0;
  constructor(readonly h: Harness, public graph: GraphDoc, readonly out: string) {}

  /** What Player.setView does when the graph object changed. Returns its cost in ms. */
  setGraph(graph: GraphDoc): number {
    const t = performance.now();
    this.graph = graph;
    const reg = this.h.registry;
    this.key = renderHash(graph, this.out, undefined, '1/1/0/');
    if (this.liveGraph !== graph) {
      this.liveGraph = graph;
      this.live = liveNodeIds(graph, reg);
    }
    const shoot = shootNodeIds(graph, [], this.out);
    feedsFromLive(withoutIdleStopMotionInputs(graph, new Set()), this.out, this.live);
    void shoot;
    pictureTapIds(graph, reg);
    return performance.now() - t;
  }

  /** One frame like Player.execute: stamp the live sources, evaluate, wait for the graphics card. */
  async frameOnce(): Promise<{ ms: number; rendered: string[]; errors: number }> {
    const t = performance.now();
    const g = this.live.size ? stampLive(this.graph, this.live, ++this.tick) : this.graph;
    const res = await this.h.engine.evaluate({ graph: g, node: this.out, seconds: this.frame++ / this.graph.project.fps, proxy: 1 });
    await this.h.gpu.device.queue.onSubmittedWorkDone();
    return { ms: performance.now() - t, rendered: [...res.timings.keys()], errors: res.errors.size };
  }
}

async function makeEditor(h: Harness, graph: GraphDoc) {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  const { Editor } = await import('../ui/store/editor');
  const io = { registry: h.registry, library: { list: () => [], assetInfo: () => null }, player: { getState: () => ({ seconds: 0 }) }, capabilities: () => new Set() } as unknown as Io;
  const ed = new Editor(io);
  ed.commit(graph);
  return ed;
}

export async function runEditBench(opts: EditBenchOptions = {}): Promise<EditBenchReport> {
  const h = await harness([benchLiveDef()]);
  h.engine.structMemo = opts.structMemo ?? true;
  const big: BigGraph = bigGraph(h.registry, opts);
  const ed = await makeEditor(h, big.graph);
  const sim = new SimPlayer(h, ed.state.graph, big.out);
  sim.setGraph(ed.state.graph);
  const warm = opts.warm ?? 8;
  const first = await sim.frameOnce();
  if (first.errors) throw new Error('the big graph has errors');
  const frames: number[] = [];
  let steady = new Set<string>();
  for (let i = 0; i < warm; i++) {
    const f = await sim.frameOnce();
    frames.push(f.ms);
    steady = new Set(f.rendered);
  }
  const steadyMs = median(frames);
  const results: EditResult[] = [];

  /** Make one edit, then render frames until the picture is up to date; report. */
  const measure = async (name: string, edit: () => void, edited: string[]): Promise<void> => {
    const before = h.gpu.stats().objects;
    const t0 = performance.now();
    const gBefore = ed.state.graph;
    edit();
    const editMs = performance.now() - t0;
    if (ed.state.graph === gBefore) throw new Error(`"${name}": the edit changed nothing`);
    const playerMs = sim.setGraph(ed.state.graph);
    const f = await sim.frameOnce();
    const latencyMs = performance.now() - t0;
    const after = h.gpu.stats().objects;
    const must = downstream(ed.state.graph, edited);
    const unneeded = f.rendered.filter((id) => !steady.has(id) && !must.has(id));
    results.push({
      name,
      editMs,
      playerMs,
      frameMs: f.ms,
      latencyMs,
      lostFrames: Math.max(0, Math.floor((latencyMs - steadyMs) / Math.max(steadyMs, 1000 / ed.state.graph.project.fps))),
      rendered: f.rendered.length,
      unneeded,
      pipelinesCreated: after.pipelinesCreated - before.pipelinesCreated,
      shadersCreated: after.shaderModulesCreated - before.shaderModulesCreated,
    });
    // settle: a few frames so the next measurement starts from the same steady state
    for (let i = 0; i < 3; i++) steady = new Set((await sim.frameOnce()).rendered);
  };

  const g0 = ed.state.graph;
  const mid = g0.nodes.find((n) => n.id === big.stillMid)!;
  const succ = g0.edges.find((e) => e.from.node === mid.id)!;
  const livePick = g0.nodes.find((n) => n.id === big.liveMid);

  // 1. a node on its own (nothing wired)
  let lone = '';
  await measure('Add a node (not wired)', () => {
    ed.select([]);
    lone = ed.addNodeAt('blur', { x: 200, y: -300 }) ?? '';
  }, []);
  // 2. a wire from it into the middle of a still lane (replaces the lane's input there)
  await measure('Add a wire (into a still lane)', () => void ed.connect({ node: mid.id, port: 'image' }, { node: lone, port: 'image' }), [lone]);
  await measure('Add a wire (its output into the lane)', () => void ed.connect({ node: lone, port: 'image' }, succ.to), [lone, succ.to.node]);
  // 3. a node added in a chain: select a node, add a node, it is inserted behind it
  await measure('Add a node into a still lane (wired in the chain)', () => {
    ed.select([mid.id]);
    ed.addNodeAt('invert', { x: 200, y: -500 });
  }, [mid.id]);
  // 4. parameter changes
  /** Nudge the first number setting of a node (what dragging a slider does). */
  const bump = (id: string) => {
    const n = ed.state.graph.nodes.find((x) => x.id === id)!;
    const key = Object.keys(n.params).find((k) => typeof n.params[k] === 'number');
    if (!key) throw new Error(`node ${id} (${n.type}) has no number setting`);
    ed.setParam(id, key, (n.params[key] as number) * 0.93 + 0.11);
  };
  await measure('Change a setting (still lane)', () => bump(mid.id), [mid.id]);
  if (livePick) await measure('Change a setting (live lane)', () => bump(livePick.id), [livePick.id]);
  const lastMerge = ed.state.graph.edges.find((e) => e.to.node === big.out)!.from.node;
  await measure('Change a setting on the last Merge', () => bump(lastMerge), [lastMerge]);
  // 5. a wire removed again
  await measure('Remove a wire', () => {
    const e = ed.state.graph.edges.find((x) => x.from.node === lone);
    if (e) ed.disconnect(e.id);
  }, [succ.to.node]);

  const g = ed.state.graph;
  return { mode: opts.still ? 'still' : 'live', structMemo: h.engine.structMemo, nodes: g.nodes.length, wires: g.edges.length, size: `${g.project.width}x${g.project.height}`, steadyMs, steadyRendered: steady.size, results };
}

export function editReportMarkdown(r: EditBenchReport): string {
  const f = (n: number) => n.toFixed(n < 10 ? 2 : 1);
  const rows = r.results.map((x) => `| ${x.name} | ${f(x.editMs)} | ${f(x.playerMs)} | ${f(x.frameMs)} | ${f(x.latencyMs)} | ${x.lostFrames} | ${x.rendered} | ${x.unneeded.length} | ${x.pipelinesCreated}/${x.shadersCreated} |`);
  return [
    `### ${r.nodes} nodes, ${r.wires} wires, ${r.size}, ${r.mode === 'live' ? 'with animated and live sources' : 'everything still'}${r.structMemo ? '' : ' (static-node memory across edits OFF = before)'}`,
    '',
    `A normal frame takes ${f(r.steadyMs)} ms and renders ${r.steadyRendered} nodes.`,
    '',
    '| Edit | Store ms | Player ms | Frame ms | Edit to picture ms | Frames lost | Nodes rendered | Rendered for nothing | New pipelines / shaders |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
export { BENCH_LIVE_TYPE };
