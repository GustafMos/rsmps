import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { validateGraph } from '../engine/graph';
import type { SceneInput } from './scene-request';
import { sceneReference } from './scene-page';
import { makeScene, type SceneResult } from './scene-tool';
import type { ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/' };
const box = (x: number) => `box 1 1 1 | at ${x} 0.5 0`;
type Made = Extract<SceneResult, { ok: true }>;
const made = async (input: unknown): Promise<Made> => {
  const r = await makeScene(ctx, input as SceneInput);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  expect(validateGraph(r.build.graph, registry)).toEqual([]);
  return r;
};
const of = (r: Made, type: string) => r.build.spec.nodes.filter((n) => n.type === type);
const wires = (r: Made, port: string) => r.build.graph.edges.filter((e) => e.to.port === port);
const wrong = async (input: unknown) => {
  const r = await makeScene(ctx, input as SceneInput);
  return r.ok ? '' : r.errors.join('\n');
};

describe('make_scene: wear', () => {
  it('lays real Wear Mask and Mix Material nodes over the look, sized from real metres', async () => {
    const r = await made({ unit: 'cm', parts: { a: { recipe: 'box 100 100 100 | at 0 50 0', look: 'red plastic', wear: 'damp' } } });
    expect(of(r, 'wear-mask')).toHaveLength(1);
    expect(of(r, 'mix-material')).toHaveLength(1);
    expect(wires(r, 'where')).toHaveLength(1);
    // the box is framed 3 scene units wide: 0.45 m of reach is a third of the Width three times over
    expect(of(r, 'wear-mask')[0].params!.width).toBeCloseTo((45 * 0.03) / 3, 2);
    const own = await made({ unit: 'cm', parts: { a: { recipe: 'box 100 100 100', wear: { kind: 'worn edges', width: 10, height: -1 } } } });
    expect(of(own, 'wear-mask')[0].params!.width).toBeCloseTo(0.3, 2);
    expect(of(own, 'mix-material')[0].params!.raise).toBeCloseTo(-0.03, 3);
  });

  it('rust starts low: edges and seams within reach of the ground, with few shape rules', async () => {
    const r = await made({ unit: 'm', parts: { a: { recipe: box(0), wear: ['rust', { kind: 'dirt', where: 'low' }] } } });
    const masks = of(r, 'wear-mask');
    expect(new Set(masks.map((m) => m.params!.where ?? 'edges'))).toEqual(new Set(['edges', 'low']));
    expect(wires(r, 'within').length).toBeGreaterThanOrEqual(3);
    // (rust reaches higher than the dirt round it: two reaches near the ground)
    expect(new Set(masks.filter((m) => m.params!.where === 'low').map((m) => m.params!.width)).size).toBe(2);
    expect(r.build.warnings.join()).not.toContain('different places');
    expect(r.text).not.toContain('different places');
  });

  it('rust and dirt together still fit the shape rules of one part', async () => {
    const r = await made({ unit: 'm', parts: { a: { recipe: box(0), wear: ['rust', 'dirt'] } } });
    expect(r.build.warnings.join()).not.toContain('different places');
    expect(r.build.warnings.join()).not.toContain('layers of wear');
  });

  it('where with a list is all at once; amount 0 is none', async () => {
    const r = await made({ unit: 'm', parts: { a: { recipe: box(0), wear: { kind: 'moss', where: ['edges', 'low'] } } } });
    expect(of(r, 'wear-mask').map((m) => m.params!.where ?? 'edges').sort()).toEqual(['edges', 'low']);
    expect(wires(r, 'within')).toHaveLength(1);
    const none = await made({ unit: 'm', parts: { a: { recipe: box(0), wear: { kind: 'snow', amount: 0 } } } });
    expect(of(none, 'wear-mask')).toHaveLength(0);
  });

  it('a group hands its wear down, equal looks with equal wear share one chain and may be joined', async () => {
    const kids = Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`p${i}`, { recipe: box(i * 2), look: 'red plastic', ...(i === 4 ? { wear: 'snow' } : {}) }]));
    const r = await made({ unit: 'm', parts: { g: { parts: kids, wear: 'grime' } } });
    expect(of(r, 'mix-material')).toHaveLength(2);
    expect(of(r, 'modeler-3d')).toHaveLength(2);
  });

  it('works with use, copies and change', async () => {
    const r = await made({ unit: 'm', parts: { src: { recipe: box(0), hide: true }, a: { use: 'src', wear: 'moss', copies: { row: 3, step: [2, 0, 0] } } } });
    expect(of(r, 'mix-material')).toHaveLength(1);
    const changed = await made({ ...(r.request as object), change: undefined, parts: { ...(r.request as { parts: object }).parts, a: { use: 'src' } } });
    expect(of(changed, 'mix-material')).toHaveLength(0);
    await made({ unit: 'm', parts: { a: { recipe: box(0), wear: 'rust' } } });
    const more = await made({ change: 'last', parts: { a: { wear: { amount: 1 } } } });
    expect((more.request as { parts: { a: { wear: unknown } } }).parts.a.wear).toEqual({ kind: 'rust', amount: 1 });
  });

  it('answers wrong words with the right ones', async () => {
    const said = await wrong({ parts: { a: { recipe: box(0), wear: ['rusty', { kind: 'dirt', where: 'bottom', size: 1 }] }, b: { node: 'tree', size: 2, wear: 'dirt' } } });
    expect(said).toContain('a.wear.0: unknown word "rusty". One of worn edges, rust, dirt, moss, snow, grime, damp. Did you mean "rust"?');
    expect(said).toContain('a.wear.1.where: edges, corners, top, low, under');
    expect(said).toContain('a.wear.1: unknown word "size"');
    expect(said).toContain('b.wear: on a recipe part, a group or a "use"');
    expect(sceneReference()).toContain('worn edges, rust, dirt, moss, snow, grime, damp');
  });
});

describe('make_scene: ivy', () => {
  it('grows a Climbing Plant on the part, brought to scene units and back', async () => {
    const r = await made({ unit: 'm', parts: { wall: { recipe: 'box 6 3 0.3 | at 0 1.5 0', look: 'brick', ivy: { reach: 2, plants: 7, where: 'low' }, at: [1, 0, 0] } } });
    const plant = of(r, 'climbing-plant')[0];
    // the wall is framed 3 scene units wide
    expect(plant.params).toMatchObject({ plants: 7, reach: 1, leafSize: 0.04 });
    expect(wires(r, 'surface')).toHaveLength(1);
    expect(wires(r, 'where').map((e) => e.to.node)).toContain(plant.id);
    const groups = of(r, 'group-3d');
    const to = groups.find((n) => n.id === 'wall_ivy_size')!;
    const back = groups.find((n) => n.id === 'wall_ivy_unit')!;
    expect((to.params!.objectScale as number) * (back.params!.objectScale as number)).toBeCloseTo(1, 3);
    expect(of(await made({ unit: 'm', parts: { a: { recipe: box(0), ivy: false } } }), 'climbing-plant')).toHaveLength(0);
    expect(await wrong({ parts: { a: { recipe: box(0), ivy: { length: 2 } } } })).toContain('a.ivy: unknown word "length"');
  });
});
