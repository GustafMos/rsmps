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
  it('macOS: an app in a writable folder, not the disk image or a translocated copy', () => {
    const mac = (execPath, writable = () => true) => canSelfUpdate({ platform: 'darwin', isPackaged: true, execPath, writable });
    expect(mac('/Applications/RSMPS.app/Contents/MacOS/RSMPS')).toBe(true);
    expect(mac('/Applications/RSMPS.app/Contents/MacOS/RSMPS', () => false)).toBe(false);
    expect(mac('/Volumes/RSMPS 1.0/RSMPS.app/Contents/MacOS/RSMPS')).toBe(false);
    expect(mac('/private/var/folders/a/T/AppTranslocation/1/d/RSMPS.app/Contents/MacOS/RSMPS')).toBe(false);
    expect(mac('/usr/local/bin/RSMPS')).toBe(false);
  });
});

describe('initialState', () => {
  it('starts idle', () => {
    expect(initialState(true)).toEqual({ supported: true, phase: 'idle', version: null, percent: 0, error: null });
  });
});
