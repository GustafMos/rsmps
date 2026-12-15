import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { OutputController, MAX_OUTPUT_WINDOWS, nodeWindowName, outputHtml } = await import('./output');

interface FakeEl { style: Record<string, string>; textContent: string; srcObject: unknown; videoWidth: number; play(): Promise<void>; pause(): void; addEventListener(): void }
function fakeWindow(name: string, features: string) {
  const els = new Map<string, FakeEl>();
  const el = (): FakeEl => ({ style: {}, textContent: '', srcObject: null, videoWidth: 0, play: async () => undefined, pause() {}, addEventListener() {} });
  for (const id of ['v', 'c', 'black', 'ident', 'hint']) els.set(id, el());
  const w = {
    name,
    features,
    closed: false,
    devicePixelRatio: 1,
    focus: vi.fn(),
    close() {
      w.closed = true;
    },
    addEventListener() {},
    document: { open() {}, write() {}, close() {}, body: { style: {} }, documentElement: { style: {}, requestFullscreen: async () => undefined }, getElementById: (id: string) => els.get(id) ?? null, addEventListener() {}, fullscreenElement: null },
    els,
  };
  return w;
}
type FakeWin = ReturnType<typeof fakeWindow>;

let opened: FakeWin[] = [];
let blocked = false;
const frames: number[] = [];
beforeEach(() => {
  opened = [];
  blocked = false;
  mem.clear();
  vi.stubGlobal('window', {
    open: (_u: string, name: string, features: string) => {
      if (blocked) return null;
      const w = fakeWindow(name, features);
      opened.push(w);
      return w;
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    frames.push(1);
    return setTimeout(fn, 1000) as unknown as number;
  });
  vi.stubGlobal('cancelAnimationFrame', (h: number) => clearTimeout(h as never));
  vi.stubGlobal('document', { querySelector: () => null });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(plan: string[] = ['a', 'b']) {
  const calls: string[] = [];
  const canvases = new Map<string, unknown>();
  const host = {
    setProgramFeed: (on: boolean, who?: string) => void calls.push(`program:${on}:${who}`),
    programCanvas: () => null,
    setNodeFeed: (id: string, on: boolean, who?: string) => {
      calls.push(`node:${id}:${on}:${who}`);
      if (on) canvases.set(id, { width: 4, height: 4, captureStream: () => ({}) });
      else canvases.delete(id);
    },
    nodeFeedCanvas: (id: string) => (canvases.get(id) as HTMLCanvasElement | undefined) ?? null,
  };
  const msgs: string[] = [];
  const planRef = { ids: plan };
  const out = new OutputController((m) => msgs.push(m), host, () => planRef.ids);
  return { out, calls, msgs, planRef };
}

describe('one window per Output', () => {
  it('opens a window per Output with its own name and feed, and the old single window is untouched', () => {
    const { out, calls } = setup();
    expect(out.openFor('a')).toBe(true);
    expect(out.openFor('b')).toBe(true);
    expect(opened.map((w) => w.name)).toEqual(['rsmps-output-1', 'rsmps-output-2']);
    expect(calls).toEqual(['node:a:true:window', 'node:b:true:window']);
    expect(out.isOpenFor('a') && out.isOpenFor('b')).toBe(true);
    expect(out.store.get().open).toBe(false); // "the" window is another thing
    expect(out.nodes.get().wins.a).toMatchObject({ open: true, slot: 1 });
    expect(out.nodes.get().wins.b).toMatchObject({ open: true, slot: 2 });
    // the old window still opens as rsmps-output on the program feed
    expect(out.open()).toBe(true);
    expect(opened[2].name).toBe('rsmps-output');
    expect(calls[2]).toBe('program:true:window');
    out.close();
    expect(calls[3]).toBe('program:false:window');
    expect(out.isOpenFor('a')).toBe(true);
  });

  it('pressing Start again focuses the window instead of opening a second one', () => {
    const { out } = setup();
    out.openFor('a');
    out.openFor('a');
    expect(opened).toHaveLength(1);
    expect(opened[0].focus).toHaveBeenCalled();
  });

  it('closing a window releases its feed and frees its slot for the next one', () => {
    const { out, calls } = setup();
    out.openFor('a');
    out.openFor('b');
    out.closeFor('a');
    expect(opened[0].closed).toBe(true);
    expect(calls).toContain('node:a:false:window');
    expect(out.nodes.get().wins.a).toBeUndefined();
    out.openFor('a');
    expect(opened[2].name).toBe('rsmps-output-1');
  });

  it('a window the person closes (or the browser closes) is noticed and releases the feed', () => {
    vi.useFakeTimers();
    const { out, calls } = setup();
    out.openFor('a');
    opened[0].closed = true;
    vi.advanceTimersByTime(1100);
    expect(out.isOpenFor('a')).toBe(false);
    expect(calls).toContain('node:a:false:window');
    expect(out.nodes.get().wins.a.open).toBe(false);
  });

  it('at most 8 windows; the ninth says so', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `n${i}`);
    const { out, msgs } = setup(ids);
    for (const id of ids.slice(0, 8)) expect(out.openFor(id)).toBe(true);
    expect(opened.map((w) => w.name)).toEqual(Array.from({ length: MAX_OUTPUT_WINDOWS }, (_, i) => nodeWindowName(i + 1)));
    expect(out.openFor('n8')).toBe(false);
    expect(msgs.at(-1)).toMatch(/At most 8/);
  });

  it('Start all opens every planned Output; a blocked pop-up is explained once and nothing stays half open', () => {
    const { out, msgs } = setup(['a', 'b', 'c']);
    expect(out.openAll()).toBe(3);
    out.closeAll();
    expect(out.openCount()).toBe(0);
    blocked = true;
    expect(out.openAll()).toBe(0);
    expect(msgs.filter((m) => /blocked/.test(m))).toHaveLength(1);
    expect(msgs.at(-1)).toMatch(/3 windows were blocked/);
    expect(out.nodes.get().wins.a).toBeUndefined();
  });

  it('Start all with nothing planned says what to do', () => {
    const { out, msgs } = setup([]);
    expect(out.openAll()).toBe(0);
    expect(msgs.at(-1)).toMatch(/Add one under Send to/);
  });

  it('Stop all closes every Display window only', () => {
    const { out } = setup();
    out.openFor('a');
    out.openFor('b');
    out.open();
    out.closeAll();
    expect(opened[0].closed && opened[1].closed).toBe(true);
    expect(opened[2].closed).toBe(false);
  });

  it('Blackout goes to every window, then back when all were black', () => {
    const { out } = setup();
    out.openFor('a');
    out.openFor('b');
    out.blackoutAll();
    expect(opened.map((w) => w.els.get('black')!.style.display)).toEqual(['block', 'block']);
    expect(out.nodes.get().wins.a.blackout).toBe(true);
    out.blackoutAll();
    expect(opened.map((w) => w.els.get('black')!.style.display)).toEqual(['none', 'none']);
    out.setBlackout(true); // the old window's own switch is separate
    expect(out.nodes.get().wins.a.blackout).toBe(false);
  });

  it('Identify shows each window\'s number for 3 seconds', () => {
    vi.useFakeTimers();
    const { out } = setup();
    out.openFor('a');
    out.openFor('b');
    out.identify();
    expect(opened.map((w) => w.els.get('ident')!.textContent)).toEqual(['1', '2']);
    expect(opened[0].els.get('ident')!.style.display).toBe('flex');
    vi.advanceTimersByTime(3100);
    expect(opened[0].els.get('ident')!.style.display).toBe('none');
    expect(outputHtml()).toContain('id="ident"');
  });

  it('a window follows its row: deleted Output or Display row off closes it (reconcile), others stay', () => {
    const { out, planRef, calls } = setup();
    out.openFor('a');
    out.openFor('b');
    planRef.ids = ['b'];
    out.reconcile();
    expect(out.isOpenFor('a')).toBe(false);
    expect(out.isOpenFor('b')).toBe(true);
    expect(calls).toContain('node:a:false:window');
  });
});

describe('options of one Output\'s window (per device, never in the project)', () => {
  it('are saved by node id, cleaned when loaded, and applied to the open window', () => {
    const { out } = setup();
    expect(out.nodeOpts('a')).toEqual({ display: 'auto', fit: 'fit', enlarge: 'sharp', bg: '#000000' });
    out.openFor('a');
    out.setNodeOpts('a', { display: '2', fit: 'fill', bg: '#112233' });
    expect(JSON.parse(mem.get('rsmps.output.nodes')!)).toEqual({ a: { display: '2', fit: 'fill', enlarge: 'sharp', bg: '#112233' } });
    expect(opened[0].els.get('v')!.style.objectFit).toBe('cover');
    expect(out.nodeOpts('b').display).toBe('auto');
    mem.set('rsmps.output.nodes', JSON.stringify({ a: { display: '99x', fit: 'weird', bg: 'red; x:y' }, b: { display: '3' } }));
    const again = new OutputController(() => undefined);
    expect(again.nodeOpts('a')).toEqual({ display: 'auto', fit: 'fit', enlarge: 'sharp', bg: '#000000' });
    expect(again.nodeOpts('b').display).toBe('3');
    mem.set('rsmps.output.nodes', '[1,2]');
    expect(new OutputController(() => undefined).nodeOpts('a').display).toBe('auto');
  });

  it('the popup asks for the chosen display; without the desktop app there is no fs=1', () => {
    const { out } = setup();
    out.setNodeOpts('a', { display: '2' });
    out.openFor('a');
    expect(opened[0].features).toContain('display=2');
    expect(opened[0].features).not.toContain('fs=1');
  });

  it('with the browser\'s real screens the popup is placed on the chosen one', () => {
    const { out } = setup();
    out.nodes.set((s) => ({ ...s, displaysFrom: 'browser', displays: [{ index: 1, label: 'A', width: 1920, height: 1080, primary: true, left: 0, top: 0 }, { index: 2, label: 'B', width: 1280, height: 720, primary: false, left: 1920, top: 0 }] }));
    out.setNodeOpts('a', { display: '2' });
    expect(out.nodeFeatures('a')).toContain('left=1960,top=40');
    expect(out.nodeFeatures('b')).toContain('left=1960'); // auto: the first screen that is not the main one
  });
});
