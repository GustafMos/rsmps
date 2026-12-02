import { describe, expect, it } from 'vitest';
import { canSelfUpdate, initialState } from './updater-support.mjs';

const win = 'C:\\Users\\a\\AppData\\Local\\Programs\\RSMPS\\RSMPS.exe';

describe('canSelfUpdate', () => {
  it('is never true in dev', () => {
    expect(canSelfUpdate({ platform: 'win32', isPackaged: false, execPath: win, exists: () => true })).toBe(false);
  });
  it('Windows: installed copy yes, portable no', () => {
    expect(canSelfUpdate({ platform: 'win32', isPackaged: true, execPath: win, exists: (p) => p.endsWith('Uninstall RSMPS.exe') })).toBe(true);
    expect(canSelfUpdate({ platform: 'win32', isPackaged: true, execPath: win, exists: () => false })).toBe(false);
    expect(canSelfUpdate({ platform: 'win32', isPackaged: true, execPath: '', exists: () => true })).toBe(false);
  });
  it('Linux: AppImage yes, anything else no', () => {
    expect(canSelfUpdate({ platform: 'linux', isPackaged: true, env: { APPIMAGE: '/home/a/RSMPS.AppImage' } })).toBe(true);
    expect(canSelfUpdate({ platform: 'linux', isPackaged: true, env: {} })).toBe(false);
  });
  it('macOS: no', () => {
    expect(canSelfUpdate({ platform: 'darwin', isPackaged: true, env: { APPIMAGE: 'x' }, exists: () => true })).toBe(false);
  });
});

describe('initialState', () => {
  it('starts idle', () => {
    expect(initialState(true)).toEqual({ supported: true, phase: 'idle', version: null, percent: 0, error: null });
  });
});
