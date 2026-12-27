/**
 * Talks to the desktop shell's self-updater (desktop/updater.mjs, on a Mac desktop/mac-updater.mjs) through app://rsmps/__rsmps/update*. Self-update exists only
 * for the installed Windows app, the Linux AppImage and the Mac app; everywhere else `supported` is false and the plain notice is used.
 * The shell never checks by itself: the page decides when to ask (once a day, File > Check for updates, the on-start switch).
 */
import { desktopUrl, isDesktop } from './desktop';

export type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error';

export interface SelfUpdateState {
  supported: boolean;
  phase: UpdatePhase;
  /** The version being downloaded or ready (`X.Y.Z`), when known. */
  version: string | null;
  percent: number;
  error: string | null;
}

const PHASES: readonly string[] = ['idle', 'checking', 'downloading', 'ready', 'latest', 'error'];

/** Reads the shell's answer; null when it is not the expected shape. */
export function parseSelfUpdateState(json: unknown): SelfUpdateState | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as Record<string, unknown>;
  if (typeof r.supported !== 'boolean' || typeof r.phase !== 'string' || !PHASES.includes(r.phase)) return null;
  return {
    supported: r.supported,
    phase: r.phase as UpdatePhase,
    version: typeof r.version === 'string' ? r.version : null,
    percent: typeof r.percent === 'number' && Number.isFinite(r.percent) ? r.percent : 0,
    error: typeof r.error === 'string' ? r.error : null,
  };
}

export const readyText = (version: string): string => `RSMPS ${version} is ready. It installs when you quit RSMPS.`;
export const downloadingText = (version: string): string => `Downloading RSMPS ${version}…`;

/** Polls until the download has finished (ready) or stopped (anything but checking/downloading). Null when it takes longer than maxMs. */
export async function waitForDownload(
  get: () => Promise<SelfUpdateState | null>,
  sleep: (ms: number) => Promise<void>,
  opts: { everyMs?: number; maxMs?: number } = {},
): Promise<SelfUpdateState | null> {
  const every = opts.everyMs ?? 2000;
  const max = opts.maxMs ?? 30 * 60_000;
  for (let waited = 0; waited <= max; waited += every) {
    const s = await get();
    if (!s) return null;
    if (s.phase !== 'checking' && s.phase !== 'downloading') return s;
    await sleep(every);
  }
  return null;
}

async function call(path: string, method: 'GET' | 'POST'): Promise<SelfUpdateState | null> {
  if (!isDesktop()) return null;
  try {
    const res = await fetch(desktopUrl(path), { method });
    return res.ok ? parseSelfUpdateState(await res.json()) : null;
  } catch {
    return null;
  }
}

/** The shell's state, or null in the web version, in a build that cannot update itself, or on any failure. */
export async function selfUpdateState(): Promise<SelfUpdateState | null> {
  const s = await call('update', 'GET');
  return s?.supported ? s : null;
}
/** Look for a newer version and download it. `beta` says whether test builds are wanted (the "Get beta updates" switch). */
export const startSelfUpdate = (beta = false): Promise<SelfUpdateState | null> => call(beta ? 'update/check?beta=1' : 'update/check', 'POST');
export const pollSelfUpdate = (): Promise<SelfUpdateState | null> => call('update', 'GET');
/** Close RSMPS, install the downloaded version and start it again. */
export async function restartAndInstall(): Promise<void> {
  if (!isDesktop()) return;
  try {
    await fetch(desktopUrl('update/install'), { method: 'POST' });
  } catch {
    /* the app is closing */
  }
}
