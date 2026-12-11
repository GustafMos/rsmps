/**
 * Device loss while the "Sand and water" template is open: the app adopts a new GPUDevice (src/io/index.ts `adopt`) and renders again.
 * Nothing of the old device may be bound on the new one ("[TextureView] is associated with [Device], and cannot be used with [Device]").
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../../engine';
import { Gpu, createHeadlessDevice as makeDevice } from '../../gpu/gpu';
import { Registry } from '../../define';
import { registerBuiltins } from '../../nodes';
import { TEMPLATES, templateGraph } from '../../../io/templates';
import type { GraphDoc, Host, ImageValue, PointsValue, ProcessCtx } from '../../types';
import { gpuPointsTextures, pointsOnCpu } from '../points-gpu';
import { PackedPlayer } from '../points-sim/solver';
import { makePoints } from '../points';
import { seedBox } from './demo';
import { particlesFromPoints } from './input';
import { runMpmCache } from './cache';
import { MpmSolver, SUBMIT_BUDGET, substepsPerSubmit } from './solver';
import { MAT_SAND, defaultMpmSpec } from './spec';

/** createHeadlessDevice keeps only the newest Dawn instance alive; a collected instance crashes the process, so keep every one. */
const instances: unknown[] = [];
async function newDevice(): Promise<GPUDevice> {
  const d = await makeDevice();
  instances.push((globalThis as Record<string, unknown>).__rsmpsGpuInstance);
  return d;
}

const host: Host = { assetInfo: () => null, assetFrame: async () => null };

function rig(device: GPUDevice) {
  const gpu = new Gpu(device);
  const registry = new Registry();
  registerBuiltins(registry);
  const engine = new Engine(gpu, registry, host);
  return { gpu, engine };
}

function smallTemplate(): GraphDoc {
  const g = templateGraph(TEMPLATES.find((t) => t.id === 'sand-and-water')!);
  return { ...g, project: { ...g.project, width: 320, height: 180 } };
}

/** Same steps as src/io/index.ts `adopt`. */
async function lose(r: ReturnType<typeof rig>): Promise<GPUDevice> {
  const next = await newDevice();
  r.gpu.replaceDevice(next);
  r.engine.forgetAll();
  return next;
}

async function errorsOf(device: GPUDevice, fn: () => Promise<unknown>): Promise<string | null> {
  device.pushErrorScope('validation');
  try {
    await fn();
  } finally {
    // fallthrough
  }
  const e = await device.popErrorScope();
  return e ? e.message : null;
}

describe('Sand and water after a device loss', () => {
  it('draws again on the new device (frame by frame, nothing of the old device is bound)', { timeout: 300_000 }, async () => {
    const r = rig(await newDevice());
    const g = smallTemplate();
    const fps = g.project.fps;
    const first = await r.engine.evaluate({ graph: g, node: 'out', seconds: 2 / fps });
    expect(first.errors.size).toBe(0);
    const next = await lose(r);
    const msg = await errorsOf(next, async () => {
      for (const f of [0, 1, 3]) {
        const res = await r.engine.evaluate({ graph: g, node: 'out', seconds: f / fps });
        expect([...res.errors.values()]).toEqual([]);
        expect((res.value as ImageValue).texture.width).toBe(320);
      }
      await r.gpu.checkErrors();
      await next.queue.onSubmittedWorkDone();
    });
    expect(msg).toBeNull();
  });

  it('a device that is replaced while a frame is being drawn gives no cross-device error', { timeout: 300_000 }, async () => {
    const r = rig(await newDevice());
    const g = smallTemplate();
    const fps = g.project.fps;
    await r.engine.evaluate({ graph: g, node: 'out', seconds: 0 });
    for (const delay of [0, 20, 150]) {
      const next0 = r.gpu.device;
      next0.pushErrorScope('validation');
      const pending = r.engine.evaluate({ graph: g, node: 'out', seconds: (4 + delay) / fps }).then(
        (x) => x,
        (e) => ({ failed: String(e) }),
      );
      await new Promise((res) => setTimeout(res, delay));
      const next = await newDevice();
      next.pushErrorScope('validation');
      r.gpu.replaceDevice(next);
      r.engine.forgetAll();
      await pending;
      const res = await r.engine.evaluate({ graph: g, node: 'out', seconds: 1 / fps });
      expect([...res.errors.values()]).toEqual([]);
      await r.gpu.checkErrors();
      await next.queue.onSubmittedWorkDone();
      const e = await next.popErrorScope();
      expect(e?.message ?? null, `delay ${delay}`).toBeNull();
    }
  });
});

function block(): PointsValue {
  const P: number[] = [];
  const m: number[] = [];
  seedBox(P, m, [-0.3, 0, -0.3], [0.3, 0.5, 0.3], 0.1, [MAT_SAND, 0.5, 0.1, 0]);
  return makePoints(new Float32Array(P), { mat: { size: 4, data: new Float32Array(m) } }) as PointsValue;
}

describe('a stored simulation made on one device plays on another', () => {
  it('the cache holds plain numbers, so a new device shows the same particles', { timeout: 120_000 }, async () => {
    const a = await newDevice();
    const b = await newDevice();
    const inp = particlesFromPoints(block());
    const stored = new Map<string, unknown>();
    const job = {
      frames: 3,
      gpu: { device: a },
      yield: async () => undefined,
      progress: () => undefined,
      store: { array: (name: string, data: unknown) => void stored.set(name, data) },
    } as unknown as ProcessCtx;
    const { meta } = await runMpmCache(job, { particles: inp.particles, spec: { ...defaultMpmSpec(), spacing: inp.spacing } }, 'sig');
    a.destroy(); // the card that made it is gone
    const gb = new Gpu(b);
    const data = stored.get('c0') as Uint32Array;
    const cap = meta.cap as number;
    const player = new PackedPlayer(b, inp.particles.count);
    const tex = gb.scoped(() => gpuPointsTextures(gb.facade(), inp.particles.count, false));
    b.pushErrorScope('validation');
    player.show(data, 2 * cap * 3, tex);
    const back = await pointsOnCpu(gb.facade(), { kind: 'points', count: inp.particles.count, P: new Float32Array(0), attrs: {}, gpu: tex });
    expect(await b.popErrorScope()).toBeNull();
    expect(back.count).toBe(inp.particles.count);
    expect(Number.isFinite(back.P[1])).toBe(true);
    player.dispose();
  });
});

describe('the work of one submit is bounded', () => {
  it('splits by particles + cells, and the result is the same bytes however it is cut', { timeout: 120_000 }, async () => {
    expect(substepsPerSubmit(10_000, 100_000)).toBe(Math.floor(SUBMIT_BUDGET / 110_000));
    expect(substepsPerSubmit(30_000, 2_200_000)).toBeLessThan(12);
    expect(substepsPerSubmit(1, 1)).toBe(512);
    expect(substepsPerSubmit(1e9, 1e9)).toBe(1);
    const dev = await newDevice();
    const inp = particlesFromPoints(block());
    const spec = { ...defaultMpmSpec(), spacing: inp.spacing };
    const whole = new MpmSolver(dev, spec, inp.particles);
    const cut = new MpmSolver(dev, spec, inp.particles);
    cut.budget = (cut.count + cut.workCells) * 3; // 3 substeps a submit (the cost is the active cells, not the whole box: sparse grid)
    await whole.advance(40);
    await cut.advance(40);
    expect(cut.maxSubmitSubsteps).toBe(3);
    expect(whole.maxSubmitSubsteps).toBeGreaterThan(3);
    expect(cut.step).toBe(40);
    expect(Buffer.from((await cut.read()).raw).equals(Buffer.from((await whole.read()).raw))).toBe(true);
    whole.dispose();
    cut.dispose();
  });
});
