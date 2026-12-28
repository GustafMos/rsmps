import pkg from '../../package.json';
import { hideSupportLinks } from '../io/android';
import { isDesktop } from '../io/desktop';
import { downloadingText, pollSelfUpdate, readyText, restartAndInstall, selfUpdateState, startSelfUpdate, waitForDownload } from '../io/selfUpdate';
import { FUND_URL } from '../io/update-links';
import { checkForUpdate, downloadTarget, isAllowedReleaseUrl, isBetaEnabled, isPreRelease, setBetaEnabled, shouldAskForSupport, skipVersion, type ReleaseInfo, type UpdateResult } from '../io/updates';
import type { Editor } from './store/editor';

const STARTUP_DELAY_MS = 10_000;
const THANKS_DELAY_MS = 4_000;

function run(manual: boolean): Promise<UpdateResult> {
  return checkForUpdate({ fetch: (u, i) => fetch(u, i), storage: localStorage, now: Date.now, current: pkg.version, manual });
}

/** Opened through window.open: the desktop shell routes it to the system browser (setWindowOpenHandler in desktop/main.mjs). */
function open(url: string, store: boolean): void {
  if (store ? !/^https:\/\//.test(url) : !isAllowedReleaseUrl(url)) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** File > Support RSMPS…: the support page in the system browser. */
export function openSupportPage(): void {
  if (hideSupportLinks()) return;
  window.open(FUND_URL, '_blank', 'noopener,noreferrer');
}

/** The plain notice: used where the app cannot update itself (portable Windows, other Linux packages, a Mac app run from its disk image) and as the fallback. */
function showNotice(ed: Editor, info: ReleaseInfo): void {
  const get = downloadTarget(info);
  ed.toast(`RSMPS ${info.version} is available`, 'info', [
    { label: "What's new", run: () => open(info.url, false) },
    { label: 'Get it', run: () => open(get, get !== info.url) },
    { label: 'Skip this version', run: () => skipVersion(localStorage, info.version) },
  ]);
}

function showReady(ed: Editor, info: ReleaseInfo, version: string | null): void {
  ed.toast(readyText(version ?? info.version), 'ok', [
    { label: 'Restart now', run: () => void restartAndInstall() },
    { label: "What's new", run: () => open(info.url, false) },
  ]);
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * A newer version exists. When this copy can update itself, download it (it installs when RSMPS closes, or on "Restart now");
 * otherwise, or when the download cannot be done, show the plain notice.
 */
async function handleNewer(ed: Editor, info: ReleaseInfo, manual: boolean): Promise<void> {
  if (!(await selfUpdateState())) return showNotice(ed, info);
  if (manual) ed.toast(downloadingText(info.version), 'info');
  const started = await startSelfUpdate(isBetaEnabled(localStorage));
  const done = started && (await waitForDownload(pollSelfUpdate, sleep));
  if (done && done.phase === 'ready') showReady(ed, info, done.version);
  else showNotice(ed, info); // installers not published yet, or the download failed: the person can still get it by hand
}

/** Desktop only: ~10 s after start, at most once per 24 h, silent on any failure. Returns a cancel function. */
export function startUpdateCheck(ed: Editor): () => void {
  if (!isDesktop() || /[?&]safe/.test(location.search)) return () => undefined;
  const t = setTimeout(() => {
    void run(false).then((r) => (r.status === 'newer' ? handleNewer(ed, r.info, false) : undefined)).catch(() => undefined);
  }, STARTUP_DELAY_MS);
  return () => clearTimeout(t);
}

/** Said on the window when "Get beta updates" is turned on from outside Settings, so an open Settings page shows it. */
export const BETA_CHANGED = 'rsmps:beta-updates';

/** A beta with "Get beta updates" off only looks at full releases, so "latest" would mislead: say so and offer the switch. */
function showBetasOff(ed: Editor): void {
  ed.toast('Get beta updates is off, so newer betas are not looked for', 'info', [
    {
      label: 'Turn on and check',
      run: () => {
        setBetaEnabled(localStorage, true);
        window.dispatchEvent(new Event(BETA_CHANGED));
        void checkNow(ed);
      },
    },
  ]);
}

/** File > Check for updates…: always answers. */
export async function checkNow(ed: Editor): Promise<void> {
  const r = await run(true).catch((): UpdateResult => ({ status: 'failed' }));
  if (r.status === 'newer') await handleNewer(ed, r.info, true).catch(() => ed.toast('Could not check', 'error'));
  else if (r.status === 'latest' && isPreRelease(pkg.version) && !isBetaEnabled(localStorage)) showBetasOff(ed);
  else if (r.status === 'latest') ed.toast('You have the latest version', 'ok');
  else ed.toast('Could not check', 'error');
}

/**
 * Desktop only: the first time this version runs (a new install or an update), a few seconds after start, ask whether to open the
 * support page. Waits while another box is open.
 */
export function startSupportPrompt(ed: Editor): () => void {
  if (hideSupportLinks() || !isDesktop() || /[?&]safe/.test(location.search)) return () => undefined;
  let timer: ReturnType<typeof setTimeout>;
  let tries = 0;
  const attempt = () => {
    if (!shouldAskForSupport(localStorage, pkg.version)) return;
    if (ed.state.dialog === null) ed.openDialog('thanks');
    else if (++tries <= 15) timer = setTimeout(attempt, THANKS_DELAY_MS); // another box is open: wait, and give up after a minute (asked again next start)
  };
  timer = setTimeout(attempt, THANKS_DELAY_MS);
  return () => clearTimeout(timer);
}
