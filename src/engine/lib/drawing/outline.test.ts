import { describe, expect, it } from 'vitest';
import type { Item, Matrix } from './model';
import { buildMesh, flatten, lineLength } from './outline';

const M: Matrix = [1000, 0, 0, 1000, 0, 0];
const white = [1, 1, 1, 1] as const;
const line = (p: number[], extra: Partial<Item> = {}): Item => ({ id: 'a', subs: [{ p }], stroke: [...white], width: 0.02, ...extra });

describe('drawing outline', () => {
  it('keeps a smooth curve within 0.2 px at any size', () => {
    const p: number[] = [];
    for (let i = 0; i < 12; i++) p.push(Math.cos((i / 12) * Math.PI * 2), Math.sin((i / 12) * Math.PI * 2));
    for (const size of [50, 2000]) {
      const m: Matrix = [size, 0, 0, size, 0, 0];
      const coarse = flatten({ p, closed: true }, true, m);
      const fine = flatten({ p, closed: true }, true, [size * 100, 0, 0, size * 100, 0, 0]);
      let worst = 0;
      for (let i = 0; i < fine.p.length; i += 2) {
        const x = fine.p[i] / 100;
        const y = fine.p[i + 1] / 100;
        let near = Infinity;
        for (let j = 0; j < coarse.p.length; j += 2) {
          const k = (j + 2) % coarse.p.length;
          const dx = coarse.p[k] - coarse.p[j];
          const dy = coarse.p[k + 1] - coarse.p[j + 1];
          const t = Math.max(0, Math.min(1, ((x - coarse.p[j]) * dx + (y - coarse.p[j + 1]) * dy) / (dx * dx + dy * dy)));
          near = Math.min(near, Math.hypot(x - coarse.p[j] - dx * t, y - coarse.p[j + 1] - dy * t));
        }
        worst = Math.max(worst, near);
      }
      expect(worst).toBeLessThan(0.2);
    }
  });

  it('takes the width from pressure and makes a tap a dot', () => {
    expect(flatten({ p: [0, 0, 1, 0], w: [0, 1] }, false, M, 10).r).toEqual([2.5, 10]);
    const dot = buildMesh([line([0.1, 0.1])], M);
    expect(dot.shapes).toHaveLength(1);
    expect(dot.shapes[0].box[2] - dot.shapes[0].box[0]).toBeCloseTo(20, 0);
  });

  it('trims by length over the items in order; fills and erasers wait until complete', () => {
    const items = [line([0, 0, 0.1, 0]), line([0, 0.1, 0.1, 0.1, 0.1, 0.15], { fill: [...white] }), line([0, 0.2, 0.1, 0.2], { erase: true })];
    expect(buildMesh(items, M, 0).shapes).toEqual([]);
    const half = buildMesh(items, M, 0.5);
    expect(half.shapes.map((s) => s.mode)).toEqual(['stroke', 'stroke']);
    expect(half.shapes[1].box[2]).toBeCloseTo(85, 0);
    expect(buildMesh(items, M, 0.9).shapes.map((s) => [s.mode, s.erase])).toEqual([['stroke', false], ['nonzero', false], ['stroke', false]]);
    expect(buildMesh(items, M, 1).shapes).toHaveLength(4);
    expect(lineLength(flatten({ p: [0, 0, 1, 0, 1, 1], closed: true }, false, M))).toBeCloseTo(2000 + 1000 * Math.SQRT2);
  });
});
