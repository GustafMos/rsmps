import { afterEach, describe, expect, it } from 'vitest';
import { setPersonMaskService, type PersonMaskQuality, type PersonMaskService, type PersonMaskStatus } from '../../lib/person-mask-bridge';
import { setLiveDetectClock } from '../../lib/live-detect';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';

afterEach(() => {
  setLiveDetectClock(null);
  setPersonMaskService(null);
});

/** Fast says "person" everywhere (1), Better says nowhere (0): the mask tells which one answered. */
function fake(state: { better: PersonMaskStatus }, opened: PersonMaskQuality[], asked: PersonMaskQuality[] = []): PersonMaskService {
  return {
    status: (q) => (q === 'better' ? state.better : { state: 'ready' }),
    open: (q = 'fast') => {
      opened.push(q);
      // a Better load that never ends: a frame that waits for it would hang the test
      if (q === 'better' && state.better.state !== 'ready') return new Promise(() => undefined);
      return Promise.resolve({ provider: 'fake', segment: async () => (asked.push(q), { data: new Float32Array(16).fill(q === 'fast' ? 1 : 0), width: 4, height: 4 }) });
    },
  };
}

const run = async (params: Record<string, unknown>) => {
  const t = await harness();
  const out = await t.run('person-mask', { edges: 0, softness: 0, ...params }, { image: t.solid(16, 16, [128, 128, 128, 255]) });
  return (await t.pixels(out.mask as never)).data;
};

describe('person-mask Quality', () => {
  it('a project without quality is Fast byte for byte, and never asks for Better', async () => {
    const opened: PersonMaskQuality[] = [];
    setPersonMaskService(fake({ better: { state: 'new' } }, opened));
    const old = await run({});
    const fast = await run({ quality: 'fast' });
    expect(Buffer.from(old).equals(Buffer.from(fast))).toBe(true);
    expect(old[0]).toBe(255);
    expect(opened.every((q) => q === 'fast')).toBe(true);
  });

  it('Better, loaded, is the one that answers', async () => {
    const asked: PersonMaskQuality[] = [];
    setPersonMaskService(fake({ better: { state: 'ready' } }, [], asked));
    expect((await run({ quality: 'better' }))[0]).toBe(0);
    expect([...new Set(asked)]).toEqual(['better']);
  });

  it('while Better loads, frames show Fast without waiting and are marked provisional; after a failure they carry a note', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    const state: { better: PersonMaskStatus } = { better: { state: 'loading' } };
    const opened: PersonMaskQuality[] = [];
    setPersonMaskService(fake(state, opened));
    const t = await harness();
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 64, height: 64 });
    const a = addNode(src.graph, t.registry, 'person-mask', { x: 0, y: 0 }, { quality: 'better', edges: 0, softness: 0 });
    const b = addNode(a.graph, t.registry, 'person-mask', { x: 0, y: 0 }, { edges: 0, softness: 0 });
    g = connect(b.graph, t.registry, { node: src.node.id, port: 'image' }, { node: a.node.id, port: 'image' });
    g = connect(g, t.registry, { node: src.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    const x = async (node: string, n: number) => {
      const r = await t.engine.evaluate({ graph: g, node, port: 'mask', seconds: n * 0.033 });
      expect([...r.errors.values()]).toEqual([]);
      return r;
    };
    for (let n = 0; n < 3; n++) {
      const r = await x(a.node.id, n);
      expect(r.provisional?.get(a.node.id) ?? 'none').toMatch(/Loading the Better model/);
      await x(b.node.id, n);
    }
    expect(opened).toContain('better');
    state.better = { state: 'failed', error: 'offline.' };
    const failed = await x(a.node.id, 4);
    expect(failed.provisional).toBeUndefined();
    expect(failed.notes?.get(a.node.id)).toBe('Better could not load: offline. Showing Fast.');
  });
});
