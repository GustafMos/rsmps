// Self-update for the installed Windows app and the Linux AppImage (electron-updater, bundled into desktop/build/updater.mjs).
// It never checks by itself: the page decides when (once a day, "Check for updates", respecting its own switches) and asks
// through app://rsmps/__rsmps/update*. Updates come from the public GitHub Release of the new version (see app-update.yml in
// the app's resources). Errors are logged and shown as a plain state, never thrown at the page.
import electronUpdater from 'electron-updater';
import { initialState } from './updater-support.mjs';

/** @param {{ log?: (...a: unknown[]) => void }} [opts] */
export function createUpdater({ log = () => undefined } = {}) {
  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // not installed until RSMPS is closed, unless the person says "Restart now"
  autoUpdater.allowPrerelease = false; // set again at every check: only when the person turned on "Get beta updates"
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = { info: (m) => log(m), warn: (m) => log(m), error: (m) => log(m), debug: () => undefined };

  let state = initialState(true);
  const set = (patch) => (state = { ...state, ...patch });

  autoUpdater.on('download-progress', (p) => set({ phase: 'downloading', percent: Math.round(p.percent ?? 0) }));
  autoUpdater.on('update-downloaded', (info) => set({ phase: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', (err) => {
    log('update error', err?.message ?? err);
    if (state.phase !== 'ready') set({ phase: 'error', error: String(err?.message ?? err) });
  });

  return {
    state: () => state,
    /** Looks for a newer version (betas included when `beta`) and, if there is one, starts downloading it. Resolves when the check is done, not the download. */
    async check({ beta = false } = {}) {
      if (state.phase === 'checking' || state.phase === 'downloading' || state.phase === 'ready') return state;
      // With betas on, the newest release counts, full or beta (a beta is read from beta*.yml, a full release from latest*.yml). With
      // them off only full releases count. allowDowngrade stays false and the channel is never set (setting it would allow
      // downgrades), so a beta that is turned off waits for the next full release.
      autoUpdater.allowPrerelease = beta === true;
      set({ phase: 'checking', error: null, percent: 0 });
      try {
        const r = await autoUpdater.checkForUpdates();
        if (r?.isUpdateAvailable) set({ phase: 'downloading', version: r.updateInfo.version });
        else set({ phase: 'latest', version: null });
      } catch (err) {
        log('update check failed', err?.message ?? err);
        set({ phase: 'error', error: String(err?.message ?? err) });
      }
      return state;
    },
    /** Close RSMPS and run the installer for the downloaded update, then start the new version. */
    install() {
      if (state.phase !== 'ready') return false;
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
      return true;
    },
  };
}
