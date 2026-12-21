/**
 * Slot outputs (OutputDef.slot / InputDef.afterSlot): a node whose early part can feed itself through a wire that comes back into the same node.
 * Test-only "mini editor" with clips, a loop through a "mix" node into its transitions input, and every way back that must stay refused.
 * GPU tests (headless WebGPU).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addNode, connect, connectError, createGraph } from './graph';
import { groupData, makeGroup } from './group';
import { parseProjectText } from '../io/projects';
import { harness, type Harness } from './testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from './types';

const FPS = 10;
let t: Harness;
const calls = { a: 0, b: 0, early: 0, main: 0, mix: 0 };
let badMode: 'previous' | 'lastState' | 'afterPull' | null = null;

const sourceDef = (id: string, key: 'a' | 'b', rgba: [number, number, number, number]): AnyNodeDef =>
  ({
    id,
    title: id,
    category: 'input',
    description: 'test clip: a solid picture that reads the clock (drawn once per frame)',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render: (ctx: { time: { frame: number } }) => {
      void ctx.time.frame;
      calls[key]++;
      return { image: t.solid(4, 4, rgba) };
    },
  }) as unknown as AnyNodeDef;

/** frame -> progress, wrapping with the loop */
const progressAt = (frame: number) => (frame % 10) / 10;

const miniEditor = (): AnyNodeDef =>
  ({
    id: 'test-mini-editor',
    title: 'Mini editor',
    category: 'time',
    description: 'test node with slot outputs',
    inputs: {
      clips: { type: 'image', multi: true, lazy: true },
      transitions: { type: 'image', multi: true, lazy: true, afterSlot: true },
    },
    outputs: {
      image: { type: 'image' },
      outgoing: { type: 'image', slot: true },
      incoming: { type: 'image', slot: true },
      progress: { type: 'number', slot: true },
    },
    params: {},
    usesPrevious: true,
    render: async (ctx: any) => {
      if (ctx.part === 'slot') {
        calls.early++;
        if (badMode === 'previous') ctx.previous();
        if (badMode === 'lastState') ctx.lastState();
        if (badMode === 'afterPull') await ctx.pull('transitions', { wire: 0 });
        const frame = ctx.time.frame;
        return {
          outgoing: await ctx.pull('clips', { wire: 0 }),
          incoming: await ctx.pull('clips', { wire: 1 }),
          progress: progressAt(frame),
          image: null, // not the early part's business: the engine drops it
        };
      }
      calls.main++;
      const c0 = await ctx.pull('clips', { wire: 0 });
      const tr = await ctx.pull('transitions', { wire: 0 });
      return { image: tr ?? c0, progress: 99 /* dropped: slot output asked of the main part */ };
    },
  }) as unknown as AnyNodeDef;

const mixDef = (): AnyNodeDef =>
  ({
    id: 'test-mix',
    title: 'Test mix',
    category: 'color',
    description: 'test node: linear mix of two pictures',
    inputs: { a: { type: 'image' }, b: { type: 'image' }, progress: { type: 'number' } },
    outputs: { image: { type: 'image' } },
    params: { tweak: { type: 'number', default: 0, min: 0, max: 255, label: 'Tweak' } },
    render: async (ctx: any) => {
      calls.mix++;
      const a = await t.gpu.read(ctx.in.a, true);
      const b = await t.gpu.read(ctx.in.b, true);
      const p = (ctx.in.progress as number | null) ?? 0;
      const px = [0, 1, 2, 3].map((i) => Math.round(a[i] * (1 - p) + b[i] * p));
      px[1] = ctx.params.tweak;
      return { image: t.solid(4, 4, px as [number, number, number, number]) };
    },
  }) as unknown as AnyNodeDef;

beforeAll(async () => {
  t = await harness([sourceDef('test-clip-a', 'a', [200, 0, 0, 255]), sourceDef('test-clip-b', 'b', [0, 0, 100, 255]), miniEditor(), mixDef()]);
});

const w = (g: GraphDoc, from: [string, string], to: [string, string]) => connect(g, t.registry, { node: from[0], port: from[1] }, { node: to[0], port: to[1] });

interface Built { graph: GraphDoc; mini: string; mix: string; a: string; b: string }
let builds = 0;
/** Every build has a canvas of its own size, so no test finds another test's results in the engine cache. */
function build(): Built {
  let g = createGraph('slot');
  g.project = { ...g.project, fps: FPS, duration: 1, loop: true, width: 4 + ++builds, height: 4, referenceSide: 4 };
  const a = addNode(g, t.registry, 'test-clip-a', { x: 0, y: 0 });
  const b = addNode(a.graph, t.registry, 'test-clip-b', { x: 0, y: 100 });
  const mini = addNode(b.graph, t.registry, 'test-mini-editor', { x: 200, y: 0 });
  const mix = addNode(mini.graph, t.registry, 'test-mix', { x: 400, y: 0 });
  g = mix.graph;
  g = w(g, [a.node.id, 'image'], [mini.node.id, 'clips']);
  g = w(g, [b.node.id, 'image'], [mini.node.id, 'clips']);
  g = w(g, [mini.node.id, 'outgoing'], [mix.node.id, 'a']);
  g = w(g, [mini.node.id, 'incoming'], [mix.node.id, 'b']);
  g = w(g, [mini.node.id, 'progress'], [mix.node.id, 'progress']);
  g = w(g, [mix.node.id, 'image'], [mini.node.id, 'transitions']); // the loop: legal, it comes back through the afterSlot input
  return { graph: g, mini: mini.node.id, mix: mix.node.id, a: a.node.id, b: b.node.id };
}

const evalAt = async (g: GraphDoc, node: string, frame: number, port = 'image') => {
  const r = await t.engine.evaluate({ graph: g, node, port, seconds: frame / FPS });
  return r;
};
const rgbAt = async (g: GraphDoc, node: string, frame: number, port = 'image') => {
  const r = await evalAt(g, node, frame, port);
  if (r.errors.size) throw new Error([...r.errors.values()].join('; '));
  return [...(await t.pixels(r.value as ImageValue)).at(0, 0)];
};
const expectedMix = (frame: number, tweak = 0) => {
  const p = progressAt(frame);
  return [Math.round(200 * (1 - p)), tweak, Math.round(100 * p), 255];
};
const reset = () => Object.assign(calls, { a: 0, b: 0, early: 0, main: 0, mix: 0 });
const withTweak = (g: GraphDoc, mix: string, tweak: number): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === mix ? { ...n, params: { ...n.params, tweak } } : n)) });

describe('slot outputs', () => {
  it('registry: slot outputs and afterSlot inputs come as a pair, and a slot output cannot be delayed', () => {
    const base = miniEditor() as any;
    expect(() => t.registry.register({ ...base, id: 'test-bad-1', inputs: { clips: base.inputs.clips } })).toThrow(/slot outputs need at least one afterSlot input/);
    expect(() => t.registry.register({ ...base, id: 'test-bad-2', outputs: { image: base.outputs.image } })).toThrow(/afterSlot inputs need at least one slot output/);
    expect(() => t.registry.register({ ...base, id: 'test-bad-3', outputs: { ...base.outputs, outgoing: { type: 'image', slot: true, delayed: true } } })).toThrow(/may not be delayed/);
  });

  it('the loop out of a slot output and back into an afterSlot input is legal, and evaluates to the mix at that progress', async () => {
    const { graph, mini } = build();
    for (const f of [0, 3, 5, 9]) expect(await rgbAt(graph, mini, f)).toEqual(expectedMix(f));
  });

  it('the slot outputs can be looked at directly', async () => {
    const { graph, mini } = build();
    const r = await evalAt(graph, mini, 4, 'progress');
    expect(r.errors.size).toBe(0);
    expect(r.value).toBeCloseTo(0.4);
    expect((await rgbAt(graph, mini, 4, 'outgoing'))[0]).toBe(200);
    expect((await rgbAt(graph, mini, 4, 'incoming'))[2]).toBe(100);
  });

  it('keys: the early part ignores what is wired into Transitions, the main part does not', async () => {
    const { graph, mini, mix } = build();
    await rgbAt(graph, mini, 3);
    reset();
    await rgbAt(graph, mini, 3); // everything cached
    expect(calls).toMatchObject({ early: 0, main: 0, mix: 0 });
    const edited = withTweak(graph, mix, 7);
    expect(await rgbAt(edited, mini, 3)).toEqual(expectedMix(3, 7));
    expect(calls.mix).toBe(1);
    expect(calls.main).toBe(1);
    expect(calls.early).toBe(0); // same early-part key: served from the cache
    // and an edit of the editor's own clips side does reach the early part
    expect(calls.a).toBe(0);
  });

  it('draws: each clip is drawn once per frame (the early and main parts share the clip results)', async () => {
    const { graph, mini } = build();
    reset();
    await rgbAt(graph, mini, 2);
    expect(calls).toMatchObject({ a: 1, b: 1, early: 1, main: 1, mix: 1 });
    await rgbAt(graph, mini, 3);
    expect(calls).toMatchObject({ a: 2, b: 2, early: 2, main: 2, mix: 2 });
  });

  it('a view of the early part alone does not run the main part', async () => {
    const { graph, mini } = build();
    reset();
    await evalAt(graph, mini, 6, 'progress');
    expect(calls.main).toBe(0);
    expect(calls.mix).toBe(0);
  });

  it('refuses every other way back', async () => {
    const { graph, mini, mix } = build();
    // a non-slot output back into the node through a node: a loop (and the wire that closes the legal one is refused once this one exists)
    expect(connectError(graph, t.registry, { node: mini, port: 'image' }, { node: mix, port: 'a' })).toBe('That would create a loop');
    let h = createGraph('x');
    const m = addNode(h, t.registry, 'test-mini-editor', { x: 0, y: 0 });
    const x = addNode(m.graph, t.registry, 'test-mix', { x: 0, y: 0 });
    h = w(x.graph, [m.node.id, 'image'], [x.node.id, 'a']);
    expect(connectError(h, t.registry, { node: x.node.id, port: 'image' }, { node: m.node.id, port: 'transitions' })).toBe('That would create a loop');
    // a slot output into an input that is not afterSlot (directly, or through a node)
    expect(connectError(graph, t.registry, { node: mini, port: 'outgoing' }, { node: mini, port: 'clips' })).toBe('That would create a loop');
    expect(connectError(graph, t.registry, { node: mix, port: 'image' }, { node: mini, port: 'clips' })).toBe('That would create a loop');
    // the main part's own output straight back into itself
    expect(connectError(graph, t.registry, { node: mini, port: 'image' }, { node: mini, port: 'transitions' })).toBe('That would create a loop');
  });

  it('a time-shifted pull inside the loop sees the slot outputs of the shifted frame', async () => {
    let { graph, mini, mix } = build();
    const d = addNode(graph, t.registry, 'delay-value', { x: 300, y: 200 }, { amount: 2, units: 'frames', loopAware: false });
    graph = d.graph;
    graph = graph.edges.reduce((g, e) => (e.to.node === mix && e.to.port === 'progress' ? { ...g, edges: g.edges.filter((x) => x.id !== e.id) } : g), graph);
    graph = w(graph, [mini, 'progress'], [d.node.id, 'value']);
    graph = w(graph, [d.node.id, 'value'], [mix, 'progress']);
    for (const f of [5, 6, 7, 3, 9]) {
      const p = Math.max(0, f - 2) / 10;
      expect(await rgbAt(graph, mini, f)).toEqual([Math.round(200 * (1 - p)), 0, Math.round(100 * p), 255]);
    }
  });

  it('a stateful node (Previous Value) inside the loop steps once per frame, as outside it', async () => {
    let { graph, mini, mix } = build();
    const l = addNode(graph, t.registry, 'last-frame', { x: 300, y: 200 });
    graph = l.graph;
    graph = graph.edges.reduce((g, e) => (e.to.node === mix && e.to.port === 'progress' ? { ...g, edges: g.edges.filter((x) => x.id !== e.id) } : g), graph);
    graph = w(graph, [mini, 'progress'], [l.node.id, 'value']);
    graph = w(graph, [l.node.id, 'value'], [mix, 'progress']);
    for (const f of [0, 1, 2, 3, 3, 4]) {
      const p = Math.max(0, f - 1) / 10; // frame f shows what the early part gave at f - 1 (start value 0 at the first frame)
      expect(await rgbAt(graph, mini, f)).toEqual([Math.round(200 * (1 - p)), 0, Math.round(100 * p), 255]);
    }
  });

  it('scrubbing back and forth and wrapping the loop leaves no stale values', async () => {
    const { graph, mini } = build();
    for (const f of [0, 4, 9, 2, 7, 7, 1, 10, 13, 5, 19, 0, 9, 3]) expect(await rgbAt(graph, mini, f), `frame ${f}`).toEqual(expectedMix(f));
  });

  it('the early part may not read an afterSlot input, use ctx.previous or ctx.lastState (clear errors)', async () => {
    for (const [mode, text] of [['afterPull', /afterSlot input "transitions"/], ['previous', /ctx\.previous/], ['lastState', /ctx\.lastState/]] as const) {
      badMode = mode;
      const { graph, mini } = build();
      const r = await evalAt(graph, mini, 1, 'progress');
      expect([...r.errors.values()].join(';')).toMatch(text);
    }
    badMode = null;
  });

  it('a node with slot outputs and nothing wired into them behaves as a plain node', async () => {
    let g = createGraph('plain');
    g.project = { ...g.project, fps: FPS, width: 4, height: 4, referenceSide: 4 };
    const a = addNode(g, t.registry, 'test-clip-a', { x: 0, y: 0 });
    const mini = addNode(a.graph, t.registry, 'test-mini-editor', { x: 200, y: 0 });
    g = w(mini.graph, [a.node.id, 'image'], [mini.node.id, 'clips']);
    expect(await rgbAt(g, mini.node.id, 2)).toEqual([200, 0, 0, 255]);
  });

  it('a slot node inside a group together with its loop nodes: legal, works, and a project file with it is left untouched', async () => {
    const { graph, mini, mix, a, b } = build();
    const made = makeGroup(graph, t.registry, [a, b, mini, mix]);
    expect(groupData(made.group).inputs.length).toBe(0); // the whole loop is inside
    for (const f of [0, 3, 7]) expect(await rgbAt(made.graph, made.group.id, f, 'out1')).toEqual(expectedMix(f));
    const opened = parseProjectText(JSON.stringify(made.graph), 'x.json', { registry: t.registry, notes: [] });
    expect(groupData(opened.nodes.find((n) => n.id === made.group.id)!).edges.length).toBe(groupData(made.group).edges.length);
    const plain = parseProjectText(JSON.stringify(graph), 'x.json', { registry: t.registry, notes: [] });
    expect(plain.edges.length).toBe(graph.edges.length); // the slot loop at the top level: untouched
  });

  it('a loop that crosses the group boundary is refused with the normal loop message (a group is one unit from outside)', () => {
    const { graph, mini, mix, a, b } = build();
    // the editor and the mix outside, the closing wire (mix -> transitions) not made yet: group the editor with its clips only
    const open = { ...graph, edges: graph.edges.filter((e) => !(e.from.node === mix && e.to.node === mini)) };
    const made = makeGroup(open, t.registry, [a, b, mini]);
    const data = groupData(made.group);
    const mixIn = made.graph.edges.find((e) => e.to.node === mix && e.from.node === made.group.id)!;
    expect(mixIn).toBeTruthy();
    // a new group input: mix's picture back into the group closes the loop group -> mix -> group, whatever happens inside
    const withInput = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === made.group.id ? { ...n, params: { ...n.params, inputs: [...data.inputs, { id: 'in9', name: 'Back', type: 'image' }] } } : n)) };
    expect(connectError(withInput, t.registry, { node: mix, port: 'image' }, { node: made.group.id, port: 'in9' })).toBe('That would create a loop');
  });
});
