import { expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, ModelValue } from '../../types';
import tree from './tree.node';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 160, fps: 24, duration: 4, loop: false };

async function run(params: Record<string, unknown>, seconds = 1, inputs: Record<string, never> = {}) {
  const t = await H();
  return t.run('tree', params, inputs, { project, seconds });
}
const covered = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let n = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) n++;
  return n;
};
const tris = (m: ModelValue, variant?: number) => m.parts.filter((q) => variant === undefined || q.variant === variant).reduce((s, q) => s + q.mesh.triangleCount, 0);

it('explains itself in plain words and keeps its main list short', () => {
  expect(tree.title).toBe('Tree');
  expect(tree.category).toBe('environment');
  const steps = tree.guide!.steps.join(' ');
  expect(steps).toMatch(/Scatter on Terrain/);
  expect(steps).toMatch(/Pixel Art/);
  expect(steps).toMatch(/3D Scene/);
  expect(tree.params.leafColor).toMatchObject({ perPixel: true, label: 'Leaf color' });
  expect(tree.params.barkColor).toMatchObject({ perPixel: true, label: 'Bark color' });
  const main = Object.values(tree.params).filter((q) => !(q as { advanced?: boolean }).advanced);
  expect(main.length).toBeLessThanOrEqual(11);
  expect(tree.summary!({ kind: 'pine', height: 8, variants: 3, wind: 0 } as never, new Set())).toBe('Pine, 8 m · 3 variants · wind: still');
});

it('draws a tree on a see-through background with no wires, and gives a 3D Model of metres standing on y = 0', async () => {
  const t = await H();
  const out = await run({});
  const px = await t.pixels(out.image as ImageValue);
  const c = covered(px);
  expect(c).toBeGreaterThan(project.width * project.height * 0.05);
  expect(c).toBeLessThan(project.width * project.height * 0.7);
  expect(px.data[3]).toBeLessThan(10); // a corner is see-through
  const m = out.model as ModelValue;
  expect(m.kind).toBe('model');
  expect(m.parts).toHaveLength(2); // bark + leaves
  expect(m.parts.every((q) => q.variant === 0)).toBe(true);
  expect(tris(m)).toBeLessThan(30000);
  const top = Math.max(...m.parts.map((q) => q.mesh.bounds.max[1]));
  expect(top).toBeGreaterThan(5.5);
  expect(top).toBeLessThan(6.5);
  expect(m.parts[0].mesh.bounds.min[1]).toBeGreaterThan(-0.3);
  expect(m.parts[0].matrix[13]).toBe(0);
});

it('Bare has no leaf part; Pine and Bare draw', async () => {
  const t = await H();
  const bare = await run({ kind: 'bare' });
  expect((bare.model as ModelValue).parts).toHaveLength(1);
  expect(covered(await t.pixels(bare.image as ImageValue))).toBeGreaterThan(100);
  const pine = await run({ kind: 'pine' });
  expect(covered(await t.pixels(pine.image as ImageValue))).toBeGreaterThan(300);
});

it('Variants: N trees, each part tagged, all standing at the origin, grown from different seeds', async () => {
  const out = await run({ variants: 4 });
  const m = out.model as ModelValue;
  expect([...new Set(m.parts.map((q) => q.variant))]).toEqual([0, 1, 2, 3]);
  for (const q of m.parts) expect(q.matrix[12]).toBe(0); // placed at the origin: a scatter node moves them
  const a = m.parts.find((q) => q.variant === 0)!.mesh, b = m.parts.find((q) => q.variant === 1)!.mesh;
  expect(Array.from(a.positions.slice(0, 600)).join()).not.toBe(Array.from(b.positions.slice(0, 600)).join());
  // the leaf colour differs between variants
  const leaf = (v: number) => m.parts.filter((q) => q.variant === v)[1].mesh.colors;
  expect(Array.from(leaf(0).slice(0, 4)).join()).not.toBe(Array.from(leaf(3).slice(0, 4)).join());
  // without Leaf color variation they match in colour family
  const flat = (await run({ variants: 4, leafVariation: 0 })).model as ModelValue;
  const c0 = flat.parts.filter((q) => q.variant === 0)[1].mesh.colors, c3 = flat.parts.filter((q) => q.variant === 3)[1].mesh.colors;
  expect(Math.abs(c0[1] - c3[1])).toBeLessThan(60);
});

it('Wind: positions move over time, counts and triangles stay, wind 0 is the same every frame', async () => {
  const still1 = (await run({ wind: 0 }, 1)).model as ModelValue;
  const still2 = (await run({ wind: 0 }, 2)).model as ModelValue;
  expect(still2.parts[1].mesh).toBe(still1.parts[1].mesh);
  const w1 = (await run({ wind: 6 }, 1)).model as ModelValue;
  const w2 = (await run({ wind: 6 }, 2)).model as ModelValue;
  expect(w1.parts[1].mesh.vertexCount).toBe(still1.parts[1].mesh.vertexCount);
  expect(w1.parts[1].mesh.indices).toBe(w2.parts[1].mesh.indices);
  expect(w1.parts[1].mesh.liveKey).toBeTruthy();
  expect(Array.from(w1.parts[1].mesh.positions.slice(0, 90)).join()).not.toBe(Array.from(w2.parts[1].mesh.positions.slice(0, 90)).join());
  // same time again = same positions (deterministic)
  const again = (await run({ wind: 6 }, 1)).model as ModelValue;
  expect(Array.from(again.parts[1].mesh.positions.slice(0, 300)).join()).toBe(Array.from(w1.parts[1].mesh.positions.slice(0, 300)).join());
  expect(w1.parts[1].mesh.bounds).toEqual(still1.parts[1].mesh.bounds);
});

it('a wired leaf picture becomes the leaf: cards with the picture as the leaf part Material; a bark picture is the bark part Material', async () => {
  const t = await H();
  const pic = t.solid(32, 32, [255, 0, 255, 255]);
  const m = (await run({}, 1, { leafColor: pic } as never)).model as ModelValue;
  expect(m.parts[1].material?.maps.colorMap).toBe(pic);
  expect(m.parts[0].material).toBeNull();
  expect(m.parts[1].mesh.materials[0].alphaMode).toBe('mask');
  const bark = t.solid(16, 16, [90, 60, 30, 255]);
  const b = (await run({}, 1, { barkColor: bark } as never)).model as ModelValue;
  expect(b.parts[0].material?.maps.colorMap).toBe(bark);
});

it('Height scales the tree', async () => {
  const m = (await run({ height: 12 })).model as ModelValue;
  expect(Math.max(...m.parts.map((q) => q.mesh.bounds.max[1]))).toBeGreaterThan(11);
});

it("with Wind 0 the tree does not read the clock: it renders once over many frames, with wind every frame", async () => {
  const { addNode, createGraph } = await import('../../graph');
  const { RenderTally } = await import('../../testing');
  const t = await H();
  const frames = async (params: Record<string, unknown>, port: string) => {
    let g = createGraph('t');
    g.project = { ...g.project, ...project };
    const n = addNode(g, t.registry, 'tree', { x: 0, y: 0 }, params);
    g = n.graph;
    const tally = new RenderTally();
    let value: unknown = null;
    for (const s of [0, 0.5, 1, 1.5]) {
      const r = await t.engine.evaluate({ graph: g, node: n.node.id, seconds: s, port });
      tally.add(r);
      value = r.value;
    }
    return { count: tally.get(n.node.id), value };
  };
  expect((await frames({ wind: 0 }, 'model')).count).toBe(1);
  expect((await frames({ wind: 5 }, 'model')).count).toBe(4);
});
