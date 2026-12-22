import { describe, expect, it } from 'vitest';
import type { ModelPart, ModelValue } from '../../types';
import { emptyMesh, modelValue } from '../model-value';
import { solidGrid, solidGridOf } from './obstacles';

const geo = { nx: 16, ny: 16, nz: 16, cell: 0.1, lo: [-0.8, -0.8, -0.8] as [number, number, number] };
const at = (g: Float32Array, i: number, j: number, k: number) => g[i + geo.nx * (j + geo.ny * k)];
const count = (g: Float32Array) => g.reduce((a, b) => a + b, 0);
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function part(positions: number[], indices: number[], extra: Partial<ModelPart> = {}): ModelPart {
  return { mesh: { ...emptyMesh(), positions: new Float32Array(positions), indices: new Uint32Array(indices), vertexCount: positions.length / 3, triangleCount: indices.length / 3 }, matrix: I, ...extra };
}
function cube(h: number): ModelPart {
  const p: number[] = [];
  for (const z of [-h, h]) for (const y of [-h, h]) for (const x of [-h, h]) p.push(x, y, z);
  // vertex order: x fastest, then y, then z
  const idx = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
  return part(p, idx);
}

describe('solidGrid', () => {
  it('a closed cube fills a solid block (inside too), the air around it stays free', () => {
    const g = solidGrid(modelValue([cube(0.4)]), geo)!;
    expect(g).not.toBeNull();
    expect(at(g, 8, 8, 8)).toBe(1); // the middle: inside the cube, not just its skin
    expect(at(g, 0, 0, 0)).toBe(0);
    expect(at(g, 8, 14, 8)).toBe(0);
    // the cube is 0.8 wide = 8 cells: about 8^3 cells (the skin may add a layer)
    expect(count(g)).toBeGreaterThanOrEqual(8 * 8 * 8 - 40);
    expect(count(g)).toBeLessThanOrEqual(10 * 10 * 10);
  });

  it('an open sheet gives a shell only, not a filled block', () => {
    const sheet = part([-0.4, 0, -0.4, 0.4, 0, -0.4, 0.4, 0, 0.4, -0.4, 0, 0.4], [0, 1, 2, 0, 2, 3]);
    const g = solidGrid(modelValue([sheet]), geo)!;
    expect(g).not.toBeNull();
    expect(count(g)).toBeGreaterThan(40);
    expect(count(g)).toBeLessThan(2 * 10 * 10);
    expect(at(g, 8, 12, 8)).toBe(0);
    expect(at(g, 8, 4, 8)).toBe(0);
  });

  it('the part matrix moves it, and volumes, liquids and catchers are skipped', () => {
    const moved = { ...cube(0.2), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.4, 0, 0, 1] };
    const g = solidGrid(modelValue([moved]), geo)!;
    expect(at(g, 12, 8, 8)).toBe(1);
    expect(at(g, 4, 8, 8)).toBe(0);
    const skipped = modelValue([{ ...cube(0.4), catcher: true }, { ...cube(0.4), liquid: {} as never }]);
    expect(solidGrid(skipped, geo)).toBeNull();
  });

  it('a model outside the box gives null', () => {
    expect(solidGrid(modelValue([{ ...cube(0.2), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 9, 9, 1] }]), geo)).toBeNull();
  });

  it('keeps the grid per model value and box (a still thing costs nothing)', () => {
    const m: ModelValue = modelValue([cube(0.3)]);
    const a = solidGrid(m, geo);
    expect(solidGrid(m, geo)).toBe(a);
    const other = solidGrid(m, { ...geo, cell: 0.2 });
    expect(other).not.toBe(a);
    expect(solidGridOf([m], geo)).toBe(a);
  });

  it('several models merge', () => {
    const a = modelValue([{ ...cube(0.1), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -0.5, 0, 0, 1] }]);
    const b = modelValue([{ ...cube(0.1), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0, 0, 1] }]);
    const g = solidGridOf([a, null, b], geo)!;
    expect(at(g, 3, 8, 8)).toBe(1);
    expect(at(g, 13, 8, 8)).toBe(1);
    expect(at(g, 8, 8, 8)).toBe(0);
  });
});
