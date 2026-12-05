import { expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, ModelValue } from '../../types';
import grass from './grass.node';
import flowers from './flowers.node';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 160, fps: 24, duration: 4, loop: false };
const run = async (id: string, params: Record<string, unknown>, seconds = 1, inputs: Record<string, never> = {}) => (await H()).run(id, params, inputs, { project, seconds });
const covered = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let n = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) n++;
  return n;
};
const tris = (m: ModelValue, variant?: number) => m.parts.filter((q) => variant === undefined || q.variant === variant).reduce((s, q) => s + q.mesh.triangleCount, 0);

for (const [id, def] of [['grass', grass], ['flowers', flowers]] as const) {
  it(`${id}: explains itself, keeps the main list short, and draws with no wires`, async () => {
    expect(def.category).toBe('environment');
    const steps = def.guide!.steps.join(' ');
    expect(steps).toMatch(/Scatter on Terrain/);
    expect(steps).toMatch(/Pixel Art/);
    expect(Object.values(def.params).filter((q) => !(q as { advanced?: boolean }).advanced).length).toBeLessThanOrEqual(10);
    const t = await H();
    const out = await run(id, {});
    const px = await t.pixels(out.image as ImageValue);
    expect(covered(px)).toBeGreaterThan(project.width * project.height * 0.02);
    expect(px.data[3]).toBeLessThan(10);
    const m = out.model as ModelValue;
    expect(m.kind).toBe('model');
    expect(m.parts.every((q) => q.variant === 0)).toBe(true);
    expect(tris(m)).toBeLessThan(4000);
    expect(Math.min(...m.parts.map((q) => q.mesh.bounds.min[1]))).toBeGreaterThan(-0.01);
  });

  it(`${id}: Variants are tagged, differ, and sit at the origin`, async () => {
    const m = (await run(id, { variants: 4 })).model as ModelValue;
    expect([...new Set(m.parts.map((q) => q.variant))]).toEqual([0, 1, 2, 3]);
    for (const q of m.parts) expect(q.matrix[12]).toBe(0);
    const a = m.parts.find((q) => q.variant === 0)!.mesh, b = m.parts.find((q) => q.variant === 1)!.mesh;
    expect(Array.from(a.positions.slice(0, 300)).join()).not.toBe(Array.from(b.positions.slice(0, 300)).join());
  });

  it(`${id}: Wind keeps counts, moves positions, 0 is the same mesh every frame, and loops`, async () => {
    const still1 = (await run(id, { wind: 0 }, 1)).model as ModelValue;
    const still2 = (await run(id, { wind: 0 }, 2)).model as ModelValue;
    expect(still2.parts[0].mesh).toBe(still1.parts[0].mesh);
    const w1 = (await run(id, { wind: 6 }, 1)).model as ModelValue;
    const w2 = (await run(id, { wind: 6 }, 2)).model as ModelValue;
    expect(w1.parts[0].mesh.vertexCount).toBe(still1.parts[0].mesh.vertexCount);
    expect(w1.parts[0].mesh.indices).toBe(w2.parts[0].mesh.indices);
    expect(Array.from(w1.parts[0].mesh.positions.slice(0, 300)).join()).not.toBe(Array.from(w2.parts[0].mesh.positions.slice(0, 300)).join());
    expect(w1.parts[0].mesh.bounds).toEqual(still1.parts[0].mesh.bounds);
    const again = (await run(id, { wind: 6 }, 1)).model as ModelValue;
    expect(Array.from(again.parts[0].mesh.positions.slice(0, 300)).join()).toBe(Array.from(w1.parts[0].mesh.positions.slice(0, 300)).join());
  });
}

it('grass: a wired picture becomes the blade Material', async () => {
  const t = await H();
  const pic = t.solid(16, 16, [200, 200, 0, 255]);
  const m = (await run('grass', {}, 1, { grassColor: pic } as never)).model as ModelValue;
  expect(m.parts[0].material?.maps.colorMap).toBe(pic);
});

it('flowers: a wired picture is the petal Material, the plant keeps vertex colours', async () => {
  const t = await H();
  const pic = t.solid(16, 16, [255, 0, 255, 255]);
  const m = (await run('flowers', {}, 1, { petalColor: pic } as never)).model as ModelValue;
  expect(m.parts[1].material?.maps.colorMap).toBe(pic);
  expect(m.parts[0].material).toBeNull();
});
