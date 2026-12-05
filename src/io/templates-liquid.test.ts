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
