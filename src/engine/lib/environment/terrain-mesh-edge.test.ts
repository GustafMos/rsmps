import { expect, it } from 'vitest';
import { buildTerrainMesh, gridFrom } from './terrain-mesh';

it('Edge slope takes high land down to the edge height at the rim only', () => {
  const land = { width: 10, height: 2, cx: 0, cz: 0, baseY: 0 };
  const grid = gridFrom(5, new Array(25).fill(0.8));
  const y = (edge?: { width: number; level: number }) => {
    const m = buildTerrainMesh(grid, land, { detail: 10, look: 'natural', picture: false, ...(edge ? { edge } : {}) });
    return (i: number, j: number) => m.positions[(j * 11 + i) * 3 + 1];
  };
  expect(y()(0, 0)).toBeCloseTo(1.6);
  const sloped = y({ width: 0.2, level: 0.1 });
  expect(sloped(0, 5)).toBeCloseTo(0.2);
  expect(sloped(5, 10)).toBeCloseTo(0.2);
  expect(sloped(5, 5)).toBeCloseTo(1.6);
});
