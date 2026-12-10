import { describe, expect, it, vi } from 'vitest';
import { firstIndex, keepsBrowserMenu, lastIndex, menuKey, placeMenu, placeSubmenu, stepIndex, suppressBrowserMenu, type MenuRow } from './menuModel';

const view = { w: 1000, h: 700 };

describe('placeMenu', () => {
  it('opens at the click when there is room', () => {
    expect(placeMenu({ x: 100, y: 120 }, { w: 200, h: 300 }, view)).toEqual({ x: 100, y: 120 });
  });
  it('flips to the other side of the click near the right and bottom edges', () => {
    expect(placeMenu({ x: 950, y: 650 }, { w: 200, h: 300 }, view)).toEqual({ x: 750, y: 350 });
  });
  it('never leaves the screen, even when the menu is taller than the window', () => {
    const p = placeMenu({ x: 5, y: 5 }, { w: 200, h: 900 }, view);
    expect(p.x).toBeGreaterThanOrEqual(8);
    expect(p.y).toBe(8);
    const q = placeMenu({ x: 990, y: 10 }, { w: 200, h: 100 }, view);
    expect(q.x + 200).toBeLessThanOrEqual(992);
  });
  it('puts a submenu on the left when the right is full', () => {
    expect(placeSubmenu({ left: 100, right: 300, top: 50 }, { w: 200, h: 100 }, view).x).toBe(298);
    expect(placeSubmenu({ left: 700, right: 900, top: 50 }, { w: 200, h: 100 }, view).x).toBe(502);
  });
});

const rows: MenuRow[] = [{ head: 'Group' }, {}, { sep: true }, { disabled: true }, {}, { sep: true }, {}];

describe('keyboard', () => {
  it('Down starts at the first real row and skips separators and headings', () => {
    expect(stepIndex(rows, -1, 1)).toBe(1);
    expect(stepIndex(rows, 1, 1)).toBe(3);
    expect(stepIndex(rows, 4, 1)).toBe(6);
  });
  it('wraps round in both directions', () => {
    expect(stepIndex(rows, 6, 1)).toBe(1);
    expect(stepIndex(rows, 1, -1)).toBe(6);
    expect(stepIndex(rows, -1, -1)).toBe(6);
  });
  it('Home and End', () => {
    expect(firstIndex(rows)).toBe(1);
    expect(lastIndex(rows)).toBe(6);
    expect(menuKey('End', rows, 1, () => false)).toEqual({ kind: 'move', to: 6 });
  });
  it('Enter runs a row, but not a disabled one', () => {
    expect(menuKey('Enter', rows, 1, () => false)).toEqual({ kind: 'run', index: 1 });
    expect(menuKey('Enter', rows, 3, () => false)).toEqual({ kind: 'none' });
    expect(menuKey('Enter', rows, -1, () => false)).toEqual({ kind: 'none' });
  });
  it('Right or Enter opens a submenu, Left closes it, Esc closes the menu', () => {
    expect(menuKey('ArrowRight', rows, 4, (i) => i === 4)).toEqual({ kind: 'open', index: 4 });
    expect(menuKey('Enter', rows, 4, (i) => i === 4)).toEqual({ kind: 'open', index: 4 });
    expect(menuKey('ArrowRight', rows, 1, () => false)).toEqual({ kind: 'none' });
    expect(menuKey('ArrowLeft', rows, 1, () => false, true)).toEqual({ kind: 'close-sub' });
    expect(menuKey('ArrowLeft', rows, 1, () => false, false)).toEqual({ kind: 'none' });
    expect(menuKey('Escape', rows, 1, () => false)).toEqual({ kind: 'close' });
  });
  it('an empty menu has nowhere to go', () => {
    expect(stepIndex([], -1, 1)).toBe(-1);
  });
});

/** A stand-in for a DOM element: `closest` answers by tag. */
const el = (tag: string, attrs: Record<string, string> = {}, parent: unknown = null) => {
  const self: Record<string, unknown> = {
    tagName: tag.toUpperCase(),
    type: attrs.type ?? (tag === 'input' ? 'text' : ''),
    closest(sel: string) {
      const hit = sel.split(',').map((x) => x.trim());
      const me = self;
      const match = hit.some((s) => s === tag || (s.startsWith('[contenteditable') && attrs.contenteditable !== undefined && (s === '[contenteditable=""]' ? attrs.contenteditable === '' : s === `[contenteditable="${attrs.contenteditable}"]`)));
      if (match) return me;
      return parent ? (parent as { closest: (s: string) => unknown }).closest(sel) : null;
    },
  };
  return self as unknown as Element;
};

describe('text fields keep the browser menu', () => {
  it('inputs, textareas and editable text keep it', () => {
    expect(keepsBrowserMenu(el('input'))).toBe(true);
    expect(keepsBrowserMenu(el('textarea'))).toBe(true);
    expect(keepsBrowserMenu(el('div', { contenteditable: 'true' }))).toBe(true);
    expect(keepsBrowserMenu(el('span', {}, el('div', { contenteditable: '' })))).toBe(true);
  });
  it('sliders, tick boxes and buttons do not', () => {
    expect(keepsBrowserMenu(el('input', { type: 'range' }))).toBe(false);
    expect(keepsBrowserMenu(el('input', { type: 'checkbox' }))).toBe(false);
    expect(keepsBrowserMenu(el('button'))).toBe(false);
    expect(keepsBrowserMenu(el('div'))).toBe(false);
    expect(keepsBrowserMenu(null)).toBe(false);
  });
  it('the window rule stops the browser menu everywhere else', () => {
    const stop = vi.fn();
    expect(suppressBrowserMenu({ target: el('canvas'), preventDefault: stop } as unknown as Event)).toBe(true);
    expect(stop).toHaveBeenCalledTimes(1);
    const keep = vi.fn();
    expect(suppressBrowserMenu({ target: el('textarea'), preventDefault: keep } as unknown as Event)).toBe(false);
    expect(keep).not.toHaveBeenCalled();
  });
});

describe('setupRow', () => {
  it('folds every setup into one "Set up in one step…" row', async () => {
    const { setupRow } = await import('./menuModel');
    const rows = setupRow([{ label: 'Add a cape' }, { label: 'Plant trees' }]);
    expect(rows.filter((r) => !r.sep)).toHaveLength(1);
    const row = rows.find((r) => !r.sep)!;
    expect(row.label).toBe('Set up in one step…');
    expect(row.page).toBe(true);
    expect(row.items?.map((i) => i.label)).toEqual(['Add a cape', 'Plant trees']);
  });
  it('adds no row when the node has no setups, and drops stray separators', async () => {
    const { setupRow } = await import('./menuModel');
    expect(setupRow([])).toEqual([]);
    expect(setupRow([{ sep: true }])).toEqual([]);
    expect(setupRow([{ sep: true }, { label: 'A' }, { sep: true }]).find((r) => !r.sep)!.items).toEqual([{ label: 'A' }]);
  });
});
