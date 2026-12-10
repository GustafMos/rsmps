import { describe, expect, it } from 'vitest';
import { Registry } from '../../define';
import { addNode, createGraph, setParam } from '../../graph';
import { withProcessResult } from '../../process';
import type { ProcessResult } from '../../types';
import { registerBuiltins } from '../index';
import { buildTryProject } from '../../../io/whats-new';
import { parseProjectText } from '../../../io/projects';

const registry = new Registry();
registerBuiltins(registry);
const result: ProcessResult = { signature: 's', items: {}, meta: {}, bytes: 1, createdAt: 1, seconds: 1 };

const NODES: [string, Record<string, unknown>][] = [
  ['smoke-fire-3d', {}],
  ['explosion-3d', {}],
  ['fluid-2d', { look: 'fire' }],
];

/** Which of Flame color's choices and Core / Edge color rows the settings would show for these params. */
function shown(type: string, params: Record<string, unknown>) {
  const defs = registry.get(type)!.params as Record<string, { visibleIf?: (p: Record<string, unknown>) => boolean; options?: { value: string }[] }>;
  const p = { ...Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, (d as { default?: unknown }).default])), ...params };
  const vis = (k: string) => !defs[k].visibleIf || !!defs[k].visibleIf(p);
  return { pickable: vis('flameColor'), options: defs.flameColor.options!.map((o) => o.value), core: vis('flameInner'), edge: vis('flameOuter') };
}

describe('Flame color: Your own colors can always be picked', () => {
  for (const [type, base] of NODES) {
    it(`${type}: Natural -> Blue -> Your own colors -> Blue -> Your own colors, also after Cache simulation`, () => {
      const r = addNode(createGraph('t'), registry, type, { x: 0, y: 0 }, base);
      const id = r.node.id;
      let g = r.graph;
      const colorNow = () => g.nodes.find((n) => n.id === id)!.params.flameColor;
      for (const step of ['blue', 'custom', 'blue', 'custom']) {
        g = setParam(g, id, 'flameColor', step);
        if (type !== 'fluid-2d' && step === 'blue') g = withProcessResult(g, registry, id, result);
        expect(colorNow()).toBe(step);
        const s = shown(type, g.nodes.find((n) => n.id === id)!.params);
        expect(s.pickable).toBe(true);
        expect(s.options).toContain('custom');
        expect(s.core && s.edge).toBe(step === 'custom');
      }
    });
  }

  it('the "Fire in your own colors" try opens on Your own colors and its project file keeps it', () => {
    const doc = buildTryProject('0.80.0-beta.15', 'b12-fire-colors', registry);
    const fire = doc.nodes.find((n) => n.type === 'smoke-fire-3d')!;
    expect(fire.params.flameColor).toBe('custom');
    const back = parseProjectText(JSON.stringify(doc));
    expect(back.nodes.find((n) => n.type === 'smoke-fire-3d')!.params).toMatchObject({ flameColor: 'custom', flameInner: [1, 0.4, 0.9, 1] });
    expect(shown('smoke-fire-3d', back.nodes.find((n) => n.type === 'smoke-fire-3d')!.params)).toMatchObject({ core: true, edge: true });
  });
});
