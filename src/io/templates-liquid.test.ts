import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { validateGraph } from '../engine/graph';
import { TEMPLATES, templateGraph } from './templates';

describe('liquid template', () => {
  it('Liquid in a scene: floor, ball and Liquid 3D into one 3D Scene with a Sky and a Camera', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const t = TEMPLATES.find((x) => x.id === 'liquid-in-a-scene')!;
    expect(t.group).toBe('3D');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
    for (const m of ['floor', 'ball', 'liq']) expect(wired(m, 'model', 'scene', 'models'), m).toBe(true);
    expect(wired('sky', 'sky', 'scene', 'sky')).toBe(true);
    expect(wired('cam', 'camera', 'scene', 'camera')).toBe(true);
    expect(wired('scene', 'image', 'out', 'image')).toBe(true);
  });
});

describe('sand and water template', () => {
  it('a cube of sand and a ball of water, joined into one Simulate Materials and drawn through a camera', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const t = TEMPLATES.find((x) => x.id === 'sand-and-water')!;
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
    expect(wired('cube', 'model', 'sandPts', 'model')).toBe(true);
    expect(wired('ball', 'model', 'waterPts', 'model')).toBe(true);
    expect(wired('sand', 'points', 'both', 'points') && wired('water', 'points', 'both', 'points')).toBe(true);
    expect(wired('both', 'points', 'sim', 'points')).toBe(true);
    // the sand is dots, the water a smooth surface, both through the one camera, layered with Merge
    expect(wired('sim', 'solids', 'draw', 'points')).toBe(true);
    expect(wired('sim', 'liquid', 'surface', 'points')).toBe(true);
    expect(wired('cam', 'camera', 'draw', 'camera') && wired('cam', 'camera', 'surface', 'camera')).toBe(true);
    expect(wired('draw', 'image', 'comp', 'foreground') && wired('surface', 'image', 'comp2', 'foreground') && wired('comp', 'image', 'comp2', 'background')).toBe(true);
    expect(wired('comp2', 'image', 'out', 'image')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'sand')!.params.material).toBe('sand');
    expect(g.nodes.find((n) => n.id === 'water')!.params.material).toBe('liquid');
  });
});

describe('ball through sand template', () => {
  it('a ball that moves sideways is wired into Things in the way of the sand simulation, and both are drawn through one camera', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const t = TEMPLATES.find((x) => x.id === 'ball-through-sand')!;
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    const wired = (a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
    expect(wired('ball', 'model', 'sim', 'things')).toBe(true);
    expect(wired('move', 'value', 'ball', 'posX')).toBe(true);
    expect(wired('sand', 'points', 'sim', 'points')).toBe(true);
    expect(wired('cam', 'camera', 'draw', 'camera') && wired('cam', 'camera', 'ball', 'camera')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'sim')!.params.detail).toBe('draft');
  });
});
