import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { defaultSurface, duplicateSurface, meshFromQuad, newSurface, quadFromMesh, readSurfaces, surfaceAt, withKind, MAX_SURFACES } from '../../lib/projection-map';
import type { Surface } from '../../lib/projection-map';

const W = 64;
const H = 64;
const rect = (id: string, x0: number, y0: number, x1: number, y1: number, extra: Partial<Surface> = {}): Surface => ({
  ...defaultSurface(id, id),
  corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  ...extra,
});
const px = (p: { at(x: number, y: number): number[] }, fx: number, fy: number) => p.at(Math.round(fx * W), Math.round(fy * H));

describe('readSurfaces', () => {
  it('gives one whole-frame surface for a missing value and nothing for an empty list', () => {
    const d = readSurfaces(undefined);
    expect(d).toHaveLength(1);
    expect(d[0].name).toBe('Surface 1');
    expect(readSurfaces([])).toEqual([]);
  });
  it('cleans junk: clamps, defaults, unique ids, at most 32', () => {
    const list = readSurfaces([
      { id: 'a', source: 9, slice: [-1, 2, 5, 0], opacity: 7, brightness: -3, soften: 'x', kind: 'mesh', cols: 99, rows: 1, corners: [[0, 0]], name: '  ' },
      { id: 'a', on: false },
      'junk',
      null,
    ]);
    expect(list).toHaveLength(2);
    expect(list[0].source).toBe(4);
    expect(list[0].opacity).toBe(1);
    expect(list[0].brightness).toBe(0);
    expect(list[0].soften).toBe(0);
    expect(list[0].cols).toBe(12);
    expect(list[0].rows).toBe(2);
    expect(list[0].name).toBe('Surface 1');
    expect(list[0].slice[2]).toBe(1);
    expect(list[0].slice[3]).toBe(0.01);
    expect(list[0].slice[0]).toBe(0);
    expect(list[0].mesh.length).toBe(2);
    expect(list[1].id).not.toBe('a');
    expect(list[1].on).toBe(false);
    const many = readSurfaces(Array.from({ length: 50 }, () => ({})));
    expect(many).toHaveLength(MAX_SURFACES);
    expect(new Set(many.map((s) => s.id)).size).toBe(MAX_SURFACES);
  });
  it('switching shape keeps the place; new and duplicated surfaces get new ids', () => {
    const s = rect('a', 0.2, 0.2, 0.6, 0.5);
    const m = withKind(s, 'mesh');
    expect(quadFromMesh(m.mesh as never)).toEqual(s.corners);
    expect(withKind(m, 'quad').corners).toEqual(s.corners);
    expect(meshFromQuad(s.corners, 3, 3)[1][1]).toEqual([0.4, 0.35]);
    const list = [s];
    const n = newSurface(list);
    expect(n.id).not.toBe('a');
    expect(duplicateSurface(s, [...list, n]).id).not.toBe(n.id);
    expect(surfaceAt([s], [0.3, 0.3])).toBe(0);
    expect(surfaceAt([s], [0.9, 0.9])).toBe(-1);
  });
});

describe('projection-map', () => {
  it('the default node hands the picture back unchanged', async () => {
    const t = await harness();
    const src = t.fromFn(W, H, (x, y) => [x * 4, y * 4, 80, 255]);
    expect((await t.run('projection-map', {}, { image: src })).image).toBe(src);
  });

  it('two surfaces show their slices where they are placed', async () => {
    const t = await harness();
    // left half red, right half blue
    const src = t.fromFn(W, H, (x) => (x < W / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const surfaces = [
      rect('a', 0.0, 0.0, 0.4, 0.4, { slice: [0.5, 0, 0.5, 1] }), // the blue half -> top left
      rect('b', 0.6, 0.6, 1.0, 1.0, { slice: [0, 0, 0.5, 1] }), // the red half -> bottom right
    ];
    const out = await t.pixels((await t.run('projection-map', { surfaces }, { image: src })).image as never);
    expect(px(out, 0.2, 0.2)[2]).toBeGreaterThan(240);
    expect(px(out, 0.2, 0.2)[0]).toBeLessThan(15);
    expect(px(out, 0.8, 0.8)[0]).toBeGreaterThan(240);
    expect(px(out, 0.8, 0.8)[2]).toBeLessThan(15);
    expect(px(out, 0.8, 0.2)[3]).toBe(0); // nothing there: transparent
  });

  it('later surfaces are on top; an off surface is not drawn', async () => {
    const t = await harness();
    const src = t.fromFn(W, H, (x) => (x < W / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const a = rect('a', 0.1, 0.1, 0.7, 0.7, { slice: [0, 0, 0.4, 1] }); // red
    const b = rect('b', 0.3, 0.3, 0.9, 0.9, { slice: [0.6, 0, 0.4, 1] }); // blue
    const both = await t.pixels((await t.run('projection-map', { surfaces: [a, b] }, { image: src })).image as never);
    expect(px(both, 0.5, 0.5)[2]).toBeGreaterThan(240);
    const swapped = await t.pixels((await t.run('projection-map', { surfaces: [b, a] }, { image: src })).image as never);
    expect(px(swapped, 0.5, 0.5)[0]).toBeGreaterThan(240);
    const off = await t.pixels((await t.run('projection-map', { surfaces: [a, { ...b, on: false }] }, { image: src })).image as never);
    expect(px(off, 0.5, 0.5)[0]).toBeGreaterThan(240);
    expect(px(off, 0.85, 0.85)[3]).toBe(0);
  });

  it('a surface whose source is not wired is skipped; a wired second source is shown', async () => {
    const t = await harness();
    const src = t.solid(W, H, [255, 0, 0, 255]);
    const other = t.solid(W, H, [0, 255, 0, 255]);
    const surfaces = [rect('a', 0, 0, 0.5, 1), rect('b', 0.5, 0, 1, 1, { source: 2 })];
    const one = await t.pixels((await t.run('projection-map', { surfaces }, { image: src })).image as never);
    expect(px(one, 0.25, 0.5)[0]).toBeGreaterThan(240);
    expect(px(one, 0.75, 0.5)[3]).toBe(0);
    const two = await t.pixels((await t.run('projection-map', { surfaces }, { image: src, image2: other })).image as never);
    expect(px(two, 0.75, 0.5)[1]).toBeGreaterThan(240);
  });

  it('Highlight paints the selected surface white, and Selected alone changes nothing', async () => {
    const t = await harness();
    const src = t.solid(W, H, [255, 0, 0, 255]);
    const surfaces = [rect('a', 0, 0, 0.5, 1), rect('b', 0.5, 0, 1, 1)];
    const plain = await t.pixels((await t.run('projection-map', { surfaces, selected: 'b' }, { image: src })).image as never);
    expect(px(plain, 0.75, 0.5)[0]).toBeGreaterThan(240);
    expect(px(plain, 0.75, 0.5)[1]).toBeLessThan(15);
    const lit = await t.pixels((await t.run('projection-map', { surfaces, selected: 'b', highlight: true }, { image: src })).image as never);
    expect(px(lit, 0.62, 0.5)[1]).toBeGreaterThan(240);
    expect(px(lit, 0.25, 0.5)[1]).toBeLessThan(15);
  });

  it('opacity, brightness and a black background', async () => {
    const t = await harness();
    const src = t.solid(W, H, [200, 200, 200, 255]);
    const surfaces = [rect('a', 0, 0, 0.5, 1, { brightness: 0.5, opacity: 1 })];
    const out = await t.pixels((await t.run('projection-map', { surfaces, ground: 'black' }, { image: src })).image as never);
    expect(Math.abs(px(out, 0.25, 0.5)[0] - 100)).toBeLessThan(6);
    expect(px(out, 0.75, 0.5)).toEqual([0, 0, 0, 255]);
  });

  it('repeated renders leak nothing beyond what Flip leaves', async () => {
    const t = await harness();
    const src = t.solid(W, H, [200, 100, 50, 255]);
    const growth = async (type: string, params: (i: number) => Record<string, unknown>) => {
      const once = async (i: number) => void (await t.pixels((await t.run(type, params(i), { image: src })).image as never));
      for (let i = 0; i < 4; i++) await once(i);
      const before = t.gpu.stats().objects;
      for (let i = 0; i < 20; i++) await once(i);
      const after = t.gpu.stats().objects;
      return { tex: after.liveTextures - before.liveTextures, buf: after.liveBuffers - before.liveBuffers, created: after.texturesCreated - before.texturesCreated };
    };
    const control = await growth('flip', () => ({ horizontal: true }));
    const surfaces = [rect('a', 0.1, 0.1, 0.6, 0.9), withKind(rect('b', 0.5, 0.2, 0.9, 0.8), 'mesh')];
    const pm = await growth('projection-map', (i) => ({ surfaces, guides: i % 2 === 0 }));
    expect(pm.tex).toBeLessThanOrEqual(control.tex);
    expect(pm.buf).toBeLessThanOrEqual(control.buf);
    expect(pm.created).toBeLessThanOrEqual(control.created);
  });
});
