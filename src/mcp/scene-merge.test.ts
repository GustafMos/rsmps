import { expect, it } from 'vitest';
import { buildRecipe } from '../engine/lib/recipe';
import { joinRecipes, mergeShapes } from './scene-merge';
import type { SpecNode } from './tools';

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
