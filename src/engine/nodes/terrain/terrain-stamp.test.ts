import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import { stampPlacement } from '../../lib/terrain-stamp';
import type { ModelPart, ModelValue, TerrainValue } from '../../types';
import type { ParsedModel } from '../../lib/gen-model';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

/** A unit cube, 0..1 on every side, as a one-part model moved by `move` (scene units). */
function cube(move: [number, number, number] = [0, 0, 0]): ModelValue {
  const v: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < 8; i++) v.push(i & 1, (i >> 1) & 1, (i >> 2) & 1);
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6]]) idx.push(a, b, c, a, c, d);
  const mesh = {
    positions: new Float32Array(v), normals: new Float32Array(24), uvs: new Float32Array(16), colors: new Uint8Array(32).fill(255),
    indices: new Uint32Array(idx), groups: [{ start: 0, count: idx.length, material: -1 }], materials: [],
    bounds: { min: [0, 0, 0], max: [1, 1, 1] }, vertexCount: 8, triangleCount: 12, hasUVs: false, hasColors: false, notes: [],
  } as unknown as ParsedModel;
  const part: ModelPart = { mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, move[0], move[1], move[2], 1] };
  return { kind: 'model', parts: [part] };
}
const flat = async () => {
  // a flat land (0.1): the node's own flat land, with an empty model stamped
  const t = await H();
  return (await t.run('terrain-stamp', { size: 0.2 }, { model: { kind: 'model', parts: [] } as never })).terrain as TerrainValue;
};
const stamp = async (params: Record<string, unknown>, inputs: Record<string, unknown> = {}) =>
  (await (await H()).run('terrain-stamp', params, inputs as never)).terrain as TerrainValue;

it('a cube raises a flat land to the cube height inside its footprint and nowhere else', async () => {
  const t = await H();
  const land = await flat();
  const base = await readHeights(t, land);
  expect(base.max - base.min).toBeLessThan(1e-3);
  // cube 0.3 of a tile wide: 4 * 0.3 = 1.2 tall, its lowest point at 0.05 above the flat land (height offset)
  const out = await stamp({ size: 0.3, heightOffset: 0.05, blend: 0 }, { terrain: land, model: cube() });
  const h = await readHeights(t, out);
  const n = h.size;
  const mid = h.at(n / 2, n / 2);
  expect(mid).toBeCloseTo(0.05 + 1.2, 1);
  expect(h.at(n * 0.1, n * 0.1)).toBeCloseTo(base.at(0, 0), 3);
  expect(h.at(n * 0.9, n * 0.5)).toBeCloseTo(base.at(0, 0), 3);
  // footprint: 0.3 of the tile wide, in the middle
  let inside = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (h.at(x, y) > base.at(0, 0) + 0.5) inside++;
  expect(inside / (n * n)).toBeGreaterThan(0.08);
  expect(inside / (n * n)).toBeLessThan(0.1);
});

it('Position moves the footprint, Carve only lowers, Replace sets the land', async () => {
  const t = await H();
  const land = await flat();
  const lifted = await stamp({ size: 0.2, x: 0.3, blend: 0 }, { terrain: land, model: cube() });
  const h = await readHeights(t, lifted);
  const n = h.size;
  expect(h.at(n * 0.8, n / 2)).toBeGreaterThan(0.5);
  expect(h.at(n * 0.5, n / 2)).toBeLessThan(0.2);
  // carve: the cube is lowered below the land (offset -1): digs a hole of the cube's underside
  const carved = await readHeights(t, await stamp({ size: 0.2, heightOffset: -1, join: 'carve', blend: 0 }, { terrain: land, model: cube() }));
  expect(carved.min).toBeCloseTo(-0.2, 1); // top of a 0.8 tall cube lifted to -1
  expect(carved.max).toBeLessThanOrEqual(0.1 + 1e-3);
  // a raise-only stamp placed below the land changes nothing
  const none = await readHeights(t, await stamp({ size: 0.2, heightOffset: -3, blend: 0 }, { terrain: land, model: cube() }));
  expect(none.max).toBeLessThanOrEqual(0.1 + 1e-3);
  const rep = await readHeights(t, await stamp({ size: 0.2, heightOffset: -1, join: 'replace', blend: 0 }, { terrain: land, model: cube() }));
  expect(rep.at(n / 2, n / 2)).toBeCloseTo(-0.2, 1);
});

it('Edge blend makes the edge gentler', async () => {
  const t = await H();
  const land = await flat();
  const step = async (blend: number) => {
    const h = await readHeights(t, await stamp({ size: 0.3, blend }, { terrain: land, model: cube() }));
    let worst = 0;
    for (let x = 1; x < h.size; x++) worst = Math.max(worst, Math.abs(h.at(x, h.size / 2) - h.at(x - 1, h.size / 2)));
    return worst;
  };
  const hard = await step(0);
  const soft = await step(1);
  expect(hard).toBeGreaterThan(0.5);
  expect(soft).toBeLessThan(hard * 0.4);
});

it('shows a rock with nothing wired, and the stamp placement follows the model', async () => {
  const t = await H();
  const out = await stamp({});
  const h = await readHeights(t, out);
  expect(h.max).toBeGreaterThan(h.min + 0.3);
  // the cache key of a model is its parts, so a moved model is a different input: placement and the picture both change
  const a = stampPlacement(cube().parts, { x: 0, z: 0, turn: 0, size: 0.3, heightOffset: 0, side: 'top' })!;
  const b = stampPlacement(cube([2, 0, 0]).parts, { x: 0, z: 0, turn: 0, size: 0.3, heightOffset: 0, side: 'top' })!;
  expect(a.matrices[0]).toEqual(b.matrices[0]); // centred on its own middle: the same stamp wherever the model stands
  const c = stampPlacement(cube().parts, { x: 0.2, z: 0, turn: 0, size: 0.3, heightOffset: 0, side: 'top' })!;
  expect(c.matrices[0]).not.toEqual(a.matrices[0]);
  const m1 = await readHeights(t, await stamp({ size: 0.2, blend: 0 }, { terrain: await flat(), model: cube() }));
  const m2 = await readHeights(t, await stamp({ size: 0.2, blend: 0, x: 0.25 }, { terrain: await flat(), model: cube() }));
  expect(m1.at(m1.size / 2, m1.size / 2)).not.toBeCloseTo(m2.at(m1.size / 2, m1.size / 2), 1);
});
