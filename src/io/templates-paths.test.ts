import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { validateGraph } from '../engine/graph';
import { TEMPLATES, templateGraph } from './templates';

describe('path templates', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const wired = (g: ReturnType<typeof templateGraph>, a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);

  it('Cube riding a loop: 3D Path -> Follow Path -> the cube\'s Motion, a Camera, shown', () => {
    const t = TEMPLATES.find((x) => x.id === 'cube-riding-a-loop')!;
    expect(t.group).toBe('3D');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(wired(g, 'path', 'path', 'ride', 'path')).toBe(true);
    expect(wired(g, 'ride', 'motion', 'cube', 'xform@motion')).toBe(true);
    expect(wired(g, 'cube', 'image', 'out', 'image')).toBe(true);
    expect(g.project.loop).toBe(true);
  });

  it('Fly-through camera: a Path Camera on a 3D Path drives a 3D Scene of three objects', () => {
    const t = TEMPLATES.find((x) => x.id === 'fly-through-camera')!;
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(wired(g, 'path', 'path', 'cam', 'path')).toBe(true);
    expect(wired(g, 'cam', 'camera', 'scene', 'camera')).toBe(true);
    for (const o of ['a', 'b', 'c']) expect(wired(g, o, 'model', 'scene', 'models')).toBe(true);
    expect(wired(g, 'scene', 'image', 'out', 'image')).toBe(true);
  });

  it('Neon tube drawing on: a 3D Path spiral into a Tube Along Path whose How much is driven by Animate, glowing over a dark ground', () => {
    const t = TEMPLATES.find((x) => x.id === 'neon-tube-drawing-on')!;
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(wired(g, 'path', 'path', 'tube', 'path')).toBe(true);
    expect(wired(g, 'grow', 'value', 'tube', 'grow')).toBe(true);
    expect(wired(g, 'over', 'image', 'out', 'image')).toBe(true);
    expect(g.project.loop).toBe(true);
  });
});
