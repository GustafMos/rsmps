/**
 * Update notice. The desktop app asks GitHub once a day whether a newer
 * release exists and, if so, shows a dismissible notice. Everything here is pure or takes its clock, storage and fetch as
 * arguments so it can be tested without a network. Any failure is silent for the automatic check. (The installed Windows and Mac apps and the Linux AppImage then download and install the
 * update themselves: see selfUpdate.ts and desktop/updater.mjs; elsewhere this notice is all there is.)
 */
import { DOWNLOAD_URL, FUND_URL, LATEST_RELEASE_API, RELEASES_API, RELEASE_URL_PREFIX } from './update-links';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const KEY_LAST_CHECK = 'rsmps.update.lastCheck';
export const KEY_SKIPPED = 'rsmps.update.skipped';
export const KEY_ENABLED = 'rsmps.update.enabled';
export const KEY_BETA = 'rsmps.update.beta';
export const KEY_LAST_RUN = 'rsmps.lastRunVersion';

export type Version = readonly [number, number, number];

/** `v1.2.3`, `1.2.3`, or with a test-build suffix such as `0.80.0-beta.3`. Missing parts and junk give null. Returns the three numbers. */
export function parseVersion(tag: unknown): Version | null {
  const p = splitVersion(tag);
  return p ? p.core : null;
}

interface Parts {
  core: Version;
  /** The dot-separated pieces after the dash (`beta`, `3`), empty for a full release. */
  pre: readonly (string | number)[];
}

function splitVersion(tag: unknown): Parts | null {
  if (typeof tag !== 'string') return null;
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(tag.trim());
  if (!m) return null;
  const pre = m[4] ? m[4].split('.').map((x) => (/^\d+$/.test(x) ? Number(x) : x)) : [];
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre };
}

/** True for a test build such as `0.80.0-beta.1`. False for full releases and for junk. */
export function isPreRelease(tag: unknown): boolean {
  const p = splitVersion(tag);
  return !!p && p.pre.length > 0;
}

/** Semver order of the pieces after the dash: numbers before words, numbers by value, words as text, a shorter list first. */
function comparePre(a: Parts['pre'], b: Parts['pre']): number {
  if (!a.length || !b.length) return a.length === b.length ? 0 : a.length ? -1 : 1; // a full release is newer than its betas
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

/** Negative when a < b, 0 when equal, positive when a > b; null when either is malformed. 0.80.0-beta.2 < 0.80.0-beta.10 < 0.80.0. */
export function compareVersions(a: string, b: string): number | null {
  const x = splitVersion(a);
  const y = splitVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  return comparePre(x.pre, y.pre);
}

/** https on github.com/GustafMos/rsmps/…, no credentials. Nothing else is ever opened by the notice. */
export function isAllowedReleaseUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.port || u.username || u.password) return false;
  const base = new URL(RELEASE_URL_PREFIX).pathname; // "/GustafMos/rsmps/"
  return u.pathname === base.replace(/\/$/, '') || u.pathname.startsWith(base);
}

export interface ReleaseInfo {
  /** `X.Y.Z` (or `X.Y.Z-beta.N` for a test build) without the v. */
  version: string;
  /** True for a beta: a test build of the next version. */
  prerelease: boolean;
  tag: string;
  /** The release page (allow-listed). */
  url: string;
}

/** One release from the GitHub answer; null for drafts, a bad tag, a foreign html_url or a wrong shape. A beta only counts when `allowBeta`. */
function readRelease(json: unknown, allowBeta: boolean): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as Record<string, unknown>;
  if (r.draft === true) return null;
  const tag = typeof r.tag_name === 'string' ? r.tag_name.trim() : '';
  if (!parseVersion(tag) || !isAllowedReleaseUrl(r.html_url)) return null;
  const pre = isPreRelease(tag) || r.prerelease === true;
  if (pre && !allowBeta) return null;
  return { version: tag.replace(/^v/, ''), prerelease: pre, tag, url: r.html_url };
}

/** Reads the `releases/latest` answer. Null for drafts, pre-releases, a bad tag, a foreign html_url or a wrong shape. */
export function parseLatestRelease(json: unknown): ReleaseInfo | null {
  return readRelease(json, false);
}

/** Reads the list answer (beta updates on): the newest release by version number, full or beta; drafts and junk entries are skipped. */
export function parseNewestRelease(json: unknown): ReleaseInfo | null {
  if (!Array.isArray(json)) return null;
  let best: ReleaseInfo | null = null;
  for (const item of json) {
    const info = readRelease(item, true);
    if (info && (!best || (compareVersions(info.version, best.version) ?? 0) > 0)) best = info;
  }
  return best;
}

/** Where "Get it" goes: the store page once DOWNLOAD_URL is set (https only), else the release page. A beta is never in the store: always its release page. */
export function downloadTarget(info: ReleaseInfo, store: string | null = DOWNLOAD_URL): string {
  if (store && !info.prerelease) {
    try {
      if (new URL(store).protocol === 'https:') return store;
    } catch {
      /* fall back to the release page */
    }
  }
  return info.url;
}

/** The storage the logic needs (localStorage fits). Every access is guarded: a blocked storage just means "no memory". */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function read(s: KV, k: string): string | null {
  try {
    return s.getItem(k);
  } catch {
    return null;
  }
}
function write(s: KV, k: string, v: string): void {
  try {
    s.setItem(k, v);
  } catch {
    /* ignore */
  }
}

/** "Get beta updates" (default off): also offer test builds of the next version. */
export function isBetaEnabled(s: KV): boolean {
  return read(s, KEY_BETA) === '1';
}
export function setBetaEnabled(s: KV, on: boolean): void {
  write(s, KEY_BETA, on ? '1' : '0');
}

/** "Check for new versions on start" (default on). */
export function isCheckEnabled(s: KV): boolean {
  return read(s, KEY_ENABLED) !== '0';
}
export function setCheckEnabled(s: KV, on: boolean): void {
  write(s, KEY_ENABLED, on ? '1' : '0');
}

/** The automatic check is due when enabled and the last successful check is 24 h or more old (or unknown, or in the future). */
export function isCheckDue(s: KV, now: number): boolean {
  if (!isCheckEnabled(s)) return false;
  const last = Number(read(s, KEY_LAST_CHECK));
  if (!Number.isFinite(last) || last <= 0 || last > now) return true;
  return now - last >= DAY_MS;
}

export function skipVersion(s: KV, version: string): void {
  write(s, KEY_SKIPPED, version);
}
export function isSkipped(s: KV, version: string): boolean {
  return read(s, KEY_SKIPPED) === version;
}

export type UpdateResult =
  | { status: 'newer'; info: ReleaseInfo }
  | { status: 'latest' }
  | { status: 'failed' }
  /** Automatic check only: turned off, not due yet, or the newer version was skipped. */
  | { status: 'quiet' };

export interface CheckDeps {
  fetch: (url: string, init?: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
  storage: KV;
  now: () => number;
  /** The running version, `X.Y.Z` or `X.Y.Z-beta.N`. */
  current: string;
  /** True for File > Check for updates: ignores the 24 h limit, the off switch and "skipped". */
  manual?: boolean;
  timeoutMs?: number;
}

/** Asks GitHub (one GET, nothing sent but what fetch sends) and compares. Never throws. */
export async function checkForUpdate(d: CheckDeps): Promise<UpdateResult> {
  if (!d.manual && !isCheckDue(d.storage, d.now())) return { status: 'quiet' };
  let json: unknown;
  const beta = isBetaEnabled(d.storage);
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = ctl ? setTimeout(() => ctl.abort(), d.timeoutMs ?? 10000) : null;
  try {
    const res = await d.fetch(beta ? RELEASES_API : LATEST_RELEASE_API, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl?.signal });
    if (!res.ok) return { status: 'failed' };
    json = await res.json();
  } catch {
    return { status: 'failed' };
  } finally {
    if (timer) clearTimeout(timer);
  }
  const info = beta ? parseNewestRelease(json) : parseLatestRelease(json);
  if (!info) return { status: 'failed' };
  write(d.storage, KEY_LAST_CHECK, String(d.now()));
  const cmp = compareVersions(info.version, d.current);
  if (cmp === null) return { status: 'failed' };
  if (cmp <= 0) return { status: 'latest' };
  if (!d.manual && isSkipped(d.storage, info.version)) return { status: 'quiet' };
  return { status: 'newer', info };
}

/* ---------------------------------------- "Thanks for using RSMPS" (after an install or update) ---------------------------------------- */

/** True the first time this version runs (also on a brand-new install, where nothing is stored yet). */
export function shouldAskForSupport(s: KV, current: string): boolean {
  return read(s, KEY_LAST_RUN) !== current;
}
export function markSupportAsked(s: KV, current: string): void {
  write(s, KEY_LAST_RUN, current);
}

/** The support page, and only it. */
export function isFundUrl(raw: unknown): boolean {
  return raw === FUND_URL;
}
