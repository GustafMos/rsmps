// Pure rules for the self-updater (no Electron here, so a test can run them).
import { dirname, join } from 'node:path';

/**
 * Can this running copy of RSMPS replace itself?
 *  - Windows: only the installed copy (the installer puts "Uninstall RSMPS.exe" next to RSMPS.exe). The portable zip has no uninstaller.
 *  - Linux: only the AppImage (the system sets APPIMAGE). The tar.gz and other packages cannot be written to safely.
 *  - macOS: not while builds are unsigned, so the app only shows a notice.
 *  - Not packaged (dev): never.
 * @param {{ platform: string, isPackaged: boolean, env?: Record<string, string | undefined>, execPath?: string, exists?: (p: string) => boolean }} i
 */
export function canSelfUpdate({ platform, isPackaged, env = {}, execPath = '', exists = () => false }) {
  if (!isPackaged) return false;
  if (platform === 'win32') return !!execPath && exists(join(dirname(execPath), 'Uninstall RSMPS.exe'));
  if (platform === 'linux') return !!env.APPIMAGE;
  return false;
}

/** The state the page reads. `phase` goes idle > checking > downloading > ready (or latest / error). */
export function initialState(supported) {
  return { supported, phase: 'idle', version: null, percent: 0, error: null };
}
