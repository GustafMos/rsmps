/** The exported page before (and without) its live picture: the visitor is answered from the first moment. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Registry } from '../engine/define';
import { startPage, type LiveData } from './runtime';

let frames: ((now: number) => void)[] = [];
const listeners = new Map<string, ((e: unknown) => void)[]>();
const classes = new Set<string>();

function page(data: Partial<LiveData> = {}) {
  frames = [];
  listeners.clear();
  classes.clear();
  const element = () => ({ style: {}, alt: '', append: () => undefined, remove: () => undefined, decode: async () => undefined });
  const view = {
    innerWidth: 360,
    innerHeight: 780,
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('window', view);
  vi.stubGlobal('addEventListener', view.addEventListener);
  vi.stubGlobal('removeEventListener', view.removeEventListener);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('screen', { width: 360, height: 780 });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('document', { hidden: false, documentElement: { style: {}, classList: { add: (...c: string[]) => c.forEach((x) => classes.add(x)), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)) } } });
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }));
  const root = { clientWidth: 360, clientHeight: 780, insertBefore: () => undefined };
  const canvas = { clientWidth: 360, clientHeight: 780, style: {}, parentElement: root, ownerDocument: { createElement: element }, getContext: () => null, addEventListener: () => undefined, removeEventListener: () => undefined, getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 780 }) };
  const file = { file: 'stills.bin', order: [0, 1, 2], sizes: [1, 1, 1] };
  const full: LiveData = {
    graph: { schema: 'rsmps/graph', version: 2, name: 'x', project: { width: 640, height: 360, fps: 30, duration: 4 }, nodes: [{ id: 'page', type: 'page-input', x: 0, y: 0, params: { moves: 'step', restAt: 0.5 } }], edges: [] } as unknown as LiveData['graph'],
    output: 'page',
    sections: 3,
    media: [],
    stills: { wide: file, tall: file },
    ...data,
  };
  const shown = vi.fn();
  return { shown, live: startPage(canvas as unknown as HTMLCanvasElement, full, new Registry(), shown, () => undefined) };
}

let now = 0;
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 30; i++) {
    now = Math.max(now, performance.now()) + 33;
    for (const fn of frames.splice(0)) fn(now);
  }
};

afterEach(() => vi.unstubAllGlobals());

describe('the page before its picture', () => {
  it('turns for a key and for its arrows at once, without any graphics', () => {
    const { live, shown } = page();
    expect(classes.has('live-stills')).toBe(true);
    run(1);
    expect(live.run.state.position).toBe(0.5);
    for (const fn of listeners.get('keydown')!) fn({ key: 'ArrowDown', target: null, preventDefault: () => undefined });
    run(1.5);
    expect(live.run.state.position).toBeCloseTo(1.5);
    live.run.turn(1);
    run(1.5);
    expect(live.run.state.position).toBeCloseTo(2.5);
    expect(live.run.state.mode).toBe('stills');
    expect(shown).not.toHaveBeenCalled();
    live.run.stop();
  });

  it('stays usable where there is no WebGL2, and says why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { live } = page();
    const book = vi.fn(async () => ({}));
    await expect(live.picture(book)).resolves.toBe(false);
    expect(book).not.toHaveBeenCalled();
    expect(live.run.state.note).toBe('no WebGL2');
    live.run.turn(1);
    run(1.5);
    expect(live.run.state.position).toBeCloseTo(1.5);
    live.run.stop();
    warn.mockRestore();
  });
});
