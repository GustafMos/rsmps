// Self-update for the macOS app. electron-updater's Mac path (Squirrel) only accepts apps signed with an Apple developer
// certificate, and these builds are not signed, so RSMPS does it itself: download the release's universal zip, check it against
// the release's SHA256SUMS.txt, unpack it, and after RSMPS has quit put the new RSMPS.app where the old one was. Files that the
// app downloads itself carry no quarantine mark, so macOS does not ask again when the new copy opens.
// Same face as desktop/updater.mjs (state, check, install). It never checks by itself: the page asks.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { compareVersions, parseLatestRelease, parseNewestRelease } from '../src/io/updates';
import { LATEST_RELEASE_API, RELEASES_API } from '../src/io/update-links';
import { initialState } from './updater-support.mjs';

const DOWNLOADS = 'https://github.com/GustafMos/rsmps/releases/download';
const APP_ID = 'rip.scorpy.rsmps';
const STALL_MS = 60_000;

export const zipName = (version) => `RSMPS-${version}-mac-universal.zip`;

/** The checksum of `name` in the text of a SHA256SUMS.txt, or null. */
export function sumFor(text, name) {
  for (const line of String(text).split('\n')) {
    const m = /^([0-9a-f]{64})[ \t]+\*?(\S+)\s*$/i.exec(line);
    if (m && m[2] === name) return m[1].toLowerCase();
  }
  return null;
}

/** A value from an XML Info.plist (what electron-builder writes). */
export function plistString(xml, key) {
  return new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(xml)?.[1] ?? null;
}

// $1 the pid to wait for, $2 the new app, $3 the installed app, $4 "1" to open it again. The old app is kept until the new one is in place.
export const SWAP_SCRIPT = `
i=0
while kill -0 "$1" 2>/dev/null; do i=$((i+1)); [ "$i" -gt 600 ] && exit 1; sleep 0.2; done
old="$3.before-update"
rm -rf "$old"
mv "$3" "$old" || exit 1
if mv "$2" "$3"; then rm -rf "$old"; else rm -rf "$3"; mv "$old" "$3"; fi
[ "$4" = 1 ] && open "$3"
exit 0
`;

const unzip = (zip, dir) =>
  new Promise((ok, fail) => execFile('/usr/bin/ditto', ['-x', '-k', zip, dir], (err) => (err ? fail(err) : ok())));

/**
 * @param {{ current: string, bundle: string, workDir: string, fetch: typeof fetch, log?: (...a: unknown[]) => void,
 *           extract?: (zip: string, dir: string) => Promise<void> }} o
 *   `bundle` is the installed RSMPS.app; `workDir` is a folder of our own for the download (emptied at every check).
 */
export function createMacUpdater({ current, bundle, workDir, fetch, log = () => undefined, extract = unzip }) {
  let state = initialState(true);
  const set = (patch) => (state = { ...state, ...patch });
  let fresh = null; // the unpacked new RSMPS.app
  let swapped = false;

  const get = async (url, signal) => {
    const res = await fetch(url, { signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`${res.status} from ${url}`);
    return res;
  };

  async function download(version) {
    const name = zipName(version);
    const sum = sumFor(await (await get(`${DOWNLOADS}/v${version}/SHA256SUMS.txt`, AbortSignal.timeout(STALL_MS))).text(), name);
    if (!sum) throw new Error(`no checksum for ${name}`);
    const zip = join(workDir, name);
    const stop = new AbortController(); // gives up when nothing arrives for a minute
    let timer = setTimeout(() => stop.abort(), STALL_MS);
    try {
      const res = await get(`${DOWNLOADS}/v${version}/${name}`, stop.signal);
      const total = Number(res.headers.get('content-length')) || 0;
      const hash = createHash('sha256');
      let got = 0;
      const count = new Transform({
        transform(chunk, _, done) {
          clearTimeout(timer);
          timer = setTimeout(() => stop.abort(), STALL_MS);
          hash.update(chunk);
          got += chunk.length;
          if (total) set({ percent: Math.min(99, Math.round((got / total) * 100)) });
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), count, createWriteStream(zip), { signal: stop.signal });
      if (hash.digest('hex') !== sum) throw new Error('the download does not match its checksum');
    } finally {
      clearTimeout(timer);
    }
    const out = join(workDir, 'new');
    await extract(zip, out);
    rmSync(zip, { force: true });
    const app = join(out, 'RSMPS.app');
    const plist = readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8');
    if (plistString(plist, 'CFBundleIdentifier') !== APP_ID || plistString(plist, 'CFBundleShortVersionString') !== version) throw new Error('the download is not the expected app');
    return app;
  }

  async function run(version) {
    try {
      fresh = await download(version);
      set({ phase: 'ready', percent: 100 });
    } catch (err) {
      log('update download failed', err?.message ?? err);
      set({ phase: 'error', error: String(err?.message ?? err) });
      rmSync(workDir, { recursive: true, force: true });
    }
  }

  return {
    state: () => state,
    /** Looks for a newer version (betas included when `beta`) and starts downloading it. Resolves when the check is done, not the download. */
    async check({ beta = false } = {}) {
      if (state.phase === 'checking' || state.phase === 'downloading') return state;
      // a downloaded beta is not installed after "Get beta updates" was turned off
      if (state.phase === 'ready' && (beta || !state.version.includes('-'))) return state;
      fresh = null;
      set({ phase: 'checking', version: null, error: null, percent: 0 });
      try {
        const json = await (await get(beta ? RELEASES_API : LATEST_RELEASE_API, AbortSignal.timeout(STALL_MS))).json();
        const info = beta ? parseNewestRelease(json) : parseLatestRelease(json);
        if (!info) throw new Error('no release found');
        if ((compareVersions(info.version, current) ?? 0) <= 0) return set({ phase: 'latest' });
        rmSync(workDir, { recursive: true, force: true });
        mkdirSync(workDir, { recursive: true });
        set({ phase: 'downloading', version: info.version });
        void run(info.version);
      } catch (err) {
        log('update check failed', err?.message ?? err);
        set({ phase: 'error', error: String(err?.message ?? err) });
      }
      return state;
    },
    /** Call when RSMPS is certainly quitting: puts the downloaded version in place once this process is gone. */
    swapOnQuit({ pid, relaunch = false, start = spawn }) {
      if (swapped || state.phase !== 'ready' || !fresh || !existsSync(fresh)) return false;
      swapped = true;
      start('/bin/sh', ['-c', SWAP_SCRIPT, 'rsmps-update', String(pid), fresh, bundle, relaunch ? '1' : '0'], { detached: true, stdio: 'ignore' }).unref();
      return true;
    },
  };
}
