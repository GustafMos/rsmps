import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});
vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 0) as unknown as number);
vi.stubGlobal('cancelAnimationFrame', (n: number) => clearTimeout(n));

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, createGraph } = await import('../../engine/graph');
const { parseGraph } = await import('../../io/projects');
const { shareFileText, parseShareText } = await import('../../io/share');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup(opened: GraphDoc | null = null) {
  const saved: GraphDoc[] = [];
  const created: { graph: GraphDoc; kind?: string }[] = [];
  const projects = {
    saveToFile: async (g: GraphDoc) => void saved.push(g),
    openFromFile: async () => opened,
    markSaved: async () => undefined,
    createProject: async (graph: GraphDoc, _name?: string, kind?: string) => {
      created.push({ graph, kind });
      return { id: 'p2', name: graph.name, kind };
    },
    listOpen: async () => [],
    activeId: async () => 'p2',
    flush: async () => undefined,
  };
  const io = { registry, library: { list: () => [] }, projects, switchProject: async () => null } as unknown as Io;
  const ed = new Editor(io);
  return { ed, saved, created };
}

describe('game files', () => {
  it('parseGraph keeps kind only when it is exactly "game"', () => {
    const base = JSON.parse(JSON.stringify(createGraph('t')));
    expect(parseGraph({ ...base, kind: 'game' }).kind).toBe('game');
    expect('kind' in parseGraph({ ...base, kind: 'scan' })).toBe(false);
    expect('kind' in parseGraph({ ...base, kind: true })).toBe(false);
    expect('kind' in parseGraph(base)).toBe(false);
  });

  it('saving a game writes kind "game"; a normal project writes no kind key', async () => {
    const t = setup();
    t.ed.loadGraph(createGraph('t'));
    (t.ed as unknown as { patch(p: object): void }).patch({ activeProject: 'a', projects: [{ id: 'a', name: 't', kind: 'game' }] } as never);
    await t.ed.saveFile();
    expect(t.saved[0].kind).toBe('game');
    (t.ed as unknown as { patch(p: object): void }).patch({ projects: [{ id: 'a', name: 't' }] } as never);
    await t.ed.saveFile();
    expect('kind' in t.saved[1]).toBe(false);
  });

  it('opening a game file makes a game tab; the stored graph has no kind; an old file stays ordinary', async () => {
    const game = { ...createGraph('Race'), kind: 'game' as const };
    const t = setup(game);
    await t.ed.openFileTab();
    expect(t.created[0].kind).toBe('game');
    expect('kind' in t.created[0].graph).toBe(false);
    const t2 = setup(createGraph('Plain'));
    await t2.ed.openFileTab();
    expect(t2.created[0].kind).toBe('graph');
  });

  it('a shared file keeps the game mark and an ordinary one has none', () => {
    const g = addNode(createGraph('Race'), registry, 'color-adjust', { x: 0, y: 0 }).graph;
    const back = parseShareText(shareFileText({ ...g, kind: 'game' }, registry).text, registry).graph;
    expect(back.kind).toBe('game');
    expect('kind' in parseShareText(shareFileText(g, registry).text, registry).graph).toBe(false);
  });
});
