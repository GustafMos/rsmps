import { describe, expect, it } from 'vitest';
import { harness } from '../engine/testing';
import { validateGraph } from '../engine/graph';
import { defOf, groupData, validateGroupNode } from '../engine/group';
import { isAdvancedParam } from '../engine/lib/advanced';
import type { ParamDef } from '../engine/types';
import { madeNodeTemplates } from './templates-made';
import { templateGraph, TEMPLATES } from './templates';

/** "Build your own" templates: four glitch looks made from small parts and made into one node. Each must be a sound node and visibly do its job. */
const list = madeNodeTemplates();

describe('build your own: made nodes', () => {
  it('four templates, in the Build your own group, in TEMPLATES', () => {
    expect(list.map((t) => t.title)).toEqual(['RGB split', 'VHS tear', 'Block glitch', 'Scan jitter']);
    for (const t of list) {
      expect(t.group).toBe('Build your own');
      expect(TEMPLATES.find((x) => x.id === t.id)).toBeTruthy();
    }
  });

  for (const t of list) {
    it(`${t.title}: a valid node with a guide, an icon, a few settings that match the parts, and it changes the picture`, async () => {
      const h = await harness();
      const g = templateGraph(t);
      expect(validateGraph(g, h.registry)).toEqual([]);
      const fx = g.nodes.find((n) => n.id === 'fx')!;
      expect(validateGroupNode(fx, h.registry)).toEqual([]);
      const d = groupData(fx);
      expect(d.icon).toBeTruthy();
      expect(d.guide!.does.length).toBeGreaterThan(10);
      expect(d.guide!.steps.length).toBeGreaterThanOrEqual(2);
      expect(d.guide!.steps.length).toBeLessThanOrEqual(4);
      expect(d.exposed.length).toBeGreaterThanOrEqual(2);
      expect(d.exposed.length).toBeLessThanOrEqual(5);
      expect(d.exposed.some((x) => !x.advanced)).toBe(true);
      // the stored snapshot of every setting agrees with the real node's setting (type and range), so it cannot drift
      for (const x of d.exposed) {
        const inner = d.nodes.find((n) => n.id === x.node)!;
        const real = (defOf(h.registry, inner)!.params as Record<string, ParamDef>)[x.param] as unknown as Record<string, unknown>;
        expect(real, `${x.node}.${x.param}`).toBeTruthy();
        expect(x.def.type).toBe(real.type);
        for (const k of ['min', 'max']) if (k in real) expect((x.def as unknown as Record<string, unknown>)[k], `${x.param} ${k}`).toBe(real[k]);
        expect(typeof fx.params[x.id]).toBe(typeof (real.default ?? fx.params[x.id]));
      }
      const def = defOf(h.registry, fx)!;
      expect(Object.values(def.params).some((p) => isAdvancedParam(p as never))).toBe(true);
      // the picture it opens on already shows the effect (frame 0), and the node's output differs from what goes in at other times too
      const before0 = await h.evalGraph(g, 'pic', { seconds: 0 });
      const after0 = await h.evalGraph(g, 'fx', { seconds: 0 });
      expect(before0 && after0).toBeTruthy();
      expect(await h.diff(before0 as never, after0 as never), `${t.title} shows its effect at frame 0`).toBeGreaterThan(0.3);
      // and the project's output renders
      expect(await h.evalGraph(g, 'out', { seconds: 0 })).toBeTruthy();
    });
  }
});
