import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultParams } from '../../engine';
import { createGraph } from '../../graph';
import { paintPart, parsePalette, picks, type PaletteLine } from '../../lib/array-palette';
import { layoutSpots, parseList, placeCopies, type ArrayParams, type ShapeBox } from '../../lib/array-layout';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { surfaceHeight } from '../../lib/surface-height';
import { turn4 } from '../../lib/place-parts';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelPart, ModelValue, NodeInstance } from '../../types';
import array from './model-array.node';

const params = (p: Partial<ArrayParams> = {}): ArrayParams => ({
  layout: 'row', count: 3, gridX: 2, gridY: 1, gridZ: 2, spacingX: 2, spacingY: 2, spacingZ: 3, radius: 2, startAngle: 0, endAngle: 360, faceOutward: true,
  areaWidth: 10, areaDepth: 10, minDistance: 1, list: '[[1, 2, 3, 90, 2], [0, 0, 0]]', turnVariety: 0, sizeVariety: 0, colorVariety: 0, seed: 1,
  order: 'turn', lean: 0, steepest: 90, lowest: -1000, highest: 1000, sink: 0, ...p,
});
const box: ShapeBox = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] };

describe('model-array layouts', () => {
  it('row, grid, ring and list', () => {
    expect(layoutSpots(params()).map((s) => s.pos[0])).toEqual([-2, 0, 2]);
    expect(layoutSpots(params({ layout: 'grid' })).map((s) => [s.pos[0], s.pos[2]])).toEqual([[-1, -1.5], [1, -1.5], [-1, 1.5], [1, 1.5]]);
    const ring = layoutSpots(params({ layout: 'ring', count: 4 }));
    expect(ring.map((s) => s.turn)).toEqual([0, 90, 180, 270]);
    expect(ring[1].pos[0]).toBeCloseTo(2);
    expect(layoutSpots(params({ layout: 'ring', count: 3, endAngle: 180 })).map((s) => s.turn)).toEqual([0, 90, 180]);
    expect(layoutSpots(params({ layout: 'list' }))).toEqual([{ pos: [1, 2, 3], turn: 90, size: 2 }, { pos: [0, 0, 0], turn: 0, size: 1 }]);
    expect(parseList('[[1, 2]]')).toBeNull();
    expect(parseList('nope')).toBeNull();
  });

  it('scatter keeps its distance and follows the seed', () => {
    const p = params({ layout: 'scatter', count: 40 });
    const a = layoutSpots(p);
    expect(a.length).toBe(40);
    for (let i = 0; i < a.length; i++) for (let k = i + 1; k < a.length; k++) expect(Math.hypot(a[i].pos[0] - a[k].pos[0], a[i].pos[2] - a[k].pos[2])).toBeGreaterThanOrEqual(1);
    expect(layoutSpots(p)).toEqual(a);
    expect(layoutSpots({ ...p, seed: 2 })).not.toEqual(a);
  });

  it('variety of one kind does not reshuffle another; shapes go in turn', () => {
    const a = placeCopies(params({ turnVariety: 1 }), [box], null);
    const b = placeCopies(params({ turnVariety: 1, colorVariety: 1 }), [box], null);
    expect(b.map((c) => c.matrix)).toEqual(a.map((c) => c.matrix));
    expect(b[0].vary).not.toEqual(b[1].vary);
    expect(a[0].vary).toBeNull();
    expect(placeCopies(params(), [box, box], null).map((c) => c.shape)).toEqual([0, 1, 0]);
  });
});

describe('model-array on a surface', () => {
  // a plane 1.9 x 1.9 tilted 30 degrees about z, five times the size: a ramp going up toward +x
  const ramp = () => {
    const m = turn4(0, 0, 30);
    for (let i = 0; i < 12; i++) m[i] *= 5;
    return [{ mesh: primitiveMesh('plane')!, matrix: m }];
  };
  const slope = Math.tan(Math.PI / 6);

  it('stands every copy on the highest point under it, leans with it and leaves out what has nothing under it', () => {
    const ground = surfaceHeight(ramp());
    // (the plane primitive is a slab 0.008 thick: its top is that much above the ramp)
    const top = 2 * slope + (0.004 * 5) / Math.cos(Math.PI / 6);
    expect(ground(2, 0)!.y).toBeCloseTo(top, 3);
    expect(ground(20, 0)).toBeNull();
    const list = '[[-2, 9, 0], [2, 9, 0], [20, 0, 0]]';
    const made = placeCopies(params({ layout: 'list', list, sink: 0.1 }), [box], ground);
    expect(made.length).toBe(2);
    // the copy's lowest point (its local 0,-0.5,0) is on the ground, sunk a little
    const foot = (m: number[]) => [m[12] - 0.5 * m[4], m[13] - 0.5 * m[5], m[14] - 0.5 * m[6]];
    expect(foot(made[1].matrix)[1]).toBeCloseTo(top - 0.1, 3);
    expect(made[1].matrix[4]).toBeCloseTo(0);
    const leant = placeCopies(params({ layout: 'list', list, lean: 1 }), [box], ground);
    expect(leant[1].matrix[4]).toBeCloseTo(-Math.sin(Math.PI / 6), 4);
    expect(leant[1].matrix[5]).toBeCloseTo(Math.cos(Math.PI / 6), 4);
    expect(foot(leant[1].matrix)[1]).toBeCloseTo(top, 3);
    expect(placeCopies(params({ layout: 'list', list, steepest: 20 }), [box], ground)).toHaveLength(0);
    expect(placeCopies(params({ layout: 'list', list, lowest: 0 }), [box], ground)).toHaveLength(1);
  });
});

const node = (id: string, type: string, p: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params: p });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => {
  const base = createGraph('t');
  return { ...base, project: { ...base.project, width: 128, height: 64, loop: false }, nodes, edges };
};

describe('model-array: the node', () => {
  const slow = rtLimits.tooSlowTileMs;
  beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
  afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });

  it('shows a row of cubes with nothing wired, and says so', async () => {
    const t = await harness();
    const g = doc([node('a', 'model-array')], []);
    const m = (await t.evalGraph(g, 'a', { port: 'model' })) as ModelValue;
    expect(m.parts).toHaveLength(5);
    const px = await t.pixels((await t.evalGraph(g, 'a', { port: 'image' })) as ImageValue);
    expect(px.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    expect(array.summary!({ layout: 'row', count: 5 } as never, new Set())).toMatch(/wire a 3D Model/);
  });

  it('copies share the mesh; several models are taken in turn', async () => {
    const t = await harness();
    const g = doc(
      [node('c', 'object-3d', { shape: 'cube' }), node('s', 'object-3d', { shape: 'sphere' }), node('a', 'model-array', { layout: 'grid' })],
      [wire(1, 'c', 'model', 'a', 'model'), wire(2, 's', 'model', 'a', 'model')],
    );
    const m = (await t.evalGraph(g, 'a', { port: 'model' })) as ModelValue;
    expect(m.parts).toHaveLength(16);
    expect(new Set(m.parts.map((q) => q.mesh)).size).toBe(2);
    expect(m.parts[0].mesh).not.toBe(m.parts[1].mesh);
  });

  for (const raytraced of [false, true]) {
    it(`Color variety shades each copy and keeps the Material (${raytraced ? 'raytraced' : 'normal'})`, { timeout: 300_000 }, async () => {
      const t = await harness();
      const shot = async (colorVariety: number) => {
        const g = doc(
          [
            node('m', 'material', { baseColor: [0.8, 0.1, 0.1, 1] }),
            node('c', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, spinY: 0 }),
            node('a', 'model-array', { count: 4, colorVariety }),
            node('s', 'scene-3d', raytraced ? { raytraced: true, rtViewSamples: 8, rtRenderSamples: 8 } : {}),
          ],
          [wire(1, 'm', 'material', 'c', 'material'), wire(2, 'c', 'model', 'a', 'model'), wire(3, 'a', 'model', 's', 'models')],
        );
        const img = (await t.evalGraph(g, 's', { port: 'image', quality: 'final' })) as ImageValue;
        return t.pixels(img);
      };
      const plain = await shot(0);
      const varied = await shot(1);
      // the mean colour of each copy: the runs of columns that have something lit in them, left to right
      const means = (px: typeof plain) => {
        const runs: number[][] = [];
        let open = false;
        for (let x = 0; x < px.width; x++) {
          const sum = [0, 0, 0, 0];
          for (let y = 0; y < px.height; y++) {
            const c = px.at(x, y);
            if (c[0] > 30) { for (let k = 0; k < 3; k++) sum[k] += c[k]; sum[3]++; }
          }
          if (sum[3] > 2) {
            if (!open) runs.push([0, 0, 0, 0]);
            sum.forEach((v, k) => (runs[runs.length - 1][k] += v));
          }
          open = sum[3] > 2;
        }
        return runs.map((r) => [r[0] / r[3], r[1] / r[3], r[2] / r[3]]);
      };
      const a = means(plain), b = means(varied);
      expect(a).toHaveLength(4);
      expect(b).toHaveLength(4);
      for (const c of b) expect(c[0]).toBeGreaterThan(c[1] * 1.5); // still the red Material
      const moved = b.map((c, i) => c[0] - a[i][0]);
      expect(Math.max(...moved) - Math.min(...moved)).toBeGreaterThan(8);
    });
  }
});

describe('model-array: copies that differ', () => {
  it('Height variety stretches up from the foot, seeded, and leaves the other varieties alone', () => {
    const base = params({ count: 40, turnVariety: 1, sizeVariety: 0.5, colorVariety: 1 });
    const flat = placeCopies(base, [box], null);
    const made = placeCopies({ ...base, heightVariety: 1 }, [box], null);
    expect(placeCopies({ ...base, heightVariety: 1 }, [box], null)).toEqual(made);
    expect(made.map((c) => c.vary)).toEqual(flat.map((c) => c.vary));
    const tall = made.map((c, i) => Math.hypot(c.matrix[4], c.matrix[5], c.matrix[6]) / Math.hypot(flat[i].matrix[4], flat[i].matrix[5], flat[i].matrix[6]));
    expect(Math.min(...tall)).toBeGreaterThanOrEqual(0.65);
    expect(Math.min(...tall)).toBeLessThan(0.8);
    expect(Math.max(...tall)).toBeLessThanOrEqual(1.6);
    expect(Math.max(...tall)).toBeGreaterThan(1.3);
    made.forEach((c, i) => {
      // across is as it was, and the foot (local 0, -0.5, 0) stays where it stood
      expect([c.matrix[0], c.matrix[2], c.matrix[8]]).toEqual([flat[i].matrix[0], flat[i].matrix[2], flat[i].matrix[8]]);
      expect(c.matrix[13] - 0.5 * c.matrix[5]).toBeCloseTo(flat[i].matrix[13] - 0.5 * flat[i].matrix[5], 9);
    });
  });

  it('a color line: never the color of the copy before, the same every time', () => {
    for (const n of [2, 3, 5]) {
      const got = picks(1, 'walls', n, 100);
      expect(got.every((c, i) => c >= 0 && c < n && c !== got[i - 1])).toBe(true);
      expect(new Set(got).size).toBe(n);
      expect(picks(1, 'walls', n, 100)).toEqual(got);
      expect(picks(2, 'walls', n, 100)).not.toEqual(got);
    }
    expect(parsePalette('walls: #c0392b, #f3d9b1\n\n*: #000')).toMatchObject([{ key: 'walls' }, { key: '*' }]);
    expect(parsePalette('walls #c0392b')).toContain('Line 1');
    expect(parsePalette('walls: red')).toContain('Line 1');
  });

  it('only the named part changes, meshes stay shared, one mesh with two looks changes only the one named', () => {
    const mesh = primitiveMesh('cube')!;
    const at = turn4(0, 0, 0);
    const walls: ModelPart = { name: 'walls 2', mesh, matrix: at };
    const roof: ModelPart = { name: 'roof', mesh, matrix: at, tint: { mode: 'override', color: [1, 0, 0, 1] } };
    const lines = parsePalette('Walls: #00ff00') as PaletteLine[];
    const used = new Set<number>();
    const painted = paintPart(walls, lines, [[0, 1, 0]], used);
    expect(painted.tint).toEqual({ mode: 'override', color: [0, 1, 0, 1] });
    expect(painted.mesh).toBe(mesh);
    expect(paintPart(roof, lines, [[0, 1, 0]], used)).toBe(roof);
    expect([...used]).toEqual([0]);
    const two = { ...mesh, materials: [{ ...mesh.materials[0], baseColor: [1, 0, 0, 1] }, { ...mesh.materials[0], baseColor: [0, 0, 1, 1] }] } as typeof mesh;
    const made = paintPart({ mesh: two, matrix: at }, parsePalette('#0000ff: #ffffff') as PaletteLine[], [[1, 1, 1]], used);
    expect(made.mesh.materials.map((m) => m.baseColor)).toEqual([[1, 0, 0, 1], [1, 1, 1, 1]]);
    expect(made.mesh.positions).toBe(two.positions);
  });

  it('a project without the new settings looks as before', () => {
    const d = defaultParams(array as never) as Record<string, unknown>;
    expect([d.heightVariety, d.palette]).toEqual([0, '']);
    expect(placeCopies(params({ sizeVariety: 1 }), [box], null)).toEqual(placeCopies(params({ sizeVariety: 1, heightVariety: 0 }), [box], null));
  });

  for (const raytraced of [false, true]) {
    it(`Color choices really give the named part that color (${raytraced ? 'raytraced' : 'normal'})`, { timeout: 300_000 }, async () => {
      const t = await harness();
      const g = doc(
        [
          node('m', 'material', { baseColor: [0.8, 0.1, 0.1, 1] }),
          node('c', 'modeler-3d', { partName: 'walls', rotX: 0, rotY: 0, rotZ: 0 }),
          node('a', 'model-array', { count: 2, spacingX: 3, palette: 'walls: #0000ff, #00ff00' }),
          node('s', 'scene-3d', raytraced ? { raytraced: true, rtViewSamples: 8, rtRenderSamples: 8 } : {}),
        ],
        [wire(1, 'm', 'material', 'c', 'material'), wire(2, 'c', 'model', 'a', 'model'), wire(3, 'a', 'model', 's', 'models')],
      );
      const m = (await t.evalGraph(g, 'a', { port: 'model' })) as ModelValue;
      expect(m.parts).toHaveLength(2);
      expect(m.parts[0].mesh).toBe(m.parts[1].mesh);
      expect(m.parts[0].material).toBe(m.parts[1].material);
      const px = await t.pixels((await t.evalGraph(g, 's', { port: 'image', quality: 'final' })) as ImageValue);
      let red = 0, green = 0, blue = 0;
      for (let y = 0; y < px.height; y++) {
        for (let x = 0; x < px.width; x++) {
          const [r, gr, b] = px.at(x, y);
          if (r > 60 && r > gr * 2 && r > b * 2) red++;
          if (gr > 60 && gr > r * 2 && gr > b * 2) green++;
          if (b > 60 && b > r * 2 && b > gr * 2) blue++;
        }
      }
      expect(red).toBe(0);
      expect(green).toBeGreaterThan(20);
      expect(blue).toBeGreaterThan(20);
    });
  }
});
