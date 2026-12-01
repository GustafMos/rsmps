import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { createGraph } from '../../engine/graph';
import type { Quat, Vec3 } from '../../engine/lib/motion-math';
import { lookAtQuat } from '../../engine/lib/scan-coverage';
import { normalizeScan, scanModeOf } from '../../engine/lib/scan-data';
import { roomCoverageOf } from '../../engine/lib/scan-room';
import type { AssetInfo } from '../../engine/types';
import { WorldArController, type WorldArEnv, type WorldArHandle, type WorldArScanOutcome } from './controller';
import { FakeXrSession, FakeXrSystem, fakeTransform } from './fake-xr';
import type { ArPainter } from './loop';
import type { ScanEnv, ScanGrab } from './scan-session';

/** Walks a simulated room with the fake XR session: the phone turns on the spot, tilts up and down, and steps to the next spot. */
class FakeScanPainter implements ArPainter {
  meshes = 0;
  grabs = 0;
  begin() {}
  picture() {}
  ring() {}
  mesh() {
    this.meshes++;
  }
  still(): ScanGrab | null {
    this.grabs++;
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

function roomRig() {
  const xr = new FakeXrSystem({ features: ['hit-test', 'anchors', 'dom-overlay', 'camera-access', 'depth-sensing'] });
  let clock = 0;
  const painters: FakeScanPainter[] = [];
  const scanEnv: ScanEnv = {
    async encode() {
      await Promise.resolve();
      return { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), variance: 400 };
    },
  };
  const env: WorldArEnv = {
    xr,
    async makePainter(session) {
      const p = new FakeScanPainter();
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
  const added: File[] = [];
  const c = new WorldArController(
    {
      gpu: {} as never,
      gate: { evaluateHeld: async () => Promise.reject(new Error('no graph')), drop: () => undefined },
      registry: new Registry(),
      add: async (files) => {
        added.push(...files);
        return files.map((file, i) => ({ id: `photo${added.length - files.length + i + 1}`, name: file.name }) as unknown as AssetInfo);
      },
      holdPlayer: () => () => undefined,
    },
    env,
  );
  const outcomes: WorldArScanOutcome[] = [];
  const graph = createGraph('p');
  let handle: WorldArHandle | null = null;
  const open = async (mode: 'room' | 'object' = 'room') =>
    (handle = await c.open({ graph: () => graph, node: 'scan', card: { mode: 'upright', width: 0.5 }, overlay: { clientWidth: 360, clientHeight: 640 } as HTMLElement, onState: () => undefined, onTake: () => undefined, scan: { mode, onScan: (r) => outcomes.push(r) } }));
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
    xr.session!.viewer = { p, q: lookAtQuat(p, [p[0] + aim(heading, pitch)[0], p[1] + aim(heading, pitch)[1], p[2] + aim(heading, pitch)[2]]) as Quat };
  };
  /** Turn on the spot from `from` to `to` degrees at `rate` degrees per second, with the phone tilted `pitch` degrees. */
  const turn = async (from: number, to: number, pitch: number, rate = 18) => {
    const per = (rate * 0.033) * Math.sign(to - from);
    for (let a = from; per > 0 ? a <= to : a >= to; a += per) {
      place(pos, a, pitch);
      await step();
    }
  };
  /** A full turn at eye level, then the ceiling, then the floor. */
  const fullTurn = async (o: { up?: boolean; down?: boolean } = {}) => {
    await turn(0, 360, 0);
    if (o.up !== false) await turn(0, 360, 50);
    if (o.down !== false) await turn(0, 360, -50);
    place(pos, 0, 0);
    await step(12);
  };
  /** Walk to another spot slowly, looking ahead. */
  const walkTo = async (to: Vec3, speed = 0.2) => {
    const from = pos;
    const dist = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const frames = Math.ceil(dist / (speed * 0.033));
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
  return { xr, c, painters, added, outcomes, open, step, place, turn, fullTurn, walkTo, begin, scan: () => handle!.state().scan!, state: () => handle!.state() };
}

describe('the room scan view', () => {
  it('needs no surface and no tap: Start is ready as soon as the phone tracks, and the hint says what to do', async () => {
    const t = roomRig();
    const h = await t.open();
    t.place([0, 1.4, 0], 0, 0);
    t.xr.session!.hit = null;
    await t.step(3);
    const s = t.scan();
    expect(s.mode).toBe('room');
    expect(s.phase).toBe('setup');
    expect(t.state().hint).toMatch(/Stand near the middle of the room and press Start/);
    await h.close();
  });

  it('an object scan is untouched: it still waits for a tap on a surface', async () => {
    const t = roomRig();
    const h = await t.open('object');
    t.place([0, 1.4, 0], 0, 0);
    await t.step(3);
    expect(t.scan().mode).toBe('object');
    expect(t.scan().phase).toBe('aim');
    await h.close();
  });

  it('a turn on the spot fills the way round, then asks for the ceiling and the floor, then for a step to a new spot', async () => {
    const t = roomRig();
    const h = await t.open();
    await t.begin(h);
    expect(t.scan().phase).toBe('capture');
    expect(t.scan().line).toMatch(/^Room 0% covered · 0 of 3 spots · 0 photos$/);
    await t.turn(0, 360, 0);
    await t.step(12);
    let s = t.scan();
    expect(s.room!.spot).toBe(1);
    expect(s.room!.level.filter(Boolean).length).toBeGreaterThanOrEqual(11);
    expect(s.kept).toBeGreaterThanOrEqual(11);
    expect(s.kept).toBeLessThanOrEqual(14); // about one photo per 30 degrees, never a burst
    t.place([0, 1.4, 0], 0, 0);
    await t.step(14); // hold still, looking level again
    expect(t.scan().guidance).toMatch(/up to the ceiling/);
    await t.turn(0, 360, 50);
    t.place([0, 1.4, 0], 0, 0);
    await t.step(14);
    expect(t.scan().guidance).toMatch(/down to the floor/);
    await t.turn(0, 360, -50);
    t.place([0, 1.4, 0], 0, 0);
    await t.step(14);
    s = t.scan();
    expect(s.room!.spotsDone).toBe(1);
    expect(s.guidance).toMatch(/Spot 2 of 3: take a step sideways/);
    expect(s.coverage).toBeGreaterThan(0.25);
    expect(s.coverage).toBeLessThan(0.36); // one spot is at most a third
    expect(s.line).toMatch(/^Room \d+% covered · 1 of 3 spots/);
    expect(t.painters[0].meshes).toBeGreaterThan(100); // the guide is drawn in the room
    await h.close();
  });

  it('standing still, or turning back over what is filled, takes no more photos', async () => {
    const t = roomRig();
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    const n = t.scan().kept;
    await t.step(60);
    await t.turn(0, 120, 0);
    await t.turn(120, 0, 0);
    expect(t.scan().kept).toBe(n);
    await h.close();
  });

  it('turning too fast takes nothing and says so', async () => {
    const t = roomRig();
    const h = await t.open();
    await t.begin(h);
    await t.turn(0, 360, 0, 120);
    expect(t.scan().kept).toBe(0);
    expect(t.scan().guidance).toMatch(/Turn more slowly/);
    await h.close();
  });

  it('three spots with full turns end as a good room scan, saved with its mode and the starting place', async () => {
    const t = roomRig();
    const h = await t.open();
    await t.begin(h);
    await t.fullTurn();
    await t.walkTo([1.3, 1.4, 0]);
    await t.fullTurn();
    await t.walkTo([0.6, 1.4, -1.3]);
    await t.fullTurn();
    const s = t.scan();
    expect(s.room!.spotsDone).toBeGreaterThanOrEqual(3);
    expect(s.coverage).toBeGreaterThan(0.85);
    expect(s.line).toMatch(/^Room (8\d|9\d|100)% covered · [3-9] of 3 spots/);
    expect(s.guidance).toMatch(/Good: the room is covered/);
    await h.close();
    expect(t.outcomes.length).toBe(1);
    const out = t.outcomes[0];
    expect(out.error).toBeNull();
    const scan = out.scan!;
    expect(scanModeOf(scan)).toBe('room');
    expect(normalizeScan(scan).mode).toBe('room');
    expect(scan.target.center).toEqual([0, 1.4, 0]); // where the walk began
    expect(scan.target.up).toEqual([0, 1, 0]);
    expect(scan.shots.length).toBe(s.kept);
    expect(scan.shots.length).toBeGreaterThan(55);
    expect(scan.shots.length).toBeLessThan(100);
    expect(roomCoverageOf(scan.shots).score).toBeCloseTo(s.coverage, 9); // the stored data gives the same score
    expect(out.summary!.verdict.level).toBe('good');
    expect(t.added.length).toBe(scan.shots.length);
  });

  it('the photo shutter works in the room mode too (one photo now, wherever the phone looks)', async () => {
    const t = roomRig();
    const h = await t.open();
    await t.begin(h);
    h.scan!.setAuto(false);
    await t.turn(0, 120, 0);
    expect(t.scan().kept).toBe(0);
    h.scan!.shutter();
    await t.step(4);
    expect(t.scan().kept).toBe(1);
    await h.close();
  });
});
