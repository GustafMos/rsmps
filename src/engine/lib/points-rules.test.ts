import { describe, expect, it } from 'vitest';
import { conversionFor, CONVERSIONS } from '../conversions';
import { runConversion } from '../convert-run';
import type { ParsedModel } from './gen-model';
import type { AnimalValue, BodyValue, FaceValue, PaletteValue, RegionsValue, ImageValue, MaskValue, ModelValue, PathValue, PointsValue, SocketType, TerrainValue } from '../types';
import { harness } from '../testing';
import { NO_POINTS_FORM, POINTS_FORM_PENDING } from './points-rules';
import { pointsFromHeights } from './points';
import { packShape } from './region-shape';
import { pointsFromAnimal, pointsFromBody, pointsFromFace, pointsFromPalette, pointsFromRegions, pointsToAnimal, pointsToBody, pointsToFace, pointsToPalette, pointsToRegions } from './points-data';
import { heightsFromPoints, toHalf } from './points-rebuild';
import { halfLookup } from './terrain-export';

/** Every wire kind (types.ts SocketType). The compiler checks this list is complete: adding a kind there breaks this line. */
const ALL: Record<SocketType, true> = {
  image: true, mask: true, palette: true, number: true, color: true, vector: true, motion: true, regions: true, camera: true, material: true, sdf: true, water: true, blast: true, plane: true,
  audio: true, midi: true, body: true, face: true, model: true, terrain: true, track: true, blocks: true, crowd: true, ragdoll: true, path: true, sky: true, animal: true,
  letters: true, points: true, curve: true, page: true, surface: true, room: true, visitor: true, projects: true, part: true,
};

describe('points coverage of every wire kind', () => {
  const kinds = (Object.keys(ALL) as SocketType[]).filter((k) => k !== 'points');

  it('every wire kind has a points rule (one way or both) or says why it has none', () => {
    const missing = kinds.filter((k) => !conversionFor(k, 'points') && !conversionFor('points', k) && !(k in NO_POINTS_FORM) && !(k in POINTS_FORM_PENDING));
    expect(missing, `Decide what these wire kinds mean as points: add a rule in lib/points-rules.ts, or a one-line reason in NO_POINTS_FORM: ${missing.join(', ')}`).toEqual([]);
  });

  it('the two exception lists are honest: real kinds, a reason each, no overlap, nothing that already has a rule', () => {
    for (const list of [NO_POINTS_FORM, POINTS_FORM_PENDING]) {
      for (const [k, why] of Object.entries(list)) {
        expect(k in ALL, `${k} is not a wire kind`).toBe(true);
        expect(why.length, `${k} needs a reason`).toBeGreaterThan(5);
        expect(!!conversionFor(k as SocketType, 'points') || !!conversionFor('points', k as SocketType), `${k} has a points rule now: remove it from the list`).toBe(false);
      }
    }
    for (const k of Object.keys(NO_POINTS_FORM)) expect(k in POINTS_FORM_PENDING, `${k} is in both lists`).toBe(false);
  });

  it('pictures, masks, landscapes, models and paths turn into points and back', () => {
    for (const k of ['image', 'mask', 'terrain', 'model', 'path'] as const) {
      expect(conversionFor(k, 'points'), `${k} → points`).toBeTruthy();
      expect(conversionFor('points', k), `points → ${k}`).toBeTruthy();
    }
  });

  it('every points rule has short plain chip text and a description', () => {
    for (const c of CONVERSIONS.filter((c) => c.from === 'points' || c.to === 'points')) for (const w of c.ways) {
      expect(w.chip.length).toBeLessThan(24);
      expect(w.describe.length).toBeGreaterThan(20);
    }
  });
});

describe('round trips through points', () => {
  const env = (t: Awaited<ReturnType<typeof harness>>, key: string) => ({ gpu: t.gpu, key, canvas: { width: 32, height: 24, unit: 1 } });

  it('half floats convert the way the card reads them', () => {
    const half = halfLookup();
    for (const v of [0, 1, 0.5, 0.1234567, 0.99999, 1e-5, 0.3333]) expect(Math.abs(half[toHalf(v)] - v)).toBeLessThanOrEqual(Math.max(Math.abs(v) * 1e-3, 1e-7));
  });

  it('a picture turns into points and back to the same pixels', { timeout: 120_000 }, async () => {
    const t = await harness();
    const src = t.fromFn(32, 24, (x, y) => [x * 8, y * 10, (x * y) % 256, 255]);
    const pts = (await runConversion('image-to-points', src, env(t, 'a'))) as PointsValue;
    const back = (await runConversion('points-to-picture', pts, env(t, 'b'))) as ImageValue;
    expect(back.width).toBe(32);
    const a = await t.pixels(src);
    const b = await t.pixels(back);
    for (let i = 0; i < a.data.length; i++) expect(b.data[i]).toBe(a.data[i]);
  });

  it('a moved point carries its colour to the new spot; with a bigger step each point fills its cell', { timeout: 120_000 }, async () => {
    const t = await harness();
    const src = t.fromFn(32, 24, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const pts = (await runConversion('image-to-points', src, env(t, 'c'))) as PointsValue;
    const unit = 4 / 32;
    const P = pts.P.slice();
    for (let i = 0; i < pts.count; i++) P[i * 3] += 2 * unit; // everything two pixels to the right
    const moved = { ...pts, P };
    const px = await t.pixels((await runConversion('points-to-picture', moved, env(t, 'd'))) as ImageValue);
    expect(px.at(0, 5)[3]).toBe(0);
    expect(px.at(1, 5)[3]).toBe(0);
    expect(px.at(2, 5).slice(0, 4)).toEqual([255, 0, 0, 255]);
    expect(px.at(18, 5).slice(0, 4)).toEqual([0, 0, 255, 255]);
    // bigger step: the picture is rebuilt without holes
    const { pointsFromPixels } = await import('./points');
    const raw = new Uint8ClampedArray(32 * 24 * 4).fill(255);
    const coarse = pointsFromPixels(raw, 32, 24, 4);
    const full = await t.pixels((await runConversion('points-to-picture', coarse, env(t, 'e'))) as ImageValue);
    for (let i = 0; i < full.data.length; i++) expect(full.data[i]).toBe(255);
  });

  it('points that did not come from a picture are drawn as dots', { timeout: 120_000 }, async () => {
    const t = await harness();
    const P = new Float32Array([0, 0, 0]);
    const pts: PointsValue = { kind: 'points', count: 1, P, attrs: { Cd: { size: 4, data: new Float32Array([1, 0, 0, 1]) }, size: { size: 1, data: new Float32Array([1]) } } };
    const px = await t.pixels((await runConversion('points-to-picture', pts, env(t, 'f'))) as ImageValue);
    const c = px.at(16, 12);
    expect(c[0]).toBeGreaterThan(200);
    expect(c[3]).toBeGreaterThan(200);
  });

  it('a mask turns into points and back to the same values', { timeout: 120_000 }, async () => {
    const t = await harness();
    const m = t.maskFn(32, 24, (x, y) => (x + y) / 56);
    const pts = (await runConversion('mask-to-points', m, env(t, 'm'))) as PointsValue;
    expect(pts.from?.kind).toBe('mask');
    expect(pts.attrs.mask).toBeTruthy();
    expect(pts.attrs.Cd.data[0]).toBeCloseTo(pts.attrs.mask.data[0], 5);
    const back = (await runConversion('points-to-mask', pts, env(t, 'n'))) as MaskValue;
    expect(back.kind).toBe('mask');
    const a = await t.pixels(m);
    const b = await t.pixels(back);
    // black spots (value 0) make no point and come back as 0: the same
    for (let i = 0; i < a.data.length; i += 4) expect(Math.abs(b.data[i] - a.data[i])).toBeLessThanOrEqual(1);
  });

  it('a landscape turns into points and back to the same heights, and moved points move the land', { timeout: 120_000 }, async () => {
    const t = await harness();
    const out = await t.run('terrain-hills', { detail: '256' });
    const land = out.terrain as TerrainValue;
    expect(land.size).toBeGreaterThan(0);
    const pts = (await runConversion('terrain-to-points', land, env(t, 'g'))) as PointsValue;
    const back = (await runConversion('points-to-landscape', pts, env(t, 'h'))) as TerrainValue;
    expect(back.size).toBe(pts.from && pts.from.kind === 'terrain' ? pts.from.cols : 0);
    const { readHeights } = await import('./terrain-export-run');
    const a = await readHeights(t.gpu.facade(), land.texture, land.size);
    const b = await readHeights(t.gpu.facade(), back.texture, back.size);
    if (back.size === land.size) for (let i = 0; i < a.length; i += 7) expect(Math.abs(a[i] - b[i])).toBeLessThan(2e-6);
    // moved heights: lift everything by 0.3 scene units
    const P = pts.P.slice();
    for (let i = 0; i < pts.count; i++) P[i * 3 + 1] += 0.3;
    const lifted = (await runConversion('points-to-landscape', { ...pts, P }, env(t, 'i'))) as TerrainValue;
    const c = await readHeights(t.gpu.facade(), lifted.texture, lifted.size);
    expect(c[100] - b[100]).toBeCloseTo(0.3 / 1.5, 3);
  });

  it('other points are splatted into a grid: the highest point per spot, holes filled', () => {
    const P = new Float32Array([-1, 0, -1, -1, 2, -1, 1, 1, 1, 0, 0.5, 0]);
    const g = heightsFromPoints({ kind: 'points', count: 4, P, attrs: {} });
    expect(g.size).toBeGreaterThanOrEqual(16);
    expect(Math.max(...g.heights)).toBeCloseTo(1, 5);
    expect(Math.min(...g.heights)).toBeGreaterThanOrEqual(0);
    expect(g.heights.every((h) => Number.isFinite(h))).toBe(true);
    expect(g.place.height).toBeCloseTo(2, 5);
  });

  it('land points that lost some points still make a land', () => {
    const grid = pointsFromHeights({ heights: new Float32Array(16).fill(0.5), size: 4 });
    const fewer: PointsValue = { ...grid, count: 15, P: grid.P.slice(0, 45) };
    expect(heightsFromPoints(fewer).heights.length).toBeGreaterThan(0);
  });

  it('path and model round trips are exact', async () => {
    const { pointsFromPath, pointsToPath } = await import('./points');
    const path: PathValue = { kind: 'path', pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], closed: true, length: 4 };
    const back = pointsToPath(pointsFromPath(path));
    expect(back.closed).toBe(true);
    expect(back.pts.length).toBe(4);
    back.pts.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(path.pts[i][k], 5)));
    const { pointsFromModel, pointsToModel } = await import('./points');
    const { primitiveMesh } = await import('./primitive-mesh');
    const m: ModelValue = { kind: 'model', parts: [{ mesh: primitiveMesh('cube') as ParsedModel, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] };
    const m2 = pointsToModel(pointsFromModel(m));
    expect(m2.parts.length).toBe(m.parts.length);
    expect(m2.parts[0].mesh.vertexCount).toBe(m.parts[0].mesh.vertexCount);
    expect(Array.from(m2.parts[0].mesh.positions)).toEqual(Array.from(m.parts[0].mesh.positions));
  });
});

describe('data wires turn into points and back', () => {
  const env = (t: Awaited<ReturnType<typeof harness>>, key: string) => ({ gpu: t.gpu, key, canvas: { width: 32, height: 24, unit: 1 } });
  const move = (pv: PointsValue, dx: number, dy: number): PointsValue => {
    const P = pv.P.slice();
    for (let i = 0; i < pv.count; i++) {
      P[i * 3] += dx;
      P[i * 3 + 1] += dy;
    }
    return { ...pv, P };
  };

  const palette: PaletteValue = { kind: 'palette', colors: [[0.1, 0.2, 0.3], [0.9, 0.8, 0.7, 0.5, 1] as unknown as [number, number, number], [0.123456789, 0.5, 1]] };
  const regions: RegionsValue = {
    kind: 'regions',
    items: [
      { id: 7, label: 'person', score: 0.9, box: [0.1, 0.2, 0.3, 0.6], points: [[0.15, 0.25], [0.2, 0.3]] },
      { id: 8, label: 'dog', score: 0.5, box: [0.5, 0.5, 0.9, 0.7] },
    ],
  };
  const person = (o: number): BodyValue['people'][0] => ({
    world: Array.from({ length: 33 }, (_, k) => [0.01 * k + o, 0.03 * k - 0.4, 0.002 * k] as [number, number, number]),
    image: Array.from({ length: 33 }, (_, k) => [0.3 + 0.01 * k, 0.1 + 0.02 * k] as [number, number]),
    visibility: Array.from({ length: 33 }, (_, k) => 1 - k / 40),
    score: 0.77,
    hipsLift: 0.1,
  });
  const body: BodyValue = { kind: 'body', people: [person(0), person(0.5)] };
  const face: FaceValue = {
    kind: 'face',
    faces: [{ expressions: { jawOpen: 0.4 }, head: [0, 0.1, 0, 0.99], box: { x: 0.3, y: 0.2, w: 0.2, h: 0.3 }, points: Array.from({ length: 478 }, (_, k) => [0.3 + (k % 20) * 0.01, 0.2 + Math.floor(k / 20) * 0.004] as [number, number]), score: 0.8 }],
  };
  const animal: AnimalValue = {
    kind: 'animal',
    animals: [{ points: Array.from({ length: 17 }, (_, k) => [0.2 + k * 0.03, 0.3 + (k % 5) * 0.05] as [number, number]), scores: Array.from({ length: 17 }, (_, k) => 0.5 + k / 40), box: [0.2, 0.3, 0.7, 0.5], score: 0.9, aspect: 16 / 9 }],
  };

  it('a palette: one point per colour, in a row, and back exactly', async () => {
    const t = await harness();
    const pts = (await runConversion('palette-to-points', palette, env(t, 'p1'))) as PointsValue;
    expect(pts.count).toBe(3);
    expect(pts.P[0]).toBeLessThan(pts.P[3]);
    expect(pts.attrs.Cd.data[1 * 4]).toBeCloseTo(0.9, 6);
    expect(await runConversion('points-to-palette', pts, env(t, 'p2'))).toEqual(palette);
  });
  it('a palette: moved colours come back; other points give their colours', () => {
    const pts = pointsFromPalette(palette);
    const Cd = pts.attrs.Cd.data.slice();
    Cd[0] = 1;
    const back = pointsToPalette({ ...pts, attrs: { ...pts.attrs, Cd: { size: 4, data: Cd } } });
    expect(back.colors[0][0]).toBe(1);
    expect(back.colors[1]).toEqual(palette.colors[1]);
    const other = pointsToPalette({ kind: 'points', count: 2, P: new Float32Array(6), attrs: { Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1]) } } });
    expect(other.colors).toEqual([[1, 0, 0], [0, 1, 0]]);
  });

  it('regions: one point per box centre with w and h, and back exactly', async () => {
    const t = await harness();
    const pts = (await runConversion('regions-to-points', regions, env(t, 'r1'))) as PointsValue;
    expect(pts.count).toBe(2);
    expect(pts.attrs.w.data[0]).toBeCloseTo(0.2, 6);
    expect(pts.attrs.h.data[0]).toBeCloseTo(0.4, 6);
    expect(await runConversion('points-to-regions', pts, env(t, 'r2'))).toEqual(regions);
  });
  it('regions: moved points move the boxes (landmarks too); other points become small boxes', () => {
    const back = pointsToRegions(move(pointsFromRegions(regions), 0.4, 0));
    expect(back.items[0].box[0]).toBeCloseTo(0.2, 5);
    expect(back.items[0].label).toBe('person');
    expect(back.items[0].points![0][0]).toBeCloseTo(0.25, 5);
    const small = pointsToRegions({ kind: 'points', count: 1, P: new Float32Array([0, 0, 0]), attrs: {} });
    expect(small.items[0].box[2] - small.items[0].box[0]).toBeCloseTo(0.04, 5);
  });

  it('regions with outlines: the shape rides through points and back, and moves with the box', async () => {
    const shape = packShape([0, 1, 0, 1, 1, 1, 0, 1, 0], 3, 3)!;
    const shaped: RegionsValue = { kind: 'regions', items: [{ ...regions.items[0], shape }, regions.items[1]] };
    const t = await harness();
    const pts = (await runConversion('regions-to-points', shaped, env(t, 's1'))) as PointsValue;
    const back = (await runConversion('points-to-regions', pts, env(t, 's2'))) as RegionsValue;
    expect(back).toEqual(shaped);
    expect(back.items[0].shape).toBe(shape);
    const moved = pointsToRegions(move(pointsFromRegions(shaped), 0.4, 0));
    expect(moved.items[0].shape).toBe(shape);
    expect(moved.items[0].box[0]).toBeCloseTo(0.2, 5);
    expect('shape' in moved.items[1]).toBe(false);
  });

  it('a body: one point per joint and back exactly; moved joints come back moved', () => {
    const pts = pointsFromBody(body);
    expect(pts.count).toBe(66);
    expect(pts.attrs.id.data[34]).toBe(1);
    expect(pointsToBody(pts)).toEqual(body);
    const up = pointsToBody(move(pts, 0, 1));
    expect(up.people[0].world[5][1]).toBeCloseTo(body.people[0].world[5][1] + 1, 5);
    expect(up.people[0].score).toBe(0.77);
    expect(pointsToBody({ kind: 'points', count: 40, P: new Float32Array(120), attrs: {} }).people.length).toBe(1);
  });
  it('a face: one point per landmark and back exactly; moved points move the face', () => {
    const pts = pointsFromFace(face);
    expect(pts.count).toBe(478);
    expect(pointsToFace(pts)).toEqual(face);
    const moved = pointsToFace(move(pts, 0.4, 0));
    expect(moved.faces[0].points[3][0]).toBeCloseTo(face.faces[0].points[3][0] + 0.1, 5);
    expect(moved.faces[0].box.x).toBeCloseTo(0.4, 5);
    expect(moved.faces[0].expressions).toEqual({ jawOpen: 0.4 });
  });
  it('an animal: one point per spot and back exactly; moved points move the animal', () => {
    const pts = pointsFromAnimal(animal);
    expect(pts.count).toBe(17);
    expect(pointsToAnimal(pts)).toEqual(animal);
    const moved = pointsToAnimal(move(pts, 0, -0.4));
    expect(moved.animals[0].points[2][1]).toBeCloseTo(animal.animals[0].points[2][1] + 0.1 * (16 / 9), 5);
    expect(moved.animals[0].aspect).toBe(16 / 9);
  });

  it('the pose and box ways run through the wiring rulebook', async () => {
    const t = await harness();
    for (const [k, v, back] of [['body', body, 'points-to-body'], ['face', face, 'points-to-face'], ['animal', animal, 'points-to-animal']] as const) {
      const pts = (await runConversion(`${k}-to-points`, v, env(t, k + '1'))) as PointsValue;
      expect(await runConversion(back, pts, env(t, k + '2'))).toEqual(v);
    }
  });
});
