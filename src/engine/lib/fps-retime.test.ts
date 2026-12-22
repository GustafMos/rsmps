import { describe, expect, it, vi } from 'vitest';
import { defineNode, Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, connect, createGraph, setParam } from '../graph';
import { exposeParam, groupData, makeGroup } from '../group';
import { PROCESS_PARAM } from '../process';
import { harness } from '../testing';
import { sourceChain } from './util-testsource';
import type { GraphDoc, ImageValue, NumberParam } from '../types';
import { retimeForFps, retimeMessage, retimeValue, type RetimeMemo } from './fps-retime';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});
const { Editor } = await import('../../ui/store/editor');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

const num = (over: Partial<NumberParam>): NumberParam => ({ type: 'number', label: 'x', default: 0, ...over });
const one = (type: string, params: Record<string, unknown> = {}) => {
  const d = addNode(createGraph('t'), registry, type, { x: 0, y: 0 }, params);
  return { graph: d.graph, id: d.node.id };
};
const paramsOf = (g: GraphDoc, id: string) => g.nodes.find((n) => n.id === id)!.params;

describe('retimeValue', () => {
  it('every kind keeps the speed in seconds', () => {
    expect(retimeValue(num({ perFrame: 'count', integer: true }), 4, 2)).toBe(8);
    expect(retimeValue(num({ perFrame: 'count', integer: true }), -4, 2)).toBe(-8);
    expect(retimeValue(num({ perFrame: 'count' }), 0.5, 2)).toBe(1);
    expect(retimeValue(num({ perFrame: 'add' }), 10, 2)).toBe(5);
    expect(retimeValue(num({ perFrame: 'multiply' }), 1.21, 2)).toBeCloseTo(1.1, 8);
    expect(retimeValue(num({ perFrame: 'lose' }), 0.75, 2)).toBeCloseTo(0.5, 8);
    expect(retimeValue(num({ perFrame: 'spread' }), 4, 4)).toBe(2);
  });
  it('clamps, and keeps what means off or every frame', () => {
    expect(retimeValue(num({ perFrame: 'count', integer: true, min: 1, max: 30 }), 20, 2)).toBe(30);
    expect(retimeValue(num({ perFrame: 'multiply', min: 0.8, max: 1.25 }), 1.2, 0.25)).toBe(1.25);
    expect(retimeValue(num({ perFrame: 'count', integer: true, min: 0 }), 0, 2)).toBe(0);
    expect(retimeValue(num({ perFrame: 'count', integer: true, min: 0 }), 1, 0.25)).toBe(1); // never rounds down to "off"
    expect(retimeValue(num({ perFrame: 'count', integer: true, min: -1 }), -1, 2)).toBe(-1);
    expect(retimeValue(num({ perFrame: 'count', integer: true, min: -240 }), -1, 2)).toBe(-2); // a signed count, not a sentinel
    expect(retimeValue(num({ perFrame: 'count', integer: true, perFrameKeep: [1] }), 1, 2)).toBe(1);
  });
  it('every marked setting is a number setting that exists', () => {
    let marked = 0;
    for (const def of registry.list())
      for (const [k, p] of Object.entries(def.params)) {
        if (!(p as { perFrame?: string }).perFrame) continue;
        marked++;
        expect((p as { type: string }).type, `${def.id}.${k}`).toBe('number');
        const stride = (p as NumberParam).perFrameStride;
        if (stride) expect((def.params[stride] as NumberParam).perFrame, `${def.id}.${stride}`).toBe('count');
      }
    expect(marked).toBeGreaterThan(40);
  });
});

describe('retimeForFps', () => {
  it('rewrites the settings and counts the visible ones', () => {
    const f = one('feedback'); // memory 24, gain 0.92, zoom 1.02; turn, shift, blur 0
    const r = retimeForFps(f.graph, registry, 25, 50, new Map());
    expect(paramsOf(r.doc, f.id).memory).toBe(48);
    expect(paramsOf(r.doc, f.id).decay).toBeCloseTo(Math.sqrt(0.92), 8);
    expect(paramsOf(r.doc, f.id).zoom).toBeCloseTo(Math.sqrt(1.02), 8);
    expect(r.changed).toBe(4); // and the Warp amount, a picture push per frame
    expect(retimeMessage(r)).toBe('Adjusted 4 settings so everything keeps its speed.');
    const g = one('grain');
    const none = retimeForFps(g.graph, registry, 25, 50, new Map());
    expect(none.doc).toBe(g.graph);
    expect(retimeMessage(none)).toBeNull();
  });

  it('a unit or a look preset decides whether a setting counts frames', () => {
    const d = one('delay-value', { amount: 2, units: 'seconds' });
    expect(retimeForFps(d.graph, registry, 25, 50, new Map()).doc).toBe(d.graph);
    const f = one('delay-value', { amount: 5, units: 'frames' });
    expect(paramsOf(retimeForFps(f.graph, registry, 25, 50, new Map()).doc, f.id).amount).toBe(10);
  });

  it('a wired setting is scaled but not counted', () => {
    const h = one('hold', { every: 4 });
    const n = addNode(h.graph, registry, 'delay-value', { x: 0, y: 0 }, { units: 'seconds' });
    const g = connect(n.graph, registry, { node: n.node.id, port: 'value' }, { node: h.id, port: 'every' });
    const r = retimeForFps(g, registry, 25, 50, new Map());
    expect(paramsOf(r.doc, h.id).every).toBe(8);
    expect(r.changed).toBe(0);
  });

  it('24 -> 2 -> 25 computes from the first values; 25 -> 30 -> 25 gives the exact numbers back', () => {
    const f = one('feedback', { memory: 100, decay: 0.3, zoom: 1.21, rotate: 7 });
    const steps = (rates: number[], memo: RetimeMemo) => rates.slice(1).reduce((doc, fps, i) => retimeForFps(doc, registry, rates[i], fps, memo).doc, f.graph);
    const direct = retimeForFps(f.graph, registry, 24, 25, new Map()).doc;
    expect(paramsOf(steps([24, 2, 25], new Map()), f.id)).toEqual(paramsOf(direct, f.id));
    expect(paramsOf(steps([25, 30, 25], new Map()), f.id)).toEqual(paramsOf(f.graph, f.id));
  });

  it('a value the user changed in between is the new starting point', () => {
    const h = one('hold', { every: 4 });
    const memo: RetimeMemo = new Map();
    const a = retimeForFps(h.graph, registry, 25, 50, memo).doc;
    const b = retimeForFps(setParam(a, h.id, 'every', 20), registry, 50, 25, memo).doc;
    expect(paramsOf(b, h.id).every).toBe(10);
  });

  it('a count of samples keeps samples x spacing', () => {
    const t = one('region-trails', { length: 12, step: 1 });
    const memo: RetimeMemo = new Map();
    const up = retimeForFps(t.graph, registry, 25, 50, memo).doc;
    expect(paramsOf(up, t.id)).toMatchObject({ step: 1, length: 24 });
    const s = one('region-trails', { length: 12, step: 4 });
    expect(paramsOf(retimeForFps(s.graph, registry, 25, 50, new Map()).doc, s.id)).toMatchObject({ step: 8, length: 12 });
    expect(paramsOf(retimeForFps(up, registry, 50, 25, memo).doc, t.id)).toMatchObject({ step: 1, length: 12 });
  });

  it('inside a group, and the exposed value of the group', () => {
    const h = one('hold', { every: 4 });
    const fb = addNode(h.graph, registry, 'frame-blend', { x: 200, y: 0 }, { radius: 2 });
    const made = makeGroup(fb.graph, registry, [h.id, fb.node.id]);
    const inner = groupData(made.group).nodes;
    const holdId = inner.find((n) => n.type === 'hold')!.id;
    let g = exposeParam(made.graph, made.group.id, holdId, 'every', registry);
    const exposed = groupData(g.nodes[0]).exposed[0].id;
    g = setParam(g, made.group.id, exposed, 6); // the group's value is the one that counts
    const r = retimeForFps(g, registry, 25, 50, new Map());
    const after = r.doc.nodes[0];
    expect(after.params[exposed]).toBe(12);
    expect(groupData(after).nodes.find((n) => n.type === 'frame-blend')!.params.radius).toBe(4);
    expect(r.changed).toBe(2);
  });

  it('a node with a stored result is left alone and said so', () => {
    const stored = one('datamosh-real', { refreshEvery: 10, [PROCESS_PARAM]: { signature: 's', items: {} } }).graph;
    const r = retimeForFps(stored, registry, 25, 50, new Map());
    expect(r.doc).toBe(stored);
    expect(retimeMessage(r)).toBe('1 baked node was left alone.');
  });
});

describe('the editor', () => {
  const setup = () => {
    const io = { registry, library: { list: () => [], assetInfo: () => undefined }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    const h = one('hold', { every: 4 });
    ed.loadGraph(h.graph);
    return { ed, id: h.id };
  };

  it('changes FPS and settings in one undo step, with one message', () => {
    const { ed, id } = setup();
    const from = ed.state.graph.project.fps;
    ed.setProject({ fps: from * 2 });
    expect(paramsOf(ed.state.graph, id).every).toBe(8);
    expect(ed.state.toasts.map((t) => t.text)).toEqual(['Adjusted 1 setting so everything keeps its speed.']);
    ed.undo();
    expect(ed.state.graph.project.fps).toBe(from);
    expect(paramsOf(ed.state.graph, id).every).toBe(4);
    expect(ed.state.canUndo).toBe(false);
  });

  it('other project settings touch nothing', () => {
    const { ed, id } = setup();
    ed.setProject({ duration: 9 });
    expect(paramsOf(ed.state.graph, id).every).toBe(4);
    expect(ed.state.toasts).toEqual([]);
  });
});

/** A square that moves with TIME (not with frames), so the same second shows the same place at any frame rate. */
const timedSquare = defineNode({
  id: 'fps-square',
  title: 'fps-square',
  category: 'input',
  description: 'test square',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    return {
      image: ctx.gpu.pass({
        size: { width: 64, height: 64, unit: 1 },
        uniforms: { x0: (ctx.time.seconds * 16) % 64 },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return select(vec4f(0.0), vec4f(1.0), px.x >= u.x0 && px.x < u.x0 + 12.0 && px.y >= 26.0 && px.y < 38.0);
}`,
      }),
    };
  },
});

describe('Feedback at another frame rate', () => {
  it('looks alike at the same second after retiming', async () => {
    const params = { memory: 20, decay: 0.85, zoom: 1.03, shiftY: 1 };
    const project = { loop: false, duration: 4, width: 64, height: 64 };
    const shot = async (fps: number, retime: boolean): Promise<Uint8ClampedArray> => {
      const t = await harness([timedSquare]);
      const c = sourceChain(t, 'fps-square', 'feedback', params, { ...project, fps: 25 });
      let graph: GraphDoc = { ...c.graph, project: { ...c.graph.project, fps } };
      if (retime) graph = retimeForFps(graph, t.registry, 25, fps, new Map()).doc;
      return new Uint8ClampedArray(await t.gpu.read((await t.evalGraph(graph, c.node, { quality: 'final', seconds: 2 })) as ImageValue, false));
    };
    const ref = await shot(25, false);
    const mean = (a: Uint8ClampedArray) => a.reduce((s, v, i) => s + Math.abs(v - ref[i]), 0) / a.length;
    const retimed = mean(await shot(50, true));
    const plain = mean(await shot(50, false));
    console.log(`fps retime: mean difference ${retimed.toFixed(2)} retimed, ${plain.toFixed(2)} without`);
    expect(retimed).toBeLessThan(plain * 0.6);
  });
});
