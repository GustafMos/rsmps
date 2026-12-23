/** "Texture placed by: Fit to pieces": the UVs lib/mesh-pieces.ts lays, as a mason would, and what displacement makes of them. */
import { beforeAll, describe, expect, it } from 'vitest';
import { EDGE_TRIM, pieceMesh, pieceParts, type Fit } from './mesh-pieces';
import { displaceMesh, type HeightData } from './mesh-displace';
import { toParsedModel } from './mesh-edit';
import { loadBooleans, runRecipe } from './recipe';
import { physPlaceCode, PHYS_DEFAULTS } from './gen-physical';
import type { ParsedModel } from './gen-model';
import type { MaterialValue, ModelPart } from '../types';

beforeAll(() => loadBooleans());

type V3 = [number, number, number];
const mesh = (text: string, flat = true): ParsedModel => toParsedModel(runRecipe(text).mesh, { smooth: 0, flat });
/** Four bricks across, twelve courses up, one copy 1 unit wide: a brick 0.25 x 0.0833. */
const BRICK: Fit = { across: 4, up: 12, tile: 1, variant: 0 };
const fitted = (text: string, fit: Partial<Fit> = {}, flat = true) => pieceMesh(mesh(text, flat), [1, 1, 1], { ...BRICK, ...fit });
const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Every triangle's corners: position, half bricks to the right, courses up (both as laid, whole bricks and course pairs apart). */
function faces(m: ParsedModel, fit: Fit = BRICK) {
  return Array.from({ length: m.indices.length / 3 }, (_, t) => {
    const ids = [0, 1, 2].map((k) => m.indices[t * 3 + k]);
    const p = ids.map((v) => [0, 1, 2].map((r) => m.positions[v * 3 + r]) as V3);
    const n = [0, 1, 2].map((r) => m.normals[ids[0] * 3 + r]) as V3;
    return { p, n, along: ids.map((v) => m.uvs[v * 2] * 2 * fit.across), high: ids.map((v) => 0.5 - m.uvs[v * 2 + 1] * fit.up) };
  });
}
type Face = ReturnType<typeof faces>[number];
const sides = (all: Face[]) => all.filter((f) => Math.abs(f.n[1]) < 0.5);
const span = (values: number[]) => Math.max(...values) - Math.min(...values);

/** The corners of the side faces standing at x, z, per face direction: (along, high at y). */
function atEdge(all: Face[], x: number, z: number) {
  const out = new Map<string, Map<number, [number, number]>>();
  for (const f of sides(all)) {
    f.p.forEach((q, k) => {
      if (Math.abs(q[0] - x) > 1e-5 || Math.abs(q[2] - z) > 1e-5) return;
      const key = f.n.map(Math.round).join();
      if (!out.has(key)) out.set(key, new Map());
      out.get(key)!.set(Math.round(q[1] * 1000), [f.along[k], f.high[k]]);
    });
  }
  return [...out.values()];
}

describe('Fit to pieces: the UVs', () => {
  const wall = 'box 1.6 0.8 0.2';

  it('courses start at the bottom edge and end at the top, a whole number of them', () => {
    for (const f of sides(faces(fitted(wall)))) {
      f.p.forEach((q, k) => {
        // 0.8 of 1/12 courses is 9.6: ten, stretched; half a joint is left off at both edges
        const course = EDGE_TRIM + (10 - 2 * EDGE_TRIM) * ((q[1] + 0.4) / 0.8);
        expect(mod(f.high[k] - course + 1, 2)).toBeCloseTo(1, 3);
      });
    }
  });

  it('each side is a whole number of half bricks wide, corners a quarter brick off the joints, the pattern unbroken round them', () => {
    const all = faces(fitted(wall));
    const wide = new Map<string, number[]>();
    for (const f of sides(all)) {
      const key = f.n.map(Math.round).join();
      wide.set(key, [...(wide.get(key) ?? []), ...f.along]);
    }
    expect([...wide.values()].map((v) => Math.round(span(v) * 1e4) / 1e4).sort((a, b) => a - b)).toEqual([2, 2, 13, 13]);
    let seams = 0;
    for (const x of [-0.8, 0.8]) {
      for (const z of [-0.1, 0.1]) {
        const [one, other] = atEdge(all, x, z);
        for (const [y, [along, high]] of one) {
          const [along2, high2] = other.get(y)!;
          // joints are at whole half bricks: the corner sits half a one (a quarter brick) from them
          expect(mod(along, 1)).toBeCloseTo(0.5, 3);
          expect(mod(along2, 1)).toBeCloseTo(0.5, 3);
          expect(high2).toBeCloseTo(high, 4);
          if (Math.abs(along - along2) > 1e-3) {
            seams++;
            // the one seam: a whole number of bricks on, at a back corner
            expect(z).toBeCloseTo(0.1, 5);
            expect(mod(Math.abs(along - along2) + 1, 2)).toBeCloseTo(1, 3);
          }
        }
      }
    }
    expect(seams).toBe(2); // one edge, bottom and top
  });

  it('seen from outside the picture reads left to right and upright on every face', () => {
    for (const f of faces(fitted(wall))) {
      const e = (i: number) => [0, 1, 2].map((r) => f.p[i][r] - f.p[0][r]) as V3;
      const [a, b] = [e(1), e(2)];
      const [du1, du2] = [f.along[1] - f.along[0], f.along[2] - f.along[0]];
      const [dv1, dv2] = [f.high[1] - f.high[0], f.high[2] - f.high[0]];
      // (the sign of the UV area against that of the face seen along its normal)
      const turn = (a[1] * b[2] - a[2] * b[1]) * f.n[0] + (a[2] * b[0] - a[0] * b[2]) * f.n[1] + (a[0] * b[1] - a[1] * b[0]) * f.n[2];
      expect(Math.sign(du1 * dv2 - du2 * dv1) * Math.sign(turn)).toBe(-1);
    }
  });

  it('a piece lower than a course shows one course of long stones; top faces take whole courses along the longer side', () => {
    const m = faces(fitted('box 0.5 0.04 0.2'));
    for (const f of sides(m)) for (const high of f.high) expect([EDGE_TRIM, 1 - EDGE_TRIM].some((h) => Math.abs(mod(high - h + 1, 2) - 1) < 1e-3)).toBe(true);
    // long in z: the picture's left to right runs along z
    const top = faces(fitted('box 0.3 0.1 1')).filter((f) => f.n[1] > 0.9);
    const along = top.flatMap((f) => f.along);
    expect(span(along)).toBeCloseTo(8, 4);
    for (const f of top) f.p.forEach((q, k) => expect(mod(f.along[k] - (0.5 + 8 * (q[2] + 0.5)) + 1, 2)).toBeCloseTo(1, 3));
    expect(span(top.flatMap((f) => f.high))).toBeCloseTo(4 - 2 * EDGE_TRIM, 4);
  });

  it('a turned piece is laid along its own edges', () => {
    for (const rot of ['rot 0 30 0', 'rot 0 0 20', 'rot 0 90 0']) {
      const all = faces(fitted(`box 1 0.5 0.25 | ${rot}`));
      const flat = all.filter((f) => Math.abs(f.n[1]) < 0.7);
      for (const f of flat) {
        expect(f.along.every((a) => Math.abs(mod(a, 1) - 0.5) < 1e-3)).toBe(true);
        expect(f.high.every((h) => [EDGE_TRIM, 6 - EDGE_TRIM].some((e) => Math.abs(mod(h - e + 1, 2) - 1) < 1e-3))).toBe(true);
      }
    }
  });

  it('a round piece goes round in whole bricks, without a jump but at the back', () => {
    const m = faces(fitted('cyl 0.2 0.5'));
    const round = sides(m);
    for (const f of round) expect(span(f.along)).toBeLessThan(2);
    // 2 pi 0.2 / 0.25 bricks = 5.03: five bricks
    expect(span(round.flatMap((f) => f.along))).toBeCloseTo(10, 0);
  });

  it('separate pieces are shifted apart by whole bricks and pairs of courses, the same every time', () => {
    const two = 'box 1 0.5 0.2 | add (box 1 0.5 0.2 | at 0 1 0)';
    const all = faces(fitted(two));
    const front = (above: boolean) => all.filter((f) => f.n[2] < -0.9 && f.p[0][1] > 0.5 === above);
    const start = (above: boolean) => [Math.min(...front(above).flatMap((f) => f.along)), Math.min(...front(above).flatMap((f) => f.high))];
    const [a, b] = [start(false), start(true)];
    expect(a).not.toEqual(b);
    expect(mod(a[0] - b[0] + 1, 2)).toBeCloseTo(1, 3);
    expect(mod(a[1] - b[1] + 1, 2)).toBeCloseTo(1, 3);
    expect(Array.from(fitted(two).uvs)).toEqual(Array.from(fitted(two).uvs));
  });
});

const M = (sx = 1, sy = 1, sz = 1) => [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1];
const material = (more: Record<string, unknown> = {}, d = [1, 0, 0, 0]): MaterialValue =>
  ({ kind: 'material', model: 'physical', phys: { ...PHYS_DEFAULTS, mapGrain: 'x', mapPlace: 'fit', mapTiles: [4, 12], ...more }, d, maps: {} }) as unknown as MaterialValue;

describe('Fit to pieces: the parts', () => {
  it('lays the mesh by the size the part is drawn at and switches the Material to its UVs', () => {
    const box = mesh('box 1 1 1');
    const part: ModelPart = { mesh: box, matrix: M(1.6, 0.8, 0.2), material: material({ mapTurn: 90 }) };
    const [out] = pieceParts([part]);
    expect(out.material!.phys!.mapPlace).toBe('uv');
    expect(out.material!.phys!.mapTurn).toBe(0);
    expect(out.material!.d).toEqual([0.5, 0, 0, 0]);
    const wide = faces(out.mesh).filter((f) => f.n[2] < -0.9);
    expect(span(wide.flatMap((f) => f.along))).toBeCloseTo(13, 4);
    expect(pieceParts([part])[0].mesh).toBe(out.mesh);
    // Object sized: the copy grows with the part
    const own = pieceParts([{ mesh: box, matrix: M(1.6, 0.8, 0.2), material: material({ mapFrame: 'object' }) }])[0];
    expect(span(faces(own.mesh).filter((f) => f.n[2] < -0.9).flatMap((f) => f.along))).toBeCloseTo(8, 4);
  });

  it('layers follow the same UVs; one with copies of another size keeps its size', () => {
    const host = { ...material(), layers: [{ material: material({}, [2, 0, 0, 0]) }] } as MaterialValue;
    const [out] = pieceParts([{ mesh: mesh('box 1 1 1'), matrix: M(), material: host }]);
    expect(out.material!.d[0]).toBe(0.5);
    expect(out.material!.layers![0].material.d).toEqual([1, 0.5, 0.5, 0]);
  });

  it('leaves other placements alone, so saved projects look as they did; where it cannot be laid it reads as Wrapped box', () => {
    const parts: ModelPart[] = [{ mesh: mesh('box 1 1 1'), matrix: M(), material: material({ mapPlace: 'wrap' }) }];
    expect(pieceParts(parts)).toBe(parts);
    expect(physPlaceCode({ ...PHYS_DEFAULTS, mapPlace: 'fit' })).toBe(physPlaceCode({ ...PHYS_DEFAULTS, mapPlace: 'wrap' }));
  });
});

describe('Fit to pieces: displacement', () => {
  const SIZE = 256;
  // the bricks of Texture Tiles as a height: joints low
  const height: HeightData = (() => {
    const data = new Float32Array(SIZE * SIZE);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const v = mod(((j + 0.5) / SIZE) * 12 + 0.5, 12), u = ((i + 0.5) / SIZE) * 4 + 0.5 + (Math.floor(v) % 2) / 2;
        data[j * SIZE + i] = mod(v, 1) < 0.14 || mod(u, 1) < 0.05 ? -0.012 : 0.008;
      }
    }
    return { data, width: SIZE, height: SIZE, min: -0.012, max: 0.008 };
  })();

  it('stays watertight, with and without Worn edges', () => {
    for (const round of [0, 0.012]) {
      for (const text of ['box 1.6 0.8 0.2', 'box 0.5 0.04 0.2', 'cyl 0.2 0.5']) {
        const src = fitted(text);
        const out = displaceMesh(src, height, { mode: 'both', scale: 0.5, offset: [0, 0], turn: 0, place: 'uv', grain: 'x', frame: 'scene', size: [1, 1, 1], round }, { budget: 40_000, tolerance: 1 / 250 });
        const point = (v: number) => [0, 1, 2].map((r) => out.positions[v * 3 + r].toFixed(5)).join();
        const uses = new Map<string, number>();
        for (let t = 0; t < out.indices.length; t += 3) {
          for (let k = 0; k < 3; k++) {
            const a = point(out.indices[t + k]), b = point(out.indices[t + ((k + 1) % 3)]);
            if (a === b) continue;
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            uses.set(key, (uses.get(key) ?? 0) + 1);
          }
        }
        expect([...uses.values()].filter((n) => n !== 2), `${text} ${round}`).toEqual([]);
      }
    }
  });
});
