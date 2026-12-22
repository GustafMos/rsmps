import { describe, expect, it } from 'vitest';
import { harness } from '../testing';
import { validateGraph } from '../graph';
import { TEMPLATES, templateGraph } from '../../io/templates';
import { canMakeCoverKit, makeCoverKit } from './cover-kit-setup';

describe('Make a cover kit', () => {
  it('wires two square Outputs and a Page from the picture, once', async () => {
    const h = await harness();
    const base = templateGraph(TEMPLATES.find((t) => t.id === 'gameboy-plasma')!);
    const pic = base.nodes.find((n) => n.id === 'pal')!;
    expect(canMakeCoverKit(pic, h.registry)).toBe(true);
    const r = makeCoverKit(base, h.registry, pic.id);
    expect(r.created).toBe(true);
    expect(validateGraph(r.graph, h.registry)).toEqual([]);
    const made = r.graph.nodes.slice(base.nodes.length);
    expect(made.map((n) => n.type)).toEqual(['image-out', 'image-out', 'page']);
    expect(made.map((n) => n.params.frameWidth)).toEqual([3000, 1080, undefined]);
    for (const n of made) expect(r.graph.edges.some((e) => e.from.node === pic.id && e.to.node === n.id)).toBe(true);
    expect(r.graph.project).toEqual(base.project);
    const again = makeCoverKit(r.graph, h.registry, pic.id);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(r.graph);
  });
});
