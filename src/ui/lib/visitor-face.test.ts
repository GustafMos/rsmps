/** A node on the Visitor wire stays small: settings only that wire drives take no row unless all inputs are shown. */
import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect, createGraph } from '../../engine/graph';
import { registerBuiltins } from '../../engine/nodes';
import type { GraphDoc } from '../../engine/types';
import * as web from '../../io/templates-web';
import { bodyViewFor, layoutFor, layoutNode, type ParamRow } from './layout';

const registry = new Registry();
registerBuiltins(registry);

function face(type: string, showAll?: boolean, params: Record<string, unknown> = {}, own?: string) {
  const world = addNode(createGraph('t'), registry, type, { x: 0, y: 0 }, params);
  const page = addNode(world.graph, registry, 'page-input');
  let g = connect(page.graph, registry, { node: page.node.id, port: 'visitor' }, { node: world.node.id, port: 'visitor' });
  if (own) g = connect(g, registry, { node: page.node.id, port: 'speed' }, { node: world.node.id, port: own });
  const node = { ...g.nodes.find((n) => n.id === world.node.id)!, ...(showAll ? { showAll } : {}) };
  const def = registry.get(type)!;
  const layout = layoutNode(node, def, undefined, false, {}, bodyViewFor(def, node, g.edges));
  return {
    layout,
    rows: layout.rows.filter((r): r is ParamRow => r.kind === 'param'),
    inputs: layout.rows.flatMap((r) => (r.kind === 'io' && r.input ? [r.input.port] : [])),
  };
}

describe('the node face with a Visitor wire', () => {
  it('gives settings driven only by it no row, and hides Drive by itself', () => {
    const { rows, inputs } = face('endless-road');
    expect(inputs).toEqual(['visitor']);
    expect(rows.map((r) => r.key)).toEqual(['pictures']);
  });

  it('shows them as driven when all inputs are shown', () => {
    const { rows } = face('endless-road', true);
    expect(rows.find((r) => r.key === 'position')?.via).toBe('visitor');
    expect(rows.find((r) => r.key === 'pictures')?.via).toBeUndefined();
    expect(rows.some((r) => r.key === 'drive')).toBe(false);
  });

  it('keeps the row of a setting with a wire of its own', () => {
    const { rows } = face('endless-road', false, {}, 'position');
    expect(rows.map((r) => r.key)).toContain('position');
  });

  it('hides the number inputs it drives too', () => {
    expect(face('turning-discs', false, { tilt: true }).inputs).not.toContain('pointerX');
  });
});

describe('website templates', () => {
  it('no node lies on another', () => {
    for (const [name, make] of Object.entries(web)) {
      if (!name.endsWith('Graph')) continue;
      const g = (make as () => GraphDoc)();
      const boxes = g.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, ...layoutFor(g, n, registry.get(n.type)) }));
      const over = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b) => `${a.id} on ${b.id}`));
      expect(over, name).toEqual([]);
    }
  });
});
