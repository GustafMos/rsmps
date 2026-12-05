import { describe, expect, it } from 'vitest';
import { seamRatio } from '../../lib/copy-testutil';
import { harness } from '../../testing';
import { cachedMeshCount, fitModel, modelCopyBudget } from '../../lib/array-3d-mesh';
import type { ParsedModel } from '../../lib/gen-model';
import type { CameraValue, ModelValue } from '../../types';

const project = { width: 64, height: 64 };
const RED: [number, number, number, number] = [255, 0, 0, 255];

const run = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, inputs: Record<string, unknown>, seconds?: number) =>
  t.pixels((await t.run('array-3d', params, inputs as never, { project, seconds })).image as never);

describe('array-3d', () => {
  it('draws one card in the middle with transparency around it', async () => {
    const t = await harness();
    const px = await run(t, { countX: 1, countY: 1, countZ: 1 }, { image: t.solid(8, 8, RED) });
    expect([px.width, px.height]).toEqual([64, 64]);
    expect(px.at(32, 32)).toEqual(RED);
    expect(px.at(2, 2)[3]).toBe(0);
  });

  it('depth buffer decides overlaps: the nearer card wins whatever the draw order', async () => {
    const t = await harness();
    const params = { countX: 1, countY: 1, countZ: 2, spacingZ: 1, cardWidth: 2, tintMode: 'fill', tintA: [1, 0, 0, 1], tintB: [0, 0, 1, 1] };
    const px = await run(t, params, { image: t.solid(8, 8, [200, 200, 200, 255]) });
    // card 0 is nearest (z = 0, camera on -z) and is drawn FIRST; card 1 is behind it and drawn second
    expect(px.at(32, 32)).toEqual(RED);
    const back = await run(t, { ...params, travel: 0, tintA: [0, 0, 1, 1], tintB: [1, 0, 0, 1] }, { image: t.solid(8, 8, [200, 200, 200, 255]) });
    expect(back.at(32, 32)).toEqual([0, 0, 255, 255]);
  });

  it('alpha test: transparent texels of a near card show the card behind', async () => {
    const t = await harness();
    // left half transparent
    const src = t.fromFn(8, 8, (x) => [200, 200, 200, x < 4 ? 0 : 255]);
    const px = await run(t, { countX: 1, countY: 1, countZ: 2, spacingZ: 0.5, cardWidth: 2, cardRoll: 180, tintMode: 'fill', tintA: [1, 0, 0, 1], tintB: [0, 0, 1, 1] }, { image: src });
    // card 0 (red) only has a right half; its left half lets the (smaller-looking) blue card behind show through
    const right = px.at(40, 32);
    expect(right).toEqual(RED);
    const left = px.at(24, 32);
    expect(left[3]).toBe(255);
    expect(left[2]).toBeGreaterThan(200);
    expect(left[0]).toBe(0);
  });

  it('refuses more than 20,000 cards with a readable error', async () => {
    const t = await harness();
    await expect(run(t, { countX: 40, countY: 40, countZ: 20 }, { image: t.solid(4, 4, RED) })).rejects.toThrow(/20,000/);
    await expect(run(t, { layout: 'tunnel', countX: 100, countZ: 300 }, { image: t.solid(4, 4, RED) })).rejects.toThrow(/limit/);
  });

  it('every layout renders something', async () => {
    const t = await harness();
    const src = t.fromFn(8, 8, (x, y) => [x * 30, y * 30, 120, 255]);
    for (const layout of ['grid', 'tunnel', 'ring', 'helix']) {
      const px = await run(t, { layout, countX: 6, countY: 2, countZ: 6 }, { image: src });
      let filled = 0;
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) filled++;
      expect(filled, layout).toBeGreaterThan(40);
    }
  });

  it('a wired camera replaces the default one', async () => {
    const t = await harness();
    const cam: CameraValue = { kind: 'camera', projection: 'orthographic', fov: 40, orthoSize: 8, position: [0, 0, -5], target: [0, 0, 0], roll: 0, shift: [0, 0] };
    const src = t.solid(8, 8, RED);
    const a = await run(t, { countX: 1, countY: 1, countZ: 1 }, { image: src });
    const b = await run(t, { countX: 1, countY: 1, countZ: 1 }, { image: src, camera: cam });
    // orthographic, 8 units across, card 1 unit wide: 8 pixels wide, much smaller than the default framing
    expect(b.at(32, 32)).toEqual(RED);
    expect(b.at(20, 32)[3]).toBe(0);
    expect(a.at(20, 32)[3]).toBeGreaterThan(0);
  });

  it('sprite sheet: each card shows its own sprite', async () => {
    const t = await harness();
    const src = t.fromFn(8, 4, (x) => (x < 4 ? RED : [0, 0, 255, 255]));
    const px = await run(t, { countX: 2, countY: 1, countZ: 1, spacingX: 1.2, cardWidth: 1, sheetColumns: 2, sheetRows: 1 }, { image: src });
    let left = 0;
    let right = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const [r, , b, a] = px.at(x, y);
        if (a < 255) continue;
        if (x < 32 && r > 200) left++;
        if (x >= 32 && b > 200) right++;
      }
    }
    expect(left).toBeGreaterThan(100);
    expect(right).toBeGreaterThan(100);
  });

  it('fog fades far cards to the fog colour', async () => {
    const t = await harness();
    const base = { layout: 'tunnel', countX: 1, countZ: 6, radius: 0, spacingZ: 2, cardWidth: 4, stepRotate: 0 };
    const src = t.solid(4, 4, [255, 255, 255, 255]);
    const clear = await run(t, base, { image: src });
    const fogged = await run(t, { ...base, fog: true, fogColor: [0, 0, 0, 1], fogStart: 0.5, fogEnd: 2 }, { image: src });
    expect(clear.at(32, 32)[0]).toBeGreaterThan(200);
    expect(fogged.at(32, 32)[0]).toBeLessThan(clear.at(32, 32)[0]);
  });

  it('streams forever: a whole number of spacings per loop closes the loop; colours by depth too', async () => {
    const t = await harness();
    const src = t.fromFn(8, 8, (x, y) => [x * 30, y * 30, 150, 255]);
    const a = await seamRatio(t, 'array-3d', { layout: 'tunnel', countX: 4, countZ: 6, radius: 1.5, stepRotate: 20, travel: 1, fog: true, fogStart: 3, fogEnd: 9 }, { image: src }, 12, { width: 48, height: 48 });
    expect(a.motion).toBeGreaterThan(0.3);
    expect(a.wrap).toBeLessThan(a.max * 1.5 + 0.5);
    const b = await seamRatio(t, 'array-3d', { layout: 'grid', countX: 3, countY: 3, countZ: 5, travel: 2, colourBy: 'depth', tintMode: 'multiply', hueStep: 40 }, { image: src }, 12, { width: 48, height: 48 });
    expect(b.wrap).toBeLessThan(b.max * 1.5 + 0.5);
    const c = await seamRatio(t, 'array-3d', { layout: 'ring', countX: 7, countY: 2, orbit: 1 }, { image: src }, 12, { width: 48, height: 48 });
    expect(c.motion).toBeGreaterThan(0.3);
    expect(c.wrap).toBeLessThan(c.max * 1.5 + 0.5);
  });

  it('one draw call and no new pipeline whatever the card count', async () => {
    const t = await harness();
    const src = t.solid(4, 4, RED);
    await run(t, { countX: 2, countY: 2, countZ: 2 }, { image: src }); // warm-up: compiles the one pipeline
    const device = t.gpu.device;
    const queue = device.queue as unknown as { submit: (b: unknown[]) => void };
    const realSubmit = queue.submit.bind(queue);
    let submits = 0;
    queue.submit = (b) => {
      submits++;
      realSubmit(b);
    };
    const dev = device as unknown as { createRenderPipeline: (d: unknown) => unknown; createShaderModule: (d: unknown) => unknown };
    const rp = dev.createRenderPipeline.bind(dev);
    const sm = dev.createShaderModule.bind(dev);
    let pipelines = 0;
    let modules = 0;
    dev.createRenderPipeline = (d) => (pipelines++, rp(d));
    dev.createShaderModule = (d) => (modules++, sm(d));
    try {
      await t.run('array-3d', { countX: 25, countY: 25, countZ: 30, spacingX: 0.2, spacingY: 0.2, travel: 3, hueStep: 7 }, { image: src } as never, { project, seconds: 0.4 });
      await t.run('array-3d', { layout: 'tunnel', countX: 200, countZ: 100, fog: true, fogEnd: 33 }, { image: src } as never, { project });
    } finally {
      queue.submit = realSubmit;
      dev.createRenderPipeline = rp;
      dev.createShaderModule = sm;
    }
    expect(submits).toBe(2); // one command buffer (one render pass, one instanced draw) per render
    expect(pipelines).toBe(0);
    expect(modules).toBe(0);
  });
});

/* ---------------------------------------------------------------- 3D models */

const cube = (): ParsedModel => {
  // unit cube centred on the origin: 6 faces, 4 vertices each, outward normals
  const faces: [number[], number[]][] = [
    [[0, 0, -1], [1, 0, 0]], [[0, 0, 1], [-1, 0, 0]], [[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1]], [[0, 1, 0], [1, 0, 0]], [[0, -1, 0], [1, 0, 0]],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  faces.forEach(([n, u], f) => {
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) positions.push(...[0, 1, 2].map((k) => n[k] * 0.5 + u[k] * a * 0.5 + v[k] * b * 0.5)), normals.push(...n);
    const o = f * 4;
    indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const vertexCount = 24;
  return {
    positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(vertexCount * 2), colors: new Uint8Array(vertexCount * 4).fill(255),
    indices: new Uint32Array(indices), groups: [{ start: 0, count: 36, material: 0 }],
    materials: [{ baseColor: [1, 0.2, 0.2, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null }],
    bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }, vertexCount, triangleCount: 12, hasUVs: false, hasColors: false, notes: [],
  };
};
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const modelOf = (mesh = cube()): ModelValue => ({ kind: 'model', parts: [{ mesh, matrix: I4 }] });
const coverage = (px: { data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) n++;
  return n;
};

describe('array-3d with a 3D model', () => {
  it('copies a real model: lit cube in the middle, empty corners; no picture needed', async () => {
    const t = await harness();
    const px = await run(t, { countX: 1, countY: 1, countZ: 1, cardWidth: 1.4 }, { model: modelOf() });
    const c = px.at(32, 32);
    expect(c[3]).toBe(255);
    expect(c[0]).toBeGreaterThan(c[1] + 40); // red cube, lit
    expect(px.at(2, 2)[3]).toBe(0);
  });

  it('makes many copies on every layout', async () => {
    const t = await harness();
    const one = coverage(await run(t, { countX: 1, countY: 1, countZ: 1 }, { model: modelOf() }));
    const grid = coverage(await run(t, { countX: 3, countY: 3, countZ: 1, spacingX: 1.2, spacingY: 1.2 }, { model: modelOf() }));
    expect(grid).toBeGreaterThan(one);
    for (const layout of ['tunnel', 'ring', 'helix']) {
      const n = coverage(await run(t, { layout, countX: 6, countY: 2, countZ: 6 }, { model: modelOf() }));
      expect(n, layout).toBeGreaterThan(60);
    }
  });

  it('depth buffer: the nearer copy hides the one behind it, whatever the draw order', async () => {
    const t = await harness();
    const params = { countX: 1, countY: 1, countZ: 2, spacingZ: 1.5, cardWidth: 1.4, tintMode: 'fill', tintA: [0, 1, 0, 1], tintB: [0, 0, 1, 1] };
    const px = await run(t, params, { model: modelOf() });
    expect(px.at(32, 32)).toEqual([0, 255, 0, 255].map((v, i) => (i === 1 ? px.at(32, 32)[1] : v)));
    expect(px.at(32, 32)[1]).toBeGreaterThan(100); // near copy is green; the blue far one is hidden
    expect(px.at(32, 32)[2]).toBeLessThan(10);
  });

  it('the model wins over a wired picture, and the picture path is untouched without a model', async () => {
    const t = await harness();
    const img = t.solid(8, 8, RED);
    const both = await run(t, { countX: 1, countY: 1, countZ: 1 }, { model: modelOf(), image: img });
    const modelOnly = await run(t, { countX: 1, countY: 1, countZ: 1 }, { model: modelOf() });
    expect(Array.from(both.data)).toEqual(Array.from(modelOnly.data));
    const pic = await run(t, { countX: 1, countY: 1, countZ: 1 }, { image: img });
    expect(pic.at(32, 32)).toEqual(RED);
  });

  it('says what is missing when nothing is wired, and the summary names the model', async () => {
    const t = await harness();
    await expect(run(t, {}, {})).rejects.toThrow(/3D Model/);
    const def = (await import('./array-3d.node')).default;
    expect(def.summary!({ ...Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, (v as { default: unknown }).default])) } as never, new Set(['model', 'image']))).toMatch(/3D Model is used/);
  });

  it('loops with a model: the wrap step is no bigger than any other step', async () => {
    const t = await harness();
    const m = modelOf();
    const a = await seamRatio(t, 'array-3d', { countX: 1, countY: 1, countZ: 5, spacingZ: 1.5, travel: 2, cardWidth: 1.2, hueStep: 20, tintMode: 'multiply' }, { model: m } as never, 12, { width: 48, height: 48 });
    expect(a.motion).toBeGreaterThan(0.3);
    expect(a.wrap).toBeLessThan(a.max * 1.5 + 0.5);
    const r = await seamRatio(t, 'array-3d', { layout: 'ring', countX: 6, countY: 1, orbit: 1 }, { model: m } as never, 12, { width: 48, height: 48 });
    expect(r.motion).toBeGreaterThan(0.3);
    expect(r.wrap).toBeLessThan(r.max * 1.5 + 0.5);
  });

  it('keeps a still model on the GPU but never caches a model that changes every frame', async () => {
    const t = await harness();
    const still = modelOf();
    for (let i = 0; i < 3; i++) await run(t, { countX: 1, countY: 1, countZ: 1 }, { model: still });
    const kept = cachedMeshCount();
    expect(kept).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 12; i++) await run(t, { countX: 1, countY: 1, countZ: 1 }, { model: modelOf() });
    expect(cachedMeshCount()).toBe(kept);
  });

  it('lowers the copy count for heavy models and says why', () => {
    expect(modelCopyBudget(1000, 100)).toEqual({ copies: 100, note: '' });
    const b = modelCopyBudget(2_000_000, 100);
    expect(b.copies).toBe(10);
    expect(b.note).toMatch(/only 10 of 100 copies/);
    expect(modelCopyBudget(50_000_000, 5).copies).toBe(1);
  });

  it('fits a model into one card size, centred', () => {
    const { fits } = fitModel([{ mesh: { ...cube(), bounds: { min: [0, 0, 0], max: [2, 4, 1] } }, matrix: I4 }], 1);
    expect(fits[0].matrix[0]).toBeCloseTo(0.25);
    expect(fits[0].matrix[13]).toBeCloseTo(-0.5);
  });
});
