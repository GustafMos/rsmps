import { describe, expect, it } from 'vitest';
import { identifyHtml, identifyOptions, isOutputFrame, isPanelFrame, listDisplays, outputWindowOptions, parseFeatures, pickDisplay } from './displays.mjs';

const d1 = { id: 1, label: 'Built-in', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 30, width: 1920, height: 1050 } };
const d2 = { id: 2, label: '', bounds: { x: 1920, y: 0, width: 1280, height: 720 }, workArea: { x: 1920, y: 0, width: 1280, height: 720 } };

describe('desktop output windows and displays', () => {
  it('allows the wired Screen Wall windows rsmps-wall-1..8 only, opened like an output window', () => {
    for (const ok of ['rsmps-wall-1', 'rsmps-wall-8']) expect(isOutputFrame(ok)).toBe(true);
    for (const bad of ['rsmps-wall', 'rsmps-wall-0', 'rsmps-wall-9', 'rsmps-wall-10', 'xrsmps-wall-1', 'rsmps-wall-1x']) expect(isOutputFrame(bad)).toBe(false);
    expect(outputWindowOptions('popup=yes,display=2,fs=1', [d1, d2], d1)).toMatchObject({ fullscreen: true, frame: false });
  });
  it('allows the old frame name and rsmps-output-1..8 only', () => {
    for (const ok of ['rsmps-output', 'rsmps-output-1', 'rsmps-output-8']) expect(isOutputFrame(ok)).toBe(true);
    for (const bad of ['rsmps-output-0', 'rsmps-output-9', 'rsmps-output-10', 'rsmps-output-', 'xrsmps-output', 'rsmps-output-1x', 'rsmps-panel-media', '', undefined]) expect(isOutputFrame(bad)).toBe(false);
  });

  it('reads display and fs out of the features', () => {
    expect(parseFeatures('popup=yes,width=1280,height=720,left=80,top=80,display=2,fs=1')).toEqual({ display: 2, fs: true });
    expect(parseFeatures('popup=yes,display=auto')).toEqual({ display: 'auto', fs: false });
    expect(parseFeatures('popup=yes')).toEqual({ display: 'auto', fs: false });
    expect(parseFeatures('display=2x,fs=10')).toEqual({ display: 'auto', fs: false });
  });

  it('lists the displays for the picker, numbered from 1, with the main one marked', () => {
    const l = listDisplays([d1, d2], 1);
    expect(l.map((x) => x.index)).toEqual([1, 2]);
    expect(l[0]).toMatchObject({ width: 1920, height: 1080, primary: true });
    expect(l[0].label).toBe('Built-in (1920x1080), main');
    expect(l[1]).toMatchObject({ primary: false, label: 'Display 2 (1280x720)' });
  });

  it('auto picks the first display that is not the main window\'s; N picks the Nth, else the current', () => {
    expect(pickDisplay('auto', [d1, d2], d1)).toBe(d2);
    expect(pickDisplay('auto', [d1], d1)).toBe(d1);
    expect(pickDisplay(2, [d1, d2], d1)).toBe(d2);
    expect(pickDisplay(5, [d1, d2], d1)).toBe(d1);
  });

  it('fs=1 opens borderless full screen on the chosen display; without it a normal window there', () => {
    const fs = outputWindowOptions('popup=yes,display=2,fs=1', [d1, d2], d1);
    expect(fs).toMatchObject({ x: 1920, y: 0, width: 1280, height: 720, fullscreen: true, frame: false });
    const win = outputWindowOptions('popup=yes,display=2', [d1, d2], d1);
    expect(win.fullscreen).toBeUndefined();
    expect(win).toMatchObject({ x: 1960, y: 40, width: 1200, height: 640 });
    expect(win.webPreferences).toMatchObject({ sandbox: true, nodeIntegration: false, contextIsolation: true });
  });

  it('identify windows are small, centred, see-through and show the number', () => {
    const o = identifyOptions(d2);
    expect(o).toMatchObject({ transparent: true, frame: false, focusable: false });
    expect(o.x + o.width / 2).toBe(1920 + 640);
    expect(identifyHtml(3)).toContain('>3');
    expect(identifyHtml('<script>')).toContain('>0');
  });
});

describe('isPanelFrame', () => {
  it('allows the four panels, the viewer and the speed panel only', () => {
    for (const ok of ['rsmps-panel-media', 'rsmps-panel-inspector', 'rsmps-panel-outputs', 'rsmps-panel-data', 'rsmps-panel-viewer', 'rsmps-speed']) expect(isPanelFrame(ok)).toBe(true);
    for (const bad of ['rsmps-panel-', 'rsmps-panel-x', 'rsmps-panel-data2', 'xrsmps-speed', 'rsmps-speed-2', 'rsmps-output', '', undefined]) expect(isPanelFrame(bad)).toBe(false);
  });
});
