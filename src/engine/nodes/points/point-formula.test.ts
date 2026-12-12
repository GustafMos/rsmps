import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import node from './point-formula.node';
import { square } from './ops-testutil';

const project = { duration: 4, fps: 24, loop: true };
const run = async (params: Record<string, unknown>, seconds = 0, points: PointsValue = square()) => {
  const t = await harness();
  return (await t.run('point-formula', params, { points: points as never }, { seconds, project })).points as unknown as PointsValue;
};
const summary = (p: Record<string, unknown>, wired = true) => node.summary!({ formula: '', onlySelected: false, selectName: 'selected', ...p } as never, wired ? new Set(['points']) : new Set());

describe('point-formula node', () => {
  it('waves the points as soon as it is added (default text)', async () => {
    const t = await harness();
    const defaults = Object.fromEntries(Object.entries(node.params).map(([k, v]) => [k, (v as { default: unknown }).default]));
    const out = (await t.run('point-formula', defaults, { points: square() as never }, { seconds: 0.5, project })).points as unknown as PointsValue;
    expect(Array.from(out.P)).not.toEqual(Array.from(square().P));
    expect(out.P[0]).toBeCloseTo(0, 5); // x = 0: sin(0 + phase * tau) is small but y moves
    expect(out.P[1]).not.toBeCloseTo(0, 2);
  });

  it('every example reads and changes something', async () => {
    const ex = (node.params.formula as unknown as { examples: { label: string; code: string }[] }).examples;
    expect(ex.length).toBeGreaterThanOrEqual(7);
    for (const e of ex) {
      expect(summary({ formula: e.code }), e.label).not.toMatch(/^Line/);
      const out = await run({ formula: e.code }, 0.3);
      const a = [...out.P, ...(out.attrs.Cd?.data ?? []), ...(out.attrs.size?.data ?? [])];
      const b = [...square().P, ...square().attrs.Cd.data];
      expect(a.join(), e.label).not.toBe(b.join());
    }
  });

  it('on a mistake the points pass through unchanged and the face says which line', async () => {
    const f = 'y = 1\nx = sinn(2)';
    expect(summary({ formula: f })).toBe("Line 2: I don't know the word 'sinn'. Did you mean sin? · the points pass through unchanged");
    const out = await run({ formula: f });
    expect(Array.from(out.P)).toEqual(Array.from(square().P));
  });

  it('says what is missing or what it does', () => {
    expect(summary({ formula: 'y = 1' }, false)).toBe('Wire points into Points');
    expect(summary({ formula: '# nothing' })).toMatch(/Nothing to run/);
    expect(summary({ formula: 'y = y + sin(time)\nwobble = 1', onlySelected: true })).toBe('Runs 2 lines on every point · sets y, "wobble" · moves with time · only selected points');
  });

  it('only selected changes just the picked points', async () => {
    const pts = square();
    pts.attrs.selected = { size: 1, data: new Float32Array([1, 0, 1, 0]) };
    const out = await run({ formula: 'y = y + 10', onlySelected: true, selectName: 'selected' }, 0, pts);
    expect(Array.from(out.P).filter((_, i) => i % 3 === 1)).toEqual([10, 0, 12, 2]);
  });

  it('a formula without a time word gives the same points on every frame, one with phase changes and loops', async () => {
    const a = await run({ formula: 'y = y + x' }, 0), b = await run({ formula: 'y = y + x' }, 2);
    expect(Array.from(a.P)).toEqual(Array.from(b.P));
    const c = await run({ formula: 'y = sin(phase * tau)' }, 1), d = await run({ formula: 'y = sin(phase * tau)' }, 0), e = await run({ formula: 'y = sin(phase * tau)' }, 4);
    expect(c.P[1]).not.toBeCloseTo(d.P[1], 3);
    expect(e.P[1]).toBeCloseTo(d.P[1], 4);
  });

  it('time shows the project seconds', async () => {
    const out = await run({ formula: 'z = time' }, 1.5);
    expect(out.P[2]).toBeCloseTo(1.5, 5);
  });

  it('hostile and huge text does nothing but pass the points through', async () => {
    for (const f of ['constructor = 1', '__proto__ = 1\ny = 1', 'y = ' + '('.repeat(5000), 'y = 1;'.repeat(5000), 'x'.repeat(100000)]) {
      const out = await run({ formula: f });
      expect(Array.from(out.P)).toEqual(Array.from(square().P));
      expect(summary({ formula: f })).toMatch(/^Line \d+:/);
    }
  });
});
