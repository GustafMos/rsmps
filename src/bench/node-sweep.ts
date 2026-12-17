/**
 * Node sweep: finds which node types cost real CPU time (JavaScript on the main thread) or stall on graphics-card readbacks.
 *
 * For EVERY node type in the registry it builds a minimal graph (the node, plus one small source for each input it can be fed, plus what the
 * sources themselves need), evaluates the node's first output for a few frames at distinct times, in two passes like `pass()` in speed.ts:
 * the normal pass (CPU ms = the page's own time building the commands) and the measure pass (`Engine.measureGpu`: every node waits for the card).
 * Only the node under test's own timing is kept. Software-GPU numbers are only relative; the CPU numbers are real.
 */
import { performance } from 'node:perf_hooks';
import { goldenHost } from '../golden/golden-lib';
import { Engine, defaultParams } from '../engine/engine';
import { harness, type Harness } from '../engine/testing';
import { addNode, connect, connectError, createGraph } from '../engine/graph';
import type { AnyNodeDef, GraphDoc, InputDef, OutputDef, SocketType } from '../engine/types';

export interface SweepOptions {
  /** Frames timed per node (default 6). */
  frames?: number;
  /** Time limit per node in ms (default 20000). */
  timeoutMs?: number;
  /** Only these node types. */
  only?: string[];
  /** Only this category. */
  category?: string;
  /** Called every 25 nodes (and at the end) with the report so far, so a crash keeps the data. */
  onPartial?: (r: SweepReport) => void;
  /** One line per node, for progress. */
  log?: (line: string) => void;
}

export type SweepStatus = 'ok' | 'error' | 'timeout' | 'skipped';

export interface NodeSweep {
  type: string;
  title: string;
  category: string;
  status: SweepStatus;
  /** Why it was skipped, or the error message. */
  note?: string;
  /** ms per frame of the node's own CPU-side time (normal pass), averaged over all frames (cache hits count 0). */
  cpuMs: number;
  /** ms per frame including the wait for the graphics card (measure pass). */
  totalMs: number;
  /** ms the node cost each time it really rendered (normal pass). */
  cpuPerRenderMs: number;
  /** How many of the timed frames rendered the node (the rest came from the cache). */
  rendered: number;
  /** ms per frame spent waiting inside readbacks (whole mini graph, normal pass). */
  readbackMs: number;
  /** ms per frame of wall-clock for the whole mini graph (normal pass). */
  wallMs: number;
  /** Which input sockets were fed, and by what. */
  fed: string[];
  /** Input sockets that could not be fed. */
  unfed: string[];
  /** Node count of the mini graph. */
  graphNodes: number;
}

export interface SweepReport {
  width: number;
  height: number;
  frames: number;
  total: number;
  nodes: NodeSweep[];
  counts: Record<SweepStatus, number>;
}

/** Reasons a node cannot be measured here: it needs a network, a camera, a microphone, a connected device or a file the user loads. */
export const SKIP: Record<string, string> = {
  'camera-in': 'needs a camera',
  'phone-camera': 'needs a phone camera link',
  'phone-link': 'needs a phone link',
  'phone-camera-rig': 'needs a phone link',
  'phone-motion': 'needs phone sensors',
  'screen-touch': 'needs a Screen Wall with screens',
  'screen-in': 'needs screen capture',
  'webpage-in': 'needs a network page',
  'url-in': 'needs a network address',
  'media-in': 'needs a file the user loads',
  'sprite-sheet-in': 'needs a file the user loads',
  'audio-file': 'needs a file the user loads',
  microphone: 'needs a microphone',
  'midi-device': 'needs a MIDI device',
  'splat-train': 'needs the desktop app (training program)',
  'track-camera': 'needs the desktop app',
  'world-ar': 'needs the AR view of a phone',
  'ar-camera': 'needs the AR view of a phone',
  'game-controller': 'needs a game controller',
  'audio-out': 'plays sound (no picture output)',
};

/** The source node used for each socket type (all of them need no required input, or only a picture). First choice; others are searched when it is missing. */
const PROVIDERS: Partial<Record<SocketType, { type: string; params?: Record<string, unknown> }>> = {
  image: { type: 'noise', params: { evolution: 8, scale: 60 } },
  mask: { type: 'gradient-mask' },
  number: { type: 'time' },
  vector: { type: 'vector' },
  color: { type: 'color' },
  model: { type: 'rock' },
  camera: { type: 'camera' },
  points: { type: 'to-points' },
  path: { type: 'draw-path' },
  motion: { type: 'walker' },
  terrain: { type: 'terrain-hills' },
  sdf: { type: 'sdf-shape' },
  material: { type: 'material' },
  palette: { type: 'palette' },
  regions: { type: 'detect-blobs' },
  audio: { type: 'oscillator' },
  midi: { type: 'midi-keyboard' },
  water: { type: 'water-surface' },
  crowd: { type: 'horde' },
  body: { type: 'animation' },
  blocks: { type: 'block-world' },
  letters: { type: 'write-on' },
  track: { type: 'race-track' },
  ragdoll: { type: 'ragdoll' },
  sky: { type: 'sky' },
  animal: { type: 'animal-pose' },
  face: { type: 'face-capture' },
};

const ins = (d: AnyNodeDef) => Object.entries(d.inputs) as [string, InputDef][];
const outs = (d: AnyNodeDef) => Object.entries(d.outputs) as [string, OutputDef][];

/** Every source gets its own seed, so two sources of one kind give different pictures (identical ones share one cached picture and confuse passes that read both). */
let seedCounter = 10;

export const usable = (d: AnyNodeDef | undefined): d is AnyNodeDef => !!d && !SKIP[d.id] && !d.requires?.length;

interface Built {
  graph: GraphDoc;
  nodeId: string;
  fed: string[];
  unfed: string[];
}

function providerFor(h: Harness, t: SocketType, avoid: string, depth: number): { def: AnyNodeDef; params?: Record<string, unknown> } | null {
  const curated = PROVIDERS[t];
  const cd = curated && h.registry.get(curated.type);
  if (usable(cd) && cd.id !== avoid) return { def: cd, params: curated!.params };
  if (depth > 2) return null;
  // fallback: the first usable node of a different type that has an output of this type and only needs things we can feed
  for (const d of h.registry.list()) {
    if (!usable(d) || d.id === avoid || d.category === 'output') continue;
    if (!outs(d).some(([, o]) => o.type === t)) continue;
    if (ins(d).some(([, i]) => i.required && i.type === t)) continue;
    return { def: d };
  }
  return null;
}

/** Add a source for socket type `t` (and what it needs) and wire it to `to`. Returns the source's description or null when impossible. */
function feed(h: Harness, g: GraphDoc, t: SocketType, to: { node: string; port: string }, avoid: string, depth = 0): { graph: GraphDoc; by: string } | null {
  const p = providerFor(h, t, avoid, depth);
  if (!p) return null;
  const added = addNode(g, h.registry, p.def.id, { x: -300 - depth * 300, y: 0 }, { ...(p.def.params.seed ? { seed: ++seedCounter } : {}), ...(p.def.id === 'gradient-mask' ? { from: [0.5, 0.01 * (++seedCounter % 40)] } : {}), ...p.params });
  let gg = added.graph;
  // the source's own required inputs
  for (const [name, inp] of ins(p.def)) {
    if (!inp.required) continue;
    const sub = feed(h, gg, inp.type, { node: added.node.id, port: name }, p.def.id, depth + 1);
    if (!sub) return null;
    gg = sub.graph;
  }
  for (const [port, o] of outs(p.def)) {
    const from = { node: added.node.id, port };
    if (!connectError(gg, h.registry, from, to) && o.type === t) return { graph: connect(gg, h.registry, from, to), by: p.def.id };
  }
  for (const [port] of outs(p.def)) {
    const from = { node: added.node.id, port };
    if (!connectError(gg, h.registry, from, to)) return { graph: connect(gg, h.registry, from, to), by: p.def.id };
  }
  return null;
}

export function buildMiniGraph(h: Harness, def: AnyNodeDef): Built {
  let graph = createGraph(`sweep ${def.id}`);
  graph.project = { ...graph.project, width: 640, height: 360, fps: 24, duration: 2, loop: false, referenceSide: 360 };
  const added = addNode(graph, h.registry, def.id, { x: 0, y: 0 }, defaultParams(def));
  graph = added.graph;
  const fed: string[] = [];
  const unfed: string[] = [];
  for (const [name, inp] of ins(def)) {
    if (name === 'mask' && (def as { onlyAffect?: boolean }).onlyAffect && !inp.required) {
      // the "only affect" mask of every maskable node is an optional extra, not part of what the node does
    }
    try {
      const r = feed(h, graph, inp.type, { node: added.node.id, port: name }, def.id);
      if (r) {
        graph = r.graph;
        fed.push(`${name}<-${r.by}`);
      } else unfed.push(name);
    } catch {
      unfed.push(name);
    }
  }
  return { graph, nodeId: added.node.id, fed, unfed };
}

const empty = (def: AnyNodeDef, status: SweepStatus, note?: string): NodeSweep => ({
  type: def.id, title: def.title, category: def.category, status, note, cpuMs: 0, totalMs: 0, cpuPerRenderMs: 0, rendered: 0, readbackMs: 0, wallMs: 0, fed: [], unfed: [], graphNodes: 0,
});

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<'timeout'>((res) => (timer = setTimeout(() => res('timeout'), ms)))]).finally(() => clearTimeout(timer!));
}

export async function runNodeSweep(opts: SweepOptions = {}): Promise<SweepReport> {
  const frames = opts.frames ?? 6;
  const limit = opts.timeoutMs ?? 20000;
  const h = await harness([], goldenHost);
  let engine = h.engine;
  const defs = h.registry.list().filter((d) => (!opts.only || opts.only.includes(d.id)) && (!opts.category || d.category === opts.category));
  const times = Array.from({ length: frames }, (_, i) => (i + 1) * 0.25);
  const results: NodeSweep[] = [];
  const report = (): SweepReport => {
    const counts: Record<SweepStatus, number> = { ok: 0, error: 0, timeout: 0, skipped: 0 };
    results.forEach((r) => counts[r.status]++);
    return { width: 640, height: 360, frames, total: defs.length, nodes: results, counts };
  };

  for (const def of defs) {
    let res: NodeSweep;
    if (SKIP[def.id]) res = empty(def, 'skipped', SKIP[def.id]);
    else if (def.requires?.length) res = empty(def, 'skipped', `needs ${def.requires.join(', ')}`);
    else {
      let timedOut = false;
      try {
        const built = buildMiniGraph(h, def);
        const out = Object.keys(def.outputs)[0];
        const work = (async (): Promise<NodeSweep> => {
          const evalAt = async (s: number) => {
            const r = await engine.evaluate({ graph: built.graph, node: built.nodeId, port: out, seconds: s });
            if (r.errors.size) {
              const own = r.errors.get(built.nodeId);
              if (own) throw new Error(own);
              const [[id, msg]] = [...r.errors];
              const t = built.graph.nodes.find((n) => n.id === id)?.type ?? id;
              throw new Error(`upstream ${t}: ${msg}`);
            }
            await h.gpu.device.queue.onSubmittedWorkDone();
            return r;
          };
          engine.measureGpu = false;
          engine.clear();
          await evalAt(0); // warm-up: shaders compile here
          const pass = async (measure: boolean) => {
            engine.measureGpu = measure;
            engine.clear();
            let ms = 0, rendered = 0;
            const rb0 = h.gpu.readWaitMs;
            const t0 = performance.now();
            for (const s of times) {
              const r = await evalAt(s);
              const t = r.timings.get(built.nodeId);
              if (t !== undefined) {
                ms += t;
                rendered++;
              }
            }
            const wall = performance.now() - t0;
            engine.measureGpu = false;
            return { ms, rendered, wall, rb: h.gpu.readWaitMs - rb0 };
          };
          const cpu = await pass(false);
          const all = await pass(true);
          const cpuMs = cpu.ms / frames;
          return {
            type: def.id, title: def.title, category: def.category, status: 'ok',
            cpuMs, totalMs: Math.max(all.ms / frames, cpuMs), cpuPerRenderMs: cpu.ms / Math.max(1, cpu.rendered), rendered: cpu.rendered,
            readbackMs: cpu.rb / frames, wallMs: cpu.wall / frames, fed: built.fed, unfed: built.unfed, graphNodes: built.graph.nodes.length,
          };
        })();
        const r = await withTimeout(work, limit);
        if (r === 'timeout') {
          timedOut = true;
          res = { ...empty(def, 'timeout', `over ${limit / 1000} s`), fed: built.fed, unfed: built.unfed, graphNodes: built.graph.nodes.length };
          work.catch(() => undefined);
        } else res = r;
      } catch (e) {
        res = empty(def, 'error', e instanceof Error ? e.message : String(e));
      }
      engine.measureGpu = false;
      if (timedOut) {
        // the stuck evaluation still holds the old engine's queue: carry on with a fresh engine
        engine = new Engine(h.gpu, h.registry, goldenHost);
      } else engine.clear();
    }
    results.push(res);
    opts.log?.(`${results.length}/${defs.length} ${def.id} ${res.status}${res.note ? ` (${res.note.slice(0, 80)})` : ` cpu ${res.cpuMs.toFixed(2)} total ${res.totalMs.toFixed(2)} rb ${res.readbackMs.toFixed(2)}`}`);
    if (results.length % 25 === 0) opts.onPartial?.(report());
  }
  const r = report();
  opts.onPartial?.(r);
  return r;
}

const f = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
const cell = (s: string | undefined) => (s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 90);

export function sweepMarkdown(r: SweepReport): string {
  const sorted = [...r.nodes].sort((a, b) => b.cpuMs - a.cpuMs || a.type.localeCompare(b.type));
  const out: string[] = [];
  out.push(
    '# Node sweep',
    '',
    `Every node type evaluated alone in a tiny graph (${r.width}x${r.height}, ${r.frames} frames after one warm-up). ${r.counts.ok} ok, ${r.counts.error} error, ${r.counts.timeout} timeout, ${r.counts.skipped} skipped.`,
    'Times are ms per frame for the node under test. "cpu" is the page\'s own time (a frame served from the cache counts 0), "total" includes the wait for the graphics card, "readback wait" is time inside readbacks for the whole mini graph, "mini-graph wall" is the wall-clock of the whole mini graph. Software GPU: GPU numbers are only relative.',
    '',
    '| node type | title | category | cpu ms | total ms | readback wait ms | mini-graph wall ms | status |',
    '|---|---|---|---|---|---|---|---|',
    ...sorted.map((n) => `| ${n.type} | ${cell(n.title)} | ${n.category} | ${f(n.cpuMs)} | ${f(n.totalMs)} | ${f(n.readbackMs)} | ${f(n.wallMs)} | ${n.status}${n.note ? `: ${cell(n.note)}` : ''} |`),
    '',
  );
  return out.join('\n');
}
