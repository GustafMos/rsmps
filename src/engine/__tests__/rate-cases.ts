/**
 * Every node with a speed setting, rendered with those speeds counted PER SECOND: the picture at a given second must not depend on the
 * project's Loop. A node that still multiplies the value by `ctx.time.phase` itself fails here. Shared by the rate-shard tests.
 */
import { expect, it } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { rateKey, takesRate } from '../lib/rate-clock';
import { harness, type Harness } from '../testing';
import type { AnyNodeDef, PathValue } from '../types';

const W = 40;
const PATH: PathValue = { kind: 'path', pts: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], closed: true, length: 8 };
const pathSource = defineNode({ id: 'test-rate-path', title: 'Path', category: 'input', description: 't', keywords: [], inputs: {}, outputs: { path: { type: 'path' } }, params: {}, render: () => ({ path: PATH }) });

/** Where a needed input comes from: [node type, output port]. */
const SOURCES: Record<string, [string, string]> = {
  path: ['test-rate-path', 'path'],
  sdf: ['sdf-shape', 'sdf'],
  terrain: ['terrain-hills', 'terrain'],
  model: ['modeler-3d', 'model'],
  points: ['to-points', 'points'],
};

/** Settings that make the speeds visible (only the ones a node has, never a speed itself). */
const SHOW: Record<string, unknown> = { amount: 0.5, motion: 'circle', animate: 'rotate', sweepDepth: 0.4, hum: 0.5, noise: 0, paletteMix: 0.5, wobble: 0.3, tracking: 0.3, speckBand: 'rolling', speckAnimate: true, speckFlicker: 0, speckAmount: 1, dropouts: 0.5, spans: 'brightness', sweepAmount: 0.5, model: 'hologram', dNoise: 0.2, dExplode: 0.3, waveX: 8, waveY: 6, displaceAmount: 0.3, modifier: 'displace', strength: 1 };
const PER_NODE: Record<string, Record<string, unknown>> = {
  array: { mode: 'infinite' },
  kaleidoscope: { mode: 'logpolar' },
  'array-3d': { layout: 'tunnel' },
  'keyframes-xy': { mode: 'curves' },
  'ascii-art': { motion: 'rain' },
  voronoi: { motion: 0.8, scale: 8, lineWidth: 1 },
  'analog-video': { animate: true, noise: 0, colorNoise: 0, jitter: 0, dotCrawl: false, dropouts: 0, headSwitch: 0, wrinkle: 0, tearing: 0, ghost: 0, interlace: false, tracking: 0 },
};
/** Nodes whose output cannot show motion with these test inputs (no data to move), so only equality across loops is asked. */
const MAY_STAND_STILL = new Set(['model-3d', 'splat-3d', 'splat-train', 'scan-3d', 'boolean-3d', 'loop-sync', 'camera', 'specks', 'copies-path', 'text-path', 'image-to-splats', 'lumpy-3d', 'noise-move-points', 'keyframes-color', 'keyframes-curve', 'keyframes', 'animate', 'keyframes-xy', 'audio-filter', 'filter']);

export const speedKeys = (def: AnyNodeDef): string[] => Object.entries(def.params).filter(([, p]) => takesRate(p as never)).map(([k]) => k);

async function render(t: Harness, def: AnyNodeDef, rate: number, seconds: number, loopLength: number): Promise<{ pictures: Float32Array[]; values: string }> {
  const ps = def.params as Record<string, { type: string; options?: { value: string }[] }>;
  const keys = speedKeys(def);
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries({ ...SHOW, ...PER_NODE[def.id] })) {
    const p = ps[k];
    if (!p || keys.includes(k)) continue;
    if (p.type === 'enum' ? p.options!.some((o) => o.value === v) : p.type === (typeof v === 'boolean' ? 'bool' : 'number')) params[k] = v;
  }
  keys.forEach((k, i) => {
    params[k] = rate + i * 0.11;
    params[rateKey(k)] = 'second';
  });
  let graph = createGraph('rate');
  // the project is longer than the loop and the same length in both runs: only the Loop differs
  graph.project = { ...graph.project, fps: 10, duration: 28, loopLength, loop: true, width: W, height: W, referenceSide: W };
  const added = addNode(graph, t.registry, def.id, { x: 0, y: 0 }, params);
  graph = added.graph;
  const picture = () => t.source(t.fromFn(W, W, (x, y) => (Math.min(x, y, W - 1 - x, W - 1 - y) < 8 || (x ^ y) % 7 === 0 ? [(x * 6) & 255, (y * 6) & 255, 90 + ((x ^ y) & 1) * 80, 255] : [20, 200, 20, x < W / 2 ? 255 : 0])));
  for (const [name, input] of Object.entries(def.inputs as Record<string, { type: string; required?: boolean }>)) {
    const from: [string, string] | undefined = input.type === 'image' ? (input.required || name === 'image' ? [picture(), 'out'] : undefined) : input.required || input.type === 'path' || (def.id === 'group-3d' && name === 'models') ? SOURCES[input.type] : undefined;
    if (!from) continue;
    const s = addNode(graph, t.registry, from[0], { x: 0, y: 0 });
    graph = connect(s.graph, t.registry, { node: s.node.id, port: from[1] }, { node: added.node.id, port: name });
  }
  const pictures: Float32Array[] = [];
  const values: unknown[] = [];
  for (const port of Object.keys(def.outputs)) {
    const r = await t.engine.evaluate({ graph, node: added.node.id, port, seconds });
    const err = r.errors.get(added.node.id);
    if (err) throw new Error(`${def.id}: ${err}`);
    const v = r.value as unknown;
    if (v && typeof v === 'object' && 'texture' in v) pictures.push(Float32Array.from(await t.gpu.read(v as never, false)));
    else values.push(v);
  }
  const text = JSON.stringify(values, (k, x) => {
    // (ids are new in every graph; a model part's `from` is the id of the node that made it)
    if (k === 'id' || k === 'key' || k === 'liveKey' || k === 'from') return undefined;
    if (ArrayBuffer.isView(x)) return Array.from(x as unknown as ArrayLike<number>).slice(0, 200).map((n) => Math.round(n * 1e4) / 1e4);
    return typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : typeof x === 'bigint' ? 0 : x;
  });
  return { pictures, values: text ?? '' };
}

const maxDiff = (a: Float32Array[], b: Float32Array[]): number => a.reduce((m, x, i) => x.reduce((n, v, j) => Math.max(n, Math.abs(v - b[i][j])), m), 0);

/** Run the check for every node with speeds whose position in the list is `shard` of `shards`. */
export function rateShard(shard: number, shards: number): void {
  it(`per second: the same second gives the same picture whatever the Loop (part ${shard + 1})`, async () => {
    const t = await harness([pathSource]);
    const defs = t.registry
      .list()
      .filter((d) => !d.id.startsWith('test-') && !d.audio && speedKeys(d).length > 0)
      .sort((a, b) => a.id.localeCompare(b.id))
      .filter((_, i) => i % shards === shard);
    const differs: string[] = [];
    const still: string[] = [];
    for (const def of defs) {
      // 1.3 s and 9.7 s: past the end of both loops, at moments where a phase based speed would show
      const a4 = await render(t, def, 0.37, 9.7, 4);
      const a7 = await render(t, def, 0.37, 9.7, 7);
      if (maxDiff(a4.pictures, a7.pictures) > 2 || a4.values !== a7.values) differs.push(def.id);
      const early = await render(t, def, 0.37, 1.3, 4);
      if (!MAY_STAND_STILL.has(def.id) && maxDiff(a4.pictures, early.pictures) === 0 && a4.values === early.values) still.push(def.id);
    }
    expect({ differs, still }).toEqual({ differs: [], still: [] });
  }, 300_000);
}
