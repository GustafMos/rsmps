import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPageZoomGuard } from './pageZoomGuard';

type Fn = (e: unknown) => void;
function emitter() {
  const map = new Map<string, Fn[]>();
  return {
    map,
    addEventListener: (t: string, f: Fn) => void map.set(t, [...(map.get(t) ?? []), f]),
    removeEventListener: (t: string, f: Fn) => void map.set(t, (map.get(t) ?? []).filter((x) => x !== f)),
    emit: (t: string, e: unknown = {}) => (map.get(t) ?? []).forEach((f) => f(e)),
    count: () => [...map.values()].reduce((n, a) => n + a.length, 0),
  };
}

function setup(opts: { scale?: number; vvHeight?: number; focus?: string; ios?: boolean; inSheet?: boolean } = {}) {
  const vv = Object.assign(emitter(), { scale: opts.scale ?? 1, height: opts.vvHeight ?? 800, offsetTop: 0 });
  const w = emitter();
  const win = Object.assign(w, {
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    scrollTo: vi.fn(),
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
    visualViewport: vv,
  });
  const root = { scrollTop: 0, scrollLeft: 0 };
  const shell = { scrollLeft: 0 };
  const meta = { content: 'width=device-width, initial-scale=1', setAttribute: vi.fn((_k: string, v: string) => void (meta.content = v)), getAttribute: () => meta.content };
  const d = emitter();
  const doc = Object.assign(d, {
    documentElement: { scrollTop: 0, scrollLeft: 0 },
    body: { scrollTop: 0, scrollLeft: 0 },
    getElementById: () => root,
    querySelector: (q: string) => (q === 'meta[name="viewport"]' ? meta : q === '.rs-pshell' ? shell : null),
    activeElement: opts.focus ? { tagName: opts.focus, isContentEditable: false, closest: () => (opts.inSheet ? {} : null) } : null,
  });
  const off = installPageZoomGuard(win as never, doc as never, { isIOS: !!opts.ios });
  return { win, vv, doc, root, meta, shell, off };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('installPageZoomGuard', () => {
  it('cancels the iOS pinch gestures', () => {
    const { doc } = setup();
    const e = { preventDefault: vi.fn() };
    doc.emit('gesturestart', e);
    doc.emit('gesturechange', e);
    expect(e.preventDefault).toHaveBeenCalledTimes(2);
  });

  it('cancels Ctrl + wheel only', () => {
    const { win } = setup();
    const a = { ctrlKey: true, preventDefault: vi.fn() };
    const b = { ctrlKey: false, preventDefault: vi.fn() };
    win.emit('wheel', a);
    win.emit('wheel', b);
    expect(a.preventDefault).toHaveBeenCalled();
    expect(b.preventDefault).not.toHaveBeenCalled();
  });

  it('puts a scrolled page back to 0', () => {
    const { doc, root, win } = setup();
    root.scrollLeft = 200;
    win.scrollY = 300;
    doc.emit('scroll');
    expect(root.scrollLeft).toBe(0);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('on Android resets the page even while the keyboard is up over a text field', () => {
    const { doc, root, win, shell } = setup({ vvHeight: 450, focus: 'INPUT' });
    root.scrollTop = 120;
    shell.scrollLeft = 30;
    win.scrollY = 120;
    doc.emit('scroll');
    expect(root.scrollTop).toBe(0);
    expect(shell.scrollLeft).toBe(0);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('on iOS leaves the pan alone while the keyboard is up over a field outside the sheets', () => {
    const { doc, root, win } = setup({ vvHeight: 450, focus: 'INPUT', ios: true });
    root.scrollTop = 120;
    win.scrollY = 120;
    doc.emit('scroll');
    expect(root.scrollTop).toBe(120);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });

  it('on iOS still resets element scroll (not the window) for a field inside a sheet', () => {
    const { doc, root, win } = setup({ vvHeight: 450, focus: 'INPUT', ios: true, inSheet: true });
    root.scrollTop = 120;
    win.scrollY = 120;
    doc.emit('scroll');
    expect(root.scrollTop).toBe(0);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });

  it('re-applies the viewport meta after a zoom settles, but not while a finger is down', () => {
    const { vv, doc, meta, win } = setup();
    vv.scale = 1.4;
    doc.emit('touchstart', { touches: [{}, {}] });
    vv.emit('resize');
    vi.advanceTimersByTime(300);
    expect(meta.setAttribute).not.toHaveBeenCalled();
    doc.emit('touchend', { touches: [] });
    vi.advanceTimersByTime(300);
    expect(meta.setAttribute).toHaveBeenCalled();
    expect(meta.content).toBe('width=device-width, initial-scale=1');
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('does nothing at scale 1', () => {
    const { vv, meta } = setup();
    vv.emit('resize');
    vi.advanceTimersByTime(500);
    expect(meta.setAttribute).not.toHaveBeenCalled();
  });

  it('removes every listener', () => {
    const { win, doc, vv, off } = setup();
    off();
    expect(win.count() + doc.count() + vv.count()).toBe(0);
  });
});
