import { describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import { addNode, connect, createGraph, setParam } from '../graph';
import { defOf, exposeParam, flattenGraph, groupData, makeGroup, OWN_LOOP_TYPE } from '../group';
import { loopPull, loopSettingsOf, loopSummary, repeatTime, restartSeconds, type LoopSettings } from '../lib/own-loop';
import { harness, renderedNodes } from '../testing';
import type { AnyNodeDef, GraphDoc, ImageValue } from '../types';
import { parseGraph } from '../../io/projects';
import { parseShareText, shareFileText } from '../../io/share';

/** Hold loop length: Speed does not shorten a Repeat's / Loop Group's loop, and nodes saved before the setting keep the old timing. */

const loop = (length: number, speed: number, holdLength?: boolean): LoopSettings => ({ length, speed, keepRunning: false, start: 0, ...(holdLength === undefined ? {} : { holdLength }) });
const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Brightness goes round once per loop of what it is told, like every animated node. */
const wave: AnyNodeDef = {
  id: 'hl-wave',
  title: 'w',
  category: 'generate',
  description: 'test: a wave over the loop',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v: 0.5 + 0.4 * Math.sin(2 * Math.PI * ctx.time.phase) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) }),
};
/** Like footage: brightness = seconds / 10. */
const ramp: AnyNodeDef = {
  id: 'hl-ramp',
  title: 'r',
  category: 'generate',
  description: 'test: seconds as brightness',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v: ctx.time.seconds / 10 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) }),
};
const clockValues: AnyNodeDef = {
  id: 'hl-clock',
  title: 'c',
  category: 'math',
  description: 'test: the time',
  inputs: {},
  outputs: { seconds: { type: 'number' }, loop: { type: 'number' } },
  params: {},
  render: (ctx) => ({ seconds: ctx.time.seconds, loop: ctx.time.loopSeconds }),
};

type T = Awaited<ReturnType<typeof harness>>;
const setup = () => harness([wave, ramp, clockValues]);

function chain(t: T, source: string, params: Record<string, unknown>, drop: string[] = []) {
  let g: GraphDoc = createGraph('h');
  g = { ...g, project: { ...g.project, width: 4, height: 4, fps: 10, duration: 2, loop: true } };
  const a = addNode(g, t.registry, source, { x: 0, y: 0 });
  const b = addNode(a.graph, t.registry, 'repeat', { x: 200, y: 0 }, params);
  g = connect(b.graph, t.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  for (const k of drop) delete g.nodes.find((n) => n.id === b.node.id)!.params[k];
  return { graph: g, node: b.node.id, source: a.node.id };
}

async function bright(t: T, engine: Engine, c: { graph: GraphDoc; node: string }, at: number): Promise<number> {
  const r = await engine.evaluate({ graph: c.graph, node: c.node, seconds: at });
  expect([...r.errors.values()]).toEqual([]);
  return (await t.pixels(r.value as ImageValue)).data[0];
}

describe('hold loop length: maths', () => {
  it('starts over every Loop length of real time at any speed; n whole passes of length*speed/n', () => {
    for (const [speed, duration] of [[1, 4], [2, 4], [1.5, 3], [0.5, 2], [16, 4], [0.05, 0.2]]) {
      const p = loop(4, speed, true);
      expect(restartSeconds(p)).toBe(4);
      expect(loopPull(0.3, p, 10).duration).toBeCloseTo(duration);
      for (const t of [0, 0.3, 1.7, 3.9]) {
        expect(repeatTime(t + 4, p)).toBeCloseTo(repeatTime(t, p));
        expect(repeatTime(t, p)).toBeCloseTo(mod(t * speed, 4 * speed));
      }
    }
    expect(loopPull(3.9, loop(4, 2, true), 10).seconds).toBeCloseTo(7.8); // footage covers length * speed
  });

  it('speed 1 is what it was; without the setting nothing changes at any speed', () => {
    for (const speed of [0.05, 0.5, 1, 1.05, 2, 2.5]) {
      for (const t of [0, 0.37, 2.2, 7.91]) {
        const old = { seconds: mod(t * speed + 0.3, 0.7), duration: 0.7, loop: true };
        for (const hold of [undefined, false]) expect(loopPull(t, { ...loop(0.7, speed, hold), start: 0.3 }, 24)).toEqual(old);
        if (speed === 1) expect(loopPull(t, { ...loop(0.7, 1, true), start: 0.3 }, 24)).toEqual(old);
      }
    }
    expect(loopPull(9, { ...loop(4, 2, true), keepRunning: true }, 24)).toEqual(loopPull(9, { ...loop(4, 2, false), keepRunning: true }, 24));
  });

  it('the summary says the real restart time', () => {
    expect(loopSummary(loop(4, 2, true))).toBe('every 4 s · 2×');
    expect(loopSummary(loop(4, 2))).toBe('every 2 s · 2×');
    expect(loopSummary(loopSettingsOf((k) => ({ loopSeconds: 4, loopSpeed: 2 } as Record<string, unknown>)[k]))).toBe('every 2 s · 2×');
  });
});

describe('hold loop length: pictures', () => {
  // length 1 s at 10 fps; 2.5 has a pass of 8.33 frames
  for (const speed of [0.5, 1.5, 2, 2.5]) {
    it(`speed ${speed}: what is wired in closes, and the restart shows no jump`, async () => {
      const t = await setup();
      const length = speed === 2.5 ? 1 : 2;
      const c = chain(t, 'hl-wave', { length, speed });
      const engine = new Engine(t.gpu, t.registry, t.engine.host);
      const n = length * 10;
      const shots: number[] = [];
      for (let f = 0; f < n; f++) shots.push(await bright(t, engine, c, f / 10));
      for (let f = 0; f < 4; f++) expect(await bright(t, engine, c, (n + f) / 10)).toBe(shots[f]);
      const steps = shots.map((v, f) => Math.abs(v - shots[(f + 1) % n]));
      expect(Math.max(...steps)).toBeGreaterThan(0);
      expect(steps[n - 1]).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)) + 1);
      engine.clear();
    });
  }

  it('footage covers length * speed seconds; an old node (no setting) is the old maths', async () => {
    const t = await setup();
    const held = chain(t, 'hl-ramp', { length: 4, speed: 2 });
    const old = chain(t, 'hl-ramp', { length: 4, speed: 2 }, ['holdLength']);
    expect(Math.abs((await bright(t, t.engine, held, 3.9)) - Math.round(255 * 0.78))).toBeLessThanOrEqual(1);
    for (const at of [0.5, 1.9, 2.5, 3.9]) expect(Math.abs((await bright(t, t.engine, old, at)) - Math.round((255 * mod(at * 2, 4)) / 10))).toBeLessThanOrEqual(1);
  });

  it('renders no more nodes per frame than the old timing', async () => {
    const t = await setup();
    const run = async (drop: string[]) => {
      const c = chain(t, 'hl-ramp', { length: 1, speed: 2 }, drop);
      const engine = new Engine(t.gpu, t.registry, t.engine.host);
      const out: number[] = [];
      for (let f = 0; f < 20; f++) out.push(renderedNodes(await engine.evaluate({ graph: c.graph, node: c.node, seconds: f / 10 })).length);
      engine.clear();
      return out;
    };
    const held = await run([]);
    const old = await run(['holdLength']);
    held.forEach((count, f) => expect(count).toBeLessThanOrEqual(2));
    expect(Math.max(...held)).toBe(Math.max(...old));
  });
});

/** clock values in a Loop Group. */
function grouped(t: T, values: Record<string, unknown>) {
  let g: GraphDoc = createGraph('h');
  g = { ...g, project: { ...g.project, fps: 10, duration: 2, loop: true } };
  const s = addNode(g, t.registry, 'hl-clock', { x: 0, y: 0 });
  const made = makeGroup(s.graph, t.registry, [s.node.id], { kind: 'loop' });
  g = Object.entries(values).reduce((acc, [k, v]) => setParam(acc, made.group.id, k, v), made.graph);
  return { graph: g, gid: made.group.id };
}

describe('hold loop length: Loop Groups', () => {
  it('inside, seconds run at Speed and loopSeconds is the pass length', async () => {
    const t = await setup();
    for (const [speed, pass] of [[0.5, 2], [1.5, 3], [2, 4]]) {
      const c = grouped(t, { loopSeconds: 4, loopSpeed: speed });
      const d = groupData(c.graph.nodes[0]);
      const port = d.outputs[0].id;
      const read = async (out: 'seconds' | 'loop', at: number) => {
        const g = setParam(c.graph, c.gid, 'edges', d.edges.map((e) => (e.to.port === port ? { ...e, from: { ...e.from, port: out } } : e)));
        return (await t.engine.evaluate({ graph: g, node: c.gid, seconds: at })).value as number;
      };
      for (const at of [0, 1, 2, 3]) expect(await read('seconds', at)).toBeCloseTo(at * speed);
      expect(await read('loop', 1)).toBeCloseTo(pass);
    }
  });

  it('a new group holds its length; a saved group without the setting does not', async () => {
    const t = await setup();
    const c = grouped(t, { loopSeconds: 4, loopSpeed: 2 });
    const node = c.graph.nodes.find((n) => n.id === c.gid)!;
    expect(node.params.loopHold).toBe(true);
    const inner = (g: GraphDoc) => flattenGraph(g).graph.nodes.find((n) => n.type === OWN_LOOP_TYPE)!.params;
    expect(inner(c.graph).holdLength).toBe(true);
    const { loopHold: _gone, ...params } = node.params;
    const old = { ...c.graph, nodes: [{ ...node, params }] };
    expect(inner(old).holdLength).toBe(false);
    expect(defOf(t.registry, old.nodes[0])!.summary!(params as never)).toBe('1 node · every 2 s · 2×');
    expect(defOf(t.registry, node)!.summary!(node.params as never)).toBe('1 node · every 4 s · 2×');
    expect((await t.engine.evaluate({ graph: old, node: c.gid, seconds: 2.5 })).value).toBeCloseTo(1); // mod(5, 4)
  });

  it('Repeat and Loop Group agree, holding and not', async () => {
    const t = await setup();
    for (const hold of [true, false]) {
      const rep = chain(t, 'hl-ramp', { length: 1.5, speed: 2.5, holdLength: hold });
      const a = addNode(rep.graph, t.registry, 'color-adjust', { x: 0, y: 200 });
      let g = connect(a.graph, t.registry, { node: rep.source, port: 'image' }, { node: a.node.id, port: 'image' });
      const made = makeGroup(g, t.registry, [a.node.id], { kind: 'loop' });
      g = [['loopSeconds', 1.5], ['loopSpeed', 2.5], ['loopHold', hold]].reduce((acc, [k, v]) => setParam(acc, made.group.id, k as string, v), made.graph);
      for (const at of [0, 0.4, 1.1, 1.4, 1.9]) expect(await bright(t, t.engine, { graph: g, node: made.group.id }, at)).toBe(await bright(t, t.engine, { graph: g, node: rep.node }, at));
    }
  });

  it('saving, share files and exposing keep what a node does', async () => {
    const t = await setup();
    for (const [values, drop] of [[{ length: 4, speed: 2 }, []], [{ length: 4, speed: 2, holdLength: false }, []], [{ length: 4, speed: 2 }, ['holdLength']]] as const) {
      const c = chain(t, 'hl-ramp', values, [...drop]);
      const want = c.graph.nodes.find((n) => n.id === c.node)!.params.holdLength;
      expect(parseGraph(JSON.parse(JSON.stringify(c.graph))).nodes.find((n) => n.id === c.node)!.params.holdLength).toBe(want);
      const shared = parseShareText(shareFileText(c.graph, t.registry).text, t.registry).graph;
      expect(shared.nodes.find((n) => n.type === 'repeat')!.params.holdLength).toBe(want);
    }
    const g = grouped(t, { loopSpeed: 2 });
    expect(parseShareText(shareFileText(g.graph, t.registry).text, t.registry).graph.nodes.find((n) => n.type === 'group')!.params.loopHold).toBe(true);
    // a setting shown on a group, of a Repeat saved without it, starts as what the node did
    const c = chain(t, 'hl-ramp', { length: 4, speed: 2 }, ['holdLength']);
    const made = makeGroup(c.graph, t.registry, [c.node]);
    const exposed = exposeParam(made.graph, made.group.id, c.node, 'holdLength', t.registry);
    const params = exposed.nodes.find((n) => n.id === made.group.id)!.params;
    expect(params.x1).toBe(false);
  });
});
