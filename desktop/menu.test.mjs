import { describe, expect, it, vi } from 'vitest';
import { macTemplate, nextZoom, validModel, ZOOM_MAX, ZOOM_MIN } from './menu.mjs';

const item = (id, extra = {}) => ({ type: 'item', id, label: id.split('/').pop(), enabled: true, ...extra });
const model = {
  menus: [
    { label: 'File', items: [item('File/Save…'), item('File/Settings…'), { type: 'sep' }, item('File/Help', { items: [item('File/Help/Node handbook')] })] },
    { label: 'Edit', items: [item('Edit/Undo', { enabled: false }), { type: 'sep' }, item('Edit/Duplicate', { enabled: false })] },
    { label: 'View', items: [{ type: 'head', id: 'View/Show panels', label: 'Show panels', enabled: false }, item('View/Media', { checked: true })] },
  ],
};
const build = (m, more = {}) => macTemplate({ model: m, appName: 'RSMPS', about: () => {}, phone: { label: 'Phone' }, reloadSafe: () => {}, help: [], run: () => {}, edit: () => {}, ...more });
const sub = (t, label) => t.find((m) => m.label === label).submenu;

describe('desktop menu model', () => {
  it('accepts a model and cuts long labels', () => {
    expect(validModel(model)).toEqual(model);
    expect(validModel({ menus: [{ label: 'File', items: [item('a', { label: 'x'.repeat(500) })] }] }).menus[0].items[0].label).toHaveLength(120);
  });
  it('refuses what is not a model, or is too big or deep', () => {
    for (const bad of [null, {}, { menus: 'no' }, { menus: new Array(20).fill({ label: 'a', items: [] }) }, { menus: [{ label: 'a', items: [{ type: 'item' }] }] }]) expect(validModel(bad)).toBeNull();
    expect(validModel({ menus: [{ label: 'a', items: new Array(401).fill({ type: 'sep' }) }] })).toBeNull();
    expect(validModel({ menus: [{ label: 'a', items: [item('a', { items: [item('b', { items: [item('c')] })] })] }] })).toBeNull();
  });
  it('is the plain system menu until the page has posted', () => {
    const t = build(null);
    expect(t.map((m) => m.label ?? m.role)).toEqual(['RSMPS', 'File', 'Edit', 'View', 'Phone', 'Window', 'help']);
    expect(sub(t, 'File')).toEqual([{ role: 'close' }]);
    expect(sub(t, 'Edit')[0]).toEqual({ role: 'undo' });
    expect(sub(t, 'RSMPS').some((i) => i.label === 'Settings…')).toBe(false);
  });
  it('mirrors the page without accelerators, and moves Settings to the app menu', () => {
    const run = vi.fn();
    const t = build(model, { run });
    const file = sub(t, 'File');
    expect(file.map((i) => i.label ?? i.role ?? i.type)).toEqual(['Save…', 'separator', 'Help', 'separator', 'close']);
    expect(file[0].accelerator).toBeUndefined();
    file[2].submenu[0].click();
    expect(run).toHaveBeenLastCalledWith('File/Help/Node handbook');
    const settings = sub(t, 'RSMPS').find((i) => i.label === 'Settings…');
    expect(settings.accelerator).toBe('CmdOrCtrl+,');
    settings.click();
    expect(run).toHaveBeenLastCalledWith('File/Settings…');
    expect(sub(t, 'View')[1]).toMatchObject({ type: 'checkbox', checked: true });
  });
  it('keeps the standard Edit keys enabled and asks the page first', () => {
    const edit = vi.fn();
    const e = sub(build(model, { edit }), 'Edit');
    expect(e.map((i) => i.label ?? i.type)).toEqual(['Undo', 'Redo', 'separator', 'Cut', 'Copy', 'Paste', 'Select all', 'separator', 'Duplicate']);
    expect(e[0]).toMatchObject({ accelerator: 'CmdOrCtrl+Z' });
    expect(e[0].enabled).toBeUndefined();
    e[6].click();
    expect(edit).toHaveBeenCalledWith('Edit/Select all', 'selectAll');
    expect(e[8]).toMatchObject({ enabled: false });
  });
  it('clamps zoom', () => {
    expect(nextZoom(0, 'zoomIn')).toBe(0.5);
    expect(nextZoom(ZOOM_MAX, 'zoomIn')).toBe(ZOOM_MAX);
    expect(nextZoom(ZOOM_MIN, 'zoomOut')).toBe(ZOOM_MIN);
    expect(nextZoom(2, 'zoomReset')).toBe(0);
  });
});
