import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { evalCurve } from '../engine/lib/util-curve';
import type { CurveValue, NodeInstance } from '../engine/types';
import { makeScene } from './scene-tool';
import type { SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };

const YARD: SceneInput = {
  unit: 'm',
  seconds: 10,
  parts: {
    ground: { recipe: 'box 20 0.2 20 | at 0 -0.1 0', look: 'matte white' },
    post: { recipe: 'box 0.3 2 0.3 | at 0 1 0', look: 'clay' },
  },
  cameras: {
    wide: { from: [0, 2, 10], to: [0, 1, 0] },
    close: { from: [0, 1.5, 4], to: [0, 1, 0], push: 1 },
    side: { from: [6, 2, 0], to: [0, 1, 0], move: { points: [[6, 4, 0]], from: 8, to: 9, ease: 'linear' } },
  },
  cuts: [[0, 'wide'], [4, 'close'], [7, 'side']],
};

const made = async (input: SceneInput) => {
  const r = await makeScene(ctx, input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  const { nodes, edges } = r.build.graph;
  const into = (id: string, port: string) => edges.filter((e) => e.to.node === id && e.to.port === port).map((e) => nodes.find((n) => n.id === e.from.node)!);
  return { nodes, into, r };
};
/** The value of a camera setting at a second, from the Keyframes wired into it. */
const at = (m: Awaited<ReturnType<typeof made>>, camera: NodeInstance, port: string, seconds: number) => {
  const kf = m.into(camera.id, port)[0];
  if (!kf) return camera.params[port] as number;
  const channel = { posX: 'curve', posY: 'curve2', posZ: 'curve3' }[port]!;
  return evalCurve(kf.params[channel] as CurveValue, seconds / 10);
};

describe('make_scene cameras and cuts', () => {
  it('builds a camera per shot, cut in the order given, each moving over its own shot', async () => {
    const m = await made(YARD);
    const cut = m.nodes.find((n) => n.type === 'camera-cut')!;
    expect(cut.params.cuts).toBe('0 wide\n4 close\n7 side');
    const [wide, close, side] = m.into(cut.id, 'cameras');
    expect(m.into(m.nodes.find((n) => n.type === 'scene-3d')!.id, 'camera')[0].id).toBe(cut.id);
    expect(m.into(wide.id, 'posZ')).toHaveLength(0);
    // close: a metre nearer at the end of its shot, still until it starts
    const far = at(m, close, 'posZ', 4);
    const near = at(m, close, 'posZ', 7);
    expect(far - near).toBeGreaterThan(0.1);
    expect(at(m, close, 'posZ', 0)).toBeCloseTo(far, 3);
    expect(at(m, close, 'posZ', 9.9)).toBeCloseTo(near, 3);
    // side: rises only between seconds 8 and 9
    expect(at(m, side, 'posY', 7.9)).toBeCloseTo(at(m, side, 'posY', 7), 3);
    expect(at(m, side, 'posY', 9)).toBeGreaterThan(at(m, side, 'posY', 8) + 0.1);
    expect(m.r.times).toEqual([2, 5.5, 8.5]);
  });

  it('pushes a single camera in, and leaves a plain move as it was', async () => {
    const pushed = await made({ ...YARD, cameras: undefined, cuts: undefined, camera: { from: [0, 2, 8], to: [0, 1, 0], push: 2 } });
    const cam = pushed.nodes.find((n) => n.type === 'camera')!;
    expect(at(pushed, cam, 'posZ', 0)).toBeGreaterThan(at(pushed, cam, 'posZ', 9.9) + 0.2);
    const moved = await made({ ...YARD, cameras: undefined, cuts: undefined, camera: { move: [[3, 2, 6]] } });
    expect(moved.nodes.some((n) => n.type === 'path-camera')).toBe(true);
    expect(moved.nodes.some((n) => n.type === 'keyframes')).toBe(false);
  });

  it('says what is wrong', async () => {
    const r = await makeScene(ctx, { ...YARD, camera: { lens: 50 }, cuts: [[0, 'wid']] });
    const said = (r as { errors: string[] }).errors.join('\n');
    expect(said).toContain('give one of them');
    expect(said).toContain('there is no camera "wid"');
  });
});

describe('make_scene camera aim over time', () => {
  const aimY = (m: Awaited<ReturnType<typeof made>>, camera: NodeInstance, seconds: number) => evalCurve(m.into(camera.id, 'targetY')[0].params.curve2 as CurveValue, seconds / 10);
  const single = { ...YARD, cameras: undefined, cuts: undefined };

  it('turns from a point to a part and up again, with a push and a move', async () => {
    const m = await made({ ...single, camera: { from: [0, 2, 8], to: { keys: [[2, [0, 0, 0]], [4, 'post'], [8, [0, 4, 0]]] }, push: 1, move: [[2, 2, 8]] } });
    const cam = m.nodes.find((n) => n.type === 'camera')!;
    expect(aimY(m, cam, 0)).toBeCloseTo(aimY(m, cam, 2), 3);
    expect(aimY(m, cam, 4)).toBeGreaterThan(aimY(m, cam, 2));
    expect(aimY(m, cam, 8)).toBeGreaterThan(aimY(m, cam, 6));
    expect(aimY(m, cam, 6)).toBeGreaterThan(aimY(m, cam, 4));
    expect(m.into(cam.id, 'posX')).toHaveLength(1);
  });

  it('follows a spirit upwards, per camera', async () => {
    const m = await made({
      ...single,
      parts: { ...single.parts, man: { person: { actions: [[0, 'lie-side']] } }, soul: { spirit: { of: 'man', start: 4, seconds: 4, rise: 3 } } },
      cameras: { up: { from: [0, 2, 8], to: { keys: [[0, 'soul']] } } },
    });
    const cam = m.nodes.find((n) => n.type === 'camera')!;
    expect(aimY(m, cam, 8)).toBeGreaterThan(aimY(m, cam, 4) + 0.1);
  });

  it('says what is wrong with a key', async () => {
    const r = await makeScene(ctx, { ...single, camera: { to: { keys: [[0, 'pots'], [1, [1, 2]]] }, follow: 'post' } });
    const said = (r as { errors: string[] }).errors.join('\n');
    expect(said).toContain('Did you mean "post"');
    expect(said).toContain('to.keys.1');
    expect(said).toContain('does not go with "follow"');
  });
});

describe('make_scene camera.fstop', () => {
  const TABLE: SceneInput = {
    unit: 'mm',
    parts: { watch: { recipe: 'cyl 20 10 | at 0 5 0', look: 'chrome' }, cup: { recipe: 'cyl 40 95 | at 0 47 90', look: 'clay' } },
    camera: { from: [0, 160, -270], to: 'watch', focus: 'watch', lens: 54, fstop: 2.8 },
  };
  const lens = async (camera: Record<string, unknown>) => {
    const m = await made({ ...TABLE, camera: { ...TABLE.camera, ...camera } });
    return { m, blur: m.nodes.find((n) => n.type === 'lens-blur')!.params, depth: m.nodes.find((n) => n.type === 'depth-convert')!.params };
  };

  it('blurs as a full-frame camera does at that opening and distance', async () => {
    const open = await lens({});
    expect(open.depth.disparity).toBe(true);
    expect(open.blur.range).toBe(0);
    // watch about 313 mm away: far things blur by f^2 / (N (s - f)) = 4 mm on a 24 mm sensor, a radius near 67 px of 800
    expect(open.blur.radius as number).toBeGreaterThan(50);
    expect(open.blur.radius as number).toBeLessThan(110);
    const closed = await lens({ fstop: 8 });
    expect((open.blur.radius as number) / (closed.blur.radius as number)).toBeCloseTo(8 / 2.8, 1);
  });

  it('needs a unit', async () => {
    const r = await makeScene(ctx, { ...TABLE, unit: undefined });
    expect(r.ok).toBe(false);
  });
});

describe('make_scene says what each picture shows', () => {
  it('lists the named parts in the frame, their share of it and the edges that cut them, at each time', async () => {
    const m = await made({ ...YARD, cameras: undefined, cuts: undefined, camera: { from: [0, 1, 8], to: [0, 1, 0], lens: 35, move: [[0, 1, 1]] }, times: [0, 9] });
    const lines = m.r.ok ? m.r.text.split('\n').filter((l) => l.startsWith('In frame')) : [];
    expect(lines).toHaveLength(2);
    expect(lines.join('').length).toBeLessThan(300);
    expect(lines[0]).toMatch(/at 0 s .*post \d+x\d+(,|$)/);
    expect(lines[0]).not.toContain('ground');
    expect(lines[1]).toMatch(/post \d+x100 cut .*top/);
  });
});

describe('make_scene change', () => {
  const BASE: SceneInput = { parts: { toy: { parts: { body: { recipe: 'box 2 1 1', look: { base: 'walnut', color: '#643a1e', size: 3 } }, knob: { recipe: 'sphere 0.3 | at 0 0.8 0', look: 'chrome' } } } } };
  const changed = async (parts: Record<string, unknown>) => {
    await made(BASE);
    const r = await makeScene(ctx, { change: 'last', parts } as unknown as SceneInput);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    return (r.request.parts.toy.parts!) as Record<string, { look: unknown; recipe: string }>;
  };

  it('overrides a part inside a group without its recipe; a preset name or a new base drops the old look', async () => {
    const named = await changed({ toy: { parts: { body: { look: 'oak' } } } });
    expect(named.body).toEqual({ recipe: 'box 2 1 1', look: 'oak' });
    const based = await changed({ toy: { parts: { body: { look: { base: 'oak' } } } } });
    expect(based.body.look).toEqual({ base: 'oak' });
    const tuned = await changed({ toy: { parts: { body: { look: { color: '#111111' } }, knob: { look: { roughness: 0.4 } } } } });
    expect(tuned.body.look).toEqual({ base: 'walnut', color: '#111111', size: 3 });
    expect(tuned.knob.look).toEqual({ base: 'chrome', roughness: 0.4 });
  });
});

describe('make_scene copies along a line', () => {
  const line = async (copies: Record<string, unknown>) => {
    const m = await made({ parts: { stitch: { recipe: 'box 0.2 0.1 0.8', look: 'clay', copies: copies as never } } });
    return JSON.parse(m.nodes.find((n) => n.type === 'model-array')!.params.list as string) as [number, number, number, number | number[], number][];
  };

  it('stands them every so far, turned the way the line goes', async () => {
    const rows = await line({ along: [[0, 0, 0], [10, 0, 0], [10, 0, 5]], every: 5 });
    expect(rows.map((r) => [r[0], r[2], r[3]])).toEqual([[0, 0, 90], [5, 0, 90], [10, 0, 90], [10, 5, 0]]);
  });

  it('spreads a count from end to end, round a closed line without doubling its start, and tips on slopes', async () => {
    const square = [[0, 0, 0], [4, 0, 0], [4, 0, 4], [0, 0, 4], [0, 0, 0]];
    expect(await line({ along: square, count: 4 })).toHaveLength(4);
    expect(await line({ along: square, every: 4 })).toHaveLength(4);
    const up = await line({ along: [[0, 0, 0], [0, 3, 3]], count: 2 });
    expect(up[1][1]).toBeCloseTo(3, 1);
    expect((up[1][3] as number[])[0]).toBeCloseTo(-45, 2);
  });
});

describe('make_scene copies along a line, facing', () => {
  it('points each copy\'s +z along the line, up slopes too', async () => {
    // a flag reaching 1 toward +z from its own 0 0 0
    const m = await made({ parts: { flag: { recipe: 'box 0.1 0.1 1 | at 0 0 0.5', look: 'clay', copies: { along: [[0, 0, 0], [10, 10, 0]], count: 2 } } } });
    const said = m.r.ok ? m.r.text.split('\n').find((l) => l.startsWith('- flag'))! : '';
    const [lo, hi] = said.split(';').pop()!.split('..').map((s) => s.trim().split(' ').map(Number));
    expect(lo[0]).toBeGreaterThan(-0.1);
    expect(hi[0]).toBeCloseTo(10 + Math.SQRT1_2, 0);
    expect(hi[1]).toBeCloseTo(10 + Math.SQRT1_2, 0);
  });
});
