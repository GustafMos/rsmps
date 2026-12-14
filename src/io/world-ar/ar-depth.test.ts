/**
 * The World AR Camera's Depth output on the fake XR session: the phone's depth (a flat 1.2 m wall) comes out as the right distance in
 * scene units, it is only asked of the phone while the output is wired, and a phone without depth sensing gives an empty Depth.
 */
import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { arDepthGrid, arDepthSize } from '../../engine/lib/ar-depth';
import { addNode, connect, createGraph } from '../../engine/graph';
import { qAxisAngle } from '../../engine/lib/motion-math';
import { harness } from '../../engine/testing';
import type { AssetInfo, Host, ImageValue } from '../../engine/types';
import { WorldArController, type WorldArEnv } from './controller';
import { ArDepthFeed } from './depth-feed';
import { wantsArDepth } from './engine-source';
import { FakeFeedGpu, FakeXrSession, FakeXrSystem, fakeTransform } from './fake-xr';
import { ArLoop, depthMapOf, type ArPainter } from './loop';
import { featuresOf } from './xr-api';

class Painter implements ArPainter {
  begin() {}
  picture() {}
  ring() {}
  camera() {
    return { canvas: true };
  }
}

/** FakeFeedGpu with the one extra call the depth feed makes. */
function fakeDepthGpu(): never {
  const g = new FakeFeedGpu();
  (g.device.queue as unknown as { writeTexture: () => void }).writeTexture = () => undefined;
  return g as never;
}

const fromHalf = (h: number): number => {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : 2 ** (e - 15) * (1 + m / 1024);
  return h & 0x8000 ? -v : v;
};

function rig(o: { features?: string[]; depth?: boolean } = {}) {
  const session = new FakeXrSession({ features: o.features ?? ['hit-test', 'depth-sensing'], lens: [1.9, 1.07, 0, 0] });
  session.viewer = { p: [0, 1.4, 0], q: qAxisAngle('x', -40) };
  let clock = 0;
  const feed = new ArDepthFeed(fakeDepthGpu(), () => clock);
  feed.begin(!!o.depth);
  const loop = new ArLoop({
    session,
    referenceSpace: {},
    hitTestSource: null,
    layer: session.layer,
    features: featuresOf(session),
    painter: new Painter(),
    depthFeed: feed,
    source: { request: () => false, latest: () => null, error: () => null },
    show: { kind: 'layer' },
    maxSide: 960,
    seconds: () => 0,
    now: () => clock,
    screen: () => ({ width: 360, height: 640 }),
    onState: () => undefined,
  });
  loop.start();
  return { session, feed, loop, step: () => (clock += 33, session.step(33)) };
}

describe('the phone depth as a grid', () => {
  it('a flat wall 1.2 m ahead: the middle is 1.2 m, the corners are further along their ray', () => {
    const map = depthMapOf({ width: 8, height: 6, data: new Uint16Array(48).fill(1200).buffer, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } })!;
    const size = arDepthSize(map, 0.5);
    expect(size.width / size.height).toBeCloseTo(0.5, 1);
    const g = arDepthGrid(map, [1.9, 1.07, 0, 0], 3, 3);
    expect(g.metres[4]).toBeCloseTo(1.2 * Math.sqrt(1 + (1 / 3 / 1.9) ** 2 * 0), 2); // the middle cell sits on the axis
    expect(g.metres[0]).toBeGreaterThan(1.2);
    expect(g.metres.every((v) => v > 0)).toBe(true);
  });

  it('cells with no measurement stay 0', () => {
    const data = new Uint16Array(4).fill(1000);
    data[0] = 0;
    const map = depthMapOf({ width: 2, height: 2, data: data.buffer, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } })!;
    const g = arDepthGrid(map, [1, 1, 0, 0], 2, 2);
    expect(g.metres[0]).toBe(0);
    expect(g.metres[3]).toBeGreaterThan(0.99);
  });
});

describe('the Depth feed in the AR loop', () => {
  it('reads nothing from the phone until the Depth output asks, then once per frame', () => {
    const r = rig({ depth: true });
    r.step();
    r.step();
    expect(r.session.depthReads).toBe(0); // nothing asked: the phone is not made to do the work
    expect(r.feed.ask().frame).toBeNull(); // asked now: wanted from the next frame
    r.step();
    expect(r.session.depthReads).toBe(1);
    expect(r.feed.ask().frame).toMatchObject({ width: 5, height: 8 });
    r.step();
    expect(r.session.depthReads).toBe(2);
  });

  it('a phone that gave no depth sensing: nothing is read and the feed says so', () => {
    const r = rig({ depth: false });
    expect(r.feed.ask()).toEqual({ session: true, access: false, frame: null });
    r.feed.ask();
    r.step();
    expect(r.session.depthReads).toBe(0);
    expect(r.feed.ask().frame).toBeNull();
  });
});

describe('the controller asks the phone for depth only when the Depth output is wired', () => {
  const makeEnv = (xr: FakeXrSystem): WorldArEnv => ({
    xr,
    async makePainter(session) {
      return { painter: Object.assign(new Painter(), { uploadPixels() {} }), layer: (session as FakeXrSession).layer, dispose: () => undefined };
    },
    makeTransform: fakeTransform,
    makeGpuCanvas: () => null,
    canvasCopyWorks: () => false,
    makeRecorder: () => null,
    now: () => 0,
  });
  const open = async (wire: boolean) => {
    const xr = new FakeXrSystem({ features: ['hit-test', 'depth-sensing', 'camera-access'] });
    const registry = (await harness()).registry as Registry;
    let g = createGraph('p');
    const cam = addNode(g, registry, 'world-ar', { x: 0, y: 0 });
    g = cam.graph;
    if (wire) {
      const t = addNode(g, registry, 'freeze-to-points', { x: 300, y: 0 });
      g = connect(t.graph, registry, { node: cam.node.id, port: 'depth' }, { node: t.node.id, port: 'depth' });
    }
    const feed = new ArDepthFeed(fakeDepthGpu());
    const c = new WorldArController({ gpu: {} as never, gate: { evaluateHeld: async () => ({}) as never, drop: () => undefined }, registry, add: async () => [] as AssetInfo[], holdPlayer: () => () => undefined, depthFeed: feed }, makeEnv(xr));
    const h = await c.open({ graph: () => g, node: cam.node.id, card: { mode: 'upright', width: 0.5 }, overlay: null, onState: () => undefined, onTake: () => undefined });
    return { xr, feed, h, g };
  };

  it('wired: depth-sensing is asked for (cpu path) and the feed has access', async () => {
    const r = await open(true);
    expect(wantsArDepth(r.g)).toBe(true);
    expect(r.xr.lastInit?.optionalFeatures).toContain('depth-sensing');
    expect(r.xr.lastInit?.depthSensing).toBeTruthy();
    expect(r.feed.ask()).toMatchObject({ session: true, access: true });
    await r.h.close();
    expect(r.feed.ask().session).toBe(false);
  });

  it('unwired: depth-sensing is not asked for at all and no depth is read', async () => {
    const r = await open(false);
    expect(wantsArDepth(r.g)).toBe(false);
    expect(r.xr.lastInit?.optionalFeatures).not.toContain('depth-sensing');
    expect(r.xr.lastInit?.depthSensing).toBeUndefined();
    expect(r.feed.ask()).toMatchObject({ session: true, access: false });
    await r.h.close();
  });
});

describe('the Depth output in the graph (real engine)', () => {
  const MOMENT = { view: { p: [0, 1, 0], q: [0, 0, 0, 1] }, lens: [1.9, 1.07, 0, 0], object: { p: [0, 0, -2], q: [0, 0, 0, 1], scale: 1 } };

  it('a flat 1.2 m wall in front of the phone is 1.2 / (size / 2) scene units away (4.8 at the default size 0.5), alpha 1', async () => {
    const t = await harness();
    // the AR view's real feed on the real GPU, filled by the real loop from the fake phone
    const feed = new ArDepthFeed(t.gpu as never);
    feed.begin(true);
    const session = new FakeXrSession({ features: ['depth-sensing'], lens: [1.9, 1.07, 0, 0] });
    let clock = 0;
    const loop = new ArLoop({ session, referenceSpace: {}, hitTestSource: null, layer: session.layer, features: featuresOf(session), painter: new Painter(), depthFeed: feed, source: { request: () => false, latest: () => null, error: () => null }, show: { kind: 'layer' }, maxSide: 960, seconds: () => 0, now: () => clock, screen: () => ({ width: 360, height: 640 }), onState: () => undefined });
    loop.start();
    feed.ask();
    clock += 33;
    session.step(33);
    const host: Host = { assetInfo: () => null, assetFrame: async () => null, arDepthFrame: () => feed.ask() };
    const t2 = await harness([], host);
    const n = addNode(createGraph('w'), t2.registry, 'world-ar', { x: 0, y: 0 }, { live: MOMENT });
    const img = (await t2.evalGraph(n.graph, n.node.id, { port: 'depth' })) as ImageValue;
    const half = await t2.gpu.readFloat(img);
    const mid = ((Math.floor(img.height / 2)) * img.width + Math.floor(img.width / 2)) * 4;
    expect(Math.abs(fromHalf(half[mid]) - 4.8)).toBeLessThan(0.1);
    expect(fromHalf(half[mid + 3])).toBe(1);
  });

  it('with no AR view the Depth is empty (alpha 0 everywhere)', async () => {
    const t = await harness([], { assetInfo: () => null, assetFrame: async () => null, arDepthFrame: () => ({ session: false, access: false, frame: null }) });
    const n = addNode(createGraph('w'), t.registry, 'world-ar', { x: 0, y: 0 }, { live: MOMENT });
    const img = (await t.evalGraph(n.graph, n.node.id, { port: 'depth' })) as ImageValue;
    const half = await t.gpu.readFloat(img);
    expect(fromHalf(half[3])).toBe(0); // alpha 0: nothing measured
  });
});
