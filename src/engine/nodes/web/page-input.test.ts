import { describe, expect, it } from 'vitest';
import { addNode, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { AnyNodeDef, Host } from '../../types';
import { previewState } from './page-input.node';

const hostWith = (values: Record<string, number>): Host => ({ assetInfo: () => null, assetFrame: async () => null, signal: (id, name) => (id === 'page.input' ? (values[name] ?? 0) : 0) });

describe('Page Input', () => {
  it('plays a preview that runs through the sections and repeats with the loop', () => {
    const at = (phase: number) => previewState({ preview: 'time', position: 0, start: 0.1, sections: 3, phase, loopSeconds: 12 });
    expect(at(0).position).toBeCloseTo(0.1, 6);
    expect(at(0.5).position).toBeCloseTo(1.6, 6);
    expect(at(1).position).toBeCloseTo(at(0).position, 6);
    expect(at(0).speed).toBeCloseTo(0.25, 6);
  });

  it('holds the set Position by hand', async () => {
    const t = await harness();
    const out = await t.run('page-input', { preview: 'hand', position: 1.42 });
    expect(out.section).toBe(1);
    expect(out.progress as number).toBeCloseTo(0.42, 6);
    expect(out.speed).toBe(0);
  });

  it('gives what the live page says when present is 1', async () => {
    const t = await harness([], hostWith({ present: 1, position: 5.25, speed: -0.5, pointerX: 0.3, pointerY: -0.2, press: 1 }));
    const out = await t.run('page-input', { sections: 8 });
    expect([out.section, out.progress, out.position, out.speed, out.pointerX, out.pointerY, out.press]).toEqual([5, 0.25, 5.25, -0.5, 0.3, -0.2, 1]);
  });

  it('gives the speed of the pointer for a picture that stirs', async () => {
    const t = await harness([], hostWith({ present: 1, pointerSpeed: 1.5 }));
    expect((await t.run('page-input', {})).pointerSpeed).toBe(1.5);
  });

  it('hangs at the rest point in the preview and still repeats with the loop', () => {
    const at = (phase: number) => previewState({ preview: 'time', position: 0, start: 0.1, sections: 3, phase, loopSeconds: 12, restAt: 0.5, rest: 0.75 });
    expect(at(0).position).toBeCloseTo(0.1, 2);
    expect(at(1).position).toBeCloseTo(at(0).position, 6);
    let resting = 0;
    let longest = 0;
    for (let i = 0; i < 300; i++) {
      const s = at(i / 300);
      const ph = s.position % 1;
      if (ph > 0.45 && ph < 0.66) resting++;
      longest = Math.max(longest, s.rest);
    }
    // about a fifth of a section, but well over a third of the time
    expect(resting / 300).toBeGreaterThan(0.36);
    expect(longest).toBeGreaterThan(1);
  });

  it('wraps a live page that has gone round, or holds it at the ends', async () => {
    const t = await harness([], hostWith({ present: 1, position: 3 * 1000 + 1.25, rest: 2 }));
    const round = await t.run('page-input', { sections: 3 });
    expect([round.section, round.progress, round.restTime]).toEqual([1, 0.25, 2]);
    const ends = await t.run('page-input', { sections: 3, loop: false });
    expect(ends.section).toBe(2);
  });

  it('plays Show by itself in the editor: closed first, then one after another', async () => {
    const t = await harness();
    const at = async (seconds: number) => (await t.run('page-input', { sections: 8, moves: 'roam', tour: '4 2', tourEvery: 1 }, {}, { seconds })).position;
    expect([await at(0.5), await at(1.5), await at(2.5)]).toEqual([-1, 4, 2]);
  });

  it('hands on an open project, and plays it by hand in the editor', async () => {
    const live = await (await harness([], hostWith({ present: 1, position: 2.3, open: 0.8, openItem: 2, picture: 5 }))).run('page-input', { sections: 8 });
    expect([live.open, live.openItem, live.picture]).toEqual([0.8, 2, 5]);
    const t = await harness();
    const hand = await t.run('page-input', { preview: 'hand', position: 1.42, open: 0.5, picture: 3 });
    expect([hand.open, hand.openItem, hand.picture]).toEqual([0.5, 1, 3]);
    const auto = await t.run('page-input', { open: 0.5, picture: 3 });
    expect([auto.open, auto.picture]).toEqual([0, 0]);
  });

  it('gives what the hand does on a live page, and rests in the editor and the preview', async () => {
    const hands = { lane: -0.5, gas: 1, brake: 1, taps: 3, tapX: 0.2, tapY: -0.4, tapItem: 2, lookX: 0.1, lookY: 0.2, panX: 0.3, panY: 0.4, zoom: 0.6 };
    const live = await (await harness([], hostWith({ present: 1, position: 1.5, ...hands }))).run('page-input', { sections: 4, advOut: true });
    for (const [k, v] of Object.entries(hands)) expect(live[k], k).toBe(v);
    const still = await (await harness()).run('page-input', { sections: 4, moves: 'drive' });
    for (const k of Object.keys(hands)) expect(still[k], k).toBe(k === 'tapItem' ? -1 : 0);
  });

  it('hands on the sideways count: live, by hand in the editor, and 0 by time', async () => {
    const live = await (await harness([], hostWith({ present: 1, position: 1.3, side: -2.5 }))).run('page-input', { sections: 4, moves: 'step', side: 3, preview: 'hand' });
    expect(live.side).toBe(-2.5);
    expect((live.visitor as { numbers: Record<string, number> }).numbers.side).toBe(-2.5);
    const t = await harness();
    expect((await t.run('page-input', { moves: 'step', preview: 'hand', side: 3 })).side).toBe(3);
    expect((await t.run('page-input', { moves: 'step', side: 3 })).side).toBe(0);
  });

  it('keeps every new setting at what the page did before', async () => {
    const def = (await harness()).registry.get('page-input')!;
    const d = (k: string) => def.params[k].default;
    expect(['moves', 'tilt', 'lengths', 'parkAt', 'advance', 'pinch', 'tapFront', 'lookSwipe'].map(d)).toEqual(['fall', true, '', -1, 0, 'move', false, false]);
    expect([d('sideways'), d('holdGrabs'), d('side')]).toEqual([false, false, 0]);
    expect(['throwDrag', 'throwMost', 'throwStiff', 'wheelPush', 'dragSpan', 'dragAxis'].map(d)).toEqual([2.7, 14, 6, 0.034, 0.28, 'both']);
  });
});

describe('smooth time on a live page', () => {
  const trail: AnyNodeDef = { id: 'test-trail', title: 'trail', category: 'math', description: 'test', inputs: {}, outputs: { out: { type: 'number' } }, params: {}, usesPrevious: true, render: (ctx) => ({ out: ctx.time.seconds }) };
  const at = async (type: string, seconds: number, smooth: boolean, extra = false, port = 'seconds') => {
    const t = await harness([trail]);
    let graph = createGraph('t');
    graph.project = { ...graph.project, fps: 30 };
    const added = addNode(graph, t.registry, type, { x: 0, y: 0 });
    graph = added.graph;
    if (extra) graph = addNode(graph, t.registry, 'test-trail', { x: 0, y: 0 }).graph;
    return (await t.engine.evaluate({ graph, node: added.node.id, port, seconds, smooth })).value as number;
  };

  it('is not rounded to the frame rate, unless the editor asks or a node reads earlier frames', async () => {
    expect(await at('time', 0.51, true)).toBeCloseTo(0.51, 4);
    expect(await at('time', 0.51, false)).toBeCloseTo(15 / 30, 6);
    expect(await at('time', 0.51, true, true)).toBeCloseTo(15 / 30, 6);
    // what counts in frames still counts whole ones
    expect(await at('time', 0.51, true, false, 'frame')).toBe(15);
  });

});
