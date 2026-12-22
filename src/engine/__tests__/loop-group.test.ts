import { describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import { addNode, connect, createGraph, setParam } from '../graph';
import { cleanGroupParams, defOf, flattenGraph, groupData, makeGroup, ungroupNode, GROUP_TYPE, OWN_LOOP_TYPE } from '../group';
import { repeatTime } from '../lib/own-loop';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from '../types';
import { EvalGate } from '../../io/gate';
import { MemoryProcessLibrary, ProcessRuntime } from '../../io/processes';
import { parseGraph } from '../../io/projects';
import { withProcessResult } from '../process';
import type { Host, ProcessLive } from '../types';

/** Loop Groups (docs/ENGINE.md, "Loop Groups"): the inside of a group on a loop of its own, against the Repeat node. */

/** A picture that changes with time. */
const clock: AnyNodeDef = {
  id: 'lg-clock',
  title: 'c',
  category: 'generate',
  description: 'time as a colour',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ size: { width: 16, height: 16, unit: 1 }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(${(ctx.time.seconds / 16).toFixed(6)}, uv.x * 0.6, uv.y * 0.4, 1.0); }` }) }),
};
const seconds: AnyNodeDef = {
  id: 'lg-seconds',
  title: 't',
  category: 'math',
  description: 'the time',
  inputs: {},
  outputs: { value: { type: 'number' }, audio: { type: 'audio' }, at: { type: 'vector' } },
  params: {},
  render: (ctx) => ({ value: ctx.time.seconds, audio: null, at: [ctx.time.seconds, 0, 0] as never }),
};

type T = Awaited<ReturnType<typeof harness>>;
const base = (): GraphDoc => {
  const g = createGraph('l');
  return { ...g, project: { ...g.project, width: 16, height: 16, fps: 10, duration: 2, loop: true } };
};
function add(t: T, g: GraphDoc, type: string, params: Record<string, unknown> = {}) {
  const r = addNode(g, t.registry, type, { x: g.nodes.length * 200, y: 0 }, params);
  return { g: r.graph, id: r.node.id };
}
const set = (g: GraphDoc, id: string, values: Record<string, unknown>) => Object.entries(values).reduce((acc, [k, v]) => setParam(acc, id, k, v), g);

/** clock -> [color-adjust] in a group -> color-adjust. */
function pictureGraph(t: T, kind: 'group' | 'loop', values: Record<string, unknown> = {}) {
  let g = base();
  const s = add(t, g, 'lg-clock'); g = s.g;
  const ca = add(t, g, 'color-adjust', { brightness: 0.04 }); g = ca.g;
  const out = add(t, g, 'color-adjust'); g = out.g;
  g = connect(g, t.registry, { node: s.id, port: 'image' }, { node: ca.id, port: 'image' });
  g = connect(g, t.registry, { node: ca.id, port: 'image' }, { node: out.id, port: 'image' });
  const made = makeGroup(g, t.registry, [ca.id], { kind });
  return { graph: set(made.graph, made.group.id, values), gid: made.group.id, out: out.id, s: s.id, ca: ca.id };
}

/** clock -> color-adjust -> repeat -> color-adjust. */
function repeated(t: T, params: Record<string, unknown>) {
  let g = base();
  const s = add(t, g, 'lg-clock'); g = s.g;
  const ca = add(t, g, 'color-adjust', { brightness: 0.04 }); g = ca.g;
  const rp = add(t, g, 'repeat', params); g = rp.g;
  const out = add(t, g, 'color-adjust'); g = out.g;
  g = connect(g, t.registry, { node: s.id, port: 'image' }, { node: ca.id, port: 'image' });
  g = connect(g, t.registry, { node: ca.id, port: 'image' }, { node: rp.id, port: 'image' });
  g = connect(g, t.registry, { node: rp.id, port: 'image' }, { node: out.id, port: 'image' });
  return { graph: g, out: out.id };
}

async function same(t: T, a: { graph: GraphDoc; out: string }, b: { graph: GraphDoc; out: string }, at: number) {
  const ea = new Engine(t.gpu, t.registry, t.engine.host);
  const eb = new Engine(t.gpu, t.registry, t.engine.host);
  const ra = await ea.evaluate({ graph: a.graph, node: a.out, seconds: at });
  const rb = await eb.evaluate({ graph: b.graph, node: b.out, seconds: at });
  expect([...ra.errors.values(), ...rb.errors.values()]).toEqual([]);
  expect(await t.diff(ra.value as ImageValue, rb.value as ImageValue)).toBe(0);
  ea.clear();
  eb.clear();
}

/** lg-seconds in a Loop Group, one output wired out of it. */
function valueGraph(t: T, port: 'value' | 'audio' | 'at', values: Record<string, unknown> = {}) {
  let g = base();
  const s = add(t, g, 'lg-seconds'); g = s.g;
  const made = makeGroup(g, t.registry, [s.id], { kind: 'loop' });
  g = made.graph;
  if (port !== 'value') {
    const d = groupData(made.group);
    g = set(g, made.group.id, { outputs: [{ id: 'out1', name: port, type: port === 'at' ? 'vector' : 'audio' }], edges: d.edges.map((e) => ({ ...e, from: { node: s.id, port } })) });
  }
  return { graph: set(g, made.group.id, values), gid: made.group.id, s: s.id };
}
const read = async (t: T, graph: GraphDoc, node: string, at: number, port?: string) => {
  const r = await t.engine.evaluate({ graph, node, port, seconds: at });
  expect([...r.errors.values()]).toEqual([]);
  return r.value;
};

describe('loop groups', () => {
  it('a picture through a Loop Group is the chain followed by a Repeat node', async () => {
    const t = await harness([clock, seconds]);
    const lg = pictureGraph(t, 'loop', { loopSeconds: 0.7, loopSpeed: 2, loopStart: 0.3 });
    const rp = repeated(t, { length: 0.7, speed: 2, start: 0.3 });
    for (const at of [0, 0.4, 1.1, 1.9]) await same(t, lg, rp, at);
    // and it is not what the plain group shows
    const plain = pictureGraph(t, 'group');
    const a = await t.engine.evaluate({ graph: plain.graph, node: plain.out, seconds: 1.2 });
    const b = await new Engine(t.gpu, t.registry, t.engine.host).evaluate({ graph: lg.graph, node: lg.out, seconds: 1.2 });
    expect(await t.diff(a.value as ImageValue, b.value as ImageValue)).toBeGreaterThan(0);
  });

  it('made from the UI it loops in half the project loop and says so', async () => {
    const t = await harness([clock, seconds]);
    const r = pictureGraph(t, 'loop');
    const g = r.graph.nodes.find((n) => n.id === r.gid)!;
    expect(g.params.loopSeconds).toBe(1);
    const def = defOf(t.registry, g)!;
    expect(def.title).toBe('Loop Group');
    expect(def.summary!(g.params as never)).toBe('1 node · every 1 s · 1×');
    expect(def.summary!({ ...g.params, loopRun: true } as never)).toBe('1 node · keeps running · 1×');
  });

  it('a number and a vector output follow the own loop', async () => {
    const t = await harness([clock, seconds]);
    const p = { length: 0.8, speed: 1.5, keepRunning: false, start: 0, holdLength: true };
    const v = valueGraph(t, 'value', { loopSeconds: 0.8, loopSpeed: 1.5 });
    const at = valueGraph(t, 'at', { loopSeconds: 0.8, loopSpeed: 1.5 });
    for (const s of [0.2, 0.9, 1.7]) {
      const want = Math.round(repeatTime(s, p) * 10) / 10;
      expect(await read(t, v.graph, v.gid, s)).toBeCloseTo(want);
      expect(((await read(t, at.graph, at.gid, s)) as unknown as number[])[0]).toBeCloseTo(want);
    }
    // the inner node, looked at inside the open group, is on project time
    expect(await read(t, v.graph, `${v.gid}/${v.s}`, 1.7)).toBeCloseTo(1.7);
  });

  it('Loop length can be wired; Keep running never starts over', async () => {
    const t = await harness([clock, seconds]);
    const v = valueGraph(t, 'value');
    const m = add(t, v.graph, 'math', { op: 'add', a: 0.3, b: 0.2 });
    const wired = connect(m.g, t.registry, { node: m.id, port: 'value' }, { node: v.gid, port: 'loopSeconds' });
    expect(await read(t, wired, v.gid, 1.2)).toBeCloseTo(0.2);
    expect(await read(t, set(wired, v.gid, { loopRun: true, loopStart: 5 }), v.gid, 1.2)).toBeCloseTo(6.2);
  });

  it('works inside a Repeat group, a Loop Group inside a Loop Group, and ungroups', async () => {
    const t = await harness([clock, seconds]);
    const lg = pictureGraph(t, 'loop', { loopSeconds: 0.7 });
    const outer = makeGroup(lg.graph, t.registry, [lg.gid], { kind: 'repeat' });
    const nested = { graph: set(outer.graph, outer.group.id, { count: 1 }), out: lg.out };
    for (const at of [0.4, 1.6]) await same(t, nested, repeated(t, { length: 0.7 }), at);
    const twice = makeGroup(lg.graph, t.registry, [lg.gid], { kind: 'loop' });
    const both = { graph: set(twice.graph, twice.group.id, { loopSeconds: 0.5 }), out: lg.out };
    const flat = flattenGraph(both.graph).graph;
    expect(flat.nodes.filter((n) => n.type === OWN_LOOP_TYPE)).toHaveLength(2);
    // outer loop first (1.6 -> 0.1), then the inner one
    const chain = repeated(t, { length: 0.7 });
    const a = await t.engine.evaluate({ graph: both.graph, node: both.out, seconds: 1.3 });
    // 1.3 s is 0.3 s on the outer loop of 0.5 s
    const b = await new Engine(t.gpu, t.registry, t.engine.host).evaluate({ graph: chain.graph, node: chain.out, seconds: 0.3 });
    expect([...a.errors.values(), ...b.errors.values()]).toEqual([]);
    expect(await t.diff(a.value as ImageValue, b.value as ImageValue)).toBe(0);
    const back = ungroupNode(lg.graph, lg.gid).graph;
    expect(back.nodes.some((n) => n.type === GROUP_TYPE || n.type === OWN_LOOP_TYPE)).toBe(false);
  });

  it('bypassed it is a plain pass-through', async () => {
    const t = await harness([clock, seconds]);
    const lg = pictureGraph(t, 'loop', { loopSeconds: 0.5 });
    const off = { ...lg.graph, nodes: lg.graph.nodes.map((n) => (n.id === lg.gid ? { ...n, bypass: true } : n)) };
    expect(flattenGraph(off).graph.nodes.some((n) => n.type === OWN_LOOP_TYPE)).toBe(false);
  });

  it('a sound output is passed through unwrapped', async () => {
    const t = await harness([clock, seconds]);
    const a = valueGraph(t, 'audio');
    const view = flattenGraph(a.graph);
    expect(view.graph.nodes.some((n) => n.type === OWN_LOOP_TYPE)).toBe(false);
    expect(view.outputs.get(`${a.gid}:out1`)).toEqual({ node: `${a.gid}/${a.s}`, port: 'audio' });
  });

  it('points follow the own loop', async () => {
    const dot: AnyNodeDef = {
      id: 'lg-dot',
      title: 'p',
      category: 'math',
      description: 'one point at x = time',
      inputs: {},
      outputs: { points: { type: 'points' } },
      params: {},
      render: (ctx) => ({ points: { kind: 'points', count: 1, P: new Float32Array([ctx.time.seconds, 0, 0]), attrs: {} } }),
    };
    const t = await harness([dot]);
    const s = add(t, base(), 'lg-dot');
    const made = makeGroup(s.g, t.registry, [s.id], { kind: 'loop' });
    const graph = set(made.graph, made.group.id, { loopSeconds: 0.5 });
    const x = async (at: number) => ((await read(t, graph, made.group.id, at)) as unknown as { P: Float32Array }).P[0];
    expect(await x(0.3)).toBeCloseTo(0.3);
    expect(await x(1.2)).toBeCloseTo(0.2);
  });

  it('a baked Loop Group serves what it showed live', async () => {
    const lib = new MemoryProcessLibrary();
    const host: Host = {
      assetInfo: (id) => lib.assetInfo(id),
      assetFrame: (id, s) => lib.assetFrame(id, s),
      assetBytes: (id) => lib.assetBytes(id),
      processLive: (n): ProcessLive | null => rt.live(n),
    };
    const t = await harness([clock], host);
    lib.gpu = t.gpu;
    lib.onChange = () => t.engine.clear();
    const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
    const r = pictureGraph(t, 'loop', { loopSeconds: 0.5 });
    const done = withProcessResult(r.graph, t.registry, r.gid, await rt.run(r.graph, r.gid));
    expect(rt.status(done, r.gid)?.state).toBe('done');
    for (const at of [0.2, 1.3]) {
      const a = await t.engine.evaluate({ graph: done, node: r.out, seconds: at });
      const b = await new Engine(t.gpu, t.registry, t.engine.host).evaluate({ graph: r.graph, node: r.out, seconds: at });
      expect([...a.errors.values()]).toEqual([]);
      expect(await t.diff(a.value as ImageValue, b.value as ImageValue)).toBe(0);
    }
  });

  it('a plain group flattens as before', async () => {
    const t = await harness([clock, seconds]);
    const r = pictureGraph(t, 'group');
    const flat = flattenGraph(r.graph).graph;
    expect(flat.nodes.map((n) => n.id).sort()).toEqual([`${r.gid}/${r.ca}`, r.out, r.s].sort());
    expect(flat.edges).toHaveLength(2);
  });

  it('survives a file round trip; bad values are dropped or cut to range', async () => {
    const t = await harness([clock, seconds]);
    const r = pictureGraph(t, 'loop', { loopSeconds: 3, loopSpeed: 2, loopRun: true, loopStart: 1 });
    const read1 = parseGraph(JSON.parse(JSON.stringify(r.graph)));
    expect(groupData(read1.nodes.find((n) => n.id === r.gid)!)).toMatchObject({ kind: 'loop', loopSeconds: 3, loopSpeed: 2, loopRun: true, loopStart: 1 });
    const bad = { kind: 'loop', loopSeconds: -5, loopSpeed: 'fast', loopRun: 'yes', loopStart: Number.NaN };
    expect(groupData({ params: bad })).toMatchObject({ loopSeconds: 0.1, loopSpeed: undefined, loopRun: undefined, loopStart: undefined });
    const clean = cleanGroupParams(bad);
    expect(clean.loopSeconds).toBe(0.1);
    expect('loopSpeed' in clean || 'loopRun' in clean || 'loopStart' in clean).toBe(false);
  });
});
