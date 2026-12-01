/**
 * The scan view's floor / wall / ceiling guide and the photo cards, run against the fake XR phone in a simulated room (box and L).
 * What passes here is the logic; how a real phone's depth and plane finder behave is not knowable without one.
 */
import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { createGraph } from '../../engine/graph';
import type { Quat, Vec3 } from '../../engine/lib/motion-math';
import { lookAtQuat } from '../../engine/lib/scan-coverage';
import { normalizeScan } from '../../engine/lib/scan-data';
import type { Thumb } from '../../engine/lib/scan-cards';
import type { AssetInfo } from '../../engine/types';
import { WorldArController, type WorldArEnv, type WorldArHandle, type WorldArScanOutcome } from './controller';
import { FakeXrSession, FakeXrSystem, fakeTransform, roomPlanes, type FakeRoom } from './fake-xr';
import type { ArPainter } from './loop';
import { SurfaceGuide, LOOKING_TEXT } from './scan-surface-guide';
import { SCAN_FEATURES } from './xr-api';
import type { ScanEnv, ScanGrab } from './scan-session';
import type { CardSet } from '../../engine/lib/scan-cards';

class Painter implements ArPainter {
  meshes: { tris: number; lines: number }[] = [];
  cardCalls = 0;
  cardCounts: number[] = [];
  eyes: Vec3[] = [];
  begin() {}
  picture() {}
  ring() {}
  mesh(m: { tris: Float32Array; lines: Float32Array }) {
    this.meshes.push({ tris: m.tris.length / 7, lines: m.lines.length / 7 });
  }
  photoCards(set: CardSet, _vp: Float32Array, eye: Vec3) {
    this.cardCalls++;
    this.cardCounts.push(set.cards.length);
    this.eyes.push(eye);
  }
  still(): ScanGrab | null {
    return { width: 1080, height: 1920 };
  }
}

const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const aim = (heading: number, pitch: number): Vec3 => {
  const h = (heading * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  return [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
};

const BOX: FakeRoom = { outline: [[-2.5, -2], [2.5, -2], [2.5, 2], [-2.5, 2]], floorY: 0, ceilY: 2.6 };
const LROOM: FakeRoom = { outline: [[-3, -2], [3, -2], [3, 0.5], [0.5, 0.5], [0.5, 3], [-3, 3]], floorY: 0, ceilY: 2.5 };
const thumb: Thumb = { w: 54, h: 96, data: new Uint8ClampedArray(54 * 96 * 4).fill(180) };

function rig(o: { features?: string[]; room?: FakeRoom | null; planes?: boolean; labels?: boolean; thumbs?: boolean } = {}) {
  const features = o.features ?? ['hit-test', 'anchors', 'dom-overlay', 'camera-access', 'depth-sensing', ...(o.planes ? ['plane-detection'] : [])];
  const xr = new FakeXrSystem({ features, ...(o.room === null ? {} : { room: o.room ?? BOX }) });
  let clock = 0;
  const painters: Painter[] = [];
  const scanEnv: ScanEnv = {
    async encode() {
      await Promise.resolve();
      return { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), variance: 400, thumb: o.thumbs === false ? null : thumb };
    },
  };
  const env: WorldArEnv = {
    xr,
    async makePainter(session) {
      const p = new Painter();
      painters.push(p);
      return { painter: p as never, layer: (session as FakeXrSession).layer, dispose: () => undefined };
    },
    makeTransform: fakeTransform,
    makeGpuCanvas: () => {
      throw new Error('the scan view must not make a GPU canvas');
    },
    canvasCopyWorks: () => false,
    makeRecorder: () => null,
    now: () => clock,
    makeScanEnv: () => scanEnv,
  };
  const c = new WorldArController(
    {
      gpu: {} as never,
      gate: { evaluateHeld: async () => Promise.reject(new Error('no graph')), drop: () => undefined },
      registry: new Registry(),
      add: async (files) => files.map((file, i) => ({ id: `photo${i + 1}`, name: file.name }) as unknown as AssetInfo),
      holdPlayer: () => () => undefined,
    },
    env,
  );
  const outcomes: WorldArScanOutcome[] = [];
  const graph = createGraph('p');
  let handle: WorldArHandle | null = null;
  const open = async (mode: 'room' | 'object' = 'room') => {
    handle = await c.open({ graph: () => graph, node: 'scan', card: { mode: 'upright', width: 0.5 }, overlay: { clientWidth: 360, clientHeight: 640 } as HTMLElement, onState: () => undefined, onTake: () => undefined, scan: { mode, onScan: (r) => outcomes.push(r) } });
    const s = xr.session!;
    if (o.room !== null) s.roomDepthSize = { width: 48, height: 84 };
    if (o.planes) s.planes = roomPlanes(o.room ?? BOX, { labels: o.labels });
    return handle;
  };
  const step = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      clock += 33;
      xr.session!.step(33);
      await tick();
    }
  };
  let pos: Vec3 = [0, 1.4, 0];
  const place = (p: Vec3, heading: number, pitch: number) => {
    pos = p;
    const d = aim(heading, pitch);
    xr.session!.viewer = { p, q: lookAtQuat(p, [p[0] + d[0], p[1] + d[1], p[2] + d[2]]) as Quat };
  };
  const turn = async (from: number, to: number, pitch: number, rate = 18) => {
    const per = rate * 0.033;
    for (let a = from; a <= to; a += per) {
      place(pos, a, pitch);
      await step();
    }
  };
  const fullTurn = async () => {
    await turn(0, 360, 0);
    await turn(0, 360, 50);
    await turn(0, 360, -50);
    place(pos, 0, 0);
    await step(12);
  };
  const walkTo = async (to: Vec3, speed = 0.2) => {
    const from = pos;
    const frames = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / (speed * 0.033));
    for (let i = 1; i <= frames; i++) {
      const k = i / frames;
      place([from[0] + (to[0] - from[0]) * k, from[1], from[2] + (to[2] - from[2]) * k], 0, 0);
      await step();
    }
    await step(12);
  };
  const begin = async (h: WorldArHandle) => {
    place([0, 1.4, 0], 0, 0);
    await step(3);
    h.scan!.begin();
    await step(3);
  };
  return { xr, c, painters, outcomes, open, step, place, turn, fullTurn, walkTo, begin, scan: () => handle!.state().scan!, clock: () => clock };
}

describe('the surface guide in a box room (depth only)', () => {
  it('first says it is looking, then finds floor, ceiling and walls while the room is turned through, and tints what is missing', async () => {
    const t = rig();
    const h = await t.open();
    await t.begin(h);
    expect(t.scan().surfaces!.status).toBe('looking');
    expect(t.scan().surfaces!.line).toBe(LOOKING_TEXT);
    await t.fullTurn();
    const sv = t.scan().surfaces!;
    expect(sv.status).toBe('found');
    expect(sv.floor).toBe(true);
    expect(sv.ceiling).toBe(true);
    expect(sv.walls).toBe(4);
    expect(sv.source).toBe('depth');
    expect(sv.line).toMatch(/^Walls \d+% · Floor \d+% · Ceiling \d+% seen$/);
    // the surfaces are drawn: tinted cells and the ring together
    const drawn = t.painters[0].meshes;
    expect(drawn.length).toBeGreaterThan(100);
    expect(Math.max(...drawn.map((m) => m.tris))).toBeGreaterThan(300);
    await h.close();
  });

  it('three spots with full turns end with the walls, floor and ceiling mostly photographed, and the surfaces are saved', async () => {
    const t = rig();
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    await t.walkTo([1.3, 1.4, 0]);
    await t.fullTurn();
    await t.walkTo([0.6, 1.4, -1.3]);
    await t.fullTurn();
    const sv = t.scan().surfaces!;
    expect(sv.pct.wall).toBeGreaterThanOrEqual(70);
    expect(sv.pct.floor).toBeGreaterThanOrEqual(60);
    expect(sv.pct.ceiling).toBeGreaterThanOrEqual(60);
    await h.close();
    const scan = t.outcomes[0].scan!;
    expect(scan.surfaces).toBeTruthy();
    expect(scan.surfaces!.map((s) => s.kind).sort()).toEqual(['ceiling', 'floor', 'wall', 'wall', 'wall', 'wall']);
    expect(scan.surfaces!.every((s) => s.source === 'depth')).toBe(true);
    const floor = scan.surfaces!.find((s) => s.kind === 'floor')!;
    expect(floor.c[1]).toBeGreaterThan(-0.15);
    expect(floor.c[1]).toBeLessThan(0.15);
    // saved and read back
    expect(normalizeScan(JSON.parse(JSON.stringify(scan))).surfaces!.length).toBe(6);
  });

  it('the score and the spots are the old ones: the guide only adds a line', async () => {
    const t = rig();
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    const s = t.scan();
    expect(s.line).toMatch(/^Room \d+% covered · \d of 3 spots · \d+ photos$/);
    expect(s.line).not.toMatch(/Wall/);
    expect(s.room!.spotsDone).toBe(1);
    await h.close();
  });

  it('keeps the work on a budget: a fit takes well under 100 ms and runs a few times a second at most', async () => {
    const t = rig();
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    const s = t.scan();
    expect(s.surfaces).toBeTruthy();
    const seconds = t.clock() / 1000;
    expect(seconds).toBeGreaterThan(50);
    expect(s.surfaces!.stats.fits).toBeLessThanOrEqual(Math.ceil((seconds / 0.7) * 1.05));
    expect(s.surfaces!.stats.fits).toBeGreaterThan(5);
    expect(s.surfaces!.stats.maxFitMs).toBeLessThan(100);
    expect(s.surfaces!.stats.voxels).toBeGreaterThan(1000);
    expect(s.surfaces!.stats.voxels).toBeLessThan(32000); // under the cap
    await h.close();
  });
});

describe('Done is not held back for ever', () => {
  it('a ceiling too high to photograph keeps saying so for a while, then the old "Good" returns', async () => {
    const t = rig({ room: { ...BOX, ceilY: 9 } });
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    await t.walkTo([1.3, 1.4, 0]);
    await t.fullTurn();
    await t.walkTo([0.6, 1.4, -1.3]);
    await t.fullTurn();
    expect(t.scan().room!.spotsDone).toBeGreaterThanOrEqual(3);
    const first = t.scan().guidance;
    expect(first).toMatch(/ceiling is still red/);
    await t.step(30 * 30); // 30 seconds
    expect(t.scan().guidance).toMatch(/Good: the room is covered/);
    await h.close();
  });
});

describe('the surface guide in an L-shaped room', () => {
  it('finds more than four walls', async () => {
    const t = rig({ room: LROOM });
    const h = await t.open();
    await t.begin(h);
    t.place([-1, 1.4, 0], 0, 0);
    await t.step(3);
    await t.fullTurn();
    await t.walkTo([1.5, 1.4, -0.7]);
    await t.fullTurn();
    expect(t.scan().surfaces!.walls).toBeGreaterThanOrEqual(5);
    await h.close();
  });
});

describe("the phone's own plane finder", () => {
  it('is asked for as an optional feature, and used when granted: surfaces come from the device, with no depth at all', async () => {
    const t = rig({ features: ['hit-test', 'anchors', 'dom-overlay', 'camera-access', 'plane-detection'], room: null, planes: true });
    expect(SCAN_FEATURES).toContain('plane-detection');
    const h = await t.open();
    expect(t.xr.lastInit!.optionalFeatures).toContain('plane-detection');
    t.xr.session!.room = null;
    await t.begin(h);
    await t.turn(0, 120, 0);
    const sv = t.scan().surfaces!;
    expect(sv.status).toBe('found');
    expect(sv.source).toBe('device');
    expect(sv.floor).toBe(true);
    expect(sv.walls).toBe(4);
    await h.close();
    expect(t.outcomes[0].scan!.surfaces!.every((s) => s.source === 'device')).toBe(true);
  });

  it('without plane detection the same room is found from the depth picture, and nothing complains', async () => {
    const t = rig({ planes: false });
    const h = await t.open();
    expect(t.xr.session!.granted).not.toContain('plane-detection');
    await t.begin(h);
    await t.fullTurn();
    expect(t.scan().surfaces!.source).toBe('depth');
    expect(t.scan().surfaces!.walls).toBe(4);
    await h.close();
  });
});

describe('a phone with neither depth nor planes', () => {
  it('says it is looking for a few seconds, then goes quiet; the ring guide stays, nothing is tinted, nothing wrong is saved as found', async () => {
    const t = rig({ features: ['hit-test', 'anchors', 'dom-overlay', 'camera-access'], room: null });
    const h = await t.open();
    await t.begin(h);
    await t.step(30);
    expect(t.scan().surfaces!.status).toBe('looking');
    expect(t.scan().surfaces!.line).toBe(LOOKING_TEXT);
    await t.turn(0, 150, 0);
    const sv = t.scan().surfaces!;
    expect(sv.status).toBe('none');
    expect(sv.line).toBe('');
    expect(sv.advice).toBeNull();
    expect(t.scan().kept).toBeGreaterThan(3); // the ring still works
    expect(t.painters[0].meshes.length).toBeGreaterThan(50); // the ring is drawn
    expect(Math.max(...t.painters[0].meshes.map((m) => m.tris))).toBeLessThan(400); // and nothing but the ring
    await h.close();
    // a floor guessed from how low the phone went may be saved, marked as a guess
    const surfaces = t.outcomes[0].scan!.surfaces ?? [];
    expect(surfaces.every((s) => s.source === 'guess' && s.kind === 'floor')).toBe(true);
  });
});

describe('the photo cards', () => {
  it('one card per kept photo, at where the phone was, drawn each frame while on; the switch hides them', async () => {
    const t = rig();
    const h = await t.open();
    await t.begin(h);
    await t.turn(0, 200, 0);
    const s = t.scan();
    expect(s.kept).toBeGreaterThan(5);
    expect(s.cards).toEqual({ count: s.kept, textured: s.kept });
    expect(s.photos).toBe(true);
    const p = t.painters[0];
    const before = p.cardCalls;
    await t.step(5);
    expect(p.cardCalls).toBe(before + 5);
    expect(p.cardCounts[p.cardCounts.length - 1]).toBe(s.kept);
    h.scan!.setPhotos(false);
    await t.step(3);
    expect(t.scan().photos).toBe(false);
    const off = p.cardCalls;
    await t.step(5);
    expect(p.cardCalls).toBe(off);
    h.scan!.setPhotos(true);
    await t.step(2);
    expect(p.cardCalls).toBe(off + 2);
    await h.close();
  });

  it('a photo whose thumbnail could not be made still gets a (plain) card', async () => {
    const t = rig({ thumbs: false });
    const h = await t.open();
    await t.begin(h);
    await t.turn(0, 120, 0);
    const s = t.scan();
    expect(s.kept).toBeGreaterThan(2);
    expect(s.cards).toEqual({ count: s.kept, textured: 0 });
    await h.close();
  });

  it('work in the object mode too, with nothing else of the room guide', async () => {
    const t = rig({ room: null });
    const h = await t.open('object');
    t.xr.session!.hit = { p: [0, 0, -1], q: [0, 0, 0, 1] };
    t.place([0, 1.4, 0], 0, 0);
    await t.step(4);
    h.place();
    await t.step(3);
    h.scan!.begin();
    await t.step(3);
    expect(t.scan().mode).toBe('object');
    expect(t.scan().surfaces).toBeNull();
    h.scan!.shutter();
    await t.step(6);
    expect(t.scan().kept).toBeGreaterThanOrEqual(1);
    expect(t.scan().cards.count).toBe(t.scan().kept);
    expect(t.painters[0].cardCalls).toBeGreaterThan(0);
    await h.close();
  });
});

describe('an automatic photo for a view of unphotographed surface', () => {
  it('asks for one when most of what is in view is red, at most about once a second, and not when it is already seen', () => {
    const g = new SurfaceGuide({ depth: false, planes: false, shots: () => [] });
    const wall = { kind: 'wall' as const, n: [-1, 0, 0] as Vec3, d: -3, c: [3, 0, 0] as Vec3, u: [0, 0, 1] as Vec3, v: [0, 1, 0] as Vec3, ext: [-3, 3, 0, 2.5] as [number, number, number, number], source: 'depth' as const, support: 500 };
    g.coverage.setSurfaces([wall], []);
    const pose = { p: [0, 1.4, 0] as Vec3, q: lookAtQuat([0, 1.4, 0], [3, 1.2, 0]) };
    const lens: [number, number, number, number] = [1.9, 1.07, 0, 0];
    expect(g.wantsShot(pose, lens, 1000)).toBe(true);
    expect(g.wantsShot(pose, lens, 1300)).toBe(false); // too soon after the last one
    // once the photos have seen it, there is no reason
    const seen = { asset: 'a', t: 0, pos: pose.p, quat: pose.q, w: 1080, h: 1920, fx: 1.9 * 540, fy: 1.07 * 960, cx: 540, cy: 960, sharp: 1 };
    g.addShot(seen);
    expect(g.wantsShot(pose, lens, 3000)).toBe(false);
    // looking away from every surface: nothing to ask for
    expect(g.wantsShot({ p: pose.p, q: lookAtQuat(pose.p, [-3, 1.2, 0]) }, lens, 6000)).toBe(false);
  });
});
