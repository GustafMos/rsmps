import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('../store/editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
const { gradeThis } = await import('../../engine/lib/grade-setup');
const { firstNodeOfGradeFrame, showGradePrecisionHint } = await import('../../engine/lib/precision-hint');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), nodes: [{ id: 'src', type: 'noise', x: 0, y: 0, params: {} }], edges: [] } as GraphDoc);
  return ed;
}

describe('High precision switch', () => {
  it('adds precision "high" when on and removes the field when off, each flip one undo step', () => {
    const ed = setup();
    expect(ed.state.graph.project.precision).toBeUndefined();
    ed.setHighPrecision(true);
    expect(ed.state.graph.project.precision).toBe('high');
    ed.setHighPrecision(false);
    expect('precision' in ed.state.graph.project).toBe(false);
    ed.undo();
    expect(ed.state.graph.project.precision).toBe('high');
    ed.undo();
    expect('precision' in ed.state.graph.project).toBe(false);
  });
});

describe('Grade hint', () => {
  const ed = setup();
  const r = gradeThis(ed.level, registry, 'src');
  const g = r.graph;
  const first = firstNodeOfGradeFrame(g)!;

  it('picks the first node of the Grade frame', () => {
    expect(first.type).toBe('white-balance');
    expect(r.ids).toContain(first.id);
  });
  it('shows when high precision is off and the device can do it, on the first node only', () => {
    expect(showGradePrecisionHint(g, first.id, false, 'yes')).toBe(true);
    expect(showGradePrecisionHint(g, r.ids[1], false, 'yes')).toBe(false);
    expect(showGradePrecisionHint(g, 'src', false, 'yes')).toBe(false);
  });
  it('hides when it is already on', () => {
    expect(showGradePrecisionHint(g, first.id, true, 'yes')).toBe(false);
  });
  it('hides when the device cannot do it, or while still checking', () => {
    expect(showGradePrecisionHint(g, first.id, false, 'no')).toBe(false);
    expect(showGradePrecisionHint(g, first.id, false, 'checking')).toBe(false);
  });
});
