import { afterEach, describe, expect, it, vi } from 'vitest';
import { setFaceDetectService } from '../../lib/face-detect-bridge';
import { setLiveDetectClock } from '../../lib/live-detect';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';

afterEach(() => {
  setLiveDetectClock(null);
  setFaceDetectService(null);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('detect-faces live frames', () => {
  it('a live frame reads nothing and does not wait while the finder is busy; export frames stay exact', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setFaceDetectService({
      open: async () => ({
        provider: 'fake',
        detect: async () => {
          if (++calls > 1) await gate;
          return [{ score: 0.9, box: [0.1 * calls, 0.1, 0.5, 0.5] as [number, number, number, number], points: [] }];
        },
      }),
    });
    const t = await harness();
    const read = vi.spyOn(t.gpu, 'read');
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 400, height: 300 });
    const fd = addNode(src.graph, t.registry, 'detect-faces', { x: 0, y: 0 }, {});
    g = connect(fd.graph, t.registry, { node: src.node.id, port: 'image' }, { node: fd.node.id, port: 'image' });
    const x = (seconds: number, quality?: 'preview' | 'final') => t.evalGraph(g, fd.node.id, { seconds, port: 'regions', quality });
    await x(0); // first frame: exact
    expect(read).toHaveBeenCalledTimes(1);
    await sleep(60);
    await x(0.03); // live: starts one slow job (one read) and returns at once
    expect(read).toHaveBeenCalledTimes(2);
    await x(0.06); // busy: no read, no job
    await x(0.09);
    // the started job reaches the finder in its own time (slow CI runners): wait for it instead of a fixed sleep
    await vi.waitFor(() => expect(calls).toBe(2), { timeout: 5000 });
    expect(read).toHaveBeenCalledTimes(2);
    let done = false;
    const fin = x(0.12, 'final').then(() => (done = true));
    await sleep(60);
    expect(done).toBe(false);
    release!();
    await fin;
    expect(calls).toBe(3);
  });

  it('behind a live source (new stamp every frame) a live frame still does not wait for the finder', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setFaceDetectService({
      open: async () => ({
        provider: 'fake',
        detect: async () => {
          if (++calls > 1) await gate;
          return [{ score: 0.9, box: [0.1, 0.1, 0.5, 0.5] as [number, number, number, number], points: [] }];
        },
      }),
    });
    const t = await harness();
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 400, height: 300 });
    const fd = addNode(src.graph, t.registry, 'detect-faces', { x: 0, y: 0 }, {});
    g = connect(fd.graph, t.registry, { node: src.node.id, port: 'image' }, { node: fd.node.id, port: 'image' });
    const x = (n: number) => {
      const stamped = { ...g, nodes: g.nodes.map((nd) => (nd.id === src.node.id ? { ...nd, params: { ...nd.params, liveTick: String(n) } } : nd)) } as typeof g;
      return t.evalGraph(stamped, fd.node.id, { seconds: n * 0.033, port: 'regions' });
    };
    await x(0);
    await sleep(40);
    await x(1); // starts the slow job
    let settled = false;
    const live = x(2).then(() => (settled = true)); // busy and stamped differently: must not wait
    await sleep(150);
    expect(settled).toBe(true);
    await live;
    release!();
  });
});
