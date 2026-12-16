import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { validateGraph } from '../engine/graph';
import { TEMPLATES, templateGraph } from './templates';

describe('cloth templates', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const wired = (g: ReturnType<typeof templateGraph>, a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);

  it('Flag in the wind: a picture (gradient and text) wired into Flag picture, shown by the flag', () => {
    const t = TEMPLATES.find((x) => x.id === 'flag-in-the-wind')!;
    expect(t.title).toBe('Flag in the wind');
    expect(t.group).toBe('3D');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(wired(g, 'art', 'image', 'flag', 'color')).toBe(true);
    expect(wired(g, 'sky', 'image', 'art', 'background')).toBe(true);
    expect(wired(g, 'txt', 'image', 'art', 'foreground')).toBe(true);
    expect(wired(g, 'flag', 'image', 'out', 'image')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'flag')?.params.wind).toBeGreaterThan(0);
    expect(g.project.loop).toBe(false);
  });

  it('Caped hero: a mannequin (3D Character) whose 3D Model feeds a Cape with a bit of wind, shown by the Cape', () => {
    const t = TEMPLATES.find((x) => x.id === 'caped-hero')!;
    expect(t.title).toBe('Caped hero');
    expect(t.group).toBe('3D');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.nodes.find((n) => n.id === 'hero')?.params.character ?? []).toEqual([]); // the built-in mannequin
    expect(wired(g, 'hero', 'model', 'cape', 'character')).toBe(true);
    expect(wired(g, 'cape', 'image', 'out', 'image')).toBe(true);
    expect(g.nodes.find((n) => n.id === 'cape')?.params.wind).toBeGreaterThan(0);
    expect(g.project.loop).toBe(false);
  });

  it('Neural cloth flag: a Flag with Solver set to Neural at Phone quality, advanced settings showing', () => {
    const t = TEMPLATES.find((x) => x.id === 'neural-cloth-flag')!;
    expect(t.title).toBe('Neural cloth flag');
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    const flag = g.nodes.find((n) => n.id === 'flag')!;
    expect(flag.params).toMatchObject({ solver: 'neural', quality: 'phone' });
    expect(flag.showAdvanced).toBe(true);
    expect(wired(g, 'art', 'image', 'flag', 'color')).toBe(true);
    expect(g.project.loop).toBe(false);
  });
});
