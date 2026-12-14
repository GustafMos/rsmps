import { describe, expect, it } from 'vitest';
import { regionsSource, TestGraph } from '../../lib/track-testutil';
import { runTrackerAll, stepTracker, type TrackerState } from '../../lib/track-tracker';
import { harness } from '../../testing';
import { packShape, unpackRegions } from '../../lib/region-shape';
import trackNode from './track.node';
import type { Region } from '../../types';

const box = (cx: number, cy: number, s = 0.1): [number, number, number, number] => [cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2];
const det = (cx: number, cy: number, label = 'obj', s = 0.1): Region => ({ id: 0, label, score: 0.9, box: box(cx, cy, s) });

async function setup(f: (frame: number) => Region[], params: Record<string, unknown> = {}) {
  const sid = `test-regions-${Math.random().toString(36).slice(2)}`;
  const t = await harness([regionsSource(sid, f)]);
  const g = new TestGraph(t, { duration: 10, fps: 10 });
  const src = g.add(sid);
  const tr = g.add('track', params);
  g.wire(src, 'regions', tr, 'regions');
  return { g, tr };
}

describe('track', () => {
  it('keeps one id for a moving square over 20 frames', async () => {
    const { g, tr } = await setup((f) => [det(0.2 + 0.02 * f, 0.5)]);
    const ids = new Set<number>();
    for (let f = 0; f < 25; f++) {
      const r = await g.regions(tr, f);
      expect(r).toHaveLength(1);
      ids.add(r[0].id);
    }
    expect(ids.size).toBe(1);
  });

  it('gives the same id when a frame is evaluated directly (scrubbing = playback)', async () => {
    const { g, tr } = await setup((f) => [det(0.2 + 0.02 * f, 0.5)]);
    const direct = (await g.regions(tr, 18))[0].id;
    const first = (await g.regions(tr, 3))[0].id;
    expect(direct).toBe(first);
  });

  it('keeps two crossing objects distinct', async () => {
    const { g, tr } = await setup((f) => [det(0.15 + 0.02 * f, 0.35), det(0.85 - 0.02 * f, 0.65)]);
    let idA = -1;
    let idB = -1;
    for (let f = 0; f < 30; f++) {
      const r = await g.regions(tr, f);
      expect(r).toHaveLength(2);
      const a = r.find((x) => Math.abs((x.box[1] + x.box[3]) / 2 - 0.35) < 0.05)!;
      const b = r.find((x) => Math.abs((x.box[1] + x.box[3]) / 2 - 0.65) < 0.05)!;
      expect(a.id).not.toBe(b.id);
      if (f === 0) [idA, idB] = [a.id, b.id];
      expect(a.id).toBe(idA);
      expect(b.id).toBe(idB);
    }
  });

  it('keeps two objects distinct even when they pass through each other on one line', async () => {
    const { g, tr } = await setup((f) => [det(0.15 + 0.02 * f, 0.5), det(0.85 - 0.02 * f, 0.5, 'obj', 0.1)], { smooth: 0 });
    const r0 = await g.regions(tr, 0);
    const left = r0.find((x) => x.box[0] < 0.5)!.id;
    const right = r0.find((x) => x.box[0] > 0.5)!.id;
    expect(left).not.toBe(right);
    const r = await g.regions(tr, 34);
    expect(new Set(r.map((x) => x.id)).size).toBe(2);
    // After passing each other the id that started on the left must be on the right.
    expect(r.find((x) => x.id === left)!.box[0]).toBeGreaterThan(0.5);
  });

  it('holds a region through a short dropout and starts a new id after a long one', async () => {
    const gone = (f: number, from: number, to: number) => f >= from && f < to;
    const short = await setup((f) => (gone(f, 6, 8) ? [] : [det(0.2 + 0.02 * f, 0.5)]), { hold: 4 });
    const id0 = (await short.g.regions(short.tr, 5))[0].id;
    const held = await short.g.regions(short.tr, 7);
    expect(held).toHaveLength(1);
    expect(held[0].id).toBe(id0);
    expect(held[0].score).toBeLessThan(0.9);
    expect((await short.g.regions(short.tr, 9))[0].id).toBe(id0);

    const long = await setup((f) => (gone(f, 6, 16) ? [] : [det(0.2 + 0.02 * f, 0.5)]), { hold: 2 });
    const a = (await long.g.regions(long.tr, 5))[0].id;
    expect(await long.g.regions(long.tr, 12)).toHaveLength(0);
    const b = (await long.g.regions(long.tr, 17))[0].id;
    expect(b).not.toBe(a);
  });

  it('smoothing calms jitter', async () => {
    const jitter = (f: number) => (f % 2 ? 0.02 : -0.02);
    const raw = await setup((f) => [det(0.5 + jitter(f), 0.5)], { smooth: 0 });
    const smooth = await setup((f) => [det(0.5 + jitter(f), 0.5)], { smooth: 0.8 });
    const spread = async (s: typeof raw) => {
      const xs: number[] = [];
      for (let f = 0; f < 16; f++) xs.push((await s.g.regions(s.tr, f))[0].box[0]);
      const late = xs.slice(8);
      return Math.max(...late) - Math.min(...late);
    };
    expect(await spread(smooth)).toBeLessThan((await spread(raw)) * 0.5);
  });

  it('does not match across different labels, and ids stay inside the window documented limit', async () => {
    const { g, tr } = await setup((f) => [det(0.3 + 0.01 * f, 0.5, f < 5 ? 'a' : 'b')], { hold: 0 });
    expect((await g.regions(tr, 3))[0].id).not.toBe((await g.regions(tr, 8))[0].id);

    const short = await setup((f) => [det(0.1 + 0.01 * f, 0.5)], { history: 10, memory: 2 });
    const longer = await setup((f) => [det(0.1 + 0.01 * f, 0.5)], { history: 100, memory: 2 });
    const s = [(await short.g.regions(short.tr, 2))[0].id, (await short.g.regions(short.tr, 9))[0].id, (await short.g.regions(short.tr, 25))[0].id];
    const l = [(await longer.g.regions(longer.tr, 2))[0].id, (await longer.g.regions(longer.tr, 25))[0].id];
    expect(s[0]).toBe(s[1]);
    expect(l[0]).toBe(l[1]);
    expect(s[2]).not.toBe(s[0]); // the documented limitation: the window moved on
  });
});

describe('track live path', () => {
  it('pulls the regions once per frame in Live mode and keeps ids', async () => {
    let pulls = 0;
    const { g, tr } = await setup((f) => {
      pulls++;
      return [det(0.2 + 0.02 * f, 0.5)];
    });
    g.graph.project = { ...g.graph.project, workMode: 'live' };
    const ids = new Set<number>();
    for (let f = 0; f < 20; f++) {
      const r = await g.regions(tr, f);
      expect(r).toHaveLength(1);
      ids.add(r[0].id);
    }
    expect(ids.size).toBe(1);
    expect(pulls).toBeLessThanOrEqual(25);
    // scrubbing back starts fresh and still works
    expect(await g.regions(tr, 2)).toHaveLength(1);
  });
});

describe('track caching by work mode', () => {
  it('is served from the cache in Render mode (one pull for the same frame twice)', async () => {
    let pulls = 0;
    const { g, tr } = await setup((f) => {
      pulls++;
      return [det(0.2 + 0.02 * f, 0.5)];
    });
    g.graph.project = { ...g.graph.project, workMode: 'render' };
    await g.regions(tr, 5);
    const after = pulls;
    await g.regions(tr, 5);
    expect(pulls).toBe(after);
  });
});

describe('stepTracker', () => {
  const o = { maxMove: 0.12, smooth: 0.35, hold: 4, matchLabels: true, loopFrames: 0 };
  it('fed frame by frame equals the whole-clip tracker, and never changes the state it is given', () => {
    const seq = Array.from({ length: 15 }, (_, f) => (f === 7 ? [] : [det(0.2 + 0.02 * f, 0.5), det(0.8 - 0.02 * f, 0.3, 'other')]));
    const all = runTrackerAll(seq, 0, o);
    let st: TrackerState | null = null;
    seq.forEach((dets, f) => {
      const before = JSON.stringify(st);
      const r = stepTracker(st, dets, f, o);
      expect(JSON.stringify(st)).toBe(before);
      expect(r.regions).toEqual(all[f]);
      st = r.state;
    });
  });
  it('gives a new object a new id and starts fresh from null', () => {
    const a = stepTracker(null, [det(0.2, 0.5)], 0, o);
    const b = stepTracker(a.state, [det(0.21, 0.5), det(0.8, 0.8)], 1, o);
    expect(b.regions).toHaveLength(2);
    expect(b.regions[0].id).toBe(a.regions[0].id);
    expect(b.regions[1].id).not.toBe(a.regions[0].id);
  });
});

describe('track live path with Region Trails and a looping preview', () => {
  async function trailsSetup(project: Record<string, unknown>, counter: { n: number }) {
    const sid = `test-regions-${Math.random().toString(36).slice(2)}`;
    const t = await harness([regionsSource(sid, (f) => (counter.n++, [det(0.2 + 0.02 * Math.min(f % 10, 10 - (f % 10)), 0.5)]))]);
    const imgId = `test-black-${Math.random().toString(36).slice(2)}`;
    const black = t.solid(64, 64, [0, 0, 0, 255]);
    t.registry.register({ id: imgId, title: imgId, category: 'input', description: 'x', inputs: {}, outputs: { image: { type: 'image' } }, params: {}, render: () => ({ image: black }) });
    const g = new TestGraph(t, { duration: 1, fps: 10, ...project });
    g.graph.project = { ...g.graph.project, workMode: 'live' };
    const src = g.add(sid);
    const img = g.add(imgId);
    const tr = g.add('track');
    const trails = g.add('region-trails', { length: 6, step: 1 });
    g.wire(src, 'regions', tr, 'regions');
    g.wire(tr, 'regions', trails, 'regions');
    g.wire(img, 'image', trails, 'image');
    return { g, tr, trails };
  }

  it('Track -> Region Trails keeps ids and detects upstream about once per frame', async () => {
    const counter = { n: 0 };
    const { g, tr, trails } = await trailsSetup({ duration: 3 }, counter);
    const id0 = (await g.regions(tr, 0))[0].id;
    counter.n = 0;
    for (let f = 0; f < 20; f++) await g.eval(trails, f);
    expect(counter.n).toBeLessThanOrEqual(20 + 2);
    expect((await g.regions(tr, 19))[0].id).toBe(id0);
  });

  it('keeps ids when a looping preview wraps to frame 0, and starts fresh on a real scrub back', async () => {
    const counter = { n: 0 };
    const { g, tr } = await trailsSetup({ duration: 1, loop: true }, counter); // 10 frames
    const id0 = (await g.regions(tr, 0))[0].id;
    for (let f = 1; f < 10; f++) expect((await g.regions(tr, f))[0].id).toBe(id0);
    for (let f = 0; f < 10; f++) expect((await g.regions(tr, f))[0].id).toBe(id0); // second lap
    // scrub back from 8 to 3 (not a wrap): fresh start, the id is born at the new step
    await g.regions(tr, 8);
    const fresh = (await g.regions(tr, 3))[0].id;
    expect(fresh).not.toBe(id0);
  });
});

describe('track: region shapes', () => {
  const dot = packShape([0, 1, 0, 1, 1, 1, 0, 1, 0], 3, 3)!;
  const other = packShape([1, 1, 1, 1, 0, 1, 1, 1, 1], 3, 3)!;
  const shaped = (cx: number, cy: number, shape = dot): Region => ({ ...det(cx, cy), shape });

  it('gives a tracked region the shape of its newest detection, and holds the last one while the detection is gone', async () => {
    const { g, tr } = await setup((f) => (f < 5 ? [shaped(0.3 + 0.01 * f, 0.5, f < 3 ? dot : other)] : []), { hold: 3 });
    expect((await g.regions(tr, 1))[0].shape).toEqual(dot);
    expect((await g.regions(tr, 4))[0].shape).toEqual(other);
    const held = await g.regions(tr, 6); // detection gone for two frames, still held
    expect(held).toHaveLength(1);
    expect(held[0].shape).toEqual(other);
    expect(await g.regions(tr, 12)).toHaveLength(0);
  });

  it('regions without shapes track exactly as before (no shape member at all)', async () => {
    const { g, tr } = await setup((f) => [det(0.2 + 0.02 * f, 0.5)]);
    const r = (await g.regions(tr, 5))[0];
    expect('shape' in r).toBe(false);
  });

  it('the frame edge redraws the outline instead of stretching it', () => {
    const big = packShape(Array.from({ length: 100 }, () => 1), 10, 10)!;
    const r = stepTracker(null, [{ ...det(0.95, 0.5), box: [0.9, 0.4, 1.1, 0.6], shape: big }], 0, { maxMove: 0.12, smooth: 0, hold: 2, matchLabels: true, loopFrames: 0 }).regions[0];
    expect(r.box[2]).toBe(1);
    expect(r.shape!.w).toBe(5); // half the box is left, half the cells
  });

  it('the live path (stepTracker) carries the shape too', () => {
    let st: TrackerState | null = null;
    let last: Region[] = [];
    for (let f = 0; f < 4; f++) {
      const r = stepTracker(st, [shaped(0.3 + 0.01 * f, 0.5)], f, { maxMove: 0.12, smooth: 0.35, hold: 2, matchLabels: true, loopFrames: 0 });
      st = r.state;
      last = r.regions;
    }
    expect(last[0].shape).toBe(dot);
  });

  it('Analyze clip stores shapes and serves them back (and old results without shapes still serve)', async () => {
    const seq = Array.from({ length: 6 }, (_, f) => [shaped(0.3 + 0.01 * f, 0.5)]);
    const stored: Record<string, unknown> = {};
    const proc = trackNode.process!;
    const job = {
      params: { maxMove: 0.12, smooth: 0.35, hold: 4, matchLabels: true },
      frames: seq.length,
      loop: false,
      item: { index: 0 },
      yield: async () => {},
      progress: () => {},
      pull: async (_: string, o: { frame: number }) => ({ errors: new Map(), value: { kind: 'regions', items: seq[o.frame] }, release: () => {} }),
      store: { json: (k: string, v: unknown) => (stored[k] = JSON.parse(JSON.stringify(v))) },
    };
    await proc.run(job as never);
    const tracks = stored.tracks as { shapes: Record<string, { b64: string }>; regions: Record<string, unknown>[][] };
    // each shape is stored once; a region only names it
    expect(typeof tracks.regions[2][0].shape).toBe('string');
    expect(Object.keys(tracks.shapes)).toHaveLength(1);
    const cache = new Map();
    const back = unpackRegions(tracks.regions[2], tracks.shapes as never, cache);
    expect(back[0].shape).toEqual(dot);
    expect(unpackRegions(tracks.regions[3], tracks.shapes as never, cache)[0].shape).toBe(back[0].shape);
    // an old stored result has no shapes and unpacks to plain boxes
    const old = unpackRegions([{ id: 1, label: 'obj', score: 0.9, box: [0, 0, 1, 1] }]);
    expect('shape' in old[0]).toBe(false);
  });
});
