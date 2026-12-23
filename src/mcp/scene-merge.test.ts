import { expect, it } from 'vitest';
import { buildRecipe } from '../engine/lib/recipe';
import { createRegistry } from '../cli/nodes';
import { joinRecipes, mergeShapes } from './scene-merge';
import type { SceneInput } from './scene-request';
import { makeScene } from './scene-tool';
import type { SpecNode, ToolCtx } from './tools';

const box = (recipe: string, size?: number) => ({ recipe, place: size ? { objectScale: size, moveX: 10 } : {} });
const span = (v: number[]) => [Math.min(...v.filter((_, i) => i % 3 === 0)), Math.max(...v.filter((_, i) => i % 3 === 0))];

it('joined recipes put each shape where its group put it, names kept apart', async () => {
  const two = 'side = box 1 1 1 | at 0 1 0\nside | add (box 1 1 1)';
  const text = joinRecipes([box(two), box(two, 2)]);
  const one = (await buildRecipe(two)).mesh;
  const both = (await buildRecipe(text)).mesh;
  expect(both.f.length).toBe(one.f.length * 2);
  expect(span(both.v)).toEqual([-0.5, 11]);
});

it('a group of many shapes becomes one 3D Modeler per look, and pointed-at shapes stay', async () => {
  const nodes: SpecNode[] = [{ id: 'house', type: 'group-3d', params: {} }, { id: 'red', type: 'material' }, { id: 'blue', type: 'material' }];
  const wires: string[] = [];
  for (let i = 0; i < 6; i++) {
    nodes.push({ id: `w${i}`, type: 'modeler-3d', params: { startShape: 'recipe', recipe: 'box 1 1 1', shading: 'angle', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } }, { id: `w${i}_place`, type: 'group-3d', params: { moveX: i * 2 } });
    wires.push(`${i < 4 ? 'red' : 'blue'}.material -> w${i}.material`, `w${i}.model -> w${i}_place.models`, `w${i}_place.model -> house.models`);
  }
  const all = await mergeShapes(nodes, wires, new Set());
  expect(all.nodes.map((n) => n.id).sort()).toEqual(['blue', 'house', 'house_blue', 'house_red', 'red']);
  expect(all.wires).toContain('red.material -> house_red.material');
  expect((await mergeShapes(nodes, wires, new Set(['w0']))).nodes.map((n) => n.id)).toContain('w0');
});

it('"separate": true keeps five turned oak posts as five named Modelers, also through "change"', async () => {
  const registry = createRegistry();
  const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };
  const posts = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`post${i + 1}`, { recipe: 'box 0.2 1 0.2', look: 'oak', at: [i, 0.5, 0], turn: i * 10 }]));
  const labels = async (request: Record<string, unknown>) => {
    const made = await makeScene(ctx, request as unknown as SceneInput, { saves: true });
    if (!made.ok) throw new Error(made.errors.join('\n'));
    return made.build.graph.nodes.filter((n) => n.type === 'modeler-3d').map((n) => n.label);
  };
  const request = { parts: { fence: { parts: posts } } };
  expect((await labels(request)).length).toBeLessThan(5);
  const five = [1, 2, 3, 4, 5].map((i) => `Post ${i}`);
  expect((await labels({ ...request, separate: true })).sort()).toEqual(five);
  expect((await labels({ change: 'last', parts: {}, seconds: 3 })).sort()).toEqual(five);
  // a short name, or one that is also its look's, is a name too
  const box = { recipe: 'box 1 1 1', look: 'oak' };
  expect((await labels({ separate: true, parts: { oak: box, box: { ...box, at: [2, 0, 0] } } })).sort()).toEqual(['Box', 'Oak']);
});

it('a tipped shape is joined only when its pattern does not depend on the way the model stands', async () => {
  const joined = async (look: SpecNode, turn: Record<string, number>) => {
    const nodes: SpecNode[] = [{ id: 'frame', type: 'group-3d', params: {} }, look];
    const wires: string[] = [];
    for (let i = 0; i < 4; i++) {
      nodes.push({ id: `w${i}`, type: 'modeler-3d', params: { startShape: 'recipe', recipe: `box ${i + 1} 0.2 0.2`, shading: 'angle' } }, { id: `w${i}_place`, type: 'group-3d', params: { moveY: i, ...turn } });
      wires.push(`look.material -> w${i}.material`, `w${i}.model -> w${i}_place.models`, `w${i}_place.model -> frame.models`);
    }
    return (await mergeShapes(nodes, wires, new Set())).merged;
  };
  const look = (type: string, params?: Record<string, unknown>): SpecNode => ({ id: 'look', type, params });
  expect(await joined(look('preset:oak'), { rotZ: 90 })).toBe(4);
  expect(await joined(look('preset:oak', { 'Texture runs along': 'x' }), { rotZ: 90 })).toBe(0);
  expect(await joined(look('preset:brick'), { rotZ: 90 })).toBe(0);
  expect(await joined(look('preset:brick'), { rotY: 90 })).toBe(4);
  expect(await joined(look('material', { model: 'plastic' }), { rotZ: 90 })).toBe(4);
});
