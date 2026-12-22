import { describe, expect, it } from 'vitest';
import type { GraphDoc } from '../engine/types';
import { createGraph } from '../engine/graph';
import { parseProjectText } from './projects';

const freezeGraph = (params: Record<string, unknown> = {}): GraphDoc => {
  const g = createGraph('t');
  return { ...g, nodes: [{ id: 'fz', type: 'freeze-to-points', x: 0, y: 0, params }], edges: [] };
};

describe('opening a project file: live catches of Freeze into Points', () => {
  const withCatch = freezeGraph({ catches: [{ asset: 'a1', at: 2, count: 50 }], catchTick: Date.now(), detail: 1234 });
  it('a project file keeps the catches (the list), but never a press', () => {
    const back = parseProjectText(JSON.stringify(withCatch));
    expect(back.nodes[0].params.catches).toEqual([{ asset: 'a1', at: 2, count: 50 }]);
    expect(back.nodes[0].params.catchTick).toBeUndefined();
    expect(back.nodes[0].params.detail).toBe(1234);
  });
  it('a project file from outside: a damaged list is cut down to well-formed names', () => {
    const text = JSON.stringify(freezeGraph({ catches: [{ asset: 'a b/../c', at: 1, count: 1 }, { asset: 'ok1', at: 1, count: 1 }, 7] }));
    expect(parseProjectText(text).nodes[0].params.catches).toEqual([{ asset: 'ok1', at: 1, count: 1 }]);
  });
});

describe('project files: master loop length', () => {
  const withProject = (project: Record<string, unknown>) => {
    const g = createGraph();
    return JSON.stringify({ ...g, project: { ...g.project, ...project } });
  };
  it('keeps loopLength through a save and open', () => {
    expect(parseProjectText(withProject({ duration: 12, loopLength: 4 })).project.loopLength).toBe(4);
  });
  it('a file without it stays without it', () => {
    expect('loopLength' in parseProjectText(withProject({ duration: 12 })).project).toBe(false);
  });
  it('drops a bad value and keeps one equal to the length', () => {
    expect('loopLength' in parseProjectText(withProject({ duration: 4, loopLength: 'soon' })).project).toBe(false);
    expect('loopLength' in parseProjectText(withProject({ duration: 4, loopLength: 4 })).project).toBe(true);
  });
});

describe('project files: High precision', () => {
  const withProject = (project: Record<string, unknown>) => {
    const g = createGraph();
    return JSON.stringify({ ...g, project: { ...g.project, ...project } });
  };
  it('keeps the switch through a save and open', () => {
    expect(parseProjectText(withProject({ precision: 'high' })).project.precision).toBe('high');
  });
  it('an old file stays 8-bit (the field is absent, not false)', () => {
    expect('precision' in parseProjectText(withProject({})).project).toBe(false);
  });
  it('drops an unknown value from a stranger\'s file', () => {
    for (const bad of ['ultra', true, 16, null, ['high']]) expect('precision' in parseProjectText(withProject({ precision: bad })).project, String(bad)).toBe(false);
  });
});
