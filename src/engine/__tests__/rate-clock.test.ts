/**
 * "Per loop / per second" speeds. Per loop (the default) must give the pictures recorded before the choice existed.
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

const GRID = 8;
/** The mean brightness of 8 x 8 blocks. Not a checksum: graphics drivers round the last bit differently. */
async function thumb(t: Harness, type: string, params: Record<string, unknown>, seconds: number, loopLength: number): Promise<number[]> {
  const def = t.registry.get(type)!;
  const out = await t.run(type, params, 'image' in def.inputs ? { image: picture(t) } : {}, { seconds, project: project(loopLength) });
  const data = await t.gpu.read(out.image as never, false);
  const side = W / GRID;
  const sums = new Array<number>(GRID * GRID).fill(0);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      sums[Math.floor(y / side) * GRID + Math.floor(x / side)] += (data[i] + data[i + 1] + data[i + 2]) / 3;
    }
  }
  return sums.map((v) => Math.round(v / (side * side)));
}
const fromHex = (h: string): number[] => (h.match(/../g) ?? []).map((v) => parseInt(v, 16));

/** Recorded from the nodes BEFORE the per-second choice (Loop 4 s, frames at 0.7 s and 2.3 s). */
const BEFORE: [string, Record<string, unknown>, [string, string]][] = [
  ['infinite-zoom', { speed: 2, scale: 0.45 }, ['181617170505050b16141414232a1206171414141c2f3306171414143b29390717141414532f3f07181414152f454607181414153f461c081d191a1a07070810', '3531363b3a3f44683114141403030051361414142e5904573b1414143846045c4114141450500561461414154f8606674c1414140506006d6b595e6462676d9d']],
  ['scroll', { cyclesX: 1, cyclesY: -2 }, ['596c2d14140800005f7631141408000065803514140800006b8a391414080000ab947171797f858d845e48525c66707a56582a1e201914165362291414080000', '0c0000346a2f14140c000038743514140c00003c7e3b14140c000040884114140c000044924714142820225e9c562a2c8e98a2ac96707a84484d556760363941']],
  ['gradient', { animate: 'rotate', cycles: 3 }, ['a1a3a5a6a8a9abad97999b9c9e9fa1a38d8f909294959798828486888a8b8d8e707376797c7f81835e616466696c6f724b4e5154575a5d60393b3f4244474a4d', '4d6072838e98a3ad4a5d6f818d97a1ab475a6c7f8b959fa94457697c8a949ea84254667988929ca63f51647686909ba53b4e6173848f99a3394b5e70828d97a1']],
  ['particles', { cycles: 3, count: 60, particleSize: 4 }, ['5cd7817d603bb4bd53a77720bea8dcee472d1d2581a2c1f4b49825246ed5f5dbc492244e6fdbd4296b277d6bb8ea858934a2667a46ab3448ad5bacc9710a358f', 'e0a11c2913367adc7a436e4ec1778ee3d3b2674ba4d5832cc7be6843438b7e2f2e5d6d4d8b24778735747fbce991b3c761682bbd9848b77f7d3e7f89b4b3b7b6']],
  ['object-3d', { shape: 'cube', spinY: 2, spinX: 1 }, ['000000000000000000000006000000000000046f591d000000003069786000000000393b414900000000172d3609000000000000010000000000000000000000', '0000000000000000000000090600000000000c7e7b140000000089a4987e020000002f9494260000000000253500000000000000000000000000000000000000']],
];

describe('per loop: the same pictures as before', () => {
  for (const [type, params, recorded] of BEFORE) {
    it(type, async () => {
      const t = await harness();
      const got = [await thumb(t, type, params, 0.7, 4), await thumb(t, type, params, 2.3, 4)];
      const off = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      recorded.forEach((h, k) => {
        expect(fromHex(h)).toHaveLength(GRID * GRID);
        expect(off(got[k], fromHex(h)), `frame ${k}`).toBeLessThanOrEqual(3);
      });
      // the two frames differ by much more than that, so a wrong speed cannot pass
      expect(off(got[0], got[1])).toBeGreaterThan(12);
    }, 120_000);
  }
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
