import { describe, expect, it, vi } from 'vitest';
import type { MenuItem } from '../components/Menu';
import { runSystemMenuItem, systemMenuModel, withDesktopItems } from './desktopMenu';

const file: MenuItem[] = [{ label: 'Save…', onClick: () => {} }, { label: 'Settings…', onClick: () => {} }, { label: 'Help', items: [{ label: 'Node handbook', onClick: () => {} }] }];
const panels: MenuItem[] = [{ head: 'Show panels' }, { label: 'Media', checked: true, onClick: () => {} }];
const labels = (items: MenuItem[]) => items.filter((i) => !i.sep).map((i) => i.label ?? i.head);
const doc = (activeElement: unknown, dialog = false) => ({ activeElement, querySelector: () => (dialog ? {} : null), getSelection: () => null }) as unknown as Document;

describe('desktop top bar menus', () => {
  it('adds nothing in the web version', () => {
    const out = withDesktopItems(file, panels, { openPhoneLink: () => {}, desktop: false });
    expect(out.file).toBe(file);
    expect(out.view).toBe(panels);
  });

  it('adds what the system bar had in the app', () => {
    const run = vi.fn();
    const out = withDesktopItems(file, panels, { openPhoneLink: () => {}, desktop: true, platform: 'Win32', run });
    expect(labels(out.file)).toEqual(['Save…', 'Settings…', 'Phone link…', 'Help', 'Quit RSMPS']);
    expect(labels(out.file.find((i) => i.label === 'Help')!.items!)).toEqual(['Node handbook', 'Documentation', 'Source code']);
    expect(labels(out.view)).toEqual(['Show panels', 'Media', 'Zoom in', 'Zoom out', 'Actual size', 'Full screen', 'Reload', 'Developer tools']);
    out.view.find((i) => i.label === 'Zoom in')!.onClick!();
    out.file.at(-1)!.onClick!();
    expect(run.mock.calls).toEqual([['zoomIn'], ['quit']]);
    // a narrow window has no panel items, and then no leading separator
    expect(withDesktopItems(file, [], { openPhoneLink: () => {}, desktop: true, platform: 'Win32', run }).view[0]!.label).toBe('Zoom in');
  });

  it('builds the system menu model with label-path ids, without what the system has itself', () => {
    const out = withDesktopItems([...file, { label: 'Save…' }, { label: 'Memory in use: 3 MB', systemMenu: false }], panels, { openPhoneLink: () => {}, desktop: true, platform: 'MacIntel' });
    const { model, index } = systemMenuModel([{ label: 'File', items: out.file }, { label: 'View', items: out.view }]);
    expect(model.menus[0]!.items.map((i) => i.id ?? i.type)).toEqual(['File/Save…', 'File/Settings…', 'File/Phone link…', 'File/Help', 'File/Save… (2)']);
    expect(model.menus[0]!.items[3]!.items!.map((i) => i.id)).toEqual(['File/Help/Node handbook']);
    expect(model.menus[1]!.items.map((i) => i.id)).toEqual(['View/Show panels', 'View/Media']);
    expect(model.menus[1]!.items[1]).toMatchObject({ checked: true, enabled: true });
    expect(index.has('File/Help/Node handbook')).toBe(true);
  });

  it('runs an item by id, skips a disabled one, and leaves text to the system', () => {
    const undo = vi.fn();
    const off = vi.fn();
    const { index } = systemMenuModel([{ label: 'Edit', items: [{ label: 'Undo', onClick: undo }, { label: 'Duplicate', onClick: off, disabled: true }] }]);
    expect(runSystemMenuItem(index, 'Edit/Undo', doc(null))).toBe(true);
    expect(runSystemMenuItem(index, 'Edit/Duplicate', doc(null))).toBe(false);
    expect(runSystemMenuItem(index, 'Edit/Gone', doc(null))).toBe(false);
    expect(runSystemMenuItem(index, 'Edit/Undo', doc({ tagName: 'INPUT' }))).toBe(false);
    expect(runSystemMenuItem(index, 'Edit/Undo', doc(null, true))).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(off).not.toHaveBeenCalled();
  });
});
