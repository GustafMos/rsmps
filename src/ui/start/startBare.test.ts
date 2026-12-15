import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { startBare } = await import('./StartScreen');
const { abilitiesOf, abilitiesLine, effectiveWorkMode } = await import('../../engine/lib/project-abilities');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function fakeApp() {
  let made: GraphDoc | null = null;
  const toast = vi.fn();
  const ed = {
    state: { graph: { project: { width: 64 }, nodes: [], edges: [] }, activeProject: null },
    newProjectTab: async (g: GraphDoc) => { made = g; },
    toast,
    closeTab: async () => undefined,
  };
  return { app: { ed, io: { registry } } as never, get made() { return made!; }, toast };
}

describe('start card "A live show or stream"', () => {
  it('makes an Output with a Go live row on and its own save row off, and sets no workMode', async () => {
    const f = fakeApp();
    await startBare(f.app, { live: true });
    const out = f.made.nodes[0];
    expect(out.params).toEqual({ enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: true }] });
    expect((f.made.project as { workMode?: string }).workMode).toBeUndefined();
    const a = abilitiesOf(f.made, registry);
    expect(a).toEqual({ live: true, file: false, game: false });
    expect(abilitiesLine(a)).toBe('This project goes live.');
    expect(effectiveWorkMode(f.made, registry)).toBe('live');
    expect(f.toast).toHaveBeenCalled();
  });
  it('the plain start is an Output that saves a file, with no live row', async () => {
    const f = fakeApp();
    await startBare(f.app);
    expect(f.made.nodes[0].params).toEqual({});
  });
});
