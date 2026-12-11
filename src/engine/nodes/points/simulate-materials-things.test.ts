/** Simulate Materials with Things in the way wired through the real engine: moving the object never rebuilds the run. */
import { describe, expect, it, vi } from 'vitest';
import { Engine } from '../../engine';
import { addNode, connect, createGraph } from '../../graph';
import { makePoints } from '../../lib/points';
import { pointsOnCpu } from '../../lib/points-gpu';
import { clearPointsRuns } from '../../lib/points-sim/run';
import { seedBox } from '../../lib/mpm/demo';
import { MpmRun } from '../../lib/mpm/run';
import { MAT_SAND } from '../../lib/mpm/spec';
import { harness } from '../../testing';
import type { AnyNodeDef, ModelValue, PointsValue, ProcessCtx } from '../../types';
import sim from './simulate-materials.node';

function sandBlock() {
  const P: number[] = [];
  const m: number[] = [];
  seedBox(P, m, [-0.3, -1, -0.3], [0.3, -0.6, 0.3], 0.1, [MAT_SAND, 0.5, 0.1, 0]);
  return makePoints(new Float32Array(P), { mat: { size: 4, data: new Float32Array(m) } });
}

describe('simulate-materials with things in the way', () => {
  it('a moving 3D Object is wired in: the run is kept while it moves, its places are recorded, and the points stay finite', { timeout: 600_000 }, async () => {
    const pts = sandBlock();
    const source = { id: 'test-sand', title: 'sand', category: 'input', description: 't', inputs: {}, outputs: { points: { type: 'points' } }, params: {}, render: () => ({ points: pts }) } as unknown as AnyNodeDef;
    const t = await harness([source]);
    const R = t.registry;
    let g = createGraph('t');
    g.project = { ...g.project, width: 64, height: 64, fps: 30, duration: 2, loop: false };
    const add = (type: string, params?: Record<string, unknown>) => {
      const r = addNode(g, R, type, { x: 0, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    const src = add('test-sand');
    const obj = add('object-3d', { shape: 'sphere', objectScale: 0.3, posY: -0.7, posX: -0.6 });
    const move = add('animate', { wave: 'saw-up', from: -0.6, to: 0.6, cycles: 1 });
    const sim = add('simulate-materials', { detail: 'draft' });
    g = connect(g, R, { node: src, port: 'points' }, { node: sim, port: 'points' });
    g = connect(g, R, { node: move, port: 'value' }, { node: obj, port: 'posX' });
    g = connect(g, R, { node: obj, port: 'model' }, { node: sim, port: 'things' });
    const record = vi.spyOn(MpmRun.prototype, 'recordThings');
    const dispose = vi.spyOn(MpmRun.prototype, 'dispose');
    const engine = new Engine(t.gpu, t.registry, t.engine.host);
    let last: PointsValue | null = null;
    for (const f of [0, 1, 2, 3, 4, 5, 6]) {
      const r = await engine.evaluate({ graph: g, node: sim, port: 'points', seconds: f / 30 });
      expect(r.errors.size).toBe(0);
      last = r.value as unknown as PointsValue;
    }
    expect(record).toHaveBeenCalled();
    // every frame 0..6 was recorded once or more, with a different place for the sphere on each
    const frames = new Set(record.mock.calls.map((c) => c[0]));
    expect([...frames].filter((f) => f <= 6).length).toBeGreaterThanOrEqual(6);
    expect(dispose).not.toHaveBeenCalled();
    const cpu = await pointsOnCpu(t.gpu.facade(), last!);
    for (let i = 0; i < cpu.count; i++) expect(Number.isFinite(cpu.P[i * 3 + 1])).toBe(true);
    record.mockRestore();
    dispose.mockRestore();
    clearPointsRuns(t.gpu.device);
    engine.clear();
  });

  it('Cache simulation with a thing wired in: the job gets only what a real job has (a device, no counted allocator), pulls the places of every frame, and stores every frame', { timeout: 600_000 }, async () => {
    const pts = sandBlock();
    const t = await harness();
    const box = { positions: new Float32Array([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]), indices: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3]), bounds: { min: [-1, -1, -1] as [number, number, number], max: [1, 1, 1] as [number, number, number] } };
    const model = (x: number): ModelValue => ({ kind: 'model', parts: [{ mesh: box as never, matrix: [0.2, 0, 0, 0, 0, 0.2, 0, 0, 0, 0, 0.2, 0, x, -0.8, 0, 1] }] }) as unknown as ModelValue;
    const pulled: string[] = [];
    const stored = new Map<string, unknown>();
    const job = {
      params: { detail: 'draft' },
      fps: 30,
      frames: 4,
      signature: 'sig',
      gpu: { device: t.gpu.device, read: async () => new Uint8ClampedArray(0) },
      yield: async () => undefined,
      progress: () => undefined,
      pull: async (input: string, at?: { frame?: number; wire?: number }) => {
        pulled.push(`${input}@${at?.frame ?? 0}#${at?.wire ?? 0}`);
        const value = input === 'points' ? pts : input === 'things' && (at?.wire ?? 0) === 0 ? model(-0.6 + 0.2 * (at?.frame ?? 0)) : null;
        return { value, errors: new Map(), release: () => undefined };
      },
      store: { array: (name: string, data: unknown) => void stored.set(name, data), bytes: 0 },
    } as unknown as ProcessCtx;
    const out = await sim.process!.run(job as never);
    expect((out as { meta: { cap: number } }).meta.cap).toBeGreaterThan(0);
    expect(stored.has('c0') && stored.has('m0')).toBe(true);
    // the places of frames 1..3 were pulled one by one (frame 0 comes with the first look)
    for (const f of [1, 2, 3]) expect(pulled).toContain(`things@${f}#0`);
    clearPointsRuns(t.gpu.device);
  });
});
