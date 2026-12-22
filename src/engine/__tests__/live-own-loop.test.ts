import { expect, it } from 'vitest';
import { Engine } from '../engine';
import { addNode, connect, createGraph, setParam } from '../graph';
import { makeGroup } from '../group';
import { harness } from '../testing';
import type { GraphDoc, Host, ImageValue } from '../types';

/**
 * A live picture inside a node's own loop (Repeat, Loop Group) is the present: `liveFrame` is asked for the player's time, not for the
 * loop's (which the host would take for a held moment and copy). Moments that a time node holds stay held.
 */
const FPS = 10;
const TIMES = [0, 0.4, 1.5, 2.3, 5.7];

async function setup() {
  const asked: number[] = [];
  let shade = 0;
  let tex: GPUTexture | null = null;
  const host: Host = {
    assetInfo: () => null,
    assetFrame: async () => null,
    liveFrame: async (_source, _maxSide, at) => {
      asked.push(at!);
      return { texture: tex!, width: 8, height: 8 };
    },
  };
  const t = await harness([], host);
  /** The camera shows another picture (and its node is stamped, as the player does on every tick). */
  const tick = (g: GraphDoc, cam: string): GraphDoc => {
    shade += 3;
    tex = t.solid(8, 8, [shade, shade, shade, 255]).texture;
    return setParam(g, cam, 'liveTick', String(shade));
  };
  const engine = new Engine(t.gpu, t.registry, host);
  return { t, engine, asked, tick, shade: () => shade };
}

type S = Awaited<ReturnType<typeof setup>>;
const base = (): GraphDoc => {
  const g = createGraph('live');
  return { ...g, project: { ...g.project, width: 8, height: 8, fps: FPS, duration: 20, loop: true } };
};

/** camera-in -> the given nodes in a row. */
function chain(s: S, ...nodes: [string, Record<string, unknown>?][]) {
  let g = base();
  const ids: string[] = [];
  for (const [type, params] of [['camera-in', { mirror: false }] as [string, Record<string, unknown>], ...nodes]) {
    const r = addNode(g, s.t.registry, type, { x: ids.length * 200, y: 0 }, params);
    g = r.graph;
    if (ids.length) g = connect(g, s.t.registry, { node: ids[ids.length - 1], port: 'image' }, { node: r.node.id, port: 'image' });
    ids.push(r.node.id);
  }
  return { graph: g, cam: ids[0], ids, out: ids[ids.length - 1] };
}

/** What the host was asked for at root time `seconds`, and the red of the picture that came out. */
async function at(s: S, c: { graph: GraphDoc; cam: string; out: string }, seconds: number) {
  const graph = s.tick(c.graph, c.cam);
  s.asked.length = 0;
  const r = await s.engine.evaluate({ graph, node: c.out, seconds });
  expect([...r.errors.values()]).toEqual([]);
  return { asked: [...s.asked], red: (await s.t.pixels(r.value as ImageValue)).at(4, 4)[0] };
}

it('behind a Repeat the live source is asked for the present, and gives the present picture', async () => {
  const s = await setup();
  for (const params of [{ length: 1 }, { length: 4, speed: 2 }, { keepRunning: true, speed: 0.5 }]) {
    const c = chain(s, ['repeat', params]);
    for (const time of TIMES) {
      const got = await at(s, c, time);
      expect(got.asked.length).toBeGreaterThan(0);
      for (const a of got.asked) expect(a).toBe(time);
      expect(got.red).toBe(s.shade());
    }
  }
});

it('playing past the seam of a Repeat shows no old picture', async () => {
  const s = await setup();
  const c = chain(s, ['repeat', { length: 1 }]);
  for (let f = 0; f < 25; f++) expect((await at(s, c, f / FPS)).red).toBe(s.shade());
});

it('a moment held by Retime is still held', async () => {
  const s = await setup();
  const c = chain(s, ['retime', { holdFps: 2 }]);
  for (const time of [0.7, 2.3]) expect((await at(s, c, time)).asked).toContain(Math.floor(time * 2) / 2);
});

it('a Retime inside a Repeat holds one project moment for the whole hold', async () => {
  const s = await setup();
  const c = chain(s, ['retime', { holdFps: 2 }], ['repeat', { length: 3 }]);
  // root 4.0 .. 4.4 is loop time 1.0 .. 1.4: one hold, which began at root 4.0
  for (let f = 40; f < 45; f++) expect((await at(s, c, f / FPS)).asked).toContain(4);
});

it('a shift before a Repeat keeps its distance to the present', async () => {
  const s = await setup();
  s.engine.liveHistory = false; // without it a shifted look is a held moment, and the host sees which
  const c = chain(s, ['time-offset', { offset: -0.5 }], ['repeat', { length: 4 }]);
  for (const time of [1.5, 5.5, 10]) expect((await at(s, c, time)).asked).toContain(time - 0.5);
});

it('with live history the same graph shows the picture from that long ago, also on a later pass of the loop', async () => {
  const s = await setup();
  const c = chain(s, ['time-offset', { offset: -0.5 }], ['repeat', { length: 4 }]);
  const shades: number[] = [];
  for (let f = 40; f < 60; f++) {
    const got = await at(s, c, f / FPS);
    shades.push(s.shade());
    if (shades.length > 8) expect(got.red).toBe(shades[shades.length - 6]);
  }
});

it('a camera wired into a Loop Group of effects is asked for the present', async () => {
  const s = await setup();
  const c = chain(s, ['color-adjust', { brightness: 0 }], ['color-adjust', { brightness: 0 }]);
  const made = makeGroup(c.graph, s.t.registry, [c.ids[1]], { kind: 'loop' });
  const looped = { ...c, graph: setParam(made.graph, made.group.id, 'loopSeconds', 1) };
  for (const time of TIMES) {
    const got = await at(s, looped, time);
    expect(got.asked.length).toBeGreaterThan(0);
    for (const a of got.asked) expect(a).toBe(time);
    expect(got.red).toBe(s.shade());
  }
});
