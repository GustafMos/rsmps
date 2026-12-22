import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { validateGraph } from '../engine/graph';
import { TEMPLATES, templateTab } from './templates';

const registry = new Registry();
registerBuiltins(registry);
const t = TEMPLATES.find((x) => x.id === 'touch-wall')!;

describe('template: Touch the wall', () => {
  it('is in the Live tab next to the Screen Wall template, and needs only nodes that exist', () => {
    expect(t).toBeTruthy();
    expect(templateTab(t)).toBe(templateTab(TEMPLATES.find((x) => x.id === 'screen-wall')!));
    expect(t.requires.every((id) => !!registry.get(id))).toBe(true);
    expect(t.requires).toEqual(expect.arrayContaining(['screen-touch', 'screen-wall', 'shape', 'stack']));
  });
  it('is the same chain as "Add touch input": the ring is wired from Position, shows while Touching, and the picture goes through the stack into the wall', () => {
    const g = t.graph;
    expect(validateGraph(g, registry)).toEqual([]);
    const w = g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    for (const wire of ['touch.position>ring.@xyz', 'touch.touching>over.opacity', 'moving.image>touch.picture', 'wall.touches>touch.touches', 'moving.image>ring.size', 'over.image>wall.image']) expect(w).toContain(wire);
    expect(w).not.toContain('moving.image>wall.image');
    expect(g.edges.filter((e) => e.to.node === 'over' && e.to.port === 'images').map((e) => e.from.node)).toEqual(['moving', 'ring']);
  });
});
