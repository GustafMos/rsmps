import { describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import { addNode, connect, createGraph, setParam } from '../graph';
import { settingsStats } from '../engine';
import { bytesHashed } from '../lib/stable-json';
import { harness, renderedNodes } from '../testing';
import type { AnyNodeDef, GraphDoc, PointsValue } from '../types';

/** Bookkeeping speed (0.9 beta 3): big values are fingerprinted once, settings fingerprints and flat graphs are remembered. */

function makePoints(n: number): PointsValue {
  const P = new Float32Array(n * 3);
  for (let i = 0; i < P.length; i++) P[i] = (i * 7919) % 1000 / 1000;
  const cd = new Float32Array(n * 4).fill(1);
  return { kind: 'points', count: n, P, attrs: { Cd: { size: 4, data: cd } } as never };
}
let bigPts: PointsValue | null = null;
const N = 1_000_000;
const src: AnyNodeDef = {
  id: 'ss-src', title: 's', category: 'generate', description: 'big points', inputs: {}, outputs: { points: { type: 'points' } }, params: { k: { type: 'number', default: 0 } },
  render: () => ({ points: (bigPts ??= makePoints(N)) }),
};
/** time-varying: a new value object each frame that shares the same big arrays (like Jitter on the GPU would not, but a re-wrap does) */
const wobble: AnyNodeDef = {
  id: 'ss-wobble', title: 'w', category: 'generate', description: 'time varying points', inputs: { points: { type: 'points' } }, outputs: { points: { type: 'points' } }, params: {},
  render: (ctx) => { void ctx.time.frame; return { points: { ...(ctx.in.points as PointsValue) } }; },
};
const sink: AnyNodeDef = {
  id: 'ss-sink', title: 'k', category: 'generate', description: 'reads points', inputs: { points: { type: 'points' } }, outputs: { number: { type: 'number' } }, params: {},
  render: (ctx) => { void ctx.time.frame; return { number: (ctx.in.points as PointsValue).count }; },
};

function base(): GraphDoc {
  const g = createGraph('c');
  return { ...g, project: { ...g.project, width: 16, height: 16, fps: 10, duration: 4, loop: true } };
}

describe('signature bookkeeping', () => {
  it('a 1M-point value is not rehashed every frame, and an edit still re-renders', async () => {
    const t = await harness([src, wobble, sink]);
    let g = base();
    const a = addNode(g, t.registry, 'ss-src', { x: 0, y: 0 }); g = a.graph;
    const b = addNode(g, t.registry, 'ss-wobble', { x: 0, y: 0 }); g = b.graph;
    const c = addNode(g, t.registry, 'ss-sink', { x: 0, y: 0 }); g = c.graph;
    g = connect(g, t.registry, { node: a.node.id, port: 'points' }, { node: b.node.id, port: 'points' });
    g = connect(g, t.registry, { node: b.node.id, port: 'points' }, { node: c.node.id, port: 'points' });
    const engine = new Engine(t.gpu, t.registry, t.engine.host);
    const times: number[] = [];
    let afterFirst = 0;
    for (let f = 0; f < 6; f++) {
      if (f === 1) afterFirst = bytesHashed.arrays;
      const t0 = performance.now();
      await engine.evaluate({ graph: g, node: c.node.id, port: 'number', seconds: f / 10 });
      times.push(performance.now() - t0);
    }
    console.log('frame ms', times.map((x) => x.toFixed(1)).join(' '));
    // the big arrays were read once (frame 0); frames 1-5 read none
    expect(bytesHashed.arrays).toBe(afterFirst);
    expect(afterFirst).toBeGreaterThan(0);
    expect(afterFirst).toBeLessThanOrEqual(4);
    // editing the static source's setting re-renders it
    const r = await engine.evaluate({ graph: setParam(g, a.node.id, 'k', 1), node: c.node.id, port: 'number', seconds: 0.7 });
    expect(renderedNodes(r)).toContain(a.node.id);
    engine.clear();
  }, 120000);

  it('settings are turned into text once per params object, and an edit still changes the fingerprint', async () => {
    const t = await harness([src, wobble, sink]);
    let g = base();
    const a = addNode(g, t.registry, 'ss-src', { x: 0, y: 0 }); g = a.graph;
    const engine = new Engine(t.gpu, t.registry, t.engine.host);
    const sig0 = engine.signatureOf(g, a.node.id, 'points');
    const built0 = settingsStats.built;
    for (let i = 0; i < 20; i++) expect(engine.signatureOf(g, a.node.id, 'points')).toBe(sig0);
    expect(settingsStats.built).toBe(built0);
    const edited = setParam(g, a.node.id, 'k', 3);
    expect(engine.signatureOf(edited, a.node.id, 'points')).not.toBe(sig0);
    // an in-place edit of the same params object is caught too
    const params = g.nodes[0].params as Record<string, unknown>;
    params.k = 9;
    expect(engine.signatureOf(g, a.node.id, 'points')).not.toBe(sig0);
    engine.clear();
  });
});
