/** Custom values, selections, Group Points and Transform Points on the card give the processor's numbers. */
import { describe, expect, it } from 'vitest';
import { harness, testGpu } from '../testing';
import type { NodeGpu, PointsValue } from '../types';
import { combinePointSets } from '../nodes/points/combine-points.node';
import { makePoints } from './points';
import { blendOnCpu, blendOnGpu, pairingFor } from './points-blend';
import { framePointsCamera, drawPoints } from './points-draw';
import { gpuPointsBounds, planExtras, pointsOnCpu, pointsToGpu } from './points-gpu';
import { attractOnGpu, jitterOnGpu, moveOnGpu, noiseMoveOnGpu, pointsForGpuOp, setValueOnGpu } from './points-gpu-ops';
import { attractPoints, jitterPoints, movePoints, noiseMovePoints, setColor, setNumber, type MoveOptions } from './points-ops';
import { limitToPicked, selectPoints, DEFAULT_PICK, type PickOptions } from './points-select';
import { selectPointsOnGpu } from './points-select-gpu';

const N = 5000;
const cloud = (n = N, extra = true): PointsValue => {
  const P = new Float32Array(n * 3).map((_, i) => ((i * 37) % 101) / 10 - 5 + (i % 3) * 0.013);
  const fill = (s: number, f: (i: number) => number) => ({ size: s as 1 | 2 | 3 | 4, data: new Float32Array(n * s).map((_, i) => f(i)) });
  const Nn = fill(3, (i) => ((i * 7) % 13) / 13 - 0.4);
  const pv = makePoints(P, {
    Cd: fill(4, (i) => ((i * 13) % 17) / 17), size: fill(1, (i) => 0.01 + (i % 7) / 100), v: fill(3, (i) => ((i * 11) % 23) - 11), age: fill(1, (i) => (i % 50) / 3 + 0.1),
    ...(extra ? { N: Nn, selected: fill(1, (i) => [0, 1, 0.25, 0.75, 0][i % 5]), mine: fill(1, (i) => (i % 97) / 97), uv: fill(2, (i) => (i % 31) / 31) } : {}),
  });
  pv.tris = new Uint32Array([0, 1, 2]);
  return pv;
};

const close = (a: PointsValue, b: PointsValue, eps = 2e-4, label = '') => {
  expect(a.count, label).toBe(b.count);
  expect(Object.keys(a.attrs).sort(), label).toEqual(Object.keys(b.attrs).sort());
  const max = (x: Float32Array, y: Float32Array) => {
    expect(x.length, label).toBe(y.length);
    let m = 0;
    for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - y[i]));
    return m;
  };
  expect(max(a.P, b.P), `${label} P`).toBeLessThan(eps);
  for (const k in b.attrs) expect(max(a.attrs[k].data, b.attrs[k].data), `${label} ${k}`).toBeLessThan(eps);
};

async function setup() {
  const g = await testGpu();
  const gpu = g.facade();
  /** Points that live only on the card and outlive their scope. */
  const card = (src: PointsValue): PointsValue =>
    g.scoped(() => {
      const v = pointsToGpu(gpu, src);
      for (const t of [v.gpu!.pos, v.gpu!.col, v.gpu!.vel, ...(v.gpu!.extra?.tex ?? [])]) if (t) g.retain(t);
      return { ...v, P: new Float32Array(0), attrs: {} };
    });
  const read = async (gp: NodeGpu, v: PointsValue) => {
    expect(v.P.length).toBe(0);
    return pointsOnCpu(gp, v);
  };
  return { g, gpu, card, read };
}

describe('other values travel with points on the card', () => {
  it('round trip, N first, at most 8 floats', async () => {
    const { gpu, card } = await setup();
    const src = cloud(700);
    expect(planExtras(src.attrs)![0]).toEqual({ name: 'N', size: 3, offset: 0 });
    const on = card(src);
    close(await pointsOnCpu(gpu, on), src, 1e-7);
    const much = { ...src, attrs: { ...src.attrs, more: { size: 3 as const, data: new Float32Array(2100) } } };
    expect(planExtras(much.attrs)).toBeNull();
    expect(pointsForGpuOp(gpu, much, 10)).toBeNull();
  });

  it('effects limited to the picked points match the processor, and pass the textures through', { timeout: 120_000 }, async () => {
    const { g, gpu, card, read } = await setup();
    const src = cloud();
    const on = card(src);
    const fixed: [number, number, number, number] = [0.2, 0.4, 0.6, 0.8];
    const colors: [number, number, number][] = [[0.1, 0.2, 0.9], [1, 0.9, 0.4]];
    for (const name of ['selected', 'mine', 'nothing']) {
      await g.scopedAsync(async () => {
        const j = jitterOnGpu(gpu, on, 0.4, 5, 0.3, 8, name);
        expect(j.gpu!.extra!.tex).toEqual(on.gpu!.extra!.tex);
        close(await read(gpu, j), limitToPicked(src, jitterPoints(src, 0.4, 5, 0.3, 8), name), 1e-4, `jitter ${name}`);
        close(await read(gpu, noiseMoveOnGpu(gpu, on, 0.5, 2, 3, 0.2, 2, name)), limitToPicked(src, noiseMovePoints(src, 0.5, 2, 3, 0.2, 2), name), 3e-4, `noise ${name}`);
        close(await read(gpu, attractOnGpu(gpu, on, [1, 2, 3], 0.6, 4, null, name)), limitToPicked(src, attractPoints(src, [1, 2, 3], 0.6, 4, null), name), 1e-4, `attract ${name}`);
        const o = { fixed, value: 0.3, from: 0.02, to: 0.2, colors, seed: 4, only: name };
        for (const how of ['fixed', 'height', 'distance', 'random', 'age', 'speed'] as const) {
          close(await read(gpu, await setValueOnGpu(gpu, on, 'Cd', how, o)), limitToPicked(src, setColor(src, how, fixed, colors, 4), name), 5e-5, `Cd ${how} ${name}`);
          close(await read(gpu, await setValueOnGpu(gpu, on, 'size', how, o)), limitToPicked(src, setNumber(src, 'size', how, 0.3, 0.02, 0.2, 4), name), 5e-5, `size ${how} ${name}`);
        }
      });
    }
  });

  it('Transform Points: positions and normals, with and without a pick', { timeout: 120_000 }, async () => {
    const { g, gpu, card, read } = await setup();
    const src = cloud();
    const on = card(src);
    const how: MoveOptions = { move: [1, -2, 0.5], turn: [20, 35, -50], scale: 1.5, scaleAxes: [1, 0.5, -1], aroundMiddle: true };
    for (const [o, only] of [[how, null], [how, 'selected'], [{ ...how, aroundMiddle: false }, null], [{ ...how, scale: 0 }, null]] as const) {
      await g.scopedAsync(async () => {
        const want = movePoints(src, o);
        const out = await moveOnGpu(gpu, on, o, only);
        expect(out.gpu!.col).toBe(on.gpu!.col);
        close(await read(gpu, out), only ? limitToPicked(src, want, only) : want, 1e-4, `move ${only}`);
      });
    }
  });

  it('a filler size follows the points, as it does on the processor', { timeout: 120_000 }, async () => {
    const { g, gpu } = await setup();
    const src = makePoints(cloud(3000, false).P);
    const how: MoveOptions = { move: [1, 0, 0], turn: [0, 30, 0], scale: 3, scaleAxes: [1, 1, 1], aroundMiddle: true };
    await g.scopedAsync(async () => {
      const up = pointsForGpuOp(gpu, src, 10)!;
      const out = await pointsOnCpu(gpu, await moveOnGpu(gpu, up, how));
      close(out, movePoints(src, how), 1e-4);
      // drawn straight from the card it is framed and sized like the processor's result
      const draw = (v: PointsValue) => drawPoints(gpu, v, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: 128, height: 128, unit: 1 });
      const a = await gpu.read(await draw(await moveOnGpu(gpu, up, how)), false);
      const b = await gpu.read(await draw(movePoints(src, how)), false);
      let diff = 0;
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 8) diff++;
      expect(diff / a.length).toBeLessThan(0.005);
      const box = await gpuPointsBounds(gpu, await moveOnGpu(gpu, up, how), true);
      expect(framePointsCamera(movePoints(src, how), 128, 128).target[0]).toBeCloseTo(box.center[0], 4);
    });
  });

  it('Blend limited to the picked points matches the processor and keeps From\'s other values', { timeout: 120_000 }, async () => {
    const { g, gpu, card, read } = await setup();
    const from = cloud(), to = cloud(1200);
    const idx = pairingFor(from, to, 'neat');
    const on = card(from);
    for (const only of [null, 'selected']) {
      await g.scopedAsync(async () => {
        const want = blendOnCpu(from, to, idx, 0.4);
        const out = await read(gpu, blendOnGpu(gpu, on, to, idx, 0.4, true, true, only));
        close(out, only ? limitToPicked(from, want, only) : want, 1e-4, `blend ${only}`);
      });
    }
  });

  it('Group Points: every rule, combining and flipping', { timeout: 300_000 }, async () => {
    const { g, gpu, card, read } = await setup();
    const src = cloud();
    const on = card(src);
    const w = 16, h = 12;
    const bytes = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : (Math.floor(i / 4) * 41) % 256));
    const mask = g.scoped(() => {
      const t = g.upload(bytes, w, h, 1, false);
      g.retain(t.texture);
      return { ...t, kind: 'mask' as const };
    });
    const cases: Partial<PickOptions>[] = [
      { rule: 'ball' }, { rule: 'ball', soft: 0.4, how: 'add' }, { rule: 'box', centre: [0, 0, 0] }, { rule: 'box', soft: 0.3, flip: true },
      { rule: 'random', how: 'subtract' }, { rule: 'random', share: 1 }, { rule: 'random', share: 0 }, { rule: 'nth', how: 'overlap' },
      { rule: 'height' }, { rule: 'height', top: false, soft: 0.2 }, { rule: 'value', attr: 'mine', number: 0.5 }, { rule: 'value', attr: 'age', above: false, number: 5, soft: 0.3 },
      { rule: 'value', attr: 'nope' }, { rule: 'facing', direction: [0.3, 1, 0.1] }, { rule: 'facing', soft: 0.3, spread: 100 },
      { rule: 'mask' }, { rule: 'mask', soft: 0.5 }, { rule: 'ball', name: 'second' },
    ];
    for (const c of cases) {
      await g.scopedAsync(async () => {
        const o = { ...DEFAULT_PICK, ...c };
        const got = await selectPointsOnGpu(gpu, on, { ...o, mask: o.rule === 'mask' ? mask : null }, false);
        const want = selectPoints(src, { ...o, mask: { data: bytes, width: w, height: h } }).points;
        close(await read(gpu, got!.points), want, 1e-4, JSON.stringify(c));
      });
    }
  });

  it('nodes: a big cloud picked, then moved only where picked, is the processor result and draws the same', { timeout: 300_000 }, async () => {
    const t = await harness();
    const n = 60_000;
    const src = makePoints(cloud(n, false).P);
    const picked = (await t.run('select-points', {}, { points: src as never }, {})).points as unknown as PointsValue;
    expect(picked.gpu).toBeTruthy();
    expect(picked.P.length).toBe(0);
    const want = selectPoints(src, DEFAULT_PICK).points;
    close(await pointsOnCpu(t.gpu.facade(), picked), want, 1e-4, 'group');
    const jit = (await t.run('jitter-points', { amount: 0.5, onlySelected: true }, { points: picked as never }, {})).points as unknown as PointsValue;
    expect(jit.P.length).toBe(0);
    close(await pointsOnCpu(t.gpu.facade(), jit), limitToPicked(want, jitterPoints(want, 0.5, 1, 0, 0), 'selected'), 1e-4, 'jitter');
    const sets = [src, src];
    const joined = (await t.run('combine-points', {}, { points: [picked, jit] as never }, {})).points as unknown as PointsValue;
    expect(Object.keys(joined.attrs)).toContain('selected');
    expect(joined.count).toBe(combinePointSets(sets).count);
  });
});
