import { describe, expect, it } from 'vitest';
import { codeRectOnScreen } from '../shared/wall';
import { barMode, barPlacement, canFullScreen, enterFullScreen, isFull, isStandalone, layoutBox } from './wall-fullscreen';

const noEnv = { navigator: {}, matchMedia: () => ({ matches: false }) };
const doc = (el: object, extra: object = {}) => ({ documentElement: el, ...extra }) as never;

describe('enterFullScreen', () => {
  it('uses requestFullscreen with the navigation bar hidden', async () => {
    const calls: unknown[] = [];
    const el = { requestFullscreen: async (o?: unknown) => { calls.push(o); } };
    expect(await enterFullScreen(el, doc(el), noEnv)).toBe('full');
    expect(calls).toEqual([{ navigationUI: 'hide' }]);
  });
  it('falls back to the webkit method (iPad), also when the first is refused', async () => {
    let webkit = 0;
    const el = { requestFullscreen: async () => { throw new Error('denied'); }, webkitRequestFullscreen: () => { webkit++; } };
    expect(await enterFullScreen(el, doc(el), noEnv)).toBe('full');
    expect(webkit).toBe(1);
  });
  it('tries the element, then the document element', async () => {
    const order: string[] = [];
    const inner = { requestFullscreen: async () => { order.push('el'); throw new Error('no'); } };
    const root = { webkitRequestFullscreen: () => { order.push('root'); } };
    expect(await enterFullScreen(inner, doc(root), noEnv)).toBe('full');
    expect(order).toEqual(['el', 'root']);
  });
  it('is unavailable where there is no method (iPhone Safari) or everything is refused', async () => {
    expect(await enterFullScreen({}, doc({}), noEnv)).toBe('unavailable');
    const el = { requestFullscreen: async () => { throw new Error('denied'); } };
    expect(await enterFullScreen(el, doc(el), noEnv)).toBe('unavailable');
  });
  it('does nothing from the Home Screen: standalone', async () => {
    let n = 0;
    const el = { requestFullscreen: async () => { n++; } };
    expect(await enterFullScreen(el, doc(el), { navigator: { standalone: true } })).toBe('standalone');
    expect(await enterFullScreen(el, doc(el), { matchMedia: (q) => ({ matches: q.includes('standalone') }) })).toBe('standalone');
    expect(n).toBe(0);
  });
});

describe('what the bar says', () => {
  it('detects the state of the page', () => {
    expect(isStandalone(noEnv)).toBe(false);
    expect(isFull({ fullscreenElement: null })).toBe(false);
    expect(isFull({ webkitFullscreenElement: {} as Element })).toBe(true);
    expect(canFullScreen(doc({ webkitRequestFullscreen: () => undefined }))).toBe(true);
    expect(canFullScreen(doc({}))).toBe(false);
  });
  it('button where the API exists, the Add to Home Screen guide where it does not, nothing when full or from the Home Screen', () => {
    expect(barMode(false, false, true)).toBe('button');
    expect(barMode(false, false, false)).toBe('guide');
    expect(barMode(true, false, true)).toBe('none');
    expect(barMode(false, true, false)).toBe('none');
  });
});

describe('where the bar goes', () => {
  const sizes: [string, number, number][] = [['iPad landscape', 1180, 820], ['iPad portrait', 820, 1180], ['iPhone portrait', 390, 844], ['iPhone landscape', 844, 390], ['desktop window', 1280, 720], ['small window', 500, 500]];
  it.each(sizes)('%s: never over the code square, never at the top', (_n, w, h) => {
    const p = barPlacement(w, h, 64);
    const c = codeRectOnScreen(w, h);
    if (p.edge === 'bottom') expect(h - (c.y + c.size)).toBeGreaterThanOrEqual(64 + 24);
    if (p.edge === 'right') expect(w - (c.x + c.size)).toBeGreaterThanOrEqual(140);
    expect(['bottom', 'right', 'none']).toContain(p.edge);
  });
  it('under the code when there is room, beside it in a short landscape page, nowhere in a square one', () => {
    expect(barPlacement(390, 844).edge).toBe('bottom');
    expect(barPlacement(844, 390).edge).toBe('right');
    expect(barPlacement(400, 400).edge).toBe("none");
  });
});

describe('the size that is reported', () => {
  it('is the laid-out box, rounded, and the window when the box is not measured', () => {
    expect(layoutBox({ getBoundingClientRect: () => ({ width: 820.4, height: 1180.6 }) }, { innerWidth: 810, innerHeight: 1100 })).toEqual({ w: 820, h: 1181 });
    expect(layoutBox({ getBoundingClientRect: () => ({ width: 0, height: 0 }) }, { innerWidth: 810, innerHeight: 1100 })).toEqual({ w: 810, h: 1100 });
  });
});
