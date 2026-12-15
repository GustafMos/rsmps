import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPersonMaskService } from '../../lib/person-mask-bridge';
import { setLiveDetectClock } from '../../lib/live-detect';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';

afterEach(() => {
  setLiveDetectClock(null);
  setPersonMaskService(null);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('person-mask live frames', () => {
  it('a live frame reads nothing and does not wait while the segmenter is busy; export frames stay exact', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setPersonMaskService({
      open: async () => ({
        provider: 'fake',
        segment: async () => {
          if (++calls > 1) await gate;
          return { data: new Float32Array(16).fill(1), width: 4, height: 4 };
        },
      }),
    } as never);
    const t = await harness();
    const read = vi.spyOn(t.gpu, 'read');
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 400, height: 300 });
    const pm = addNode(src.graph, t.registry, 'person-mask', { x: 0, y: 0 }, {});
    g = connect(pm.graph, t.registry, { node: src.node.id, port: 'image' }, { node: pm.node.id, port: 'image' });
    const x = (seconds: number, quality?: 'preview' | 'final') => t.evalGraph(g, pm.node.id, { seconds, port: 'mask', quality });
    await x(0);
    const first = read.mock.calls.length;
    await sleep(60);
    await x(0.03); // live: one read, job starts
    expect(read.mock.calls.length).toBe(first + 1);
    await x(0.06); // busy: nothing read
    await x(0.09);
    await sleep(30);
    expect(read.mock.calls.length).toBe(first + 1);
    expect(calls).toBe(2);
    let done = false;
    const fin = x(0.12, 'final').then(() => (done = true));
    await sleep(60);
    expect(done).toBe(false);
    release!();
    await fin;
    expect(calls).toBe(3);
  });

  it('behind a live source (new stamp every frame) a live frame still does not wait for the segmenter', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setPersonMaskService({
      open: async () => ({
        provider: 'fake',
        segment: async () => {
          if (++calls > 1) await gate;
          return { data: new Float32Array(16).fill(1), width: 4, height: 4 };
        },
      }),
    } as never);
    const t = await harness();
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 400, height: 300 });
    const pm = addNode(src.graph, t.registry, 'person-mask', { x: 0, y: 0 }, {});
    g = connect(pm.graph, t.registry, { node: src.node.id, port: 'image' }, { node: pm.node.id, port: 'image' });
    const x = (n: number) => {
      const stamped = { ...g, nodes: g.nodes.map((nd) => (nd.id === src.node.id ? { ...nd, params: { ...nd.params, liveTick: String(n) } } : nd)) } as typeof g;
      return t.evalGraph(stamped, pm.node.id, { seconds: n * 0.033, port: 'mask' });
    };
    await x(0);
    await sleep(40);
    await x(1);
    let settled = false;
    const live = x(2).then(() => (settled = true));
    await sleep(150);
    expect(settled).toBe(true);
    await live;
    release!();
  });
});
