// Where the wallpaper's native helper is (desktop/native/wallpaper). `app` is Electron's.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The helper to run, or null where there is no live wallpaper (not Windows, or not built).
 * Unpackaged only: RSMPS_WALLPAPER_HELPER names a stand-in (the smoke test's, on any system).
 */
export function helperPath(app, { env = process.env, platform = process.platform, resourcesPath = process.resourcesPath, exists = existsSync } = {}) {
  const stand = !app.isPackaged ? env.RSMPS_WALLPAPER_HELPER : undefined;
  if (stand) return exists(stand) ? stand : null;
  if (platform !== 'win32') return null;
  // unpackaged, the app's folder is desktop/ (npm run desktop:dev) or .desktop-stage/: both sit in the repository
  const dirs = app.isPackaged ? [join(resourcesPath, 'wallpaper')] : [join(app.getAppPath(), 'native', 'wallpaper', 'out'), join(app.getAppPath(), '..', 'desktop', 'native', 'wallpaper', 'out')];
  return dirs.map((d) => join(d, 'rsmps-wallpaper.exe')).find((f) => exists(f)) ?? null;
}
