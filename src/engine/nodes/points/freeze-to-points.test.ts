import { beforeEach, describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { liveViews } from '../../lib/live-view';
import { harness } from '../../testing';
import type { Edge, GraphDoc, Host, ImageValue, PointsValue } from '../../types';
import def from './freeze-to-points.node';
import { clearFreezeMemo, COMBINED_MAX, freezeStats, momentsOf } from './freeze-to-points.node';

const graph = (nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 128, height: 128, duration: 4, loop: false },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

/** A cube standing at the room centre, filmed by a camera that sways side to side; Picture, mask and Depth from it, Camera from the camera. */
const statueGraph = (freeze: Record<string, unknown>) =>
  graph(
    [
      ['cam', 'camera', { motion: 'sway', motionAmount: 0.2, distance: 6 }],
      ['obj', 'object-3d', { shape: 'sphere', posX: 1.5, posZ: 0.5 }],
      ['mask', 'image-to-mask', { channel: 'alpha' }],
      ['fz', 'freeze-to-points', { behind: 'nothing', depthIs: 'scene', ...freeze }],
    ],
    [
      ['cam', 'camera', 'obj', 'camera'],
      ['obj', 'image', 'mask', 'image'],
      ['obj', 'image', 'fz', 'image'],
      ['mask', 'mask', 'fz', 'mask'],
      ['obj', 'depth', 'fz', 'depth'],
      ['cam', 'camera', 'fz', 'camera'],
    ],
  );

/** Centre of the lit pixels (alpha above half) and how many there are. */
const centre = async (t: Awaited<ReturnType<typeof harness>>, img: ImageValue) => {
  const px = await t.pixels(img);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (px.at(x, y)[3] > 128) { sx += x; sy += y; n++; }
  return { x: n ? sx / n : NaN, y: n ? sy / n : NaN, n };
};

describe('freeze-to-points node', () => {
  beforeEach(() => {
    clearFreezeMemo();
    freezeStats.pulls = 0;
    freezeStats.captures = 0;
  });

  it('cleans the moments list', () => {
    expect(momentsOf([2, 1, 1, -3, 'x', NaN, 0.12345])).toEqual([0, 0.123, 1, 2]);
    expect(momentsOf(null)).toEqual([]);
    expect(momentsOf(Array.from({ length: 40 }, (_, i) => i))).toHaveLength(24);
  });

  it('keeps a statue on the same spot in the room while the camera moves', { timeout: 240_000 }, async () => {
    const t = await harness();
    const g = statueGraph({ moments: [0.5], detail: 6000 });
    const live = async (s: number) => centre(t, (await t.evalGraph(g, 'obj', { seconds: s })) as ImageValue);
    const cubes = async (s: number) => centre(t, (await t.evalGraph(g, 'fz', { seconds: s })) as ImageValue);
    // the camera really moves: the live object is at different places at the two times
    const l1 = await live(1.5);
    const l2 = await live(3);
    expect(Math.hypot(l1.x - l2.x, l1.y - l2.y)).toBeGreaterThan(4);
    // the statue was caught at 0.5 s and is drawn by the camera of NOW: it lands on the object as it is now (the object does not move)
    const c1 = await cubes(1.5);
    const c2 = await cubes(3);
    expect(c1.n).toBeGreaterThan(200);
    expect(Math.hypot(c1.x - l1.x, c1.y - l1.y)).toBeLessThan(4);
    expect(Math.hypot(c2.x - l2.x, c2.y - l2.y)).toBeLessThan(4);
    // the points themselves sit on the sphere (centre 1.5, 0, 0.5) whatever camera drew them
    const pts = (await t.evalGraph(g, 'fz', { seconds: 3, port: 'points' })) as PointsValue;
    const d = Array.from({ length: pts.count }, (_, i) => Math.hypot(pts.P[i * 3] - 1.5, pts.P[i * 3 + 1], pts.P[i * 3 + 2] - 0.5));
    const mean = d.reduce((a, b) => a + b, 0) / d.length;
    expect(Math.max(...d.map((v) => Math.abs(v - mean)))).toBeLessThan(mean * 0.08);
    // and it is not stuck to the screen
    expect(Math.hypot(c1.x - c2.x, c1.y - c2.y)).toBeGreaterThan(4);
  });

  it('gives the same points twice, and pulls nothing upstream on the next frame', { timeout: 240_000 }, async () => {
    const t = await harness();
    const g = statueGraph({ moments: [0.5, 1], detail: 3000 });
    clearFreezeMemo();
    freezeStats.pulls = 0;
    freezeStats.captures = 0;
    const a = (await t.evalGraph(g, 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    expect(a.count).toBeGreaterThan(300);
    expect(freezeStats.captures).toBe(2);
    const pulls = freezeStats.pulls;
    expect(pulls).toBe(2 * 4);
    // the next frame: nothing caught again, nothing pulled
    await t.evalGraph(g, 'fz', { seconds: 2.04, port: 'points' });
    expect(freezeStats.pulls).toBe(pulls);
    expect(freezeStats.captures).toBe(2);
    // a fresh catch (memo emptied) gives exactly the same points
    clearFreezeMemo();
    const b = (await t.evalGraph(g, 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    expect(b.count).toBe(a.count);
    expect(Buffer.from(b.P.buffer).equals(Buffer.from(a.P.buffer))).toBe(true);
    expect(Buffer.from(b.attrs.Cd.data.buffer).equals(Buffer.from(a.attrs.Cd.data.buffer))).toBe(true);
  });

  it('shows each freeze from its moment on, or all the time, and keeps the newest', { timeout: 240_000 }, async () => {
    const t = await harness();
    const at = async (extra: Record<string, unknown>, s: number) => ((await t.evalGraph(statueGraph({ moments: [1, 2, 3], detail: 1500, ...extra }), 'fz', { seconds: s, port: 'points' })) as PointsValue);
    expect((await at({}, 0.5)).count).toBe(0);
    const one = (await at({}, 1.5)).count;
    expect(one).toBeGreaterThan(100);
    expect((await at({}, 3.5)).count).toBeGreaterThan(one * 2.5);
    expect((await at({ visible: 'always' }, 0.5)).count).toBeGreaterThan(one * 2.5);
    expect((await at({ keepNewest: 1 }, 3.5)).count).toBeLessThan(one * 1.5);
  });

  it('with no mask, no depth and no camera it freezes the whole picture as a flat wall that stays on screen', { timeout: 240_000 }, async () => {
    const t = await harness();
    const src = t.source(t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
    const g = graph([['s', src, {}], ['fz', 'freeze-to-points', { moments: [0], detail: 3000, behind: 'nothing' }]], [['s', 'out', 'fz', 'image']]);
    const px = await t.pixels((await t.evalGraph(g, 'fz')) as ImageValue);
    expect(px.at(10, 32)[0]).toBeGreaterThan(100); // (cubes facing the camera are lit at half strength)
    expect(px.at(10, 32)[2]).toBeLessThan(40);
    expect(px.at(54, 32)[2]).toBeGreaterThan(100);
  });

  it('shows the picture unchanged with no freezes, and says what is missing', { timeout: 120_000 }, async () => {
    const t = await harness();
    const src = t.source(t.solid(64, 64, [10, 200, 30, 255]));
    const g = graph([['s', src, {}], ['fz', 'freeze-to-points', { moments: [] }]], [['s', 'out', 'fz', 'image']]);
    const px = await t.pixels((await t.evalGraph(g, 'fz')) as ImageValue);
    expect(px.at(30, 30)[1]).toBeGreaterThan(190);
    const def = t.registry.get('freeze-to-points')!;
    expect(def.summary!({ moments: [] } as never, new Set())).toBe('Wire a video or camera into Picture');
    expect(def.summary!({ moments: [] } as never, new Set(['image']))).toBe('Press Freeze now to catch the first one');
    expect(def.summary!({ moments: [0, 1] } as never, new Set(['image']))).toBe('2 freezes · whole picture · flat (wire a Depth picture for real shape) · stays on screen (wire a Shot camera to make it stay in the room)');
    expect(def.summary!({ moments: [0] } as never, new Set(['image', 'mask', 'depth', 'camera']))).toBe('1 freeze · only what you wired');
  });

  it('starts with no moments, so adding the node covers nothing', () => {
    expect(def.params.moments.default).toEqual([]);
  });

  it('catches again when an upstream analysis (process node) changes state', { timeout: 240_000 }, async () => {
    let live: { state: 'running' | 'queued' | 'failed'; progress: number } | null = null;
    const host = { assetInfo: () => null, assetFrame: async () => null, assetBytes: async () => null, processLive: () => live } as never;
    const t = await harness([], host);
    const src = t.source(t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
    const g = graph(
      [['s', src, {}], ['ai', 'depth-ai', {}], ['fz', 'freeze-to-points', { moments: [0], detail: 1500, behind: 'nothing', depthIs: 'white-near' }]],
      [['s', 'out', 'ai', 'image'], ['s', 'out', 'fz', 'image'], ['ai', 'depth', 'fz', 'depth']],
    );
    await t.evalGraph(g, 'fz', { port: 'points' });
    expect(freezeStats.captures).toBe(1);
    await t.evalGraph(g, 'fz', { seconds: 0.5, port: 'points' });
    expect(freezeStats.captures).toBe(1);
    live = { state: 'running', progress: 0.5 }; // the analysis state changed: the statues must be caught again
    t.engine.clear();
    await t.evalGraph(g, 'fz', { port: 'points' });
    expect(freezeStats.captures).toBe(2);
  });

  it('decides the depth mode once from the whole frame, not from the masked samples', { timeout: 240_000 }, async () => {
    const t = await harness();
    // the left half is the thing and its depth is 0.5 (looks like a picture depth); far away to the right the depth is 12 (room units)
    const pic = t.source(t.fromFn(64, 64, () => [200, 100, 50, 255]));
    const dep = t.fromFn(64, 64, (x) => (x < 32 ? [128, 128, 128, 255] : [255, 255, 255, 255]));
    const msk = t.fromFn(64, 64, (x) => (x < 32 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const dsrc = t.source(dep);
    const msrc = t.source(msk);
    const g = graph(
      [['s', pic, {}], ['d', dsrc, {}], ['m', msrc, {}], ['mm', 'image-to-mask', { channel: 'red' }], ['fz', 'freeze-to-points', { moments: [0, 1], detail: 1500, behind: 'nothing' }]],
      [['s', 'out', 'fz', 'image'], ['d', 'out', 'fz', 'depth'], ['m', 'out', 'mm', 'image'], ['mm', 'mask', 'fz', 'mask']],
    );
    const a = (await t.evalGraph(g, 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    const b = (await t.evalGraph(g, 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    expect(a.count).toBeGreaterThan(50);
    expect(b.count).toBe(a.count);
  });

  it('keeps only a few combined point sets (LRU)', () => {
    expect(COMBINED_MAX).toBe(4);
  });
});

describe('freeze-to-points: live catches', () => {
  beforeEach(() => {
    clearFreezeMemo();
    freezeStats.captures = 0;
  });
  /** A host that stores what is published, the way the app stores hidden assets, and remembers presses the way the app's host does. */
  const storeHost = () => {
    const store = new Map<string, Uint8Array>();
    const published: { path: string; tick: number; at: number; count: number }[] = [];
    const pending = new Set<string>();
    const reads: string[] = [];
    const infos = new Map<string, Record<string, unknown>>();
    const host: Host = {
      assetInfo: (id) => (infos.get(id) as never) ?? null,
      assetFrame: async () => null,
      assetBytes: async (id) => {
        reads.push(id);
        const b = store.get(id);
        return b ? (b.slice().buffer as ArrayBuffer) : null;
      },
      catchPending: (path, tick) => pending.has(`${path}|${tick}`),
      publishCatch: async (path, c) => {
        const id = `catch${store.size}`;
        store.set(id, c.bytes);
        infos.set(id, { id, freezeCatch: true, size: c.bytes.length });
        published.push({ path, tick: c.tick, at: c.at, count: c.count });
        pending.delete(`${path}|${c.tick}`);
        return id;
      },
    };
    const press = (tick: number, path = 'fz') => pending.add(`${path}|${tick}`);
    return { host, store, published, press, pending, reads, infos };
  };
  const pointsOf = async (t: Awaited<ReturnType<typeof harness>>, extra: Record<string, unknown>, seconds = 1, quality?: 'preview' | 'final') =>
    (await t.evalGraph(statueGraph({ detail: 3000, ...extra }), 'fz', { seconds, port: 'points', quality })) as PointsValue;

  it('a press catches the frame being drawn, hands it to the host once, and shows it at once', { timeout: 240_000 }, async () => {
    const { host, published, press } = storeHost();
    const t = await harness([], host);
    press(1001);
    const a = await pointsOf(t, { catchTick: 1001 });
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ path: 'fz', at: 1 });
    expect(a.count).toBeGreaterThan(300);
    expect(published[0].count).toBe(a.count);
    // the next frames do not catch again
    await pointsOf(t, { catchTick: published[0].tick }, 1.04);
    expect(published).toHaveLength(1);
    expect(freezeStats.captures).toBe(1);
  });

  it('the stored catch is what shows from then on: the same points after a reload; undo (empty list) removes it', { timeout: 240_000 }, async () => {
    const { host, published, store, press } = storeHost();
    const t = await harness([], host);
    press(1002);
    const first = await pointsOf(t, { catchTick: 1002 });
    const asset = [...store.keys()][0];
    // "reload": nothing remembered, the node reads the asset by the name in its catches list
    clearFreezeMemo();
    const again = await pointsOf(t, { catches: [{ asset, at: published[0].at, count: published[0].count }] }, 2);
    expect(again.count).toBe(first.count);
    expect(Buffer.from(again.P.buffer).equals(Buffer.from(first.P.buffer))).toBe(true);
    expect(Buffer.from(again.attrs.Cd.data.buffer).equals(Buffer.from(first.attrs.Cd.data.buffer))).toBe(true);
    expect(freezeStats.captures).toBe(1); // read from storage, not caught again
    // undo takes the entry out of the list: nothing is drawn
    expect((await pointsOf(t, { catches: [] }, 2)).count).toBe(0);
    // an entry whose asset is missing (a file from another device) shows nothing and does not fail
    expect((await pointsOf(t, { catches: [{ asset: 'nope', at: 0, count: 5 }] }, 2)).count).toBe(0);
  });

  it('a project that is opened never catches: a press the host does not know does nothing, old or new', { timeout: 240_000 }, async () => {
    const { host, published } = storeHost();
    const t = await harness([], host);
    expect((await pointsOf(t, { catchTick: Date.now() - 60_000 })).count).toBe(0);
    expect((await pointsOf(t, { catchTick: Date.now() })).count).toBe(0);
    expect(published).toHaveLength(0);
  });

  it('a press is honoured even when the next frame comes much later (no clock in the render)', { timeout: 240_000 }, async () => {
    const { host, published, press } = storeHost();
    const t = await harness([], host);
    const tick = Date.now() - 60_000; // pressed a minute ago: the frame only comes now
    press(tick);
    expect((await pointsOf(t, { catchTick: tick })).count).toBeGreaterThan(300);
    expect(published).toHaveLength(1);
  });

  it('an export (final quality) does not take the press; the live view still does afterwards', { timeout: 240_000 }, async () => {
    const { host, published, press, pending } = storeHost();
    const t = await harness([], host);
    press(1003);
    expect((await pointsOf(t, { catchTick: 1003 }, 1, 'final')).count).toBe(0);
    expect(published).toHaveLength(0);
    expect(pending.has('fz|1003')).toBe(true);
    expect((await pointsOf(t, { catchTick: 1003 }, 1, 'preview')).count).toBeGreaterThan(300);
    expect(published).toHaveLength(1);
  });

  it('a host that cannot store keeps the catch for this session', { timeout: 240_000 }, async () => {
    const pending = new Set(['fz|1004']);
    const t = await harness([], { assetInfo: () => null, assetFrame: async () => null, assetBytes: async () => null, catchPending: (p, k) => pending.has(`${p}|${k}`) } as Host);
    const a = await pointsOf(t, { catchTick: 1004 });
    expect(a.count).toBeGreaterThan(300);
    expect((await pointsOf(t, { catchTick: 1004 }, 1.5)).count).toBe(a.count);
  });

  it('each freeze keeps its own number: Keep newest 1 with moments [1, 5] shows the second at t=6, not the first', { timeout: 240_000 }, async () => {
    const t = await harness();
    const early = await pointsOf(t, { moments: [1, 5], keepNewest: 1 }, 2); // only the first has happened
    const late = await pointsOf(t, { moments: [1, 5], keepNewest: 1 }, 3.9 + 2.1); // both have: the newest is the second
    expect(early.count).toBeGreaterThan(50);
    expect(Array.from(early.attrs.freeze.data)[0]).toBe(0);
    expect(Array.from(late.attrs.freeze.data)[0]).toBe(1);
  });

  it('a crafted catches list: assets that are not catches, are huge or are damaged are never read twice', { timeout: 240_000 }, async () => {
    const { host, store, published, press, reads, infos } = storeHost();
    const t = await harness([], host);
    press(1005);
    await pointsOf(t, { catchTick: 1005 });
    const good = [...store.keys()][0];
    const damaged = new Uint8Array(store.get(good)!);
    new DataView(damaged.buffer).setFloat32(8, NaN, true);
    store.set('nan', damaged);
    infos.set('nan', { id: 'nan', freezeCatch: true, size: damaged.length });
    store.set('plain', store.get(good)!);
    infos.set('plain', { id: 'plain', name: 'a photo' });
    store.set('huge', store.get(good)!);
    infos.set('huge', { id: 'huge', freezeCatch: true, size: 9 * 1024 * 1024 });
    reads.length = 0;
    const list = ['nan', 'plain', 'huge'].map((asset) => ({ asset, at: 1, count: 5 }));
    for (let i = 0; i < 3; i++) expect((await pointsOf(t, { catches: list }, 2 + i)).count).toBe(0);
    expect(reads).toEqual(['nan']); // the other two were never read, the damaged one only once
    expect(published).toHaveLength(1);
  });

  it('live catches count as freezes in the summary line', () => {
    const wired = new Set(['image']);
    expect(def.summary!({ moments: [], catches: [] } as never, wired)).toContain('Press Freeze now');
    expect(def.summary!({ moments: [], catches: [{ asset: 'a1', at: 1, count: 10 }] } as never, wired)).toContain('1 freeze');
  });
});

describe('freeze-to-points: looking from another side', () => {
  beforeEach(() => {
    clearFreezeMemo();
    freezeStats.captures = 0;
    liveViews.clear();
  });
  const halves = (t: Awaited<ReturnType<typeof harness>>) => t.source(t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  const redLeftBlueRight = async (t: Awaited<ReturnType<typeof harness>>, img: ImageValue) => {
    const px = await t.pixels(img);
    let red = 0, blue = 0, nr = 0, nb = 0;
    for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) {
      const c = px.at(x, y);
      if (c[3] < 128) continue;
      if (c[0] > c[2]) { red += x; nr++; } else { blue += x; nb++; }
    }
    expect(nr).toBeGreaterThan(50);
    expect(nb).toBeGreaterThan(50);
    expect(red / nr).toBeLessThan(blue / nb);
  };

  it('View from changes the picture, not the points, and catches nothing again', { timeout: 240_000 }, async () => {
    const t = await harness();
    const at = (posX: number) => {
      const g = statueGraph({ moments: [0.5], detail: 3000, behind: 'picture' });
      g.nodes.push({ id: 'side', type: 'camera', x: 0, y: 0, params: { rig: 'free', posX, posY: 1, posZ: -6, targetX: 0, targetY: 0, targetZ: 0 } });
      g.edges.push({ id: 'v', from: { node: 'side', port: 'camera' }, to: { node: 'fz', port: 'view' } });
      return g;
    };
    const a = (await t.evalGraph(at(-4), 'fz', { seconds: 2 })) as ImageValue;
    const pa = (await t.evalGraph(at(-4), 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    const caught = freezeStats.captures;
    const b = (await t.evalGraph(at(4), 'fz', { seconds: 2 })) as ImageValue;
    const pb = (await t.evalGraph(at(4), 'fz', { seconds: 2, port: 'points' })) as PointsValue;
    expect(await t.diff(a, b)).toBeGreaterThan(0.5);
    expect(Buffer.from(pb.P.buffer).equals(Buffer.from(pa.P.buffer))).toBe(true);
    expect(freezeStats.captures).toBe(caught);
    // the cubes stand alone: the picture is not behind them
    const px = await t.pixels(a);
    expect(px.at(1, 1)[3]).toBe(0);
  });

  it('without a Shot camera the frozen thing stands in the middle of the room and a 3D Camera sees its front', { timeout: 240_000 }, async () => {
    const t = await harness();
    const src = halves(t);
    const g = graph(
      [['s', src, {}], ['fz', 'freeze-to-points', { moments: [0], detail: 3000, behind: 'nothing' }], ['c', 'camera', {}], ['d', 'draw-points', { look: 'cube' }]],
      [['s', 'out', 'fz', 'image'], ['fz', 'points', 'd', 'points'], ['c', 'camera', 'd', 'camera']],
    );
    const pts = (await t.evalGraph(g, 'fz', { port: 'points' })) as PointsValue;
    for (let axis = 0; axis < 3; axis++) {
      let sum = 0;
      for (let i = 0; i < pts.count; i++) sum += pts.P[i * 3 + axis];
      expect(Math.abs(sum / pts.count)).toBeLessThan(0.3);
    }
    await redLeftBlueRight(t, (await t.evalGraph(g, 'fz')) as ImageValue);
    await redLeftBlueRight(t, (await t.evalGraph(g, 'd')) as ImageValue);
    expect([...liveViews.keys()]).toContain('fz');
  });

  it('an older project keeps the old camera for its stored catches', { timeout: 240_000 }, async () => {
    const store = new Map<string, Uint8Array>();
    const pending = new Set(['fz|7']);
    const host = {
      assetInfo: (id: string) => (store.has(id) ? { id, freezeCatch: true, size: store.get(id)!.length } : null),
      assetFrame: async () => null,
      assetBytes: async (id: string) => store.get(id)!.slice().buffer as ArrayBuffer,
      catchPending: (path: string, tick: number) => pending.has(`${path}|${tick}`),
      publishCatch: async (_p: string, c: { bytes: Uint8Array }) => {
        store.set('c0', c.bytes);
        pending.clear();
        return 'c0';
      },
    } as unknown as Host;
    const t = await harness([], host);
    const src = halves(t);
    const at = (params: Record<string, unknown>) => graph([['s', src, {}], ['fz', 'freeze-to-points', { detail: 3000, behind: 'nothing', ...params }]], [['s', 'out', 'fz', 'image']]);
    await t.evalGraph(at({ catchTick: 7 }), 'fz', { port: 'points' });
    const catches = [{ asset: 'c0', at: 0, count: 100 }];
    await t.evalGraph(at({ catches }), 'fz');
    expect(liveViews.get('fz')!.camera!.position).toEqual([0, 0, 0]); // no `standAt` saved: an older project
    await t.evalGraph(at({ catches, standAt: 'middle' }), 'fz');
    expect(liveViews.get('fz')!.camera!.position).toEqual([0, 0, -4.5]);
    await t.evalGraph(at({ moments: [0] }), 'fz'); // an older project without live catches uses the new one
    expect(liveViews.get('fz')!.camera!.position).toEqual([0, 0, -4.5]);
  });
});

describe('freeze-to-points: known height', () => {
  beforeEach(() => clearFreezeMemo());

  it('Place by is in the main list; Real height shows with Known height, Distance then hides', () => {
    const p = def.params as Record<string, { advanced?: boolean; visibleIf?: (v: Record<string, unknown>) => boolean }>;
    expect(p.placeBy.advanced).toBeUndefined();
    expect(p.knownHeight.visibleIf!({ placeBy: 'auto' })).toBe(false);
    expect(p.knownHeight.visibleIf!({ placeBy: 'auto', __wired: ['knownHeight'] })).toBe(true);
    expect(p.knownHeight.visibleIf!({ placeBy: 'size' })).toBe(true);
    expect(p.distance.visibleIf!({ placeBy: 'size' })).toBe(false);
    expect(p.distance.visibleIf!({ placeBy: 'auto' })).toBe(true);
  });

  it('a frozen wall gets the given height, and a new height is caught again', { timeout: 240_000 }, async () => {
    const t = await harness();
    const src = t.source(t.solid(64, 64, [200, 100, 50, 255]));
    const run = async (extra: Record<string, unknown>) => {
      const g = graph([['s', src, {}], ['fz', 'freeze-to-points', { moments: [0], detail: 3000, ...extra }]], [['s', 'out', 'fz', 'image']]);
      const pts = (await t.evalGraph(g, 'fz', { port: 'points' })) as PointsValue;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < pts.count; i++) { lo = Math.min(lo, pts.P[i * 3 + 1]); hi = Math.max(hi, pts.P[i * 3 + 1]); }
      return hi - lo + 3 * pts.attrs.size.data[0];
    };
    expect(await run({ placeBy: 'size', knownHeight: 1 })).toBeCloseTo(1, 1);
    expect(await run({ placeBy: 'size', knownHeight: 3 })).toBeCloseTo(3, 1);
    // the default ignores Real height
    expect(await run({ knownHeight: 9 })).toBeCloseTo(await run({}), 5);
  });
});
