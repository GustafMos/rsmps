import { describe, expect, it } from 'vitest';
import { createGraph } from '../graph';
import { runConversion } from '../convert-run';
import { harness } from '../testing';
import { fogPointsCpu } from './volume-points';
import { FOG_LOOKS, lightVector, type FogParams } from './fog';
import { fogPart, modelValue } from './model-value';
import { pointsOnCpu } from './points-gpu';
import type { Edge, GraphDoc, ModelValue, NodeInstance, PointsValue } from '../types';

/** Smoke, fire, fog and blobs turned back into points. */
const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, width: 96, height: 72, fps: 30, duration: 2, loop: false }, nodes, edges });

const fogParams = (): FogParams => {
  const l = FOG_LOOKS.morning;
  return { sig: (3 * l.density) / l.distance, hgt: l.height, pat: l.patchiness, detail: l.detail, shafts: 0, fogCol: l.color, light: lightVector(160, 22), floorY: -1, t0: 0, cap: 20, bg: 0.4, steps: 16, offA: [0, 0, 0], offB: [0, 0, 0], blend: 0, jit: 0 };
};

describe('Fog 3D as points', () => {
  it('makes points with a density between 0 and 1, above the floor, thicker low down', () => {
    const p = fogPointsCpu(fogParams());
    expect(p.count).toBeGreaterThan(100);
    expect(p.count).toBeLessThanOrEqual(50_000);
    const d = p.attrs.density.data;
    for (let i = 0; i < p.count; i++) {
      expect(d[i]).toBeGreaterThanOrEqual(0);
      expect(d[i]).toBeLessThanOrEqual(1);
      expect(p.P[i * 3 + 1]).toBeGreaterThanOrEqual(-1.3);
    }
    let low = 0, nLow = 0, high = 0, nHigh = 0;
    for (let i = 0; i < p.count; i++) if (p.P[i * 3 + 1] < -0.5) (low += d[i], nLow++); else (high += d[i], nHigh++);
    expect(low / Math.max(1, nLow)).toBeGreaterThan(high / Math.max(1, nHigh));
  });
  it('the node gives them on its Points output, and a Fog part in a model wired into points gives the same kind', T, async () => {
    const t = await H();
    const out = (await t.evalGraph(doc([node('f', 'fog-3d')], []), 'f', { port: 'points' })) as PointsValue;
    expect(out.count).toBeGreaterThan(100);
    const viaModel = (await runConversion('model-to-points', modelValue([fogPart(fogParams())]), { gpu: t.gpu, key: 'fog', canvas: { width: 32, height: 24, unit: 1 } })) as PointsValue;
    expect(viaModel.count).toBeGreaterThan(100);
  });
});

describe('Smoke & Fire 3D as points', () => {
  const g = doc([node('f', 'smoke-fire-3d', { look: 'campfire', quality: 'phone' })], []);
  it('after some frames: points inside the box, hot ones and smoke, moving up', T, async () => {
    const t = await H();
    const raw = (await t.evalGraph(g, 'f', { port: 'points', seconds: 1 })) as PointsValue;
    expect(raw.gpu).toBeTruthy();
    expect(raw.count).toBeGreaterThan(1000);
    expect(raw.count).toBeLessThanOrEqual(200_000);
    const cpu = await pointsOnCpu(t.gpu.facade(), raw);
    const sz = cpu.attrs.size.data;
    const cd = cpu.attrs.Cd.data;
    let alive = 0, up = 0, minY = 9, maxY = -9;
    for (let i = 0; i < cpu.count; i++) {
      if (!(sz[i] > 0)) {
        expect(cd[i * 4 + 3]).toBe(0);
        continue;
      }
      alive++;
      const x = cpu.P[i * 3], y = cpu.P[i * 3 + 1], z = cpu.P[i * 3 + 2];
      expect(Math.abs(x)).toBeLessThan(1.2);
      expect(Math.abs(z)).toBeLessThan(1.2);
      expect(y).toBeGreaterThan(-1.1);
      expect(y).toBeLessThan(2.2);
      expect(cd[i * 4 + 3]).toBeGreaterThan(0);
      expect(cd[i * 4 + 3]).toBeLessThanOrEqual(1);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (cpu.attrs.v.data[i * 3 + 1] > 0) up++;
    }
    expect(alive).toBeGreaterThan(50);
    expect(alive).toBeLessThan(cpu.count);
    expect(maxY - minY).toBeGreaterThan(0.5);
    expect(up / alive).toBeGreaterThan(0.5);
  });
  it('a model wire carrying the fire, wired into a points input, becomes points where the smoke is', T, async () => {
    const t = await H();
    const model = (await t.evalGraph(g, 'f', { port: 'model', seconds: 1 })) as ModelValue;
    const pts = (await runConversion('model-to-points', model, { gpu: t.gpu, key: 'fire', canvas: { width: 32, height: 24, unit: 1 } })) as PointsValue;
    expect(pts.count).toBeGreaterThan(1000);
    const cpu = await pointsOnCpu(t.gpu.facade(), pts);
    let alive = 0;
    for (let i = 0; i < cpu.count; i++) if (cpu.attrs.size.data[i] > 0) alive++;
    expect(alive).toBeGreaterThan(50);
  });
});

describe('Fog from Points and Blobs from Points round trip', () => {
  const ball = node('sh', 'sdf-shape', { shape: 'sphere', radius: 0.5 });
  const pts = node('tp', 'to-points', { from: 'shape', count: 1500, shapeWhere: 'inside' });
  const chain = (n: NodeInstance) => doc([ball, pts, n], [wire(1, 'sh', 'sdf', 'tp', 'shape'), wire(2, 'tp', 'points', n.id, 'points')]);
  const within = (cpu: PointsValue, r: number) => {
    let alive = 0, far = 0;
    for (let i = 0; i < cpu.count; i++) {
      if (!(cpu.attrs.size.data[i] > 0)) continue;
      alive++;
      if (Math.hypot(cpu.P[i * 3], cpu.P[i * 3 + 1], cpu.P[i * 3 + 2]) > r) far++;
    }
    return { alive, far };
  };
  it('Fog from Points gives points that sit near the cloud it was made from', T, async () => {
    const t = await H();
    const raw = (await t.evalGraph(chain(node('n', 'fog-from-points')), 'n', { port: 'points' })) as PointsValue;
    expect(raw.count).toBeGreaterThan(500);
    const r = within(await pointsOnCpu(t.gpu.facade(), raw), 1.1);
    expect(r.alive).toBeGreaterThan(100);
    expect(r.far / r.alive).toBeLessThan(0.1);
  });
  it('Blobs from Points gives points inside the blob', T, async () => {
    const t = await H();
    const raw = (await t.evalGraph(chain(node('n', 'blobs-from-points')), 'n', { port: 'points' })) as PointsValue;
    expect(raw.count).toBeGreaterThan(500);
    const r = within(raw, 0.8);
    expect(r.alive).toBe(raw.count);
    expect(r.far).toBe(0);
  });
});
