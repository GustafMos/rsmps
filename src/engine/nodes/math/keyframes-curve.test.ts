import { describe, expect, it } from 'vitest';
import { blendCurves, curveAtTime, evalCurve, isCurve, presetLinear, readCurveKeys } from '../../lib/util-curve';
import { harness } from '../../testing';
import { addNode, connect, createGraph } from '../../graph';
import type { CurveValue } from '../../types';

const pts = (...p: [number, number][]): CurveValue => ({ keys: p.map(([t, v]) => ({ t, v, interp: 'linear' as const })) });

describe('blendCurves', () => {
  it('returns the ends at f = 0 and 1', () => {
    const a = pts([0, 0], [1, 1]);
    const b = pts([0, 1], [0.5, 0], [1, 1]);
    expect(blendCurves(a, b, 0)).toEqual(a);
    expect(blendCurves(a, b, 1)).toEqual(b);
  });
  it('moves like keys point by point, handles too', () => {
    const k = (v: number, dv: number): CurveValue => ({ keys: [{ t: 0, v, interp: 'bezier', out: [0.2, dv] }, { t: 1, v: 1, interp: 'bezier' }] });
    const m = blendCurves(k(0, 0), k(0.4, 0.2), 0.5);
    expect(m.keys).toHaveLength(2);
    expect(m.keys[0].v).toBeCloseTo(0.2);
    expect(m.keys[0].out![1]).toBeCloseTo(0.1);
    expect(m.keys[0].in).toBeUndefined();
    expect(m.keys[1].out).toBeUndefined();
  });
  it('samples curves built differently (also a handle on one side only)', () => {
    const m = blendCurves(pts([0, 0], [1, 1]), pts([0, 0], [0.5, 1], [1, 1]), 0.5);
    expect(m.keys).toHaveLength(65);
    expect(evalCurve(m, 0.5)).toBeCloseTo(0.75);
    const h: CurveValue = { keys: [{ t: 0, v: 0, interp: 'linear', out: [0.1, 0] }, { t: 1, v: 1, interp: 'linear' }] };
    expect(blendCurves(h, pts([0, 0], [1, 1]), 0.5).keys).toHaveLength(65);
    const hue = blendCurves(pts([0, 0.5]), pts([0, 0], [0.5, 1]), 0.5, { loop: true });
    expect(hue.keys.every((key) => key.t < 1)).toBe(true);
  });
});

describe('Curve Keyframes', () => {
  const keys = [{ t: 0.25, curve: pts([0, 0], [1, 0]) }, { t: 0.75, curve: pts([0, 1], [1, 1]) }];
  const at = (t: number, loop: boolean, blend: 'smooth' | 'linear' | 'hold' = 'linear') => curveAtTime(keys, t, { loop, blend }).keys[0].v;
  it('holds outside the keys, or blends across the loop end', () => {
    expect(at(0, false)).toBe(0);
    expect(at(0.9, false)).toBe(1);
    expect(at(0, true)).toBeCloseTo(0.5);
    expect(at(1, true)).toBeCloseTo(at(0, true));
    expect(at(0.5, false)).toBeCloseTo(0.5);
    expect(at(0.5, false, 'hold')).toBe(0);
  });
  it('reads stored keys defensively', () => {
    expect(readCurveKeys('x')).toEqual([]);
    expect(readCurveKeys([null, { t: NaN, curve: presetLinear() }, { t: 1, curve: { keys: [null] } }, { t: 3, curve: presetLinear() }]).map((k) => k.t)).toEqual([1]);
    expect(readCurveKeys(Array.from({ length: 200 }, (_, i) => ({ t: i / 200, curve: presetLinear() })))).toHaveLength(64);
  });
  it('gives a curve that changes as soon as it is added', async () => {
    const t = await harness();
    const a = (await t.run('keyframes-curve', {}, { time: 0 })).curve as CurveValue;
    const b = (await t.run('keyframes-curve', {}, { time: 0.5 })).curve as CurveValue;
    expect(evalCurve(b, 0.25)).toBeLessThan(evalCurve(a, 0.25) - 0.05);
  });
  it('a wired, keyed Master changes the Curves picture over time, halfway between the keys', async () => {
    const t = await harness();
    let g = createGraph();
    const src = addNode(g, t.registry, 'gradient', { x: 0, y: 0 });
    const curves = addNode(src.graph, t.registry, 'curves', { x: 1, y: 0 });
    const half = g.project.duration / 2;
    const kf = addNode(curves.graph, t.registry, 'keyframes-curve', { x: 0, y: 1 }, { keys: [{ t: 0, curve: pts([0, 0], [1, 1]) }, { t: 0.5, curve: pts([0, 0], [1, 0.4]) }], loop: 'never', blend: 'linear' });
    g = connect(kf.graph, t.registry, { node: src.node.id, port: 'image' }, { node: curves.node.id, port: 'image' });
    g = connect(g, t.registry, { node: kf.node.id, port: 'curve' }, { node: curves.node.id, port: 'master' });
    const mean = async (seconds: number) => {
      const d = (await t.pixels((await t.evalGraph(g, curves.node.id, { seconds })) as never)).data;
      return Array.from(d).reduce((s, v) => s + v, 0) / d.length;
    };
    const [a, m, b] = [await mean(0), await mean(half / 2), await mean(half)];
    expect(b).toBeLessThan(a - 10);
    expect(m).toBeLessThan(a - 3);
    expect(m).toBeGreaterThan(b + 3);
  });

  it('a bad value on the wire falls back to the setting', () => {
    expect(isCurve({ keys: [] })).toBe(false);
    expect(isCurve({ keys: [null] })).toBe(false);
    expect(isCurve(3)).toBe(false);
    expect(isCurve(presetLinear())).toBe(true);
  });
});
