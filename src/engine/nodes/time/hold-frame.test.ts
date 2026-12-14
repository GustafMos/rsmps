import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { animatedSource, numberSource, sampleAt } from '../../lib/util-testsource';
import { harness } from '../../testing';

const HOLD = (f: number) => (f >= 10 && f <= 14) || f === 20 || f === 21 ? 1 : 0;

async function build(params: Record<string, unknown> = {}, wireHold = true) {
  const t = await harness([animatedSource('hf-img', (s) => s * 0.4), numberSource('hf-hold', HOLD)]);
  let g = createGraph('hf');
  g.project = { ...g.project, fps: 10, duration: 5, loop: false, width: 4, height: 4 };
  const s = addNode(g, t.registry, 'hf-img');
  const n = addNode(s.graph, t.registry, 'hold-frame', { x: 0, y: 0 }, params);
  g = connect(n.graph, t.registry, { node: s.node.id, port: 'image' }, { node: n.node.id, port: 'image' });
  if (wireHold) {
    const h = addNode(g, t.registry, 'hf-hold');
    g = connect(h.graph, t.registry, { node: h.node.id, port: 'value' }, { node: n.node.id, port: 'hold' });
  }
  const at = (f: number) => sampleAt(t, g, n.node.id, f / 10);
  return { at };
}

describe('hold-frame', () => {
  it('passes the picture through while Hold is 0 and freezes on the frame where Hold went up', async () => {
    const { at } = await build();
    const live = await at(5);
    expect(live).toBeGreaterThan(0);
    const frozen = await at(10);
    expect(await at(12)).toBe(frozen);
    expect(await at(14)).toBe(frozen);
    expect(await at(15)).toBeGreaterThan(frozen); // plays on
    expect(await at(20)).toBe(await at(21));
    expect(await at(22)).toBeGreaterThan(await at(21));
    expect(await at(21)).not.toBe(frozen);
  });
  it('gives the same pictures when scrubbed in any order', async () => {
    const a = await build();
    const order = [14, 3, 21, 12, 10, 20, 13, 22];
    const first: Record<number, number> = {};
    for (const f of order) first[f] = await a.at(f);
    const b = await build();
    for (const f of [...order].reverse()) expect(await b.at(f)).toBe(first[f]);
  });
  it('a long hold carries on after the longest hold', async () => {
    const { at } = await build({ window: 0.2 });
    expect(await at(12)).toBe(await at(10));
    expect(await at(14)).toBeGreaterThan(await at(12));
  });
  it('with no wire it passes through, and the toggle holds one moment', async () => {
    const live = await build({}, false);
    expect(await live.at(7)).toBeGreaterThan(await live.at(3));
    const held = await build({ holdOn: true, at: 0.5 }, false);
    expect(await held.at(2)).toBe(await held.at(9));
  });
});
