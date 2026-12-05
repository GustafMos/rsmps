import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { addNode, connect, connectError, createGraph } from '../graph';
import type { GraphDoc, MotionValue } from '../types';

const FPS = 10;

/**
 * A counter loop: Math (A + 1) -> From last frame -> back into Math's A.
 * Frame k (counting up from the first frame evaluated) shows k: the first frame sees the Start value 0, each later frame sees what Math gave the frame before.
 */
async function setup() {
  const t = numberEngine();
  let graph: GraphDoc = createGraph('loop');
  graph.project = { ...graph.project, fps: FPS };
  const m = addNode(graph, t.registry, 'math', { x: 0, y: 0 }, { op: 'add', b: 1 });
  const l = addNode(m.graph, t.registry, 'last-frame', { x: 200, y: 0 });
  graph = l.graph;
  graph = connect(graph, t.registry, { node: m.node.id, port: 'value' }, { node: l.node.id, port: 'value' });
  graph = connect(graph, t.registry, { node: l.node.id, port: 'value' }, { node: m.node.id, port: 'a' });
  const at = async (frame: number, node = m.node.id) => {
    const r = await t.engine.evaluate({ graph, node, port: 'value', seconds: frame / FPS });
    if (r.errors.size) throw new Error([...r.errors.values()].join());
    return r.value as number;
  };
  return { t, graph, at, mathId: m.node.id, lastId: l.node.id };
}

describe('From last frame', () => {
  it('counts up through a loop: after frames 1..5 the value is 5', async () => {
    const { at } = await setup();
    let v = 0;
    for (let f = 1; f <= 5; f++) v = await at(f);
    expect(v).toBe(5);
  });

  it('shows the Start value on the first frame, and the previous frame\'s input afterwards', async () => {
    const { at, lastId } = await setup();
    expect(await at(0, lastId)).toBe(0);
    expect(await at(1, lastId)).toBe(1); // Math gave 1 at frame 0
    expect(await at(2, lastId)).toBe(2);
  });

  it('asking for the same frame again does not advance', async () => {
    const { at } = await setup();
    await at(1);
    await at(2);
    expect(await at(3)).toBe(3);
    expect(await at(3)).toBe(3);
    expect(await at(3)).toBe(3);
    expect(await at(4)).toBe(4);
  });

  it('a time-shifted pull of the loop (delay) does not reset the counter', async () => {
    const { t, at, graph, mathId } = await setup();
    const d = addNode(graph, t.registry, 'delay-value', { x: 400, y: 0 }, { amount: 2, units: 'frames', loopAware: false });
    const g2 = connect(d.graph, t.registry, { node: mathId, port: 'value' }, { node: d.node.id, port: 'value' });
    for (let f = 1; f <= 5; f++) {
      await t.engine.evaluate({ graph: g2, node: d.node.id, port: 'value', seconds: f / FPS });
      const r = await t.engine.evaluate({ graph: g2, node: mathId, port: 'value', seconds: f / FPS });
      expect(r.value).toBe(f);
    }
    void at;
  });

  it('skipped frames use the latest stored value', async () => {
    const { at } = await setup();
    await at(1);
    await at(2);
    expect(await at(6)).toBe(3); // last stored: 2 -> Math gives 3
  });

  it('going back in time starts over, and Stop forgets', async () => {
    const { at, t } = await setup();
    for (let f = 1; f <= 5; f++) await at(f);
    expect(await at(2)).toBe(1); // went back: the Start value
    expect(await at(3)).toBe(2);
    t.engine.resetState();
    expect(await at(3)).toBe(1);
  });

  it('the Start value is used on the first frame', async () => {
    const { t, graph, mathId, lastId } = await setup();
    const g = { ...graph, nodes: graph.nodes.map((n) => (n.id === lastId ? { ...n, params: { ...n.params, start: 10 } } : n)) };
    const r = await t.engine.evaluate({ graph: g, node: mathId, port: 'value', seconds: 0.1 });
    expect(r.value).toBe(11);
  });

  it('a loop without it is still refused by the editor check and the engine', async () => {
    const t = numberEngine();
    let graph = createGraph('plain');
    const a = addNode(graph, t.registry, 'math', { x: 0, y: 0 });
    const b = addNode(a.graph, t.registry, 'math', { x: 200, y: 0 });
    graph = connect(b.graph, t.registry, { node: a.node.id, port: 'value' }, { node: b.node.id, port: 'a' });
    expect(connectError(graph, t.registry, { node: b.node.id, port: 'value' }, { node: a.node.id, port: 'a' })).toBe('That would create a loop');
    // a hand-made file with the loop: the engine still stops it
    const bad = { ...graph, edges: [...graph.edges, { id: 'x', from: { node: b.node.id, port: 'value' }, to: { node: a.node.id, port: 'a' } }] };
    const r = await t.engine.evaluate({ graph: bad, node: a.node.id, port: 'value', seconds: 0 });
    expect([...r.errors.values()].join()).toMatch(/Cycle/);
  });

  it('a loop that passes through it is accepted by the editor check', async () => {
    const t = numberEngine();
    let graph = createGraph('ok');
    const a = addNode(graph, t.registry, 'math', { x: 0, y: 0 });
    const l = addNode(a.graph, t.registry, 'last-frame', { x: 100, y: 0 });
    const b = addNode(l.graph, t.registry, 'math', { x: 200, y: 0 });
    graph = connect(b.graph, t.registry, { node: a.node.id, port: 'value' }, { node: b.node.id, port: 'a' });
    // b -> last-frame -> a closes a loop a -> b -> last-frame -> a: fine through the feedback node
    expect(connectError(graph, t.registry, { node: b.node.id, port: 'value' }, { node: l.node.id, port: 'value' })).toBeNull();
    graph = connect(graph, t.registry, { node: b.node.id, port: 'value' }, { node: l.node.id, port: 'value' });
    expect(connectError(graph, t.registry, { node: l.node.id, port: 'value' }, { node: a.node.id, port: 'a' })).toBeNull();
    // ...but a loop that does not pass through it is still refused
    expect(connectError(graph, t.registry, { node: b.node.id, port: 'value' }, { node: a.node.id, port: 'b' })).toBe('That would create a loop');
  });

  it('takes the type of the Kind of value (vector, motion)', async () => {
    const t = numberEngine();
    let graph = createGraph('kinds');
    const l = addNode(graph, t.registry, 'last-frame', { x: 0, y: 0 }, { kind: 'motion' });
    const d = addNode(l.graph, t.registry, 'drive', { x: 0, y: 0 });
    graph = d.graph;
    expect(connectError(graph, t.registry, { node: d.node.id, port: 'motion' }, { node: l.node.id, port: 'value' })).toBeNull();
    expect(connectError(graph, t.registry, { node: d.node.id, port: 'speed' }, { node: l.node.id, port: 'value' })).toMatch(/Cannot connect/);
  });

  it('starter kart: Lap Counter Finished -> From last frame -> Drive Stop stops the car after the race', async () => {
    const t = numberEngine();
    const REG = t.registry;
    let graph = createGraph('kart');
    graph.project = { ...graph.project, fps: 60 };
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const r = addNode(graph, REG, type, { x: 0, y: 0 }, params);
      graph = r.graph;
      return r.node.id;
    };
    const road = add('race-track', { shape: 'oval', size: 18 });
    const drive = add('drive', { gas: 1, topSpeed: 12, acceleration: 10 });
    const laps = add('lap-counter', { laps: 1 });
    const lf = add('last-frame');
    const w = (a: string, ap: string, b: string, bp: string) => {
      expect(connectError(graph, REG, { node: a, port: ap }, { node: b, port: bp })).toBeNull();
      graph = connect(graph, REG, { node: a, port: ap }, { node: b, port: bp });
    };
    w(road, 'track', drive, 'track');
    w(road, 'track', laps, 'track');
    w(drive, 'motion', laps, 'motion');
    w(laps, 'finished', lf, 'value');
    w(lf, 'value', drive, 'stop'); // closes a loop through From last frame
    const pos = async (f: number) => {
      const r = await t.engine.evaluate({ graph, node: drive, port: 'motion', seconds: f / 60 });
      if (r.errors.size) throw new Error([...r.errors.values()].join());
      return (r.value as MotionValue).pos;
    };
    let p = await pos(0);
    const moved = new Set<number>();
    for (let f = 1; f <= 2400; f++) {
      const q = await pos(f);
      moved.add(Math.round(Math.hypot(q[0] - p[0], q[2] - p[2]) * 1000));
      p = q;
    }
    const a = await pos(2401);
    for (let f = 2402; f <= 2460; f++) await pos(f);
    const b = await pos(2461);
    expect(Math.max(...moved)).toBeGreaterThan(50); // it drove
    expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(0.05); // and then stood still
  }, 60000);
});
