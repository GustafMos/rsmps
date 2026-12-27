// Pure rules for the self-updater (no Electron here, so a test can run them).
import { dirname, join, posix } from 'node:path';

/**
 * Can this running copy of RSMPS replace itself?
 *  - Windows: only the installed copy (the installer puts "Uninstall RSMPS.exe" next to RSMPS.exe). The portable zip has no uninstaller.
 *  - Linux: only the AppImage (the system sets APPIMAGE). The tar.gz and other packages cannot be written to safely.
 *  - macOS: an RSMPS.app in a folder that can be written to (desktop/mac-updater.mjs). Not one run from the disk image, or from the
 *    read-only copy macOS makes of a freshly downloaded app that was never moved.
 *  - Not packaged (dev): never.
 * @param {{ platform: string, isPackaged: boolean, env?: Record<string, string | undefined>, execPath?: string, exists?: (p: string) => boolean }} i
 */
export function canSelfUpdate({ platform, isPackaged, env = {}, execPath = '', exists = () => false, writable = () => false }) {
  if (!isPackaged) return false;
  if (platform === 'win32') return !!execPath && exists(join(dirname(execPath), 'Uninstall RSMPS.exe'));
  if (platform === 'linux') return !!env.APPIMAGE;
  if (platform === 'darwin') {
    const app = macBundle(execPath);
    return !!app && !app.startsWith('/Volumes/') && !app.includes('/AppTranslocation/') && writable(posix.dirname(app)) && writable(app);
  }
  return false;
}

/** The .app folder a Mac executable sits in (…/RSMPS.app/Contents/MacOS/RSMPS), or null. */
export function macBundle(execPath) {
  return /^(\/.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath)?.[1] ?? null;
}

/** The state the page reads. `phase` goes idle > checking > downloading > ready (or latest / error). */
export function initialState(supported) {
  return { supported, phase: 'idle', version: null, percent: 0, error: null };
}
