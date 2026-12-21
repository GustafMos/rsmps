import { describe, expect, it } from 'vitest';
import { assignEffects, matchesList } from '../../lib/region-fx-assign';
import { regionsSource } from '../../lib/track-testutil';
import { harness, type Harness } from '../../testing';
import { packShape } from '../../lib/region-shape';
import regionFx, { regionFxSummary } from './region-fx.node';
import type { ImageValue, MaskValue, Region } from '../../types';

const R = (id: number, box: [number, number, number, number], label = 'blob'): Region => ({ id, label, score: 0.9, box });
const ALL4 = [true, true, true, true] as const;
const AB = [true, true, false, false] as const;

describe('assignEffects (pure)', () => {
  const items = [R(30, [0.6, 0.1, 0.9, 0.4], 'car'), R(10, [0.1, 0.5, 0.2, 0.6], 'person'), R(20, [0.3, 0.2, 0.5, 0.5])];

  it('gives everything to A, or to the first wired effect', () => {
    expect(assignEffects(items, { mode: 'all', wired: ALL4 })).toEqual([0, 0, 0]);
    expect(assignEffects(items, { mode: 'all', wired: [false, false, true, false] })).toEqual([2, 2, 2]);
    expect(assignEffects(items, { mode: 'all', wired: [false, false, false, false] })).toEqual([-1, -1, -1]);
  });

  it('takes turns in order of id and skips unwired effects', () => {
    expect(assignEffects(items, { mode: 'cycle', wired: ALL4 })).toEqual([2, 0, 1]); // ids 10, 20, 30 -> A, B, C
    expect(assignEffects(items, { mode: 'cycle', wired: [true, false, true, false] })).toEqual([0, 0, 2]);
  });

  it('keeps a region on its effect when others appear later with higher ids', () => {
    const before = assignEffects(items, { mode: 'cycle', wired: AB });
    const more = [...items, R(99, [0, 0, 0.05, 0.05])];
    const after = assignEffects(more, { mode: 'cycle', wired: AB });
    expect(after.slice(0, 3)).toEqual(before);
  });

  it('does not depend on the order the regions arrive in', () => {
    const a = assignEffects(items, { mode: 'cycle', wired: ALL4 });
    const rev = [...items].reverse();
    const b = assignEffects(rev, { mode: 'cycle', wired: ALL4 }).reverse();
    expect(b).toEqual(a);
  });

  it('by size: largest gets A', () => {
    expect(assignEffects(items, { mode: 'size', wired: ALL4 })).toEqual([0, 2, 1]);
  });

  it('by position', () => {
    expect(assignEffects(items, { mode: 'left', wired: ALL4 })).toEqual([2, 0, 1]);
    expect(assignEffects(items, { mode: 'top', wired: ALL4 })).toEqual([0, 2, 1]);
  });

  it('by label or id; unmatched regions get nothing', () => {
    const labels = ['car', 'person, 20', '', ''] as const;
    expect(assignEffects(items, { mode: 'label', wired: ALL4, labels })).toEqual([0, 1, 1]);
    expect(assignEffects(items, { mode: 'label', wired: [false, true, false, false], labels })).toEqual([-1, 1, 1]);
    expect(matchesList(R(12, [0, 0, 1, 1], 'Big Person'), 'person')).toBe(true);
    expect(matchesList(R(12, [0, 0, 1, 1], 'blob 1'), '1')).toBe(false);
    expect(matchesList(R(12, [0, 0, 1, 1]), ' 12 ')).toBe(true);
  });

  it('random is stable per id and changes with the seed', () => {
    const r1 = assignEffects(items, { mode: 'random', wired: ALL4, seed: 3 });
    expect(assignEffects([items[1]], { mode: 'random', wired: ALL4, seed: 3 })[0]).toBe(r1[1]);
    expect(assignEffects([...items].reverse(), { mode: 'random', wired: ALL4, seed: 3 }).reverse()).toEqual(r1);
    const many = Array.from({ length: 40 }, (_, i) => R(i, [0, 0, 0.1, 0.1]));
    const s1 = assignEffects(many, { mode: 'random', wired: ALL4, seed: 1 });
    const s2 = assignEffects(many, { mode: 'random', wired: ALL4, seed: 2 });
    expect(s1).not.toEqual(s2);
    expect(new Set(s1).size).toBe(4);
  });
});

let list: Region[] = [];
const SIZE = 64;
const RED: [number, number, number, number] = [255, 0, 0, 255];
const GREEN: [number, number, number, number] = [0, 255, 0, 255];
const BLUE: [number, number, number, number] = [0, 0, 255, 255];
const GREY: [number, number, number, number] = [100, 100, 100, 255];

async function setup() {
  const t = await harness([regionsSource('fx-test-regions', () => list)]);
  return { t, base: t.solid(SIZE, SIZE, GREY), a: t.solid(SIZE, SIZE, RED), b: t.solid(SIZE, SIZE, GREEN), c: t.solid(SIZE, SIZE, BLUE) };
}

async function fxRun(t: Harness, params: Record<string, unknown>, inputs: Record<string, unknown>) {
  const out = await t.run('region-fx', params, { regions: { node: 'fx-test-regions' }, ...inputs } as never);
  return out;
}
const rgb = (p: { at(x: number, y: number): number[] }, x: number, y: number) => Array.from(p.at(x, y)).slice(0, 3);

describe('region-fx (GPU)', () => {
  it('shows the original outside and the assigned effect inside; no regions = original', async () => {
    const { t, base, a, b } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4]), R(2, [0.6, 0.6, 0.9, 0.9])];
    const px = await t.pixels((await fxRun(t, { give: 'cycle' }, { image: base, fx1: a, fx2: b })).image as ImageValue);
    expect(rgb(px, 16, 16)).toEqual([255, 0, 0]);
    expect(rgb(px, 48, 48)).toEqual([0, 255, 0]);
    expect(rgb(px, 32, 32)).toEqual([100, 100, 100]);
    expect(rgb(px, 5, 60)).toEqual([100, 100, 100]);
    list = [];
    const none = await t.pixels((await fxRun(t, { give: 'cycle' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(none, 16, 16)).toEqual([100, 100, 100]);
  });

  it('works with unwired effects (only C wired, none wired)', async () => {
    const { t, base, c } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4])];
    const px = await t.pixels((await fxRun(t, { give: 'all', fxA: 'wire' }, { image: base, fx3: c })).image as ImageValue);
    expect(rgb(px, 16, 16)).toEqual([0, 0, 255]);
    const bare = await t.pixels((await fxRun(t, { give: 'all', fxA: 'wire' }, { image: base })).image as ImageValue);
    expect(rgb(bare, 16, 16)).toEqual([100, 100, 100]);
  });

  it('the smallest region wins where regions overlap, whatever their order', async () => {
    const { t, base, a, b } = await setup();
    for (const order of [0, 1]) {
      const big = R(1, [0.1, 0.1, 0.9, 0.9]);
      const small = R(2, [0.4, 0.4, 0.6, 0.6]);
      list = order ? [small, big] : [big, small];
      // by size: the big one is A (red), the small one B (green)
      const px = await t.pixels((await fxRun(t, { give: 'size' }, { image: base, fx1: a, fx2: b })).image as ImageValue);
      expect(rgb(px, 32, 32)).toEqual([0, 255, 0]);
      expect(rgb(px, 16, 32)).toEqual([255, 0, 0]);
    }
  });

  it('an unassigned small region inside a big one shows the original', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.1, 0.1, 0.9, 0.9], 'car'), R(2, [0.4, 0.4, 0.6, 0.6], 'person')];
    const px = await t.pixels((await fxRun(t, { give: 'label', labelsA: 'car' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(px, 32, 32)).toEqual([100, 100, 100]);
    expect(rgb(px, 16, 32)).toEqual([255, 0, 0]);
  });

  it('ellipse and rounded shapes cut the corners', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.1, 0.1, 0.9, 0.9])];
    const ell = await t.pixels((await fxRun(t, { shape: 'ellipse' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(ell, 32, 32)).toEqual([255, 0, 0]);
    expect(rgb(ell, 9, 9)).toEqual([100, 100, 100]);
    const rr = await t.pixels((await fxRun(t, { shape: 'rounded', roundness: 0.5 }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(rr, 7, 7)).toEqual([100, 100, 100]);
    expect(rgb(rr, 32, 7)).toEqual([255, 0, 0]);
  });

  it('grow enlarges (and shrinks) the area; feather softens the edge', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])]; // 16..48
    const plain = await t.pixels((await fxRun(t, {}, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(plain, 12, 32)).toEqual([100, 100, 100]);
    const big = await t.pixels((await fxRun(t, { grow: 25 }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(big, 12, 32)).toEqual([255, 0, 0]); // 25% of 32 px = 8 px each side
    expect(rgb(big, 6, 32)).toEqual([100, 100, 100]);
    const small = await t.pixels((await fxRun(t, { grow: -25 }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(small, 20, 32)).toEqual([100, 100, 100]);
    expect(rgb(small, 32, 32)).toEqual([255, 0, 0]);
    const soft = await t.pixels((await fxRun(t, { feather: 12 }, { image: base, fx1: a })).image as ImageValue);
    const edge = soft.at(16, 32)[0];
    expect(edge).toBeGreaterThan(130);
    expect(edge).toBeLessThan(230);
    expect(rgb(soft, 32, 32)).toEqual([255, 0, 0]);
  });

  it('invert puts effect A outside and the original inside; mix blends', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.25, 0.25, 0.75, 0.75])];
    const px = await t.pixels((await fxRun(t, { invert: true }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(px, 32, 32)).toEqual([100, 100, 100]);
    expect(rgb(px, 4, 4)).toEqual([255, 0, 0]);
    const half = await t.pixels((await fxRun(t, { amount: 0.5 }, { image: base, fx1: a })).image as ImageValue);
    expect(half.at(32, 32)[0]).toBeGreaterThan(170);
    expect(half.at(32, 32)[0]).toBeLessThan(190);
  });

  it('the mask output covers every affected area (and only assigned ones)', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4], 'car'), R(2, [0.6, 0.6, 0.9, 0.9], 'person')];
    const out = await fxRun(t, { give: 'label', labelsA: 'car' }, { image: base, fx1: a });
    const m = await t.pixels(out.mask as MaskValue);
    expect(m.at(16, 16)[0]).toBe(255);
    expect(m.at(48, 48)[0]).toBe(0);
    expect(m.at(32, 32)[0]).toBe(0);
    const inv = await t.pixels((await fxRun(t, { invert: true }, { image: base, fx1: a })).mask as MaskValue);
    expect(inv.at(16, 16)[0]).toBe(0);
    expect(inv.at(32, 32)[0]).toBe(255);
  });

  it('a shape mask limits the effect to where it is white inside the box', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [0.1, 0.1, 0.9, 0.9])];
    const matte = t.maskFn(SIZE, SIZE, (x) => (x < 32 ? 1 : 0));
    const px = await t.pixels((await fxRun(t, {}, { image: base, fx1: a, matte })).image as ImageValue);
    expect(rgb(px, 20, 32)).toEqual([255, 0, 0]);
    expect(rgb(px, 44, 32)).toEqual([100, 100, 100]);
    expect(rgb(px, 4, 32)).toEqual([100, 100, 100]); // white mask but outside the box
  });

  it('handles 64 regions in one pass, each with its own effect', async () => {
    const { t, base, a, b, c } = await setup();
    const big = 256;
    const img = t.solid(big, big, GREY);
    list = Array.from({ length: 64 }, (_, i) => {
      const cx = (i % 8) / 8, cy = Math.floor(i / 8) / 8;
      return R(i + 1, [cx + 0.01, cy + 0.01, cx + 0.115, cy + 0.115]);
    });
    void base; void a; void b;
    const fa = t.solid(big, big, RED), fb = t.solid(big, big, GREEN), fc = t.solid(big, big, BLUE);
    const px = await t.pixels((await fxRun(t, { give: 'cycle' }, { image: img, fx1: fa, fx2: fb, fx3: fc })).image as ImageValue);
    for (let i = 0; i < 64; i++) {
      const x = Math.round(((i % 8) / 8 + 0.06) * big), y = Math.round((Math.floor(i / 8) / 8 + 0.06) * big);
      const want = [RED, GREEN, BLUE][i % 3].slice(0, 3);
      expect(rgb(px, x, y), `region ${i}`).toEqual(want);
    }
    void c;
  });

  it('effect pictures of another size are stretched over the frame', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.5, 0, 1, 1])];
    const small = t.fromFn(2, 2, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255]));
    const px = await t.pixels((await fxRun(t, {}, { image: base, fx1: small })).image as ImageValue);
    expect(rgb(px, 40, 30)).toEqual([0, 255, 0]);
    expect(rgb(px, 20, 30)).toEqual([100, 100, 100]);
  });
});

describe('built-in effects (GPU)', () => {
  const OLD = { fxA: 'wire', fxB: 'wire', fxC: 'wire', fxD: 'wire' };
  const BOX = [0.25, 0.25, 0.75, 0.75] as const; // texels 16..48 of 64
  // a scene with detail: stripes of color so every built-in has something to change
  const scene = (t: Harness) => t.fromFn(SIZE, SIZE, (x, y) => [(((x >> 1) + (y >> 1)) % 2) * 255, (y * 4) % 256, (x * 4) % 256, 255]);
  const inside = (px: { at(x: number, y: number): number[] }, ref: { at(x: number, y: number): number[] }) => {
    let d = 0;
    for (let y = 20; y < 44; y += 3) for (let x = 20; x < 44; x += 3) for (let c = 0; c < 3; c++) d += Math.abs(px.at(x, y)[c] - ref.at(x, y)[c]);
    return d;
  };
  const same = (px: { at(x: number, y: number): number[] }, ref: { at(x: number, y: number): number[] }) => {
    let d = 0;
    for (const [x, y] of [[2, 2], [60, 5], [5, 60], [58, 58], [32, 6], [12, 32]]) for (let c = 0; c < 4; c++) d += Math.abs(px.at(x, y)[c] - ref.at(x, y)[c]);
    return d;
  };

  it('every built-in changes the inside of the region and leaves the outside untouched', async () => {
    const { t } = await setup();
    const img = scene(t);
    list = [R(1, [...BOX])];
    const ref = await t.pixels(img);
    for (const kind of ['pixelate', 'blur', 'invert', 'bw', 'tint', 'brighten', 'darken', 'outline', 'hide', 'solid', 'dither', 'oilslick', 'smear', 'voxel']) {
      const px = await t.pixels((await fxRun(t, { fxA: kind, colA: [0, 1, 0, 1], amtA: 1 }, { image: img })).image as ImageValue);
      expect(inside(px, ref), kind).toBeGreaterThan(100);
      expect(same(px, ref), `${kind} outside`).toBe(0);
    }
  });

  it('specific looks: invert flips, solid fills, hide clears, black and white has no color', async () => {
    const { t, base } = await setup();
    list = [R(1, [...BOX])];
    const at = async (params: Record<string, unknown>, img = base) => t.pixels((await fxRun(t, params, { image: img })).image as ImageValue);
    expect(rgb(await at({ fxA: 'invert' }), 32, 32)).toEqual([155, 155, 155]);
    expect(rgb(await at({ fxA: 'solid', colA: [0, 0, 1, 1] }), 32, 32)).toEqual([0, 0, 255]);
    expect((await at({ fxA: 'hide' })).at(32, 32)[3]).toBe(0);
    const bw = await at({ fxA: 'bw' }, t.solid(SIZE, SIZE, [200, 40, 40, 255]));
    const [r, g, b] = rgb(bw, 32, 32);
    expect(Math.abs(r - g)).toBeLessThan(3);
    expect(Math.abs(g - b)).toBeLessThan(3);
    const dark = await at({ fxA: 'darken', amtA: 1 });
    expect(dark.at(32, 32)[0]).toBeLessThan(25);
    const bright = await at({ fxA: 'brighten', amtA: 1 });
    expect(bright.at(32, 32)[0]).toBeGreaterThan(200);
  });

  it('new looks: dither uses few levels, voxel has lit and shaded edges, smear and oil slick change the region', async () => {
    const { t } = await setup();
    const img = scene(t);
    list = [R(1, [...BOX])];
    const ref = await t.pixels(img);
    for (const kind of ['dither', 'oilslick', 'smear', 'voxel']) {
      const px = await t.pixels((await fxRun(t, { fxA: kind, amtA: 0.8 }, { image: img })).image as ImageValue);
      expect(inside(px, ref), kind).toBeGreaterThan(100);
      expect(same(px, ref), `${kind} outside`).toBe(0);
    }
    const d = await t.pixels((await fxRun(t, { fxA: 'dither', amtA: 1 }, { image: img })).image as ImageValue);
    const vals = new Set<number>();
    for (let y = 20; y < 44; y++) for (let x = 20; x < 44; x++) vals.add(d.at(x, y)[1]);
    expect(vals.size).toBeLessThanOrEqual(3);
  });

  it('amount 0 leaves the picture as it was', async () => {
    const { t } = await setup();
    const img = scene(t);
    list = [R(1, [...BOX])];
    const ref = await t.pixels(img);
    for (const kind of ['pixelate', 'blur', 'invert', 'bw', 'brighten', 'darken', 'outline', 'dither', 'oilslick', 'smear', 'voxel']) {
      const px = await t.pixels((await fxRun(t, { fxA: kind, amtA: 0 }, { image: img })).image as ImageValue);
      expect(inside(px, ref) / 96, kind).toBeLessThan(3);
    }
  });

  it('a wired picture takes over from the built-in effect', async () => {
    const { t, base, a } = await setup();
    list = [R(1, [...BOX])];
    const px = await t.pixels((await fxRun(t, { fxA: 'invert' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(px, 32, 32)).toEqual([255, 0, 0]);
  });

  it('built-ins B and C are shared out like wired pictures', async () => {
    const { t, base } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4]), R(2, [0.6, 0.6, 0.9, 0.9])];
    const px = await t.pixels((await fxRun(t, { give: 'cycle', fxA: 'invert', fxB: 'solid', colB: [0, 1, 0, 1] }, { image: base })).image as ImageValue);
    expect(rgb(px, 16, 16)).toEqual([155, 155, 155]);
    expect(rgb(px, 48, 48)).toEqual([0, 255, 0]);
  });

  it('invert uses the first built-in effect outside the regions', async () => {
    const { t, base } = await setup();
    list = [R(1, [...BOX])];
    const px = await t.pixels((await fxRun(t, { fxA: 'solid', colA: [1, 0, 0, 1], invert: true }, { image: base })).image as ImageValue);
    expect(rgb(px, 4, 4)).toEqual([255, 0, 0]);
    expect(rgb(px, 32, 32)).toEqual([100, 100, 100]);
  });

  it('an old node (every effect by wire, nothing stored for the new params) renders as before', async () => {
    const { t, base, a, b } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4]), R(2, [0.6, 0.6, 0.9, 0.9])];
    // 0.48.0 form: no fxA..fxD, amtA.. stored at all: the engine reads `absent` ('wire')
    const out = await t.run('region-fx', { give: 'cycle' }, { regions: { node: 'fx-test-regions' }, image: base, fx1: a, fx2: b } as never);
    const px = await t.pixels(out.image as ImageValue);
    expect(rgb(px, 16, 16)).toEqual([255, 0, 0]);
    expect(rgb(px, 48, 48)).toEqual([0, 255, 0]);
    const bare = await t.pixels((await fxRun(t, OLD, { image: base })).image as ImageValue);
    expect(rgb(bare, 16, 16)).toEqual([100, 100, 100]);
  });

  it('switching built-ins compiles no new shader variant', async () => {
    const { t } = await setup();
    const img = scene(t);
    list = [R(1, [...BOX])];
    const count = () => t.gpu.stats().pipelineVariants['region-fx'] ?? 0;
    await fxRun(t, { fxA: 'pixelate' }, { image: img });
    const before = count();
    expect(before).toBeGreaterThan(0);
    for (const kind of ['blur', 'invert', 'bw', 'tint', 'brighten', 'darken', 'outline', 'hide', 'solid', 'dither', 'oilslick', 'smear', 'voxel']) await fxRun(t, { fxA: kind, amtA: 0.5 }, { image: img });
    await fxRun(t, { fxA: 'blur', fxB: 'solid', give: 'cycle' }, { image: img });
    expect(count()).toBe(before);
  });
});

describe('region-fx summary', () => {
  const base = { give: 'all', fxA: 'pixelate', fxB: 'off', fxC: 'off', fxD: 'off', invert: false };
  it('says what is missing, then what happens', () => {
    expect(regionFxSummary(base, new Set(['image']))).toMatch(/No regions yet: wire a Detect node into Regions/);
    expect(regionFxSummary(base, new Set())).toMatch(/Needs a picture/);
    expect(regionFxSummary(base, new Set(['image', 'regions']))).toBe('A pixelate');
    expect(regionFxSummary({ ...base, fxB: 'blur', give: 'cycle' }, new Set(['image', 'regions']))).toBe('A pixelate, B blur · take turns by region');
    expect(regionFxSummary({ ...base, fxA: 'off' }, new Set(['image', 'regions']))).toMatch(/No effect chosen/);
    expect(regionFxSummary({ ...base, fxA: 'wire' }, new Set(['image', 'regions', 'fx1']))).toBe('A your picture');
    expect(regionFxSummary({ ...base, invert: true }, undefined)).toBe('A pixelate · everything except the regions');
  });
});

describe('region-fx picture color', () => {
  it('a picture wired into an effect color paints Solid pixel by pixel', async () => {
    const t = await harness([regionsSource('fx-test-regions', () => [R(1, [0, 0, 1, 1])])]);
    const pic = t.fromFn(SIZE, SIZE, (x) => (x < SIZE / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const px = await t.pixels((await fxRun(t, { fxA: 'solid' }, { image: t.solid(SIZE, SIZE, GREY), colA: pic })).image as ImageValue);
    expect(rgb(px, 4, 32)).toEqual([255, 0, 0]);
    expect(rgb(px, SIZE - 5, 32)).toEqual([0, 0, 255]);
  });
});

/** A round shape: a disc filling a square box, as a 32 x 32 grid. */
const DISC = packShape(Array.from({ length: 32 * 32 }, (_, i) => (Math.hypot((i % 32) + 0.5 - 16, Math.floor(i / 32) + 0.5 - 16) <= 15 ? 1 : 0)), 32, 32)!;
const ROUND = (id: number, box: [number, number, number, number]): Region => ({ ...R(id, box), shape: DISC });

describe('region-fx: cut to the object shape (GPU)', () => {
  it('a round shape in a square box affects only the round part (Automatic and Object shape)', async () => {
    const { t, base, a } = await setup();
    list = [ROUND(1, [0.1, 0.1, 0.9, 0.9])]; // box 6.4 .. 57.6
    for (const cut of ['auto', 'object']) {
      const px = await t.pixels((await fxRun(t, { cut }, { image: base, fx1: a })).image as ImageValue);
      expect(rgb(px, 32, 32)).toEqual([255, 0, 0]);
      expect(rgb(px, 32, 9)).toEqual([255, 0, 0]); // top middle of the circle
      expect(rgb(px, 9, 9)).toEqual([100, 100, 100]); // box corner: not part of the thing
      expect(rgb(px, 55, 55)).toEqual([100, 100, 100]);
      expect(rgb(px, 3, 32)).toEqual([100, 100, 100]); // outside the box
    }
  });

  it('Box ignores the shape: the whole box is affected', async () => {
    const { t, base, a } = await setup();
    list = [ROUND(1, [0.1, 0.1, 0.9, 0.9])];
    const px = await t.pixels((await fxRun(t, { cut: 'box' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(px, 9, 9)).toEqual([255, 0, 0]);
  });

  it('a region with no shape keeps its box under Automatic and Object shape; projects without shapes are pixel-identical to Box', async () => {
    const { t, base, a, b } = await setup();
    list = [R(1, [0.1, 0.1, 0.4, 0.4]), R(2, [0.5, 0.5, 0.9, 0.9])];
    const params = { give: 'cycle', shape: 'rounded', roundness: 0.4, feather: 3, grow: 10 };
    const ref = await t.pixels((await fxRun(t, { ...params, cut: 'box' }, { image: base, fx1: a, fx2: b })).image as ImageValue);
    for (const cut of ['auto', 'object']) {
      const px = await t.pixels((await fxRun(t, { ...params, cut }, { image: base, fx1: a, fx2: b })).image as ImageValue);
      expect(Array.from(px.data)).toEqual(Array.from(ref.data));
    }
    // a mix: the shaped one is round, the plain one is still a box
    list = [ROUND(1, [0.1, 0.1, 0.5, 0.5]), R(2, [0.55, 0.55, 0.95, 0.95])];
    const mix = await t.pixels((await fxRun(t, { cut: 'auto' }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(mix, 7, 7)).toEqual([100, 100, 100]); // corner of the round one
    expect(rgb(mix, 36, 36)).toEqual([255, 0, 0]); // corner of the plain one
  });

  it('an old saved node (no Cut to stored) reads as Box, so old projects render as before', () => {
    expect((regionFx.params.cut as { absent?: string }).absent).toBe('box');
    expect(regionFx.params.cut.default).toBe('auto');
  });

  it('Shape edge softens the outline; the Area output follows the outline too', async () => {
    const { t, base, a } = await setup();
    list = [ROUND(1, [0.1, 0.1, 0.9, 0.9])]; // disc radius ~24 px around (32, 32)
    const crisp = await t.pixels((await fxRun(t, { cut: 'object', shapeEdge: 0 }, { image: base, fx1: a })).image as ImageValue);
    const soft = await t.pixels((await fxRun(t, { cut: 'object', shapeEdge: 30 }, { image: base, fx1: a })).image as ImageValue);
    const at = (px: { at(x: number, y: number): number[] }) => px.at(32 + 21, 32)[0];
    // inside the edge a crisp outline is fully on, a very soft one is partly off
    expect(at(crisp)).toBeGreaterThan(at(soft));
    expect(at(soft)).toBeGreaterThan(100);
    const out = await fxRun(t, { cut: 'object' }, { image: base, fx1: a });
    const m = await t.pixels(out.mask as MaskValue);
    expect(m.at(32, 32)[0]).toBe(255);
    expect(m.at(9, 9)[0]).toBe(0);
  });

  it('Feather also softens an outline (the larger of Feather and Shape edge wins)', async () => {
    const { t, base, a } = await setup();
    list = [ROUND(1, [0.1, 0.1, 0.9, 0.9])];
    const crisp = await t.pixels((await fxRun(t, { cut: 'object', feather: 0 }, { image: base, fx1: a })).image as ImageValue);
    const soft = await t.pixels((await fxRun(t, { cut: 'object', feather: 30 }, { image: base, fx1: a })).image as ImageValue);
    expect(crisp.at(32 + 21, 32)[0]).toBeGreaterThan(soft.at(32 + 21, 32)[0]);
  });

  it('Box shape and Roundness hide when Cut to is Object shape', () => {
    expect((regionFx.params.shape as { visibleIf: (p: unknown) => boolean }).visibleIf({ cut: 'object' })).toBe(false);
    expect((regionFx.params.shape as { visibleIf: (p: unknown) => boolean }).visibleIf({ cut: 'auto' })).toBe(true);
  });

  it('the Shape mask input still multiplies with the outline, and Grow keeps the outline in step with the box', async () => {
    const { t, base, a } = await setup();
    list = [ROUND(1, [0.25, 0.25, 0.75, 0.75])]; // 16..48
    const matte = t.maskFn(SIZE, SIZE, (x) => (x < 32 ? 1 : 0));
    const px = await t.pixels((await fxRun(t, { cut: 'object' }, { image: base, fx1: a, matte })).image as ImageValue);
    expect(rgb(px, 24, 32)).toEqual([255, 0, 0]);
    expect(rgb(px, 40, 32)).toEqual([100, 100, 100]);
    const big = await t.pixels((await fxRun(t, { cut: 'object', grow: 25 }, { image: base, fx1: a })).image as ImageValue);
    expect(rgb(big, 12, 32)).toEqual([255, 0, 0]); // the grown disc reaches 8 px further out
    expect(rgb(big, 10, 10)).toEqual([100, 100, 100]);
  });
});
