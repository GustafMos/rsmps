import { afterEach, describe, expect, it, vi } from 'vitest';
import { setBodyPoseService, type BodyPoseOptions } from '../../lib/body-pose-bridge';
import { BODY_POINT_COUNT } from '../../lib/body-pose';
import { harness } from '../../testing';
import { addNode, connect, createGraph } from '../../graph';
import { setFaceCaptureService } from '../../lib/face-capture-bridge';
import { clearGridShare } from '../../lib/track-grid';
import { setLiveDetectClock } from '../../lib/live-detect';
import type { BodyPerson, BodyValue } from '../../types';

/** A stick person standing in the middle of the picture, head at the top, feet at the bottom. */
function standing(cx = 0.5): BodyPerson {
  const image: [number, number][] = Array.from({ length: BODY_POINT_COUNT }, () => [cx, 0.5]);
  const set = (i: number, x: number, y: number) => (image[i] = [x, y]);
  set(0, cx, 0.1);
  set(11, cx - 0.1, 0.25); set(12, cx + 0.1, 0.25);
  set(13, cx - 0.12, 0.4); set(14, cx + 0.12, 0.4);
  set(15, cx - 0.12, 0.55); set(16, cx + 0.12, 0.55);
  set(23, cx - 0.06, 0.55); set(24, cx + 0.06, 0.55);
  set(25, cx - 0.06, 0.75); set(26, cx + 0.06, 0.75);
  set(27, cx - 0.06, 0.95); set(28, cx + 0.06, 0.95);
  return { world: image.map(() => [0, 0, 0] as [number, number, number]), image, visibility: Array(BODY_POINT_COUNT).fill(1), score: 0.9 };
}

afterEach(() => {
  setLiveDetectClock(null);
  setBodyPoseService(null);
  setFaceCaptureService(null);
  clearGridShare();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('body-pose', () => {
  it('outputs the people the service finds and draws a stick figure on the picture', async () => {
    const calls: { w: number; h: number; opts: BodyPoseOptions; key: string }[] = [];
    setBodyPoseService({
      open: async () => ({
        provider: 'fake',
        detect: async (_rgba, w, h, _t, key, opts) => {
          calls.push({ w, h, opts, key });
          return [standing()];
        },
      }),
    });
    const t = await harness();
    const out = await t.run('body-pose', { people: 1, smoothing: 0, draw: true, minConfidence: 0.5 }, { image: t.solid(200, 100, [10, 10, 10, 255]) });
    const body = out.body as BodyValue;
    expect(body.kind).toBe('body');
    expect(body.people).toHaveLength(1);
    expect(calls[0].opts).toEqual({ max: 1, minConfidence: 0.5 });
    const { data: img, width: W, height: H } = await t.pixels(out.image as never);
    const at = (x: number, y: number) => {
      const i = (Math.round(y * (H - 1)) * W + Math.round(x * (W - 1))) * 4;
      return [img[i], img[i + 1], img[i + 2]];
    };
    // on the shoulder line (between the shoulders) the picture is no longer dark, far from the person it still is
    const on = at(0.5, 0.25);
    expect(Math.max(...on)).toBeGreaterThan(100);
    const off = at(0.05, 0.5);
    expect(Math.max(...off)).toBeLessThan(30);
  });

  it('tells both finders that the input is live only when a live source is wired in', async () => {
    const seen: Record<string, boolean[]> = { body: [], face: [] };
    setBodyPoseService({ open: async () => ({ provider: 'fake', detect: async (_r, _w, _h, _t, _k, o) => (seen.body.push(!!o.liveInput), []) }) });
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async (_r, _w, _h, _t, _k, o) => (seen.face.push(!!o.liveInput), []) }) });
    const t = await harness();
    const { g, body, face } = await bothGraph(t);
    // a source stamped by the player is a live one (as a camera is); unstamped it is not
    const stamped = { ...g, nodes: g.nodes.map((n) => (n.type === 'solid' ? { ...n, params: { ...n.params, liveTick: '7' } } : n)) } as typeof g;
    for (const [seconds, graph] of [[0.5, g], [1, stamped]] as const) for (const id of [body, face]) await t.evalGraph(graph, id, { seconds, port: 'image', quality: 'final' });
    expect(seen).toEqual({ body: [false, true], face: [false, true] });
  });

  it('with Draw skeleton off the picture is left alone', async () => {
    setBodyPoseService({ open: async () => ({ provider: 'fake', detect: async () => [standing()] }) });
    const t = await harness();
    const out = await t.run('body-pose', { people: 1, smoothing: 0, draw: false, minConfidence: 0.5 }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((out.body as BodyValue).people).toHaveLength(1);
    const { data: px } = await t.pixels(out.image as never);
    expect(Math.max(px[0], px[1], px[2])).toBeLessThan(30);
  });

  it('without the app (no service) outputs nobody and says why', async () => {
    const t = await harness();
    const out = await t.run('body-pose', {}, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((out.body as BodyValue).people).toEqual([]);
    const def = t.registry.get('body-pose')!;
    expect(def.summary!({ people: 1 } as never, new Set(['image']))).toMatch(/only runs in the app/);
    expect(def.summary!({ people: 1 } as never, new Set())).toMatch(/Wire a video or camera/);
  });

  /** A graph: solid -> body-pose, and the same solid -> face-capture. */
  async function bothGraph(t: Awaited<ReturnType<typeof harness>>) {
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 });
    const body = addNode(src.graph, t.registry, 'body-pose', { x: 0, y: 0 }, { smoothing: 0, draw: false });
    const face = addNode(body.graph, t.registry, 'face-capture', { x: 0, y: 0 }, { smoothing: 0, draw: false });
    g = connect(face.graph, t.registry, { node: src.node.id, port: 'image' }, { node: body.node.id, port: 'image' });
    g = connect(g, t.registry, { node: src.node.id, port: 'image' }, { node: face.node.id, port: 'image' });
    return { g, body: body.node.id, face: face.node.id };
  }

  it('live frames do not wait for a slow finder; they show the newest finished result; final waits for its own', async () => {
  // A steady 33 ms between frames, like smooth playback, however busy the test machine is (a slow CI runner made a live frame look like a scrub, wait for the held-back job and hang).
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setBodyPoseService({
      open: async () => ({
        provider: 'fake',
        detect: async () => {
          calls++;
          if (calls > 1) await gate; // the first one answers at once, the rest are slow
          return [standing(calls === 1 ? 0.3 : 0.7)];
        },
      }),
    });
    const t = await harness();
    const { g, body } = await bothGraph(t);
    const x = async (seconds: number, quality?: 'preview' | 'final') =>
      ((await t.evalGraph(g, body, { seconds, port: 'body', quality })) as BodyValue).people[0].image[0][0];
    expect(await x(0)).toBeCloseTo(0.3); // first frame: nothing to show yet, waits for its own result
    await sleep(20);
    // frame 2 starts a slow job and returns the previous result at once; frame 3 finds the finder busy and starts nothing
    const started = Date.now();
    expect(await x(0.03)).toBeCloseTo(0.3);
    expect(await x(0.06)).toBeCloseTo(0.3);
    expect(Date.now() - started).toBeLessThan(1500);
    await sleep(100);
    expect(calls).toBe(2);
    // a final-quality frame (export) waits for the finder, then for its own picture
    let done = false;
    const fin = x(0.09, 'final').then((v) => ((done = true), v));
    await sleep(100);
    expect(done).toBe(false);
    release!();
    expect(await fin).toBeCloseTo(0.7);
    expect(calls).toBe(3);
  });

  it('Body Pose and Face Capture on the same picture read it back once', async () => {
    setBodyPoseService({ open: async () => ({ provider: 'fake', detect: async () => [standing()] }) });
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [] }) });
    const t = await harness();
    const read = vi.spyOn(t.gpu, 'read');
    const { g, body, face } = await bothGraph(t);
    await t.evalGraph(g, body, { seconds: 0, port: 'body', quality: 'final' });
    await t.evalGraph(g, face, { seconds: 0, port: 'face', quality: 'final' });
    expect(read).toHaveBeenCalledTimes(1);
    // the next frame is a new picture: read again
    await t.evalGraph(g, body, { seconds: 0.5, port: 'body', quality: 'final' });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('live frames read back a small picture and read nothing while the finder is busy; exact frames keep the full model size', async () => {
  // A steady 33 ms between frames, like smooth playback, however busy the test machine is (a slow CI runner made a live frame look like a scrub, wait for the held-back job and hang).
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    const sizes: number[] = [];
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    setBodyPoseService({
      open: async () => ({
        provider: 'fake',
        detect: async (_r, w, h) => {
          sizes.push(Math.max(w, h));
          if (++calls > 1) await gate;
          return [standing()];
        },
      }),
    });
    const t = await harness();
    const read = vi.spyOn(t.gpu, 'read');
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, { width: 800, height: 450 });
    const bp = addNode(src.graph, t.registry, 'body-pose', { x: 0, y: 0 }, { smoothing: 0, draw: false });
    g = connect(bp.graph, t.registry, { node: src.node.id, port: 'image' }, { node: bp.node.id, port: 'image' });
    const x = (seconds: number, quality?: 'preview' | 'final') => t.evalGraph(g, bp.node.id, { seconds, port: 'body', quality });
    await x(0); // first frame is exact: full model size
    expect(sizes[0]).toBe(640);
    await sleep(20);
    await x(0.03); // live: idle finder, small picture, slow job starts
    await sleep(50);
    expect(sizes[1]).toBeLessThanOrEqual(384);
    const reads = read.mock.calls.length;
    expect(read.mock.calls[reads - 1][0].width).toBeLessThanOrEqual(384);
    await x(0.06); // busy: no shrink, no read-back, no job
    await x(0.09);
    await sleep(50);
    expect(read.mock.calls.length).toBe(reads);
    expect(calls).toBe(2);
    release!();
    await sleep(20);
  });

  it('draws nothing (no pass over the picture) when nobody is found', async () => {
    setBodyPoseService({ open: async () => ({ provider: 'fake', detect: async () => [] }) });
    const t = await harness();
    const img = t.solid(64, 64, [10, 10, 10, 255]);
    const out = await t.run('body-pose', { smoothing: 0, draw: true }, { image: img });
    expect((out.image as { texture: unknown }).texture).toBe((img as unknown as { texture: unknown }).texture);
  });
});
