import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../engine/types';
import { DEFAULT_PROJECT } from '../engine/types';
import { feedsFromSignals } from './signal-scope';

const g = (nodes: string[], edges: [string, string][]): GraphDoc =>
  ({ schema: 'rsmps/graph', version: 2, name: 't', project: DEFAULT_PROJECT, nodes: nodes.map((id) => ({ id, type: 'x', x: 0, y: 0, params: {} })), edges: edges.map(([a, b], i) => ({ id: `e${i}`, from: { node: a, port: 'o' }, to: { node: b, port: 'i' } })) }) as GraphDoc;

describe('feedsFromSignals', () => {
  const graph = g(['tap', 'gas', 'out', 'rec'], [['tap', 'rec'], ['gas', 'out']]);
  it('a tap in another branch does not count', () => {
    expect(feedsFromSignals(graph, 'out', new Set(['tap']))).toBe(false);
  });
  it('a tap upstream of the node counts', () => {
    const wired = g(['tap', 'fx', 'out'], [['tap', 'fx'], ['fx', 'out']]);
    expect(feedsFromSignals(wired, 'out', new Set(['tap']))).toBe(true);
    expect(feedsFromSignals(wired, 'tap', new Set(['tap']))).toBe(true);
  });
  it('nothing viewed or no taps is false; inside a group it assumes yes', () => {
    expect(feedsFromSignals(graph, null, new Set(['tap']))).toBe(false);
    expect(feedsFromSignals(graph, 'out', new Set())).toBe(false);
    expect(feedsFromSignals(graph, 'grp/inner', new Set(['tap']))).toBe(true);
  });
});
