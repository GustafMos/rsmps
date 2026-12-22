/**
 * Media Timeline custom transitions: the pure lookup (transitionAt and friends) and the node (Transitions input, Outgoing / Incoming /
 * Progress outputs). GPU tests need headless WebGPU.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { MAX_TRANSITION_SECONDS, nearestTransition, normalizeEdit, removeClip, remapSources, splitAt, transitionAt, transitionWeight, transitionsShadowedAt, type EditClip, type EditTransition, type MediaEdit, weightAt } from '../../lib/media-edit';
import { harness } from '../../testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from '../../types';
import def from './media-timeline.node';

const clip = (o: Partial<EditClip> & { id: string }): EditClip => ({ kind: 'video', source: 0, track: 0, start: 0, in: 0, duration: 2, fadeIn: 0, fadeOut: 0, level: 1, ...o });
const tr = (o: Partial<EditTransition> & { id: string; at: string }): EditTransition => ({ source: 0, duration: 1, ...o });
const base = (): EditClip[] => [clip({ id: 'a', source: 0, start: 0, duration: 1 }), clip({ id: 'b', source: 1, start: 1, in: 5, duration: 2 })];

describe('transitionAt (pure)', () => {
  const e: MediaEdit = { clips: base(), transitions: [tr({ id: 't1', at: 'b', duration: 1 })] };

  it('the window is centred on the cut; progress runs 0 to 1', () => {
    expect(transitionAt(e, 0.49)).toBeNull();
    expect(transitionAt(e, 1.51)).toBeNull();
    expect(transitionAt(e, 0.5)!.progress).toBeCloseTo(0, 9);
    expect(transitionAt(e, 1)!.progress).toBeCloseTo(0.5, 9);
    expect(transitionAt(e, 1.25)!.progress).toBeCloseTo(0.75, 9);
    expect(transitionAt(e, 1.5)!.progress).toBeCloseTo(1, 9);
  });

  it('gives the clips and the source time to pull for each, which may run past an edge', () => {
    const r = transitionAt(e, 1.25)!;
    expect(r.outgoing.id).toBe('a');
    expect(r.incoming.id).toBe('b');
    expect(r.aSeconds).toBeCloseTo(1.25, 9); // past the outgoing clip's end (1)
    expect(r.bSeconds).toBeCloseTo(5.25, 9);
    expect(transitionAt(e, 0.5)!.bSeconds).toBeCloseTo(4.5, 9); // before the incoming clip's in point
  });

  it('the outgoing clip is the latest-ending one on the same track that ends at or overlaps the cut', () => {
    const clips = [clip({ id: 'x', source: 2, start: 0, duration: 1.2 }), ...base(), clip({ id: 'y', source: 3, track: 1, start: 0, duration: 5 })];
    expect(transitionAt({ clips, transitions: [tr({ id: 't', at: 'b' })] }, 1)!.outgoing.id).toBe('x');
  });

  it('a transition with no outgoing clip is ignored', () => {
    const solo: MediaEdit = { clips: [clip({ id: 'b', start: 1, duration: 2 })], transitions: [tr({ id: 't', at: 'b' })] };
    expect(transitionAt(solo, 1)).toBeNull();
    expect(nearestTransition(solo, 1)).toBeNull();
    const gap: MediaEdit = { clips: [clip({ id: 'a', start: 0, duration: 0.5 }), clip({ id: 'b', start: 1, duration: 2 })], transitions: [tr({ id: 't', at: 'b' })] };
    expect(transitionAt(gap, 1)).toBeNull(); // the other clip ended before the cut
  });

  it('when two are active the lower track wins and the other is shadowed', () => {
    const clips = [...base(), clip({ id: 'c', source: 2, track: 1, start: 0, duration: 1 }), clip({ id: 'd', source: 3, track: 1, start: 1, duration: 2 })];
    const two: MediaEdit = { clips, transitions: [tr({ id: 'hi', at: 'd', source: 1 }), tr({ id: 'lo', at: 'b', source: 0 })] };
    expect(transitionAt(two, 1)!.tr.id).toBe('lo');
    expect(transitionsShadowedAt(two, 1).map((x) => x.id)).toEqual(['hi']);
    expect(transitionsShadowedAt(two, 3)).toEqual([]);
  });

  it('outside every window the nearest transition is held at progress 0.5', () => {
    const clips = [...base(), clip({ id: 'c', source: 2, start: 3, duration: 1 })];
    const two: MediaEdit = { clips, transitions: [tr({ id: 't1', at: 'b' }), tr({ id: 't2', at: 'c', source: 1 })] };
    expect(nearestTransition(two, 0)!.tr.id).toBe('t1');
    expect(nearestTransition(two, 4)!.tr.id).toBe('t2');
    expect(nearestTransition(two, 4)!.progress).toBe(0.5);
    expect(nearestTransition({ clips: base() }, 1)).toBeNull();
  });
});

describe('transitionWeight (pure)', () => {
  const weight = (clips: EditClip[], t: number) => transitionWeight(transitionAt({ clips, transitions: [tr({ id: 't1', at: 'b' })] }, t)!, t);
  const pair = (a: Partial<EditClip> = {}, b: Partial<EditClip> = {}) => [clip({ id: 'a', start: 0, duration: 2, ...a }), clip({ id: 'b', start: 2, duration: 2, ...b })];

  it('is exactly 1 for two clips at full level without fades', () => {
    for (const t of [1.5, 1.7, 2, 2.3, 2.5]) expect(weight(pair(), t)).toBe(1);
  });

  it('goes from the outgoing level to the incoming one', () => {
    const clips = pair({ level: 0.5 });
    expect(weight(clips, 1.5)).toBeCloseTo(0.5, 9);
    expect(weight(clips, 2)).toBeCloseTo(0.75, 9);
    expect(weight(clips, 2.5)).toBeCloseTo(1, 9);
  });

  it('the fades at the cut do not count, the other two do', () => {
    expect(weight(pair({ fadeOut: 1 }, { fadeIn: 1 }), 2)).toBe(1);
    expect(weight(pair({ fadeIn: 2 }), 1.5)).toBeCloseTo(0.75, 9); // outgoing still fading in
    expect(weight(pair({}, { fadeOut: 2 }), 2.5)).toBeCloseTo(0.75, 9); // incoming already fading out
  });

  it('does not jump at either end of the window', () => {
    const clips = pair({ level: 0.5, fadeIn: 1.8 }, { level: 0.8, fadeOut: 1.8 });
    const [a, b] = clips;
    expect(weight(clips, 1.5)).toBeCloseTo(weightAt(a, 1.5), 9);
    expect(weight(clips, 2.5)).toBeCloseTo(weightAt(b, 2.5), 9);
  });
});

describe('transitions in the edit data', () => {
  it('normalizeEdit drops transitions whose clip is gone, clamps the length and keeps ids unique', () => {
    const raw = { clips: base(), transitions: [tr({ id: 'k', at: 'b', duration: 0 }), tr({ id: 'k', at: 'zzz' }), tr({ id: 'k', at: 'a', duration: 999 }), tr({ id: 'dup', at: 'a' }), 5, null] };
    const n = normalizeEdit(raw);
    expect(n.transitions!.map((x) => [x.id, x.at, x.duration])).toEqual([['k', 'b', 0.04], ['k_1', 'a', MAX_TRANSITION_SECONDS]]);
    expect(normalizeEdit({ clips: base(), transitions: [tr({ id: 'k', at: 'gone' })] })).toEqual({ clips: base() }); // no empty array is written
  });

  it('an edit without transitions round-trips byte-identical', () => {
    const e: MediaEdit = { clips: base() };
    const json = JSON.stringify(normalizeEdit(e)); // (normalize writes keys in its own order)
    expect(JSON.stringify(normalizeEdit(JSON.parse(json)))).toBe(json);
    expect('transitions' in normalizeEdit(e)).toBe(false);
    expect('transitions' in removeClip(e, 'a')).toBe(false);
    expect('transitions' in splitAt(e, 'a', 0.5).edit).toBe(false);
    expect('transitions' in remapSources(e, 'transitions', ['w'], [])).toBe(false);
  });

  it('editing keeps the transitions, deleting the incoming clip takes its transition with it', () => {
    const e: MediaEdit = { clips: base(), transitions: [tr({ id: 't', at: 'b' })] };
    expect(splitAt(e, 'b', 2).edit.transitions).toHaveLength(1);
    expect(removeClip(e, 'b').transitions).toBeUndefined();
    expect(removeClip(e, 'a').transitions).toHaveLength(1);
  });

  it('a removed or reordered Transitions wire is followed', () => {
    const e: MediaEdit = { clips: base(), transitions: [tr({ id: 't', at: 'b', source: 1 })] };
    expect(remapSources(e, 'transitions', ['w0', 'w1'], ['w1', 'w0']).transitions![0].source).toBe(0);
    expect(remapSources(e, 'transitions', ['w0', 'w1'], ['w0']).transitions).toBeUndefined();
  });

  it('the summary counts transitions only when there are some', () => {
    const summary = (edit: unknown) => (def.summary as (p: Record<string, unknown>) => string)({ edit });
    expect(summary({ clips: base() })).toBe('2 clips · 00:03.0');
    expect(summary({ clips: base(), transitions: [tr({ id: 't', at: 'b' })] })).toBe('2 clips · 00:03.0 · 1 transition');
  });
});

/* ------------------------------------------------------------------ GPU */

const calls = { red: 0, blue: 0, green: 0, mix: 0 };
const solidSource = (id: string, key: keyof typeof calls, rgb: [number, number, number]): AnyNodeDef =>
  defineNode({
    id,
    title: id,
    category: 'input',
    description: 'test source',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render(ctx) {
      calls[key]++;
      void ctx.time.seconds;
      return { image: ctx.gpu.pass({ size: { width: 8, height: 8 }, uniforms: { c: rgb }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.c, 1.0); }' }) };
    },
  });

let tt: Awaited<ReturnType<typeof harness>>;
const mixDef = (): AnyNodeDef =>
  ({
    id: 'test-mix',
    title: 'Test mix',
    category: 'color',
    description: 'test node: linear mix of two pictures',
    inputs: { a: { type: 'image' }, b: { type: 'image' }, progress: { type: 'number' } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: async (ctx: any) => {
      calls.mix++;
      const a = await tt.gpu.read(ctx.in.a, true);
      const b = await tt.gpu.read(ctx.in.b, true);
      const p = (ctx.in.progress as number | null) ?? 0;
      const px = [0, 1, 2, 3].map((i) => Math.round(a[i] * (1 - p) + b[i] * p));
      return { image: tt.solid(8, 8, px as [number, number, number, number]) };
    },
  }) as unknown as AnyNodeDef;

interface Built { g: GraphDoc; node: string }
async function build(edit: MediaEdit, opts: { wireMix?: boolean } = {}): Promise<Built> {
  tt = await harness([solidSource('src-red', 'red', [1, 0, 0]), solidSource('src-blue', 'blue', [0, 0, 1]), solidSource('src-green', 'green', [0, 1, 0]), mixDef()]);
  const t = tt;
  let g = createGraph('tt');
  g.project = { ...g.project, width: 8, height: 8, fps: 10, duration: 6, loop: false };
  const tl = addNode(g, t.registry, 'media-timeline', { x: 0, y: 0 }, { edit });
  g = tl.graph;
  for (const type of ['src-red', 'src-blue', 'src-green']) {
    const s = addNode(g, t.registry, type);
    g = connect(s.graph, t.registry, { node: s.node.id, port: 'image' }, { node: tl.node.id, port: 'clips' });
  }
  if (opts.wireMix !== false) {
    const mix = addNode(g, t.registry, 'test-mix');
    g = mix.graph;
    const w = (from: [string, string], to: [string, string]) => (g = connect(g, t.registry, { node: from[0], port: from[1] }, { node: to[0], port: to[1] }));
    w([tl.node.id, 'outgoing'], [mix.node.id, 'a']);
    w([tl.node.id, 'incoming'], [mix.node.id, 'b']);
    w([tl.node.id, 'progress'], [mix.node.id, 'progress']);
    w([mix.node.id, 'image'], [tl.node.id, 'transitions']);
  }
  return { g, node: tl.node.id };
}
const rgb = async (b: Built, seconds: number, port = 'image') => {
  const r = await tt.engine.evaluate({ graph: b.g, node: b.node, port, seconds });
  if (r.errors.size) throw new Error([...r.errors.values()].join('; '));
  const p = (await tt.pixels(r.value as ImageValue)).at(4, 4);
  return [...p].slice(0, 3);
};
const near = (got: number[], want: number[], tol = 2) => got.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(tol));
const reset = () => Object.assign(calls, { red: 0, blue: 0, green: 0, mix: 0 });

// red 0..1 (wire 0), blue 1..3 (wire 1), a 1 s transition on the cut
const trEdit = (extra: EditClip[] = []): MediaEdit => ({ clips: [clip({ id: 'r', source: 0, start: 0, duration: 1 }), clip({ id: 'b', source: 1, start: 1, duration: 2 }), ...extra], transitions: [tr({ id: 't', at: 'b', source: 0, duration: 1 })] });

describe('media-timeline custom transition', () => {
  it('shows the transition frame: pure A, half mix, pure B', async () => {
    const b = await build(trEdit());
    near(await rgb(b, 0.5), [255, 0, 0]);
    near(await rgb(b, 1.0), [128, 0, 128]);
    near(await rgb(b, 1.5), [0, 0, 255]);
    near(await rgb(b, 0.2), [255, 0, 0]); // outside the window: the clip itself
    near(await rgb(b, 2.5), [0, 0, 255]);
  });

  it('a clip on a higher track still covers it', async () => {
    const b = await build(trEdit([clip({ id: 'g', source: 2, track: 1, start: 0.8, duration: 0.5 })]));
    near(await rgb(b, 1.0), [0, 255, 0]);
  });

  it('draws each source once per frame during the window', async () => {
    const b = await build(trEdit());
    reset();
    await rgb(b, 1.0);
    expect(calls).toMatchObject({ red: 1, blue: 1, green: 0, mix: 1 });
  });

  it('with Transitions unwired the old cross-dissolve result is unchanged', async () => {
    const clips = [clip({ id: 'r', source: 0, start: 0, duration: 1.5 }), clip({ id: 'b', source: 1, start: 1, duration: 2 })];
    const plain = await build({ clips }, { wireMix: false });
    const withTr = await build({ clips, transitions: [tr({ id: 't', at: 'b' })] }, { wireMix: false });
    for (const s of [0.5, 1.0, 1.2, 1.4, 2]) expect(await rgb(withTr, s)).toEqual(await rgb(plain, s));
    near(await rgb(plain, 1.2), [153, 0, 102], 3); // really the dissolve (frame 12: the later clip is 40% in)
  });

  it('an edit without transitions behaves as before', async () => {
    const b = await build({ clips: [clip({ id: 'r', source: 0, start: 0, duration: 1 }), clip({ id: 'b', source: 1, start: 1, duration: 2 })] }, { wireMix: false });
    near(await rgb(b, 0.5), [255, 0, 0]);
    near(await rgb(b, 1.5), [0, 0, 255]);
  });

  it("viewing Outgoing outside every window gives the nearest transition's outgoing clip, Progress 0.5", async () => {
    const b = await build(trEdit());
    near(await rgb(b, 2.8, 'outgoing'), [255, 0, 0]);
    near(await rgb(b, 2.8, 'incoming'), [0, 0, 255]);
    const r = await tt.engine.evaluate({ graph: b.g, node: b.node, port: 'progress', seconds: 2.8 });
    expect(r.value).toBeCloseTo(0.5, 9);
    const inside = await tt.engine.evaluate({ graph: b.g, node: b.node, port: 'progress', seconds: 1.2 });
    expect(inside.value).toBeCloseTo(0.7, 9);
  });
});
