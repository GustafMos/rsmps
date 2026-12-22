/** "Add transition": the pure setup (wires, frame, edit, undo, reuse, clamps) and, on the real nodes, the picture at the cut. GPU part needs headless WebGPU. */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph, wiresInto } from '../graph';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from '../types';
import { normalizeEdit, type EditClip, type MediaEdit } from './media-edit';
import {
  addTransition,
  addTransitionWires,
  canAddTransition,
  clampTransitionSeconds,
  placeTransition,
  transitionSources,
  useTransition,
  withTransitionLength,
  withoutTransition,
} from './transition-setup';

const clip = (o: Partial<EditClip> & { id: string }): EditClip => ({ kind: 'video', source: 0, track: 0, start: 0, in: 0, duration: 2, fadeIn: 0, fadeOut: 0, level: 1, ...o });
const three = (): MediaEdit => ({ clips: [clip({ id: 'a', source: 0, start: 0, duration: 2 }), clip({ id: 'b', source: 1, start: 2, duration: 2 }), clip({ id: 'c', source: 2, start: 4, duration: 2 })] });

const setup = async (edit: MediaEdit, extra: AnyNodeDef[] = []) => {
  const t = await harness(extra);
  let g = createGraph('t');
  g.project = { ...g.project, width: 8, height: 8, fps: 10, duration: 6, loop: false };
  const tl = addNode(g, t.registry, 'media-timeline', { x: 0, y: 0 }, { edit });
  return { t, g: tl.graph, id: tl.node.id };
};
const edit = (g: GraphDoc, id: string) => normalizeEdit(g.nodes.find((n) => n.id === id)!.params.edit);

describe('transition setup (pure)', () => {
  it('builds one Morph / Transition node in a frame called Transition, with real wires, and the edit has the transition', async () => {
    const { t, g, id } = await setup(three());
    const r = addTransition(g, t.registry, id, 'b');
    const node = r.graph.nodes.find((n) => n.id === r.nodeId)!;
    expect(node.type).toBe('transition');
    expect(r.graph.frames!.map((f) => f.label)).toEqual(['Transition']);
    expect(node.frame).toBe(r.frameId);
    const has = (fp: string, to: string, tp: string) => r.graph.edges.some((e) => e.from.node === fp.split(':')[0] && e.from.port === fp.split(':')[1] && e.to.node === to && e.to.port === tp);
    expect(has(`${id}:outgoing`, r.nodeId, 'a')).toBe(true);
    expect(has(`${id}:incoming`, r.nodeId, 'b')).toBe(true);
    expect(has(`${id}:progress`, r.nodeId, 'progress')).toBe(true);
    expect(has(`${r.nodeId}:image`, id, 'transitions')).toBe(true);
    expect(r.graph.edges.length).toBe(4);
    expect(edit(r.graph, id).transitions).toEqual([{ id: 't1', at: 'b', source: 0, duration: 0.5 }]);
    expect(r.wire).toBe(0);
    expect(transitionSources(r.graph, t.registry, id).map((s) => s.label)).toEqual(['Transition']);
  });

  it('does not change the graph it was given (so one undo step restores everything)', async () => {
    const { t, g, id } = await setup(three());
    const before = JSON.stringify(g);
    addTransition(g, t.registry, id, 'b');
    expect(JSON.stringify(g)).toBe(before);
  });

  it('a second new transition gets its own frame, "Transition 2", and the next wire; no node overlaps another', async () => {
    const { t, g, id } = await setup(three());
    const one = addTransition(g, t.registry, id, 'b');
    const two = addTransition(one.graph, t.registry, id, 'c');
    expect(two.graph.frames!.map((f) => f.label)).toEqual(['Transition', 'Transition 2']);
    expect(two.wire).toBe(1);
    expect(edit(two.graph, id).transitions!.map((x) => [x.at, x.source])).toEqual([['b', 0], ['c', 1]]);
    const a = two.graph.nodes.find((n) => n.id === one.nodeId)!;
    const b = two.graph.nodes.find((n) => n.id === two.nodeId)!;
    expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(300);
  });

  it('"Use transition" on a second cut adds no nodes, no frame and no wire', async () => {
    const { t, g, id } = await setup(three());
    const one = addTransition(g, t.registry, id, 'b');
    const used = useTransition(one.graph, id, 'c', 0);
    expect(used.nodes.length).toBe(one.graph.nodes.length);
    expect(used.edges.length).toBe(one.graph.edges.length);
    expect(used.frames!.length).toBe(1);
    expect(edit(used, id).transitions!.map((x) => [x.at, x.source])).toEqual([['b', 0], ['c', 0]]);
    expect(() => useTransition(one.graph, id, 'c', 3)).toThrow();
  });

  it('refuses a cut with no outgoing clip, a second transition on one cut, and non-video clips', () => {
    const e = three();
    expect(canAddTransition(e, 'a')).toBe(false); // first clip: nothing before it
    expect(canAddTransition(e, 'b')).toBe(true);
    expect(canAddTransition(e, 'nope')).toBe(false);
    const gap: MediaEdit = { clips: [clip({ id: 'a', start: 0, duration: 1 }), clip({ id: 'b', start: 3, duration: 1 })] };
    expect(canAddTransition(gap, 'b')).toBe(false); // the other clip ended before the cut
    const other: MediaEdit = { clips: [clip({ id: 'a', track: 0 }), clip({ id: 'b', track: 1, start: 2 })] };
    expect(canAddTransition(other, 'b')).toBe(false); // different track
    expect(canAddTransition({ ...e, transitions: [{ id: 't1', at: 'b', source: 0, duration: 1 }] }, 'b')).toBe(false);
    expect(canAddTransition({ clips: [clip({ id: 'a' }), clip({ id: 's', kind: 'audio', source: -1, start: 2 })] }, 's')).toBe(false);
  });

  it('addTransition on a cut with no outgoing clip throws and changes nothing', async () => {
    const { t, g, id } = await setup(three());
    expect(() => addTransition(g, t.registry, id, 'a')).toThrow();
    expect(() => placeTransition(g, id, 'a', 0)).toThrow();
  });

  it('wires alone (the editor adds the transition in a second step) leave the edit untouched', async () => {
    const { t, g, id } = await setup(three());
    const w = addTransitionWires(g, t.registry, id);
    expect(edit(w.graph, id).transitions).toBeUndefined();
    expect(wiresInto(w.graph, id, 'transitions').length).toBe(1);
    expect(edit(placeTransition(w.graph, id, 'b', w.wire), id).transitions![0].source).toBe(0);
  });

  it('the length is held between 0.1 s and what both clips allow', () => {
    const e: MediaEdit = { ...three(), transitions: [{ id: 't1', at: 'b', source: 0, duration: 0.5 }] };
    expect(clampTransitionSeconds(e, 't1', 0.01)).toBe(0.1);
    expect(clampTransitionSeconds(e, 't1', 1.3)).toBe(1.3);
    expect(clampTransitionSeconds(e, 't1', 99)).toBe(4); // both clips are 2 s long: the window is at most 2 x 2 s
    expect(clampTransitionSeconds(e, 't1', NaN)).toBe(0.5);
    expect(withTransitionLength(e, 't1', 0)!.transitions![0].duration).toBe(0.1);
    expect(withTransitionLength(e, 'zz', 1)).toBe(e);
    const short: MediaEdit = { clips: [clip({ id: 'a', duration: 2 }), clip({ id: 'b', start: 2, duration: 0.3 })], transitions: [{ id: 't1', at: 'b', source: 0, duration: 0.5 }] };
    expect(clampTransitionSeconds(short, 't1', 5)).toBeCloseTo(0.6, 9);
  });

  it('removing keeps the clips, and leaves no empty transitions list', () => {
    const e: MediaEdit = { ...three(), transitions: [{ id: 't1', at: 'b', source: 0, duration: 0.5 }] };
    expect(withoutTransition(e, 't1')).toEqual({ clips: e.clips });
    expect('transitions' in withoutTransition(e, 't1')).toBe(false);
  });

  it('a frame with a second node: the chooser lists the wires by the frame they come from', async () => {
    const { t, g, id } = await setup(three());
    const one = addTransition(g, t.registry, id, 'b');
    const two = addTransition(one.graph, t.registry, id, 'c');
    expect(transitionSources(two.graph, t.registry, id).map((s) => [s.wire, s.label])).toEqual([[0, 'Transition'], [1, 'Transition 2']]);
  });
});

/* ------------------------------------------------------------------ GPU */

const solid = (id: string, rgb: [number, number, number]): AnyNodeDef =>
  defineNode({
    id,
    title: id,
    category: 'input',
    description: 'test source',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render(ctx) {
      void ctx.time.seconds;
      return { image: ctx.gpu.pass({ size: { width: 8, height: 8 }, uniforms: { c: rgb }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.c, 1.0); }' }) };
    },
  });

describe('the picture at the cut comes from the Morph / Transition node', () => {
  it('at progress 0.5 a wipe shows pure A on one side and pure B on the other, not the plain cross-dissolve', async () => {
    const clips: EditClip[] = [clip({ id: 'r', source: 0, start: 0, duration: 1 }), clip({ id: 'b', source: 1, start: 1, duration: 2 })];
    const { t, g: g0, id } = await setup({ clips }, [solid('src-red', [1, 0, 0]), solid('src-blue', [0, 0, 1])]);
    let g = g0;
    for (const type of ['src-red', 'src-blue']) {
      const s = addNode(g, t.registry, type);
      g = connect(s.graph, t.registry, { node: s.node.id, port: 'image' }, { node: id, port: 'clips' });
    }
    const r = addTransition(g, t.registry, id, 'b', { duration: 1 });
    g = {
      ...r.graph,
      nodes: r.graph.nodes.map((n) => (n.id === r.nodeId ? { ...n, params: { ...n.params, mode: 'linear', softness: 0, angle: 0 } } : n)),
    };
    const px = async (x: number, seconds: number) => {
      const res = await t.engine.evaluate({ graph: g, node: id, port: 'image', seconds });
      if (res.errors.size) throw new Error([...res.errors.values()].join('; '));
      return [...(await t.pixels(res.value as ImageValue)).at(x, 4)].slice(0, 3);
    };
    const left = await px(0, 1.0);
    const right = await px(7, 1.0);
    for (const p of [left, right]) expect([p[0], p[2]].some((v) => v > 240) && [p[0], p[2]].some((v) => v < 15)).toBe(true); // pure red or pure blue, not [128,0,128]
    expect(left).not.toEqual(right);
    expect(await px(0, 0.5)).toEqual([255, 0, 0]); // progress 0 is exactly A
    expect((await px(0, 1.5))[2]).toBe(255); // progress 1 is exactly B
  });
});
