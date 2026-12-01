import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { addNode, createGraph } from '../../graph';
import type { CameraValue, Host, LiveSource } from '../../types';
import { matFromQuat, quatFromLook } from '../../lib/motion-math';
import { cameraBasis } from '../../lib/gen-camera';

/** One fake phone: the same session answers the picture (liveFrame) and the movement (signal), like a real linked phone. */
function phoneHost(base: Awaited<ReturnType<typeof harness>>, channels: Record<string, number>, seen: { source: LiveSource[]; signal: string[] }, opts: { live?: boolean } = {}): Host {
  return {
    assetInfo: () => null,
    assetFrame: async () => null,
    async liveFrame(source) {
      seen.source.push(source);
      const img = base.solid(8, 4, [255, 0, 0, 255]);
      return { texture: img.texture, width: 8, height: 4 };
    },
    signal(id, name) {
      seen.signal.push(`${id}|${name}`);
      if (name === 'export') return 0;
      if (name === 'live') return opts.live === false ? 0 : 1;
      return channels[name.split('@')[0]] ?? 0;
    },
  };
}

async function evalPort(t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, port: string, seconds = 0) {
  const g = addNode(createGraph('t'), t.registry, 'phone-link', { x: 0, y: 0 }, params);
  return t.evalGraph(g.graph, g.node.id, { port, seconds });
}

describe('phone-link', () => {
  it('one session carries the picture and the movement: both outputs read the same pairing token', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 50, pitch: 20, roll: 15 }, seen));
    const params = { session: 'tok1', smoothing: 0 };
    const img = (await evalPort(t, params, 'image')) as { width: number; height: number };
    expect([img.width, img.height]).toEqual([8, 4]);
    expect(seen.source[0]).toMatchObject({ kind: 'phone', session: 'tok1' });
    const cam = (await evalPort(t, params, 'camera')) as CameraValue;
    const m = matFromQuat(quatFromLook(50, 20, 15));
    const b = cameraBasis(cam);
    for (let i = 0; i < 3; i++) expect(b.forward[i]).toBeCloseTo([m[2], m[5], m[8]][i], 6);
    expect(seen.signal.length).toBeGreaterThan(0);
    expect(seen.signal.every((s) => s.startsWith('phone.tok1|'))).toBe(true);
  });

  it('only reads what is wired: the Camera alone never asks for the picture, the Image alone never reads the sensors', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 10 }, seen));
    await evalPort(t, { session: 'tok1' }, 'camera');
    expect(seen.source).toHaveLength(0);
    seen.signal.length = 0;
    await evalPort(t, { session: 'tok1' }, 'image');
    expect(seen.signal.filter((s) => !s.endsWith('|export'))).toHaveLength(0); // only the "is this an export" question
  });

  it('orbit mode swings the camera round its target; look-around keeps the position', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 90 }, seen));
    const look = (await evalPort(t, { session: 'tok1', smoothing: 0, cameraMode: 'look' }, 'camera')) as CameraValue;
    const orbit = (await evalPort(t, { session: 'tok1', smoothing: 0, cameraMode: 'orbit' }, 'camera')) as CameraValue;
    expect(look.position).toEqual([0, 0, -4.5]);
    expect(Math.abs(orbit.position[0])).toBeGreaterThan(4);
    expect(orbit.target[2]).toBeCloseTo(0, 6);
  });

  it('the advanced movement values are outputs too, with the Phone Motion numbers and the vector bundles', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 30, rx: 5, tap: 1, px: 2, shake: 0.4 }, seen));
    const p = { session: 'tok1', smoothing: 0 };
    expect(await evalPort(t, p, 'yaw')).toBe(30);
    expect(await evalPort(t, p, 'rateX')).toBe(5);
    expect(await evalPort(t, p, 'padTap')).toBe(1);
    expect(await evalPort(t, p, 'position')).toEqual([2, 0, 0]);
    expect(await evalPort(t, p, 'shake')).toBeCloseTo(0.4, 9);
  });

  it('the face is small: only Image and Camera show until Advanced outputs is on, and wired ones always work', async () => {
    const t = await harness();
    const def = t.registry.get('phone-link')!;
    const shown = (p: Record<string, unknown>) =>
      Object.entries(def.outputs as Record<string, { visibleIf?: (p: Record<string, unknown>) => boolean }>)
        .filter(([, o]) => !o.visibleIf || o.visibleIf(p))
        .map(([k]) => k);
    expect(shown({})).toEqual(['image', 'camera']);
    expect(shown({ advOut: true })).toContain('yaw');
    expect(shown({ advOut: true })).toContain('audio');
    expect(def.guide?.steps.length).toBeGreaterThan(1);
  });

  it('not linked: says so in plain words; a phone that sends nothing yet gives neutral movement, not an error', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 99 }, seen, { live: false }));
    // just added, no phone yet: a blank picture and a camera that stands still, not a red error
    const blank = (await evalPort(t, {}, 'image')) as { width: number; height: number };
    expect(blank.width).toBeGreaterThan(0);
    const still = (await evalPort(t, {}, 'camera')) as CameraValue;
    expect(still.position).toEqual([0, 0, -4.5]);
    expect(seen.source).toHaveLength(0);
    expect(await evalPort(t, { session: 'tok1' }, 'yaw')).toBe(0);
    // linked, but the first picture is still on its way: blank too, not a failure
    const noFrame = await harness([], { ...phoneHost(base, {}, seen), liveFrame: async () => null });
    const early = (await evalPort(noFrame, { session: 'tok1' }, 'image')) as { width: number };
    expect(early.width).toBeGreaterThan(0);
    // an export has no phone: that is said plainly, not hidden
    const exporting = await harness([], { assetInfo: () => null, assetFrame: async () => null, signal: (_id, name) => (name === 'export' ? 1 : 0) });
    await expect(evalPort(exporting, {}, 'camera')).rejects.toThrow(/live only/);
    const headless = await harness();
    await expect(evalPort(headless, {}, 'image')).rejects.toThrow(/not available here/);
  });

  it('the old nodes still evaluate in saved projects, and are left out of the add menu', async () => {
    const base = await harness();
    const seen = { source: [] as LiveSource[], signal: [] as string[] };
    const t = await harness([], phoneHost(base, { yaw: 12 }, seen));
    const cam = await t.run('phone-camera', { session: 'tok1' }, {}, { seconds: 0 });
    expect((cam.image as { width: number }).width).toBe(8);
    const mo = await t.run('phone-motion', { session: 'tok1', smoothing: 0 }, {}, { seconds: 0 });
    expect(mo.yaw).toBe(12);
    const rig = await t.run('phone-camera-rig', { yaw: 20 }, {}, { seconds: 0 });
    expect((rig.camera as CameraValue).kind).toBe('camera');
    const hidden = t.registry.list().filter((d) => d.hidden).map((d) => d.id);
    for (const id of ['phone-camera', 'phone-motion', 'phone-camera-rig']) {
      expect(hidden).toContain(id);
      expect(t.registry.get(id)!.description).toMatch(/Replaced by Phone Link/);
    }
    expect(hidden).not.toContain('phone-link');
  });
});
