import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const P = await import('./panels');

const reader = (m: Record<string, string>) => (k: string) => m[k] ?? null;

describe('panel layout: defaults and loading', () => {
  it('starts with media on the left, inspector and outputs stacked on the right, all open', () => {
    const l = P.loadPanels(reader({}));
    expect(l.panels.media).toEqual({ side: 'left', open: true, popped: false });
    expect(l.panels.inspector).toEqual({ side: 'right', open: true, popped: false });
    expect(l.panels.outputs).toEqual({ side: 'right', open: true, popped: false });
    expect(P.columnPanels(l, 'left')).toEqual(['media']);
    expect(P.columnPanels(l, 'right')).toEqual(['inspector', 'outputs']);
  });
  it('migrates the old folded media panel and hidden inspector', () => {
    const l = P.loadPanels(reader({ 'rsmps.ui.media': '{"collapsed":true,"width":300}', 'rsmps.ui.prefs': '{"rightOpen":false}' }));
    expect(l.panels.media.open).toBe(false);
    expect(l.panels.inspector.open).toBe(false);
    expect(l.panels.outputs.open).toBe(true);
    expect(P.showsRail(l)).toBe(true);
  });
  it('migrates the oldest leftOpen:false pref only when no media settings were saved', () => {
    expect(P.loadPanels(reader({ 'rsmps.ui.prefs': '{"leftOpen":false}' })).panels.media.open).toBe(false);
    expect(P.loadPanels(reader({ 'rsmps.ui.media': '{"collapsed":false}', 'rsmps.ui.prefs': '{"leftOpen":false}' })).panels.media.open).toBe(true);
  });
  it('saved layout wins over the old settings', () => {
    const saved = P.defaultLayout();
    saved.panels.outputs = { side: 'left', open: true, popped: false };
    const l = P.loadPanels(reader({ [P.PANELS_KEY]: JSON.stringify(saved), 'rsmps.ui.prefs': '{"rightOpen":false}' }));
    expect(l.panels.outputs.side).toBe('left');
    expect(l.panels.inspector.open).toBe(true);
  });
  it('survives corrupt or odd storage', () => {
    expect(P.loadPanels(reader({ [P.PANELS_KEY]: '{not json' }))).toEqual(P.defaultLayout());
    expect(P.loadPanels(reader({ [P.PANELS_KEY]: '"x"' }))).toEqual(P.defaultLayout());
    expect(P.loadPanels(() => { throw new Error('no storage'); })).toEqual(P.defaultLayout());
    const odd = P.sanitizeLayout({ panels: { media: { side: 'up', open: 3, popped: true }, inspector: null }, split: { media: -2, outputs: 'x' }, bounds: { media: { x: 1, y: 2, w: 5, h: 5 }, outputs: { x: 10.4, y: 20, w: 400, h: 300 } } });
    expect(odd.panels.media).toEqual({ side: 'left', open: true, popped: true }); // a bad side / open falls back to the default
    expect(odd.split).toEqual(P.defaultLayout().split);
    expect(odd.bounds.media).toBeUndefined(); // too small to be a window
    expect(odd.bounds.outputs).toEqual({ x: 10, y: 20, w: 400, h: 300 });
  });
  it('a closed panel is never popped', () => {
    const l = P.sanitizeLayout({ panels: { outputs: { side: 'right', open: false, popped: true } } });
    expect(l.panels.outputs.popped).toBe(false);
  });
});

describe('panel layout: actions', () => {
  beforeEach(() => {
    mem.clear();
    P.resetPanelLayout();
  });
  it('toggles and persists', () => {
    P.togglePanel('outputs');
    expect(P.panelsStore.get().panels.outputs.open).toBe(false);
    expect(JSON.parse(mem.get(P.PANELS_KEY)!).panels.outputs.open).toBe(false);
    P.togglePanel('outputs');
    expect(P.panelsStore.get().panels.outputs.open).toBe(true);
  });
  it('moves a panel to the other side and opens it there', () => {
    P.setPanelOpen('outputs', false);
    P.movePanel('outputs', 'left');
    const l = P.panelsStore.get();
    expect(l.panels.outputs).toEqual({ side: 'left', open: true, popped: false });
    expect(P.columnPanels(l, 'left')).toEqual(['media', 'outputs']);
    expect(P.columnPanels(l, 'right')).toEqual(['inspector']);
  });
  it('hides a column when all its panels are closed', () => {
    P.setPanelOpen('inspector', false);
    P.setPanelOpen('outputs', false);
    expect(P.columnPanels(P.panelsStore.get(), 'right')).toEqual([]);
  });
  it('moves the divider between two panels and keeps their total', () => {
    const before = P.panelsStore.get().split;
    P.setSplit('inspector', 'outputs', 0.5);
    const s = P.panelsStore.get().split;
    expect(s.inspector).toBeCloseTo(0.5);
    expect(s.outputs).toBeCloseTo(0.5);
    expect(s.inspector + s.outputs).toBeCloseTo(before.inspector + before.outputs);
    P.setSplit('inspector', 'outputs', 0.99); // never squeezes a panel away
    expect(P.panelsStore.get().split.outputs / (P.panelsStore.get().split.inspector + P.panelsStore.get().split.outputs)).toBeCloseTo(P.MIN_SHARE);
    P.resetSplit('inspector', 'outputs');
    expect(P.panelsStore.get().split).toEqual(P.defaultLayout().split);
  });
  it('remembers pop-out window bounds', () => {
    P.setBounds('outputs', { x: 5, y: 6, w: 400, h: 300 });
    expect(JSON.parse(mem.get(P.PANELS_KEY)!).bounds.outputs).toEqual({ x: 5, y: 6, w: 400, h: 300 });
  });
  it('pop out needs a window: blocked pop-ups tell the user and change nothing', async () => {
    vi.stubGlobal('window', { open: () => null, screenX: 0, screenY: 0, outerWidth: 1200 });
    const notify = vi.fn();
    expect(await P.popOut('outputs', notify)).toBe(false);
    expect(notify).toHaveBeenCalledWith(P.POPUP_BLOCKED, 'error');
    expect(P.panelsStore.get().panels.outputs.popped).toBe(false);
  });
  it('pop out, dock back and close', async () => {
    const win = { closed: false, close: vi.fn(() => { win.closed = true; }) };
    vi.stubGlobal('window', { open: () => win, screenX: 0, screenY: 0, outerWidth: 1200 });
    expect(await P.popOut('outputs')).toBe(true);
    expect(P.panelsStore.get().panels.outputs.popped).toBe(true);
    expect(P.columnPanels(P.panelsStore.get(), 'right')).toEqual(['inspector']);
    P.dockBack('outputs');
    expect(win.close).toHaveBeenCalled();
    expect(P.panelsStore.get().panels.outputs).toEqual({ side: 'right', open: true, popped: false });
    expect(await P.popOut('outputs')).toBe(true);
    P.setPanelOpen('outputs', false); // closing a popped panel closes its window and un-pops it
    expect(P.panelsStore.get().panels.outputs).toEqual({ side: 'right', open: false, popped: false });
  });
  it('reset docks everything back, reopens everything and closes windows', async () => {
    const win = { closed: false, close: vi.fn(() => { win.closed = true; }) };
    vi.stubGlobal('window', { open: () => win, screenX: 0, screenY: 0, outerWidth: 1200 });
    P.movePanel('media', 'right');
    await P.popOut('outputs');
    P.setPanelOpen('inspector', false);
    P.resetPanelLayout();
    expect(P.panelsStore.get()).toEqual(P.defaultLayout());
    expect(win.close).toHaveBeenCalled();
  });
});

describe('the Viewer in its own window', () => {
  beforeEach(() => P.resetPanelLayout());
  it('is never one of the side panels', () => {
    expect(P.PANEL_IDS).not.toContain('viewer');
    expect(P.POP_TITLES.viewer).toBe('Viewer');
    expect(P.columnPanels(P.defaultLayout(), 'left')).toEqual(['media']);
  });
  it('pops out, remembers it, docks back and leaves the panels alone', async () => {
    const win = { closed: false, close: vi.fn(() => { win.closed = true; }) };
    vi.stubGlobal('window', { open: () => win, screenX: 0, screenY: 0, outerWidth: 1200 });
    const before = P.panelsStore.get().panels;
    expect(await P.popOut('viewer')).toBe(true);
    expect(P.panelsStore.get().viewerPopped).toBe(true);
    expect(P.panelsStore.get().panels).toEqual(before);
    expect(JSON.parse(mem.get(P.PANELS_KEY)!).viewerPopped).toBe(true);
    expect(P.getPopup('viewer')).toBe(win);
    P.dockBack('viewer');
    expect(win.close).toHaveBeenCalled();
    expect(P.panelsStore.get().viewerPopped).toBe(false);
  });
  it('a blocked pop-up changes nothing; reset docks it back', async () => {
    vi.stubGlobal('window', { open: () => null, screenX: 0, screenY: 0, outerWidth: 1200 });
    const notify = vi.fn();
    expect(await P.popOut('viewer', notify)).toBe(false);
    expect(notify).toHaveBeenCalled();
    expect(P.panelsStore.get().viewerPopped).toBe(false);
    const win = { closed: false, close: vi.fn(() => { win.closed = true; }) };
    vi.stubGlobal('window', { open: () => win, screenX: 0, screenY: 0, outerWidth: 1200 });
    await P.popOut('viewer');
    P.resetPanelLayout();
    expect(P.panelsStore.get()).toEqual(P.defaultLayout());
    expect(win.close).toHaveBeenCalled();
  });
  it('loads the saved choice and its window bounds, and ignores odd values', () => {
    const l = P.sanitizeLayout({ viewerPopped: true, bounds: { viewer: { x: 10, y: 20, w: 900, h: 500 } } });
    expect(l.viewerPopped).toBe(true);
    expect(l.bounds.viewer).toEqual({ x: 10, y: 20, w: 900, h: 500 });
    expect(P.sanitizeLayout({ viewerPopped: 'yes', bounds: { viewer: { x: 1, y: 1, w: 5, h: 5 } } })).toEqual(P.defaultLayout());
    expect(P.sanitizeLayout({}).viewerPopped).toBe(false);
  });
});

describe('closedPanels: which closed panels a side offers back', () => {
  it('offers closed panels on their own side, never popped ones, and leaves out Media folded on the left', () => {
    const l = P.defaultLayout();
    expect(P.closedPanels(l, 'right')).toEqual([]);
    l.panels.inspector.open = false;
    l.panels.outputs.open = false;
    l.panels.media.open = false;
    expect(P.closedPanels(l, 'right')).toEqual(['inspector', 'outputs']);
    expect(P.closedPanels(l, 'left')).toEqual([]);
    l.panels.outputs.side = 'left';
    expect(P.closedPanels(l, 'left')).toEqual(['outputs']);
    l.panels.media.side = 'right';
    expect(P.closedPanels(l, 'right')).toEqual(['media', 'inspector']);
  });
});
