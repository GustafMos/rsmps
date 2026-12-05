import { describe, expect, it } from 'vitest';
import type { ModelPart } from '../../types';
import { copiesOf, maskAt, mulMat, placeCopies, placeholderTree, placementMatrix, plantsOf, rng, type MaskGrid, type ScatterSpec } from './scatter-terrain';
import { buildTerrainMesh, gridFrom, gridHeight, landHeight, landOf, landUV, type Land } from './terrain-mesh';
import { TERRAIN_BASE_Y } from '../terrain-render';

const land: Land = landOf({ width: 6, height: 1.5, moveX: 0, moveY: 0, moveZ: 0 });
/** A 33x33 grid: a ramp rising toward +x (u), 0 at the left edge, 1 at the right. */
const ramp = () => {
  const n = 33;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = i / (n - 1);
  return gridFrom(n, h);
};
const flat = (v = 0.5) => gridFrom(9, new Float32Array(81).fill(v));
const spec = (o: Partial<ScatterSpec> = {}): ScatterSpec => ({ count: 50, seed: 1, size: 1, sizeVar: 0.3, randomTurn: true, spacing: 0, lean: 0, maxSlope: 90, sink: 0, colorVar: 0, ...o });
const part = (variant?: number, y = 0): ModelPart => {
  const m = placeholderTree();
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1];
  return { ...m, matrix, ...(variant === undefined ? {} : { variant }) };
};

describe('land heights match Terrain 3D', () => {
  it('uses the same base level and scale: height 0 at -1.5, height 1 at -1.5 + Height', () => {
    expect(TERRAIN_BASE_Y).toBe(-1.5);
    expect(land.baseY).toBe(-1.5);
    const g = ramp();
    expect(landHeight(g, land, -3, 0)).toBeCloseTo(-1.5, 5);
    expect(landHeight(g, land, 3, 0)).toBeCloseTo(0, 5);
    expect(landHeight(g, land, 0, 1.7)).toBeCloseTo(-0.75, 5);
    // Move Y shifts the land up and Move X / Z slide it
    const moved = landOf({ width: 6, height: 1.5, moveX: 2, moveY: 1, moveZ: -1 });
    expect(landHeight(g, moved, -1, -1)).toBeCloseTo(-1.5 + 1, 5);
  });
  it('row 0 of the grid is the far (+z) edge', () => {
    const n = 5;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = j === 0 ? 1 : 0;
    const g = gridFrom(n, h);
    expect(landHeight(g, land, 0, 3)).toBeCloseTo(0, 5);
    expect(landHeight(g, land, 0, -3)).toBeCloseTo(-1.5, 5);
    expect(landUV(land, 0, 3)[1]).toBeCloseTo(0, 6);
  });
  it('is bilinear between grid points', () => {
    const g = gridFrom(2, [0, 1, 0, 1]);
    expect(gridHeight(g, 0.25, 0.5)).toBeCloseTo(0.25, 6);
  });
});

describe('terrain mesh', () => {
  it('has (detail+1)^2 vertices, 2 detail^2 triangles, the land bounds and up-facing normals', () => {
    const m = buildTerrainMesh(ramp(), land, { detail: 16, look: 'natural', picture: false });
    expect(m.vertexCount).toBe(17 * 17);
    expect(m.triangleCount).toBe(2 * 16 * 16);
    expect(m.bounds.min[0]).toBeCloseTo(-3, 5);
    expect(m.bounds.max[0]).toBeCloseTo(3, 5);
    expect(m.bounds.min[2]).toBeCloseTo(-3, 5);
    expect(m.bounds.min[1]).toBeCloseTo(-1.5, 5);
    expect(m.bounds.max[1]).toBeCloseTo(0, 5);
    for (let k = 0; k < m.vertexCount; k++) expect(m.normals[k * 3 + 1]).toBeGreaterThan(0);
    // the ramp climbs toward +x: its normals lean toward -x
    expect(m.normals[8 * 3]).toBeLessThan(0);
    // uv: v = 0 at the far edge (first row, +z)
    expect(m.uvs[1]).toBe(0);
    expect(m.positions[2]).toBeCloseTo(3, 5);
  });
  it('vertex heights equal landHeight, and a draped picture leaves the colours white', () => {
    const g = ramp();
    const m = buildTerrainMesh(g, land, { detail: 8, look: 'natural', picture: true });
    for (let k = 0; k < m.vertexCount; k += 7) expect(m.positions[k * 3 + 1]).toBeCloseTo(landHeight(g, land, m.positions[k * 3], m.positions[k * 3 + 2]), 4);
    expect(m.colors[0]).toBe(255);
    expect(m.hasColors).toBe(false);
  });
  it('automatic colours: green low, white high, rock where steep', () => {
    const g = ramp();
    const m = buildTerrainMesh(g, landOf({ width: 6, height: 1.5, moveX: 0, moveY: 0, moveZ: 0 }), { detail: 16, look: 'natural', picture: false });
    const col = (i: number) => [m.colors[i * 4], m.colors[i * 4 + 1], m.colors[i * 4 + 2]];
    const low = col(8 * 17 + 0);
    const high = col(8 * 17 + 16);
    expect(low[1]).toBeGreaterThan(low[0]);
    expect(high[0]).toBeGreaterThan(200);
  });
  it('the same inputs give the same mesh object (kept)', () => {
    const g = ramp();
    expect(buildTerrainMesh(g, land, { detail: 8, look: 'natural', picture: false })).toBe(buildTerrainMesh(g, land, { detail: 8, look: 'natural', picture: false }));
  });
});

describe('placement', () => {
  const plants = plantsOf([{ parts: [part()] }]);
  it('is deterministic, and a new seed gives a new forest', () => {
    const a = placeCopies(flat(), land, null, plants, spec());
    const b = placeCopies(flat(), land, null, plants, spec());
    const c = placeCopies(flat(), land, null, plants, spec({ seed: 2 }));
    expect(a.placements).toEqual(b.placements);
    expect(a.placements[0].x).not.toBe(c.placements[0].x);
    expect(a.placements).toHaveLength(50);
  });
  it('stands every copy on the ground, inside the land', () => {
    const g = ramp();
    const { placements } = placeCopies(g, land, null, plants, spec({ sink: 0.1 }));
    for (const p of placements) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(3);
      expect(p.y).toBeCloseTo(landHeight(g, land, p.x, p.z) - 0.1, 5);
    }
  });
  it('only grows where the mask is white (grey is sparser)', () => {
    // white on the right half (u > 0.5) only
    const n = 16;
    const v = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[j * n + i] = i >= n / 2 ? 1 : 0;
    const mask: MaskGrid = { size: n, v };
    const { placements } = placeCopies(flat(), land, mask, plants, spec({ count: 200 }));
    expect(placements.length).toBeGreaterThan(100);
    for (const p of placements) expect(p.x).toBeGreaterThan(-0.4);
    expect(maskAt(mask, 1, 0.5)).toBe(1);
    expect(maskAt(mask, 0, 0.5)).toBe(0);
    const grey: MaskGrid = { size: 2, v: new Float32Array(4).fill(0.25) };
    const g1 = placeCopies(flat(), land, grey, plants, spec({ count: 100, spacing: 0 }));
    expect(g1.placements).toHaveLength(100); // keeps trying until it has them
  });
  it('keeps the minimum distance, and plants fewer when the land is full', () => {
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 100, spacing: 0.5 }));
    for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
      expect(Math.hypot(placements[i].x - placements[j].x, placements[i].z - placements[j].z)).toBeGreaterThanOrEqual(0.5 - 1e-9);
    }
    const full = placeCopies(flat(), land, null, plants, spec({ count: 500, spacing: 2 }));
    expect(full.placements.length).toBeLessThan(40);
    expect(full.placements.length).toBeGreaterThan(3);
  });
  it('keeps off steep ground', () => {
    // a ramp rising 1.5 over 6 units on the steep half only
    const n = 33;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = i < 16 ? 0 : Math.min(1, ((i - 16) / 2) * 1);
    const g = gridFrom(n, h);
    const steep = placeCopies(g, land, null, plants, spec({ count: 100, maxSlope: 20 }));
    const all = placeCopies(g, land, null, plants, spec({ count: 100, maxSlope: 90 }));
    // no copy stands in the steep band (x between 0 and about 0.4)
    for (const p of steep.placements) expect(p.x < -0.1 || p.x > 0.45, `x=${p.x} ny=${p.normal[1]}`).toBe(true);
    expect(all.placements.some((p) => p.x > 0.05 && p.x < 0.5)).toBe(true);
  });
  it('size variation spreads the scale around Size', () => {
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 200, size: 2, sizeVar: 0.5 }));
    const s = placements.map((p) => p.scale);
    expect(Math.min(...s)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...s)).toBeLessThanOrEqual(3);
    expect(Math.max(...s) - Math.min(...s)).toBeGreaterThan(1);
    const same = placeCopies(flat(), land, null, plants, spec({ sizeVar: 0 })).placements.map((p) => p.scale);
    expect(new Set(same).size).toBe(1);
    const noTurn = placeCopies(flat(), land, null, plants, spec({ randomTurn: false })).placements;
    expect(noTurn.every((p) => p.yaw === 0)).toBe(true);
  });
});

describe('which model each copy is', () => {
  it('one plant per variant number; parts without numbers are one plant; each copy picks ONE variant', () => {
    const wire = { parts: [part(0), part(0), part(1), part(2)] };
    const plants = plantsOf([wire]);
    expect(plants.map((p) => [p.wire, p.variant, p.parts.length])).toEqual([[0, 0, 2], [0, 1, 1], [0, 2, 1]]);
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 300 }));
    expect(new Set(placements.map((p) => p.plant))).toEqual(new Set([0, 1, 2]));
    const parts = copiesOf(placements, plants, 0, 0);
    // a variant-0 copy adds 2 parts, the others 1 each
    const expected = placements.reduce((s, p) => s + plants[p.plant].parts.length, 0);
    expect(parts).toHaveLength(expected);
    expect(parts.every((q) => q.variant === undefined)).toBe(true);
  });
  it('several wires: each copy picks one wire at random', () => {
    const plants = plantsOf([{ parts: [part()] }, { parts: [part(), part()] }, null]);
    expect(plants.map((p) => p.wire)).toEqual([0, 1]);
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 200 }));
    const from1 = placements.filter((p) => plants[p.plant].wire === 1).length;
    expect(from1).toBeGreaterThan(50);
    expect(from1).toBeLessThan(150);
    // weights favour a wire
    const heavy = placeCopies(flat(), land, null, plants, spec({ count: 200 }), [0, 1]);
    expect(heavy.placements.every((p) => plants[p.plant].wire === 1)).toBe(true);
  });
  it('copies reuse the source mesh object; only the matrix differs', () => {
    const plants = plantsOf([{ parts: [part()] }]);
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 5 }));
    const parts = copiesOf(placements, plants, 0, 0);
    for (const q of parts) expect(q.mesh).toBe(plants[0].parts[0].mesh);
    expect(parts[0].matrix).not.toEqual(parts[1].matrix);
  });
  it('colour variety changes the tint, 0 leaves the parts alone', () => {
    const plants = plantsOf([{ parts: [part()] }]);
    const { placements } = placeCopies(flat(), land, null, plants, spec({ count: 5, colorVar: 0.5 }));
    const varied = copiesOf(placements, plants, 0, 0.5);
    expect(varied[0].tint!.mode).toBe('tint');
    expect(varied[0].tint!.color).not.toEqual(varied[1].tint!.color);
    expect(copiesOf(placements, plants, 0, 0)[0].tint).toEqual(plants[0].parts[0].tint);
  });
});

describe('the matrix that stands a copy', () => {
  it('puts the foot of the model at the spot, scaled', () => {
    const plants = plantsOf([{ parts: [part(undefined, 2)] }]); // the model hangs 2 above its own origin
    const pl = { x: 1, y: -1, z: 2, scale: 2, yaw: 1.2, normal: [0, 1, 0] as [number, number, number], plant: 0, tint: [1, 1, 1] as [number, number, number] };
    const M = placementMatrix(pl, plants[0], 0);
    const q = mulMat(M, plants[0].parts[0].matrix);
    // the foot (base at x 0, y 2, z 0 of the part) lands on the spot
    const b = plants[0].base;
    const w = [0, 1, 2].map((r) => M[r] * b[0] + M[4 + r] * b[1] + M[8 + r] * b[2] + M[12 + r]);
    expect(w[0]).toBeCloseTo(1, 5);
    expect(w[1]).toBeCloseTo(-1, 5);
    expect(w[2]).toBeCloseTo(2, 5);
    expect(q).toHaveLength(16);
    // uniform scale 2
    expect(Math.hypot(M[0], M[1], M[2])).toBeCloseTo(2, 5);
  });
  it('lean tips the model toward the ground normal', () => {
    const plants = plantsOf([{ parts: [part()] }]);
    const n: [number, number, number] = [Math.sin(0.5), Math.cos(0.5), 0];
    const pl = { x: 0, y: 0, z: 0, scale: 1, yaw: 0, normal: n, plant: 0, tint: [1, 1, 1] as [number, number, number] };
    const up = (M: number[]) => [M[4], M[5], M[6]];
    expect(up(placementMatrix(pl, plants[0], 0))[1]).toBeCloseTo(1, 6);
    const full = up(placementMatrix(pl, plants[0], 1));
    expect(full[0]).toBeCloseTo(n[0], 5);
    expect(full[1]).toBeCloseTo(n[1], 5);
  });
  it('the random generator is stable', () => {
    expect(rng(5)()).toBe(rng(5)());
    expect(rng(5)()).not.toBe(rng(6)());
  });
});
