/**
 * "Per loop / per second" speeds. Per loop (the default) must give the bytes recorded before the choice existed.
 */
import { describe, expect, it } from 'vitest';
import { getDef, runKernel } from '../audio/testing';
import { resolveNodeParams } from '../engine';
import { addNode, createGraph } from '../graph';
import { exposeParam, flattenGraph, groupDefOf, makeGroup, unexposeParam } from '../group';
import { harness, type Harness } from '../testing';

const W = 48;
const project = (loopLength: number) => ({ fps: 10, duration: loopLength, loop: true, width: W, height: W, referenceSide: W });
const picture = (t: Harness) => t.fromFn(W, W, (x, y) => (Math.min(x, y, W - 1 - x, W - 1 - y) < 6 ? [(x * 5) & 255, (y * 5) & 255, 90 + ((x ^ y) & 1) * 80, 255] : [20, 20, 20, x < W / 2 ? 255 : 0]));

async function hash(t: Harness, type: string, params: Record<string, unknown>, seconds: number, loopLength: number): Promise<number> {
  const def = t.registry.get(type)!;
  const out = await t.run(type, params, 'image' in def.inputs ? { image: picture(t) } : {}, { seconds, project: project(loopLength) });
  const data = await t.gpu.read(out.image as never, false);
  let h = 0;
  for (let i = 0; i < data.length; i++) h = (h * 31 + data[i] * (i % 7 + 1)) % 1000003;
  return h;
}

/** Recorded from the nodes BEFORE the per-second choice (Loop 4 s, frames at 0.7 s and 2.3 s). */
const BEFORE: [string, Record<string, unknown>, number[]][] = [
  ['infinite-zoom', { speed: 2, scale: 0.45 }, [538575, 751932]],
  ['scroll', { cyclesX: 1, cyclesY: -2 }, [700465, 40922]],
  ['gradient', { animate: 'rotate', cycles: 3 }, [184279, 981845]],
  ['particles', { cycles: 3, count: 60, particleSize: 4 }, [491585, 204748]],
  ['object-3d', { shape: 'cube', spinY: 2, spinX: 1 }, [446971, 733216]],
];

describe('per loop: the same bytes as before', () => {
  it('matches the recorded checksums', async () => {
    const t = await harness();
    const got: number[][] = [];
    for (const [type, params] of BEFORE) got.push([await hash(t, type, params, 0.7, 4), await hash(t, type, params, 2.3, 4)]);
    expect(got).toEqual(BEFORE.map((r) => r[2]));
  }, 120_000);
});

describe('the data behind the choice', () => {
  it('adds a hidden companion to every speed, absent from the resolved params while it says per loop', async () => {
    const t = await harness();
    const def = t.registry.get('scroll')!;
    expect(def.params.cyclesXRate).toMatchObject({ type: 'enum', default: 'loop', rateOf: 'cyclesX' });
    expect(resolveNodeParams(def, { cyclesX: 1.4 })).not.toHaveProperty('cyclesXRate');
    expect(resolveNodeParams(def, { cyclesX: 1.4 }).cyclesX).toBe(1);
    expect(resolveNodeParams(def, { cyclesX: 1.4, cyclesXRate: 'second' })).toMatchObject({ cyclesX: 1.4, cyclesXRate: 'second' });
    expect(t.registry.get('loop-sync')!.params).not.toHaveProperty('timesRate');
  });

  it('lets a speed with a minimum of one be slower per second', async () => {
    const t = await harness();
    const def = t.registry.get('particles')!;
    expect(resolveNodeParams(def, { cycles: 0.25 }).cycles).toBe(1);
    expect(resolveNodeParams(def, { cycles: 0.25, cyclesRate: 'second' }).cycles).toBe(0.25);
  });

  it('carries the choice with a setting shown on a group', async () => {
    const t = await harness();
    let graph = createGraph('group');
    const added = addNode(graph, t.registry, 'scroll', { x: 0, y: 0 }, { cyclesX: 0.5, cyclesXRate: 'second' });
    graph = added.graph;
    const made = makeGroup(graph, t.registry, [added.node.id]);
    const groupId = made.group.id;
    const shown = exposeParam(made.graph, groupId, added.node.id, 'cyclesX', t.registry);
    const group = shown.nodes.find((n) => n.id === groupId)!;
    const id = (group.params.exposed as { id: string }[])[0].id;
    expect(group.params[`${id}Rate`]).toBe('second');
    expect(groupDefOf(group).params[`${id}Rate`]).toBeDefined();
    const flat = flattenGraph(shown).graph.nodes.find((n) => n.type === 'scroll')!;
    expect(flat.params.cyclesXRate).toBe('second');
    const back = unexposeParam(shown, groupId, id).nodes.find((n) => n.id === groupId)!;
    expect(back.params).not.toHaveProperty(`${id}Rate`);
  });

  it('sweeps an audio filter per second whatever the loop length', async () => {
    const SR = 8000;
    const wave = new Float32Array(SR).map((_, i) => Math.sin(i * 0.9));
    const input: [Float32Array, Float32Array] = [wave, wave];
    const run = (loopSeconds: number) => runKernel(getDef('filter'), { params: { cutoff: 800, sweepDepth: 3, sweepCycles: 1.5, sweepCyclesRate: 'second' }, inputs: { audio: input }, frames: SR, sampleRate: SR, time: { playing: true, duration: loopSeconds, loopLength: loopSeconds } as never }).out.audio[0];
    expect(Array.from(run(4))).toEqual(Array.from(run(7)));
  });
});
