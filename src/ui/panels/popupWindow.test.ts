import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTE_NO_ON_TOP, NOTE_ONE_ON_TOP, openWindow, planWindow, popOutHint } from './popupWindow';

const req = { name: 'rsmps-panel-inspector', width: 300, height: 400, left: 0, top: 0 };

describe('planWindow', () => {
  it('desktop app: an ordinary pop-up (the app keeps it above the main window), no note', () => {
    expect(planWindow({ desktop: true, pipSupported: false, slotInUse: false })).toEqual({ kind: 'popup', note: null });
    expect(planWindow({ desktop: true, pipSupported: true, slotInUse: true }).kind).toBe('popup');
  });
  it('Chrome or Edge: the first panel gets the on-top window, the second a pop-up with a note', () => {
    expect(planWindow({ desktop: false, pipSupported: true, slotInUse: false })).toEqual({ kind: 'pip', note: null });
    expect(planWindow({ desktop: false, pipSupported: true, slotInUse: true })).toEqual({ kind: 'popup', note: NOTE_ONE_ON_TOP });
  });
  it('other browsers: a pop-up that says it cannot stay on top', () => {
    expect(planWindow({ desktop: false, pipSupported: false, slotInUse: false })).toEqual({ kind: 'popup', note: NOTE_NO_ON_TOP });
  });
});

describe('openWindow', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (pip: unknown, open: () => unknown) => vi.stubGlobal('window', { documentPictureInPicture: pip, open, location: { protocol: 'https:' } });

  it('uses the Picture-in-Picture window when the browser has one free', async () => {
    const pipWin = {};
    const requestWindow = vi.fn(async () => pipWin);
    const open = vi.fn();
    stub({ window: null, requestWindow }, open);
    const o = await openWindow(req);
    expect(requestWindow).toHaveBeenCalledWith({ width: 300, height: 400 });
    expect(o).toEqual({ win: pipWin, onTop: true, note: null });
    expect(open).not.toHaveBeenCalled();
  });
  it('opens a pop-up with a note when the on-top window is taken', async () => {
    const popup = {};
    const requestWindow = vi.fn();
    stub({ window: { closed: false }, requestWindow }, () => popup);
    expect(await openWindow(req)).toEqual({ win: popup, onTop: false, note: NOTE_ONE_ON_TOP });
    expect(requestWindow).not.toHaveBeenCalled();
  });
  it('falls back to a pop-up when the request is refused', async () => {
    const popup = {};
    stub({ window: null, requestWindow: async () => { throw new Error('no'); } }, () => popup);
    expect((await openWindow(req))?.onTop).toBe(false);
  });
  it('null when everything is blocked; the tooltip says what happens', async () => {
    stub(undefined, () => null);
    expect(await openWindow(req)).toBeNull();
    expect(popOutHint()).toContain('cannot keep the window on top');
    stub({ window: null, requestWindow: vi.fn() }, () => null);
    expect(popOutHint()).toBe('Open in its own window that stays on top');
  });
});
