import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import { setOnFire, canSetOnFire } from '../../lib/fire-setup';
import { splatEmission } from '../../lib/gas/points-source';
import { fireGeo, fireSpec } from '../../lib/gas/looks';
import { harness, testGpu } from '../../testing';
import { GasSolver, getGasRun, type GasSpec } from '../../lib/gas/sim';
import { runGasCache } from '../../lib/gas/node-run';
import type { ProcessCtx } from '../../types';
import type { Edge, GraphDoc, ImageValue, NodeInstance, PointsValue } from '../../types';

/** Smoke & Fire 3D "Burn from these points": the points are the source of the gas. */
const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, width: 96, height: 72, fps: 30, duration: 2, loop: false }, nodes, edges });

const ball = node('sh', 'sdf-shape', { shape: 'sphere', radius: 0.25 });
const pts = node('tp', 'to-points', { from: 'shape', count: 400, shapeWhere: 'inside' });
const mv = (x: number) => node('mv', 'move-points', { moveX: x, moveY: 0.2 });
const fire = (p: Record<string, unknown> = {}) => node('f', 'smoke-fire-3d', { look: 'column', quality: 'phone', ...p });
const burning = (x: number, p: Record<string, unknown> = {}) =>
  doc([ball, pts, mv(x), fire(p)], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'mv', 'points'), wire(3, 'mv', 'points', 'f', 'points')]);

async function pic(g: GraphDoc, seconds = 1): Promise<{ w: number; h: number; data: Uint8ClampedArray }> {
  const t = await H();
  const out = (await t.evalGraph(g, 'f', { port: 'image', seconds })) as ImageValue;
  const px = await t.pixels(out);
  return { w: px.width, h: px.height, data: px.data };
}
/** Alpha-weighted centre of the picture: [x, y] in 0..1, and the total alpha. */
const centre = (img: { w: number; h: number; data: Uint8ClampedArray }) => {
  let sx = 0, sy = 0, a = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const v = img.data[(y * img.w + x) * 4 + 3];
    sx += v * x; sy += v * y; a += v;
  }
  return { x: a ? sx / a / img.w : 0.5, y: a ? sy / a / img.h : 0.5, a };
};

describe('splatEmission (pure)', () => {
  const geo = fireGeo({ quality: 'phone', size: 1, boxHeight: 3 }, -1);
  const one = (p: [number, number, number], attrs: PointsValue['attrs'] = {}): PointsValue => ({ kind: 'points', count: 1, P: new Float32Array(p), attrs: { size: { size: 1, data: new Float32Array([0.15]) }, ...attrs } });
  const at = (e: Float32Array) => {
    let best = 0, bi = -1;
    for (let i = 0; i < e.length / 4; i++) if (e[i * 4] > best) (best = e[i * 4], (bi = i));
    return { best, bi, x: bi % geo.nx, y: Math.floor(bi / geo.nx) % geo.ny, z: Math.floor(bi / (geo.nx * geo.ny)) };
  };
  it('puts the emission where the point is, and moves with it', () => {
    const a = at(splatEmission(one([-0.5, 0, 0]), geo).data);
    const b = at(splatEmission(one([0.5, 0, 0]), geo).data);
    expect(a.best).toBeGreaterThan(0);
    expect(b.x - a.x).toBeGreaterThanOrEqual(Math.round(1 / geo.cell) - 1);
    expect(a.y).toBe(b.y);
    expect(Math.abs(a.x - ((-0.5 - geo.lo[0]) / geo.cell - 0.5))).toBeLessThan(1.5);
  });
  it('nothing outside the box, no points or size 0 emit nothing; older points emit less; brighter ones are hotter', () => {
    expect(splatEmission(one([9, 0, 0]), geo).inside).toBe(0);
    expect(at(splatEmission(one([9, 0, 0]), geo).data).best).toBe(0);
    const zero: PointsValue = { kind: 'points', count: 1, P: new Float32Array([0, 0, 0]), attrs: { size: { size: 1, data: new Float32Array([0]) } } };
    expect(at(splatEmission(zero, geo).data).best).toBe(0);
    const young = at(splatEmission(one([0, 0, 0], { age: { size: 1, data: new Float32Array([0]) } }), geo).data).best;
    const old = at(splatEmission(one([0, 0, 0], { age: { size: 1, data: new Float32Array([6]) } }), geo).data).best;
    expect(old).toBeLessThan(young * 0.5);
    const heat = (c: number[]) => { const e = splatEmission(one([0, 0, 0], { Cd: { size: 4, data: new Float32Array(c) } }), geo).data; return e[at(e).bi * 4 + 1]; };
    expect(heat([1, 1, 1, 1])).toBeGreaterThan(heat([0.2, 0.1, 0.1, 1]));
  });
});

describe('Smoke & Fire 3D burning from points', () => {
  it('smoke appears where the points are and follows them when they move', T, async () => {
    const left = centre(await pic(burning(-0.5)));
    const right = centre(await pic(burning(0.5)));
    expect(left.a).toBeGreaterThan(2000);
    expect(right.a).toBeGreaterThan(2000);
    expect(right.x - left.x).toBeGreaterThan(0.08);
  });

  it('the campfire is gone: points are the only source', T, async () => {
    const t = await H();
    // points far outside the box: nothing burns at all
    const far = await pic(burning(30));
    expect(centre(far).a).toBeLessThan(200);
    expect(t).toBeTruthy();
  });

  it('no points wired = the old campfire, unchanged', T, async () => {
    const plain = await pic(doc([fire()], []));
    const again = await pic(doc([fire()], []));
    expect(centre(plain).a).toBeGreaterThan(2000);
    const t = await H();
    expect(plain.data).toEqual(again.data);
    expect(t).toBeTruthy();
  });

  it('is scrubbable: frame 1 after frame 2 equals a cold frame 1', T, async () => {
    const a = await pic(burning(0), 1);
    await pic(burning(0), 2);
    const b = await pic(burning(0), 1);
    let d = 0;
    for (let i = 0; i < a.data.length; i++) d += Math.abs(a.data[i] - b.data[i]);
    expect(d / a.data.length).toBeLessThan(1);
  });
});

describe('points as the source of the gas solver', () => {
  const spec = (): GasSpec => ({ ...fireSpec({ look: 'campfire', size: 1, amount: 1, windStrength: 0, windDirection: 0, sourceX: 0, sourceZ: 0, quality: 'phone', rise: 1, swirl: 1, coolDown: 1, smokeDarkness: 1, flameColor: 'natural', boxHeight: 3, alreadyBurning: false, customFlame: 1, customSmoke: 0.5, customSourceSize: 0.4, customSmokeColor: [0.2, 0.2, 0.2, 1], fromPoints: true } as never, fireGeo({ quality: 'phone', size: 1, boxHeight: 3 }, -1), 30), nx: 16, ny: 24, nz: 16, iterations: 8 });
  const em = (f: number) => {
    const e = new Float32Array(16 * 24 * 16 * 4);
    const x = 4 + f * 2; // the cloud walks to the right one step a frame
    e[(x + 16 * (3 + 24 * 8)) * 4] = 1;
    e[(x + 16 * (3 + 24 * 8)) * 4 + 1] = 1;
    return e;
  };
  it('the cache of a moving cloud equals playing it live frame by frame (same emission each frame)', T, async () => {
    const gpu = await testGpu();
    const sp = spec();
    const stored = new Map<string, Uint8Array>();
    const job = { gpu: { device: gpu.device }, frames: 4, yield: async () => {}, progress: () => {}, store: { array: (n: string, d: Uint8Array) => stored.set(n, d) } } as unknown as ProcessCtx;
    await runGasCache(job, sp, async (f) => em(f));
    const solver = new GasSolver(gpu.device, sp);
    for (let f = 0; f < 4; f++) {
      solver.setEmission(em(f));
      if (f > 0) solver.step(1);
    }
    const live = await solver.readPacked();
    const cells = 16 * 24 * 16;
    const cached = stored.get('c0')!.slice(3 * cells * 2, 4 * cells * 2);
    expect(Buffer.from(cached).equals(Buffer.from(live))).toBe(true);
    // and the smoke really leans toward where the cloud went: more density on the right half than the left
    const f = await solver.readFields();
    let left = 0, right = 0;
    for (let i = 0; i < cells; i++) (i % 16 < 8 ? (left += f[i * 4]) : (right += f[i * 4]));
    expect(right).toBeGreaterThan(left);
    solver.dispose();
  });
  it('a run kept in memory builds again when the points of the same frame change', T, async () => {
    const gpu = await testGpu();
    const sp = spec();
    const run = getGasRun(gpu.device, sp);
    await run.ensure(2, em(0));
    const a = await run.solver.readFields();
    await run.ensure(2, em(3));
    const b = await run.solver.readFields();
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(false);
  });
});

describe('Set on fire (one-step setup)', () => {
  const reg = new Registry();
  registerBuiltins(reg);
  it('adds Smoke & Fire 3D wired from the points, and joins a scene downstream', () => {
    const g = doc([ball, pts, node('d', 'draw-points'), node('sc', 'scene-3d')], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', 'd', 'points'), wire(3, 'd', 'model', 'sc', 'models')]);
    expect(canSetOnFire(reg, g.nodes.find((n) => n.id === 'tp'))).toBe(true);
    expect(canSetOnFire(reg, g.nodes.find((n) => n.id === 'sc'))).toBe(false);
    const r = setOnFire(g, reg, 'tp');
    expect(r.created).toBe(true);
    const f = r.graph.nodes.find((n) => n.id === r.fireId)!;
    expect(f.type).toBe('smoke-fire-3d');
    expect(r.graph.edges.some((e) => e.from.node === 'tp' && e.to.node === r.fireId && e.to.port === 'points')).toBe(true);
    expect(r.sceneId).toBe('sc');
    expect(r.graph.edges.some((e) => e.from.node === r.fireId && e.from.port === 'model' && e.to.node === 'sc' && e.to.port === 'models')).toBe(true);
    // again: nothing new
    expect(setOnFire(r.graph, reg, 'tp').created).toBe(false);
  });
  it('without a scene it only wires the points', () => {
    const g = doc([ball, pts], [wire(1, 'sh', 'sdf', 'tp', 'shape')]);
    const r = setOnFire(g, reg, 'tp');
    expect(r.sceneId).toBeNull();
    expect(r.graph.edges.filter((e) => e.to.node === r.fireId)).toHaveLength(1);
  });
});
