import { beforeAll, describe, expect, it } from 'vitest';
import { checkParts } from './check';
import { loadBooleans, runRecipe } from './index';
import { between, measurePart, partLine } from './measure';
import { renderPreview } from './preview';

const m = (t: string) => runRecipe(t).mesh;
beforeAll(() => loadBooleans());

describe('one part', () => {
  it('measures a box exactly', () => {
    const p = measurePart(m('box 2 3 4 | at 1 0 0'));
    expect(p).toMatchObject({ size: [2, 3, 4], min: [0, -1.5, -2], max: [2, 1.5, 2], center: [1, 0, 0], faces: 6, points: 8, closed: true, pieces: 1, problems: [] });
    expect(p.volume).toBeCloseTo(24, 6);
    expect(p.area).toBeCloseTo(52, 6);
    expect(partLine('b', p)).toBe('b: 2x3x4 at 0..2,-1.5..1.5,-2..2 · 6 faces · closed · vol 24 · area 52');
  });
  it('reports open borders, flipped faces and separate pieces', () => {
    const open = measurePart(m('box 1 1 1 | delete top'));
    expect(open.closed).toBe(false);
    expect(open.volume).toBeUndefined();
    expect(open.problems).toEqual(['4 open edges']);
    expect(measurePart(m('box 1 1 1 | flip top')).problems).toContain('1 flipped faces');
    expect(measurePart(m('box 1 1 1 | flip')).problems).toContain('inside out');
    expect(measurePart(m('box 1 1 1 | array 3 2 0 0')).pieces).toBe(3);
  });
});

describe('between two parts', () => {
  const box = 'box 2 2 2';
  const gap = (second: string, first = box) => between(m(first), m(second));
  it('gives the smallest distance between boxes at known places', () => {
    expect(gap('box 2 2 2 | at 3 0 0')).toEqual({ overlap: false, gap: expect.closeTo(1, 6) });
    expect(gap('box 2 2 2 | at 5 6 0').gap).toBeCloseTo(Math.hypot(3, 4), 5);
    expect(gap('box 1 1 1 | rot 0 45 0 | at 3 0 0').gap).toBeCloseTo(3 - 1 - Math.SQRT1_2, 4);
    expect(gap('sphere 1 64 | at 0 5 0', 'sphere 1 64').gap).toBeCloseTo(3, 2);
  });
  it('tells touching from overlapping', () => {
    expect(gap('box 2 2 2 | at 2 0 0')).toEqual({ overlap: false, gap: 0 });
    expect(gap('box 2 2 2 | at 2 1 1')).toEqual({ overlap: false, gap: 0 });
    expect(gap('box 1 1 1 | at 0 1.5 0')).toEqual({ overlap: false, gap: 0 });
    expect(gap('box 2 2 2 | at 1 0 0').overlap).toBe(true);
    expect(gap(box).overlap).toBe(true);
    expect(gap('box 3 0.5 0.5').overlap).toBe(true); // a bar right through
    expect(gap('box 0.5 0.5 0.5').overlap).toBe(true); // wholly inside
    expect(gap(box, 'box 0.5 0.5 0.5').overlap).toBe(true);
    expect(gap('box 1 1 1 | at 0.5 0 0', 'tube 3 0.5 2').overlap).toBe(false); // in the hole of a tube
  });
});

describe('the preview', () => {
  it('draws one or four views with the parts in their colors', () => {
    const one = renderPreview([m('box 1 1 1')], 'iso', 128);
    expect([one.width, one.height, one.data.length]).toEqual([128, 128, 128 * 128 * 4]);
    const mid = (64 * 128 + 64) * 4;
    expect(one.data[mid + 2]).toBeGreaterThan(one.data[mid]); // the first part is blue
    const four = renderPreview([m('box 1 1 1')], 'four', 100);
    expect([four.width, four.height]).toEqual([200, 200]);
    expect(renderPreview([m('box 1 1 1')], 'iso', 128).data).toEqual(one.data);
  });
});

describe('checkParts', () => {
  it('reports parts, gaps and errors in short lines, with no mesh data', async () => {
    const r = await checkParts({ parts: { a: 'box 1 1 1', b: 'box 1 1 1 | at 1.4 0 0', c: 'bxo' }, gaps: [['a', 'b'], ['a', 'c']] });
    expect(r.ok).toBe(false);
    expect(r.image).toBeUndefined();
    expect(r.text.split('\n')).toEqual([
      'a: 1x1x1 at -0.5..0.5,-0.5..0.5,-0.5..0.5 · 6 faces · closed · vol 1 · area 6',
      'b: 1x1x1 at 0.9..1.9,-0.5..0.5,-0.5..0.5 · 6 faces · closed · vol 1 · area 6',
      'c: error line 1, column 1: unknown name "bxo"',
      'a~b: gap 0.400',
      'a~c: skipped (no built part "c")',
    ]);
    expect((await checkParts({ parts: {} })).ok).toBe(false);
  });
});
