/** Snowfall: flakes over black with nothing wired, the same frame whenever it is drawn, hidden behind what is nearer, dim in the dark. */
import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { GraphDoc, ImageValue } from '../../types';

const T = { timeout: 300_000 };
const W = 160;
const H = 120;

async function rig(params: Record<string, unknown> = {}, wired: { grey?: number; depth?: number } = {}) {
  const t = await harness();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 10, loop: false };
  const node = addNode(g, t.registry, 'snow-3d', { x: 300, y: 0 }, { amount: 3000, size: 0.08, ...params });
  const id = node.node.id;
  g = node.graph;
  const flat = (v: number) => t.fromFn(W, H, () => [v, v, v, 255] as never, 1);
  for (const [port, value] of [['picture', wired.grey === undefined ? null : flat(wired.grey)], ['depth', wired.depth === undefined ? null : flat(wired.depth)]] as const) {
    if (!value) continue;
    const src = addNode(g, t.registry, t.source(value), { x: 0, y: 0 });
    g = connect(src.graph, t.registry, { node: src.node.id, port: 'out' }, { node: id, port });
  }
  return { at: async (seconds: number) => t.pixels((await t.evalGraph(g, id, { port: 'image', seconds })) as ImageValue) };
}
const sum = (p: { data: ArrayLike<number> }) => Array.from(p.data).filter((_, i) => i % 4 !== 3).reduce((a, b) => a + b, 0);

describe('snowfall', () => {
  it('snows over black, moves, and gives the same frame again', T, async () => {
    const r = await rig();
    const a = await r.at(1);
    expect(sum(a)).toBeGreaterThan(20000);
    const b = await r.at(2);
    expect(Buffer.from(b.data).equals(Buffer.from(a.data))).toBe(false);
    expect(Buffer.from((await r.at(1)).data).equals(Buffer.from(a.data))).toBe(true);
  });

  it('hides flakes behind a near surface', T, async () => {
    // the depth picture holds distances (alpha 1 = something there): 0 = right at the lens, so nothing shows
    const near = await rig({}, { depth: 0 });
    expect(sum(await near.at(1))).toBe(0);
    const far = await rig({}, { depth: 255 });
    expect(sum(await far.at(1))).toBeGreaterThan(0);
  });

  it('is dimmer over a dark picture than over a light one', T, async () => {
    const gain = async (grey: number) => {
      const snowed = await (await rig({ lit: 1 }, { grey })).at(1);
      const plain = await (await rig({ amount: 0 }, { grey })).at(1);
      return sum(snowed) - sum(plain);
    };
    expect(await gain(10)).toBeGreaterThan(0);
    expect(await gain(10)).toBeLessThan((await gain(90)) * 1);
  });
});
