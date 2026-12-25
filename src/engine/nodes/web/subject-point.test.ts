import { describe, expect, it, vi } from 'vitest';
import def from './subject-point.node';

const run = (params: Record<string, unknown>, image: unknown = 'pic', wanted = true) => {
  const pass = vi.fn();
  const out = (def.render as unknown as (c: unknown) => Record<string, unknown>)({
    params: { index: 0, points: '', count: 0, ...params },
    in: { image },
    wants: () => wanted,
    canvas: { width: 64, height: 36, unit: 1 },
    gpu: { pass },
  });
  return { out, pass };
};

describe('Subject Points node', () => {
  it('gives out the point of the picture asked for, and of the next one', () => {
    const { out } = run({ index: 1, points: '0.1 0.2, 0.3 0.4, 0.5 0.6' });
    expect(out).toMatchObject({ point: [0.3, 0.4, 0], across: 0.3, nextPoint: [0.5, 0.6, 0], nextAcross: 0.5, image: 'pic' });
    expect(run({ index: 2, points: '0.1 0.2, 0.3 0.4, 0.5 0.6' }).out.nextAcross).toBe(0.1);
  });

  it('gives the middle where nothing is set, and makes a picture only when asked', () => {
    expect(run({}).out).toMatchObject({ point: [0.5, 0.45, 0], across: 0.5 });
    expect(run({}, null, false).pass).not.toHaveBeenCalled();
    expect(run({}, null).pass).toHaveBeenCalled();
  });

  it('says how many are set', () => {
    const summary = def.summary as (p: unknown) => string;
    expect(summary({ points: '0.1 0.2, -, 0.3 0.3', count: 22 })).toBe('2 of 22 set');
    expect(summary({ points: '', count: 0 })).toBe('none set: tap the picture');
  });
});
