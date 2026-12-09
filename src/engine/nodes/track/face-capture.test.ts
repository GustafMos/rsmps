import { afterEach, describe, expect, it } from 'vitest';
import { setFaceCaptureService, type FaceCaptureOptions } from '../../lib/face-capture-bridge';
import { FACE_EXPRESSIONS, FACE_MESH_POINTS } from '../../lib/face-capture';
import { harness } from '../../testing';
import { addNode, connect, createGraph } from '../../graph';
import type { FacePerson, FaceValue } from '../../types';
import { setLiveDetectClock } from '../../lib/live-detect';

/** A face in the middle of the picture: a ring of mesh points around (0.5, 0.5) so the outline has something to draw. */
function aFace(jaw = 0.4): FacePerson {
  const points: [number, number][] = Array.from({ length: FACE_MESH_POINTS }, (_, i) => {
    const a = (i / FACE_MESH_POINTS) * Math.PI * 2;
    return [0.5 + 0.2 * Math.cos(a), 0.5 + 0.25 * Math.sin(a)];
  });
  const expressions = Object.fromEntries(FACE_EXPRESSIONS.map((n) => [n, 0])) as Record<string, number>;
  expressions.jawOpen = jaw;
  return { expressions, head: [0, 0, 0, 1], box: { x: 0.3, y: 0.25, w: 0.4, h: 0.5 }, points, score: 1 };
}

afterEach(() => {
  setFaceCaptureService(null);
  setLiveDetectClock(null);
});

describe('face-capture', () => {
  it('outputs the faces the service finds and draws an outline on the picture', async () => {
    const calls: { w: number; h: number; opts: FaceCaptureOptions; key: string }[] = [];
    setFaceCaptureService({
      open: async () => ({
        provider: 'fake',
        detect: async (_rgba, w, h, _t, key, opts) => {
          calls.push({ w, h, opts, key });
          return [aFace()];
        },
      }),
    });
    const t = await harness();
    const out = await t.run('face-capture', { faces: 1, smoothing: 0, draw: true, strength: 1, minConfidence: 0.5 }, { image: t.solid(200, 100, [10, 10, 10, 255]) });
    const face = out.face as FaceValue;
    expect(face.kind).toBe('face');
    expect(face.faces).toHaveLength(1);
    expect(face.faces[0].expressions.jawOpen).toBe(0.4);
    expect(calls[0].opts).toEqual({ max: 1, minConfidence: 0.5 });
    const { data, width: W, height: H } = await t.pixels(out.image as never);
    let bright = 0;
    for (let i = 0; i < W * H; i++) if (Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 100) bright++;
    expect(bright).toBeGreaterThan(0); // something was drawn
    const corner = (0 * W + 0) * 4;
    expect(Math.max(data[corner], data[corner + 1], data[corner + 2])).toBeLessThan(30);
  });

  it('Expression strength scales the weights and keeps them in 0..1', async () => {
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [aFace(0.4)] }) });
    const t = await harness();
    const strong = await t.run('face-capture', { smoothing: 0, strength: 2, draw: false }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((strong.face as FaceValue).faces[0].expressions.jawOpen).toBeCloseTo(0.8);
    const stronger = await t.run('face-capture', { smoothing: 0, strength: 2.0, draw: false }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((stronger.face as FaceValue).faces[0].expressions.jawOpen).toBeLessThanOrEqual(1);
    const off = await t.run('face-capture', { smoothing: 0, strength: 0, draw: false }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((off.face as FaceValue).faces[0].expressions.jawOpen).toBe(0);
  });

  it('with Draw face off the picture is left alone', async () => {
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [aFace()] }) });
    const t = await harness();
    const out = await t.run('face-capture', { faces: 1, smoothing: 0, draw: false, strength: 1, minConfidence: 0.5 }, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((out.face as FaceValue).faces).toHaveLength(1);
    const { data: px } = await t.pixels(out.image as never);
    expect(Math.max(px[0], px[1], px[2])).toBeLessThan(30);
  });

  it('smooths with its own smoother (small jitter is calmed, Smoothing 0 leaves it)', async () => {
    let n = 0;
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [aFace(n++ % 2 ? 0.6 : 0.4)] }) });
    const t = await harness();
    const swing = async (smoothing: number) => {
      const seen: number[] = [];
      let g = createGraph('t');
      const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 });
      const fc = addNode(src.graph, t.registry, 'face-capture', { x: 0, y: 0 }, { smoothing, strength: 1, draw: false });
      g = connect(fc.graph, t.registry, { node: src.node.id, port: 'image' }, { node: fc.node.id, port: 'image' });
      for (let i = 0; i < 30; i++) {
        const v = (await t.evalGraph(g, fc.node.id, { seconds: i / 30, port: 'face', quality: 'final' })) as FaceValue;
        seen.push(v.faces[0].expressions.jawOpen);
      }
      return Math.max(...seen.slice(15)) - Math.min(...seen.slice(15));
    };
    expect(await swing(0)).toBeCloseTo(0.2, 5);
    expect(await swing(0.8)).toBeLessThan(0.12);
  });

  it('without the app (no service) outputs no faces and says why', async () => {
    const t = await harness();
    const out = await t.run('face-capture', {}, { image: t.solid(64, 64, [10, 10, 10, 255]) });
    expect((out.face as FaceValue).faces).toEqual([]);
    const def = t.registry.get('face-capture')!;
    expect(def.summary!({ faces: 1 } as never, new Set(['image']))).toMatch(/only runs in the app/);
    expect(def.summary!({ faces: 1 } as never, new Set())).toMatch(/Wire a video or camera/);
    expect(def.guide?.steps.length).toBeGreaterThan(2);
    expect(def.outputs.face.type).toBe('face');
  });

  it('Face drawing is only the lines: transparent away from the face, coloured on the lines, no picture underneath', async () => {
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [aFace()] }) });
    const t = await harness();
    const run = (extra: Record<string, unknown>) =>
      t.run('face-capture', { faces: 1, smoothing: 0, draw: true, strength: 1, minConfidence: 0.5, ...extra }, { image: t.solid(200, 200, [200, 40, 40, 255]) });
    const out = await run({ lineColor: [1, 0, 1, 1] });
    const d = await t.pixels(out.drawing as never);
    expect([d.width, d.height]).toEqual([200, 200]);
    expect(d.at(2, 2)[3]).toBe(0); // away from the face: nothing, not the red picture
    // the ring passes through (140, 100): the line is there, magenta, and mostly opaque
    // (white dots sit on some points; look at line pixels only)
    const line = (img: typeof d) => {
      let best = [0, 0, 0, 0];
      for (let y = 20; y < 180; y++) for (let x = 20; x < 180; x++) { const px = img.at(x, y); if (px[3] > best[3] && !(px[0] > 250 && px[1] > 250 && px[2] > 250) && px[3] > 150) best = px; }
      return best;
    };
    const best = line(d);
    expect(best[3]).toBeGreaterThan(150);
    expect(best[1]).toBeLessThan(best[0] / 2); // magenta, not cyan: green is low
    expect(best[0]).toBeGreaterThan(100);
    // the outlined picture is unchanged in kind: still opaque with the red picture
    const pic = await t.pixels(out.image as never);
    expect(pic.at(2, 2)[3]).toBe(255);
    // default colour is the cyan outline
    const def = await t.pixels((await run({})).drawing as never);
    const c = line(def);
    expect(c[1]).toBeGreaterThan(c[0]);
  });

  it('Soft lines widens the fade of the line edge', async () => {
    setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [aFace()] }) });
    const t = await harness();
    const area = async (lineSoftness: number) => {
      const o = await t.run('face-capture', { smoothing: 0, draw: true, lineSoftness }, { image: t.solid(200, 200, [0, 0, 0, 255]) });
      const d = await t.pixels(o.drawing as never);
      let n = 0;
      for (let i = 3; i < d.data.length; i += 4) if (d.data[i] > 0) n++;
      return n;
    };
    expect(await area(1)).toBeGreaterThan(await area(0));
  });

  it('live frames do not wait for a slow finder; final quality waits for its own result', async () => {
  // A steady 33 ms between frames, like smooth playback, however busy the test machine is (a slow CI runner made a live frame look like a scrub, wait for the held-back job and hang).
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    let calls = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => (release = r));
    setFaceCaptureService({
      open: async () => ({
        provider: 'fake',
        detect: async () => {
          calls++;
          if (calls > 1) await gate;
          return [aFace(calls === 1 ? 0.2 : 0.9)];
        },
      }),
    });
    const t = await harness();
    let g = createGraph('t');
    const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 });
    const fc = addNode(src.graph, t.registry, 'face-capture', { x: 0, y: 0 }, { smoothing: 0, draw: false });
    g = connect(fc.graph, t.registry, { node: src.node.id, port: 'image' }, { node: fc.node.id, port: 'image' });
    const jaw = async (seconds: number, quality?: 'preview' | 'final') =>
      ((await t.evalGraph(g, fc.node.id, { seconds, port: 'face', quality })) as FaceValue).faces[0].expressions.jawOpen;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    expect(await jaw(0)).toBeCloseTo(0.2);
    await sleep(20);
    expect(await jaw(0.03)).toBeCloseTo(0.2); // returns at once with the last result while the slow job runs
    expect(await jaw(0.06)).toBeCloseTo(0.2);
    await sleep(100);
    expect(calls).toBe(2);
    let done = false;
    const fin = jaw(0.09, 'final').then((v) => ((done = true), v));
    await sleep(100);
    expect(done).toBe(false);
    release!();
    expect(await fin).toBeCloseTo(0.9);
  });
});
