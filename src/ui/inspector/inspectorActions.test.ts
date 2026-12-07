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
const { INSPECTOR_ACTIONS, actionsFor, sectionsOf } = await import('./inspectorActions');
const { pagesOf, shownPage } = await import('./inspectorTabs');
import type { Io } from '../../io/api';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import type { ActionCtx } from './inspectorActions';

const registry = new Registry();
registerBuiltins(registry);

function setup(nodes: NodeInstance[]) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), nodes, edges: [] } as GraphDoc);
  return ed;
}

const ctxFor = (ed: InstanceType<typeof Editor>, node: NodeInstance): ActionCtx => ({
  node, def: registry.get(node.type)!, id: node.id, fullId: node.id, wired: new Map(), ed, app: {} as ActionCtx['app'],
});

describe('inspector actions', () => {
  it('has unique ids', () => {
    const ids = INSPECTOR_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives a 3D Object helpers on Do more and a Physics page', () => {
    const node: NodeInstance = { id: 'o', type: 'object-3d', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    const acts = actionsFor(ctxFor(ed, node));
    const ids = acts.map((a) => a.id);
    for (const id of ['cut', 'along-path', 'point-camera']) expect(ids).toContain(id);
    expect(acts.filter((a) => a.page === 'add').length).toBeGreaterThan(3);
    expect(acts.some((a) => a.page === 'physics')).toBe(true);
    expect(pagesOf(acts)).toEqual(['settings', 'add', 'physics']);
    expect(sectionsOf(acts, 'add').map((s) => s.section)).toContain('Shape');
  });

  it('Text gets Animate letters, which wires real effects into its Letter effects input and chains them', () => {
    const node: NodeInstance = { id: 't', type: 'text', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('animate-letters');
    const first = ed.addLetterEffect('t', 'write-on')!;
    const second = ed.addLetterEffect('t', 'letter-colors')!;
    const edges = ed.level.edges;
    expect(edges.filter((e) => e.to.node === 't' && e.to.port === 'letters').map((e) => e.from.node)).toEqual([second]);
    expect(edges.some((e) => e.from.node === first && e.to.node === second && e.to.port === 'letters')).toBe(true);
    ed.undo();
    expect(ed.level.edges.filter((e) => e.to.node === 't').map((e) => e.from.node)).toEqual([first]);
  });

  it('gives a plain picture node no 3D helpers', () => {
    for (const type of ['blur', 'levels']) {
      if (!registry.get(type)) continue;
      const node: NodeInstance = { id: 'n', type, x: 0, y: 0, params: {} };
      const acts = actionsFor(ctxFor(setup([node]), node));
      // a picture node only gets the "own loop" helper: no 3D, camera or physics helpers
      expect(acts.map((a) => a.id).filter((id) => id !== 'own-loop')).toEqual([]);
      expect(pagesOf(acts)).not.toContain('physics');
    }
  });

  it('applies never throws for any node type with default params', () => {
    for (const def of registry.list()) {
      const node: NodeInstance = { id: 'n', type: def.id, x: 0, y: 0, params: {} };
      const ed = setup([node]);
      const ctx = ctxFor(ed, node);
      for (const a of INSPECTOR_ACTIONS) expect(() => a.applies(ctx), `${a.id} on ${def.id}`).not.toThrow();
    }
  });

  it('shows no tab bar for a node without helpers', () => {
    const node: NodeInstance = { id: 'n', type: 'output', x: 0, y: 0, params: {} };
    expect(pagesOf(actionsFor(ctxFor(setup([node]), node)))).toEqual(['settings']);
  });

  it('falls back to Settings when the remembered page is missing', () => {
    expect(shownPage('physics', ['settings', 'add'])).toBe('settings');
    expect(shownPage('add', ['settings', 'add'])).toBe('add');
  });
});
