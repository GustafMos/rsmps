import { describe, expect, it } from 'vitest';
import { GROUP_TYPE } from '../../engine/group';
import { createGraph } from '../../engine/graph';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import { parseGraph } from '../projects';
import { UPGRADE_STEPS, currentEdition, editionLabel, editionOf, isNewer, isOlder, mapNodesDeep, planUpgrade, runUpgrade, stampSave, wantsDemoStep, APP_VERSION, type UpgradeStep } from './index';

const node = (id: string, type = 'blur', params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const doc = (nodes: NodeInstance[] = [node('a')], extra: Partial<GraphDoc> = {}): GraphDoc => ({ ...createGraph('T'), nodes, ...extra });
const seen: string[] = [];
const step = (from: number, title: string, lines: string[] = []): UpgradeStep => ({
  from,
  to: from + 1,
  title,
  changes: () => lines,
  run: (d) => {
    seen.push(title);
    return mapNodesDeep(d, (n) => ({ ...n, params: { ...n.params, [`s${from}`]: true } }));
  },
});

describe('project upgrade steps', () => {
  it('ships no steps (and no demo step) in a normal build', () => {
    expect(UPGRADE_STEPS).toEqual([]);
    expect(currentEdition()).toBe(1);
    expect(isOlder(doc())).toBe(false);
  });

  it('adds the demo step only in a QA build opened with ?upgrade-demo', () => {
    expect(wantsDemoStep('1', '')).toBe(false);
    expect(wantsDemoStep('1', '?safe')).toBe(false);
    expect(wantsDemoStep('1', '?upgrade-demo')).toBe(true);
    expect(wantsDemoStep('1', '?safe&upgrade-demo')).toBe(true);
    expect(wantsDemoStep(undefined, '?upgrade-demo')).toBe(false);
    expect(wantsDemoStep('', '?upgrade-demo')).toBe(false);
  });

  it('chains steps in order and reports their changes', () => {
    seen.length = 0;
    const steps = [step(1, '0.8 to 0.9', ['A changes']), step(2, '0.9 to 1.0', ['B changes', 'C changes'])];
    expect(currentEdition(steps)).toBe(3);
    const input = doc();
    const { doc: out, report } = runUpgrade(input, steps);
    expect(seen).toEqual(['0.8 to 0.9', '0.9 to 1.0']);
    expect(out.edition).toBe(3);
    expect(out.nodes[0]!.params).toMatchObject({ s1: true, s2: true });
    expect(report).toEqual([{ title: '0.8 to 0.9', changes: ['A changes'] }, { title: '0.9 to 1.0', changes: ['B changes', 'C changes'] }]);
  });

  it('starts from the document edition and does not change its input', () => {
    const steps = [step(1, 'one'), step(2, 'two')];
    const input = doc([node('a')], { edition: 2 });
    const frozen = JSON.stringify(input);
    const { doc: out, report } = runUpgrade(input, steps);
    expect(report.map((r) => r.title)).toEqual(['two']);
    expect(JSON.stringify(input)).toBe(frozen);
    expect(out).not.toBe(input);
    expect(input.nodes[0]!.params).toEqual({});
  });

  it('throws a readable error on a gap', () => {
    const steps = [step(1, 'one'), step(3, 'three')];
    expect(currentEdition(steps)).toBe(4);
    expect(() => planUpgrade(doc(), steps)).toThrow(/step from/);
  });

  it('detects a newer edition and a current one', () => {
    const steps = [step(1, 'one')];
    expect(isNewer(doc([], { edition: 5 }), steps)).toBe(true);
    expect(isNewer(doc([], { edition: 2 }), steps)).toBe(false);
    expect(isOlder(doc(), steps)).toBe(true);
    expect(runUpgrade(doc([], { edition: 2 }), steps).report).toEqual([]);
  });

  it('visits nodes inside groups, also groups in groups', () => {
    const inner = node('deep');
    const mid = node('g2', GROUP_TYPE, { nodes: [inner], edges: [] });
    const g = node('g1', GROUP_TYPE, { nodes: [node('i1'), mid], edges: [] });
    const visited: string[] = [];
    const out = mapNodesDeep(doc([g, node('top')]), (n) => {
      visited.push(n.id);
      return n.id === 'deep' ? { ...n, params: { hit: 1 } } : n;
    });
    expect(visited.sort()).toEqual(['deep', 'g1', 'g2', 'i1', 'top']);
    const deep = ((out.nodes[0]!.params.nodes as NodeInstance[])[1]!.params.nodes as NodeInstance[])[0]!;
    expect(deep.params).toEqual({ hit: 1 });
    expect(inner.params).toEqual({});
  });

  it('labels editions in plain words', () => {
    expect(editionLabel(1)).toBe('0.8 and earlier');
    expect(editionLabel(2, [step(1, '0.8 to 0.9')])).toBe('0.8');
    expect(editionOf({})).toBe(1);
    expect(editionOf({ edition: 3 })).toBe(3);
  });

  it('stamps the app version on save and keeps the edition', () => {
    const s = stampSave(doc([], { edition: 1 }));
    expect(s.madeWith).toBe(APP_VERSION);
    expect(s.edition).toBe(1);
  });
});

describe('parseGraph edition fields', () => {
  const raw = (extra: Record<string, unknown>) => ({ schema: 'rsmps/graph', version: 2, name: 'x', nodes: [], edges: [], ...extra });
  it('keeps a valid edition and madeWith', () => {
    const g = parseGraph(raw({ edition: 1, madeWith: '0.9.0-beta.2' }));
    expect(g.edition).toBe(1);
    expect(g.madeWith).toBe('0.9.0-beta.2');
  });
  it('drops bad values from strangers', () => {
    const g = parseGraph(raw({ edition: 1.5, madeWith: '<script>alert(1)</script>' }));
    expect(g.edition).toBeUndefined();
    expect(g.madeWith).toBeUndefined();
    expect(parseGraph(raw({ edition: 0 })).edition).toBeUndefined();
    expect(parseGraph(raw({ edition: 10000 })).edition).toBeUndefined();
    expect(parseGraph(raw({ madeWith: 'x'.repeat(41) })).madeWith).toBeUndefined();
  });
  it('an absent edition stays absent (it means 1)', () => {
    expect('edition' in parseGraph(raw({}))).toBe(false);
  });
  it('refuses a project from a newer edition', () => {
    expect(() => parseGraph(raw({ edition: 2, madeWith: '2.0.0' }))).toThrow(/newer version of RSMPS \(2\.0\.0\)\. Update the app to open it\./);
    expect(() => parseGraph(raw({ edition: 2 }))).toThrow(/\(unknown\)/);
  });
});
