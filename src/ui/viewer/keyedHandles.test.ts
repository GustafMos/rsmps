import { beforeEach, describe, expect, it, vi } from 'vitest';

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
const { setAppSettings } = await import('../settings/prefs');
const { keyedSettings, paramsWithKeys, writeHandlePatch } = await import('./keyedHandles');
const { drivenParams } = await import('../lib/xform3d');
const { movePatch } = await import('./box2d');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);
let seconds = 0;
function setup(doc: Partial<GraphDoc>) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = { ...createGraph('t'), ...doc } as GraphDoc;
  g.project = { ...g.project, duration: 4, fps: 10, loop: true };
  ed.loadGraph(g);
  return ed;
}
const D = { w: 1920, h: 1080 };
const keysOf = (ed: InstanceType<typeof Editor>, type: string, param: string) => (ed.level.nodes.find((n) => n.type === type)!.params[param] as { keys: { t: number; v: number }[] }).keys;
const dragShape = (ed: InstanceType<typeof Editor>, dx: number) => {
  const def = registry.get('shape')!;
  const keyed = keyedSettings(ed.level, 's', def);
  const start = paramsWithKeys(ed.level, 's', def, keyed, ed.keyClock());
  ed.beginHold();
  writeHandlePatch(ed, 's', movePatch('shape', start, { x: dx, y: 0 }, D), keyed, 'move');
  ed.endHold();
};

beforeEach(() => {
  seconds = 0;
  setAppSettings({ keyAddToExisting: true });
});

describe('handles on keyed settings', () => {
  it('a drag at a new time adds a key; at an existing key time updates it; one undo step per drag', () => {
    const ed = setup({ nodes: [{ id: 's', type: 'shape', x: 600, y: 100, params: { x: 0.2, y: 0.5 } }], edges: [] });
    ed.keySetting('s', 'x');
    expect(keyedSettings(ed.level, 's', registry.get('shape')!).has('x')).toBe(true);
    seconds = 1;
    dragShape(ed, 192);
    expect(keysOf(ed, 'keyframes', 'curve').map((k) => [k.t, k.v])).toEqual([[0, 0.2], [0.25, 0.3]]);
    dragShape(ed, 192); // the box now shows 0.3 at the play head; a second drag updates the same key
    expect(keysOf(ed, 'keyframes', 'curve').map((k) => [k.t, k.v])).toEqual([[0, 0.2], [0.25, 0.4]]);
    ed.undo();
    expect(keysOf(ed, 'keyframes', 'curve').map((k) => k.v)).toEqual([0.2, 0.3]);
    ed.undo();
    expect(keysOf(ed, 'keyframes', 'curve')).toHaveLength(1);
  });

  it('shows what the keys give at the play head, and the plain setting (y) is still set normally', () => {
    const ed = setup({ nodes: [{ id: 's', type: 'shape', x: 600, y: 100, params: { x: 0.2, y: 0.5 } }], edges: [] });
    ed.keySetting('s', 'x');
    seconds = 1;
    ed.keySetting('s', 'x', 0.6, { quiet: true });
    const def = registry.get('shape')!;
    const keyed = keyedSettings(ed.level, 's', def);
    seconds = 2;
    expect(paramsWithKeys(ed.level, 's', def, keyed, ed.keyClock()).x as number).toBeGreaterThan(0.3);
    writeHandlePatch(ed, 's', { x: 0.9, y: 0.7 }, keyed, 'move');
    expect(ed.level.nodes.find((n) => n.id === 's')!.params.y).toBe(0.7);
    expect(keysOf(ed, 'keyframes', 'curve')).toHaveLength(3);
  });

  it('Transform Move is keyed through Motion Path (vector)', () => {
    const ed = setup({ nodes: [{ id: 't', type: 'transform', x: 600, y: 100, params: {} }], edges: [] });
    ed.keySetting('t', 'translate', [0, 0]);
    const def = registry.get('transform')!;
    const keyed = keyedSettings(ed.level, 't', def);
    expect(keyed.has('translate')).toBe(true);
    seconds = 2;
    writeHandlePatch(ed, 't', { translate: [0.3, 0.1] }, keyed, 'move');
    expect(keysOf(ed, 'keyframes-xy', 'xCurve').map((k) => k.v)).toEqual([0, 0.3]);
    expect(keysOf(ed, 'keyframes-xy', 'yCurve').map((k) => k.v)).toEqual([0, 0.1]);
  });

  it('other wires (Animate...) are not keyed and still block', () => {
    const ed = setup({
      nodes: [{ id: 's', type: 'shape', x: 600, y: 100, params: {} }, { id: 'a', type: 'animate', x: 300, y: 100, params: {} }],
      edges: [{ id: 'e1', from: { node: 'a', port: 'value' }, to: { node: 's', port: 'x' } }],
    });
    expect(keyedSettings(ed.level, 's', registry.get('shape')!).size).toBe(0);
    expect(drivenParams(registry.get('shape')!, ['x']).has('x')).toBe(true);
  });
});
