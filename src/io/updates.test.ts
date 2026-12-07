import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  KEY_LAST_CHECK,
  checkForUpdate,
  compareVersions,
  downloadTarget,
  isAllowedReleaseUrl,
  isCheckDue,
  isCheckEnabled,
  isFundUrl,
  isBetaEnabled,
  isPreRelease,
  isSkipped,
  parseNewestRelease,
  setBetaEnabled,
  KEY_BETA,
  KEY_LAST_RUN,
  markSupportAsked,
  shouldAskForSupport,
  parseLatestRelease,
  parseVersion,
  setCheckEnabled,
  skipVersion,
  type KV,
} from './updates';

function mem(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const SAMPLE = {
  url: 'https://api.github.com/repos/GustafMos/rsmps/releases/1',
  tag_name: 'v0.6.0',
  name: 'RSMPS 0.6.0',
  draft: false,
  prerelease: false,
  html_url: 'https://github.com/GustafMos/rsmps/releases/tag/v0.6.0',
  assets: [],
};
const ok = (body: unknown) => async () => ({ ok: true, json: async () => body });

describe('version compare', () => {
  it('parses plain versions with or without v', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('0.5.0')).toEqual([0, 5, 0]);
  });
  it('rejects malformed tags', () => {
    for (const t of ['', 'v1', '1.2', 'v1.2.3-', 'v1.2.3-beta..1', 'v1.2.3-be ta', 'latest', '1.2.3.4', 'v1.x.3', null, 5]) expect(parseVersion(t)).toBeNull();
  });
  it('understands beta suffixes', () => {
    expect(parseVersion('v0.80.0-beta.3')).toEqual([0, 80, 0]);
    expect(isPreRelease('0.80.0-beta.3')).toBe(true);
    expect(isPreRelease('0.80.0')).toBe(false);
    expect(isPreRelease('junk')).toBe(false);
  });
  it('orders betas before their full release and by number', () => {
    expect(compareVersions('0.80.0-beta.2', '0.80.0-beta.10')).toBeLessThan(0);
    expect(compareVersions('0.80.0-beta.10', '0.80.0')).toBeLessThan(0);
    expect(compareVersions('0.80.0', '0.80.0-beta.10')).toBeGreaterThan(0);
    expect(compareVersions('0.80.0-beta.1', '0.74.7')).toBeGreaterThan(0);
    expect(compareVersions('0.80.0-beta.1', '0.80.0-beta.1')).toBe(0);
    expect(compareVersions('0.80.0-alpha.9', '0.80.0-beta.1')).toBeLessThan(0);
    expect(compareVersions('0.80.0-beta', '0.80.0-beta.1')).toBeLessThan(0);
  });
  it('orders numerically, not as text', () => {
    expect(compareVersions('v0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0', 'v0.5.1')).toBeLessThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0);
  });
  it('gives null when either side is malformed', () => {
    expect(compareVersions('junk', '1.0.0')).toBeNull();
    expect(compareVersions('1.0.0', 'v1.0.0-')).toBeNull();
  });
});

describe('URL allow-list', () => {
  it('allows only https github.com/GustafMos/rsmps', () => {
    expect(isAllowedReleaseUrl('https://github.com/GustafMos/rsmps/releases/tag/v0.6.0')).toBe(true);
    expect(isAllowedReleaseUrl('https://github.com/GustafMos/rsmps')).toBe(true);
  });
  it('refuses lookalikes and other schemes', () => {
    for (const u of [
      'http://github.com/GustafMos/rsmps/releases',
      'https://github.com/GustafMos/rsmps-evil/releases',
      'https://github.com/Other/rsmps/releases',
      'https://github.com.evil.com/GustafMos/rsmps/',
      'https://evil.com/https://github.com/GustafMos/rsmps/',
      'https://user:pw@github.com/GustafMos/rsmps/',
      'https://github.com:8443/GustafMos/rsmps/',
      'javascript:alert(1)',
      'file:///C:/x',
      '',
      'not a url',
    ]) expect(isAllowedReleaseUrl(u), u).toBe(false);
    expect(isAllowedReleaseUrl(undefined)).toBe(false);
  });
});

describe('parseLatestRelease', () => {
  it('reads a sample API response', () => {
    expect(parseLatestRelease(SAMPLE)).toEqual({ version: '0.6.0', prerelease: false, tag: 'v0.6.0', url: SAMPLE.html_url });
  });
  it('ignores drafts, pre-releases, bad tags, foreign links and junk', () => {
    expect(parseLatestRelease({ ...SAMPLE, draft: true })).toBeNull();
    expect(parseLatestRelease({ ...SAMPLE, prerelease: true })).toBeNull();
    expect(parseLatestRelease({ ...SAMPLE, tag_name: 'v0.6' })).toBeNull();
    expect(parseLatestRelease({ ...SAMPLE, html_url: 'https://evil.example/x' })).toBeNull();
    expect(parseLatestRelease({ message: 'API rate limit exceeded' })).toBeNull();
    expect(parseLatestRelease(null)).toBeNull();
    expect(parseLatestRelease('x')).toBeNull();
  });
});

describe('download target', () => {
  const info = { version: '0.6.0', prerelease: false, tag: 'v0.6.0', url: SAMPLE.html_url };
  it('is the release page while the store link is null or unusable', () => {
    expect(downloadTarget(info, null)).toBe(info.url);
    expect(downloadTarget(info, 'http://insecure.example/')).toBe(info.url);
    expect(downloadTarget(info, 'nonsense')).toBe(info.url);
  });
  it('is the store page once set', () => {
    expect(downloadTarget(info, 'https://example.com/rsmps')).toBe('https://example.com/rsmps');
  });
  it('is always the release page for a beta, even with a store link', () => {
    const beta = { ...info, version: '0.80.0-beta.1', prerelease: true };
    expect(downloadTarget(beta, 'https://example.com/rsmps')).toBe(beta.url);
  });
});

describe('once per day, skip and off switch (fake clock and storage)', () => {
  it('is due with no history, after 24 h, and with a timestamp from the future', () => {
    const s = mem();
    expect(isCheckDue(s, 1_000_000)).toBe(true);
    s.setItem(KEY_LAST_CHECK, '1000000');
    expect(isCheckDue(s, 1_000_000 + DAY_MS - 1)).toBe(false);
    expect(isCheckDue(s, 1_000_000 + DAY_MS)).toBe(true);
    expect(isCheckDue(s, 500)).toBe(true);
    s.setItem(KEY_LAST_CHECK, 'garbage');
    expect(isCheckDue(s, 1_000_000)).toBe(true);
  });
  it('is never due when switched off, and on by default', () => {
    const s = mem();
    expect(isCheckEnabled(s)).toBe(true);
    setCheckEnabled(s, false);
    expect(isCheckEnabled(s)).toBe(false);
    expect(isCheckDue(s, 9e12)).toBe(false);
    setCheckEnabled(s, true);
    expect(isCheckDue(s, 9e12)).toBe(true);
  });
  it('asks once, then stays quiet for 24 h, then asks again', async () => {
    const s = mem();
    let now = 5_000_000;
    let calls = 0;
    const fetchFn = async () => (calls++, { ok: true, json: async () => SAMPLE });
    const run = (manual = false) => checkForUpdate({ fetch: fetchFn, storage: s, now: () => now, current: '0.5.0', manual });
    expect((await run()).status).toBe('newer');
    expect((await run()).status).toBe('quiet');
    expect(calls).toBe(1);
    now += DAY_MS - 1;
    expect((await run()).status).toBe('quiet');
    now += 1;
    expect((await run()).status).toBe('newer');
    expect(calls).toBe(2);
  });
  it('a skipped version is silent automatically but shown by the manual check', async () => {
    const s = mem();
    skipVersion(s, '0.6.0');
    expect(isSkipped(s, '0.6.0')).toBe(true);
    expect(isSkipped(s, '0.6.1')).toBe(false);
    const deps = { fetch: ok(SAMPLE), storage: s, now: () => 1e9, current: '0.5.0' };
    expect((await checkForUpdate(deps)).status).toBe('quiet');
    expect((await checkForUpdate({ ...deps, manual: true })).status).toBe('newer');
    // a later version is not covered by the skip
    expect((await checkForUpdate({ ...deps, manual: true, fetch: ok({ ...SAMPLE, tag_name: 'v0.6.1' }) })).status).toBe('newer');
    s.data.delete(KEY_LAST_CHECK);
    expect((await checkForUpdate({ ...deps, fetch: ok({ ...SAMPLE, tag_name: 'v0.6.1' }) })).status).toBe('newer');
  });
  it('same or older version is "latest"; the manual check ignores the limit and the off switch', async () => {
    const s = mem();
    setCheckEnabled(s, false);
    const deps = { fetch: ok(SAMPLE), storage: s, now: () => 1e9, current: '0.6.0' };
    expect((await checkForUpdate(deps)).status).toBe('quiet');
    expect((await checkForUpdate({ ...deps, manual: true })).status).toBe('latest');
    expect((await checkForUpdate({ ...deps, manual: true, current: '0.7.0' })).status).toBe('latest');
  });
  it('fails silently on network errors, bad status and bad JSON, and does not record a check', async () => {
    const s = mem();
    const base = { storage: s, now: () => 1e9, current: '0.5.0' };
    expect((await checkForUpdate({ ...base, fetch: async () => { throw new Error('offline'); } })).status).toBe('failed');
    expect((await checkForUpdate({ ...base, fetch: async () => ({ ok: false, json: async () => ({}) }) })).status).toBe('failed');
    expect((await checkForUpdate({ ...base, fetch: async () => ({ ok: true, json: async () => { throw new SyntaxError('bad'); } }) })).status).toBe('failed');
    expect((await checkForUpdate({ ...base, fetch: ok({ tag_name: 'banana' }) })).status).toBe('failed');
    expect(s.data.has(KEY_LAST_CHECK)).toBe(false);
  });
  it('sends no headers or credentials of its own', async () => {
    let init: RequestInit | undefined;
    await checkForUpdate({ fetch: async (_u, i) => ((init = i), { ok: true, json: async () => SAMPLE }), storage: mem(), now: () => 1, current: '0.5.0' });
    expect(init?.headers).toBeUndefined();
    expect(init?.credentials).toBe('omit');
  });
});

describe('support prompt after install or update', () => {
  it('asks on a brand-new install, once per version', () => {
    const s = mem();
    expect(shouldAskForSupport(s, '0.73.0')).toBe(true);
    markSupportAsked(s, '0.73.0');
    expect(s.data.get(KEY_LAST_RUN)).toBe('0.73.0');
    expect(shouldAskForSupport(s, '0.73.0')).toBe(false);
  });
  it('asks again after an update', () => {
    const s = mem();
    markSupportAsked(s, '0.73.0');
    expect(shouldAskForSupport(s, '0.73.1')).toBe(true);
  });
  it('only the support page counts as the support url', () => {
    expect(isFundUrl('https://fund.scorpy.rip')).toBe(true);
    expect(isFundUrl('https://fund.scorpy.rip.evil.com')).toBe(false);
    expect(isFundUrl(null)).toBe(false);
  });
});

describe('beta updates', () => {
  const rel = (tag: string, extra: object = {}) => ({ ...SAMPLE, tag_name: tag, html_url: `https://github.com/GustafMos/rsmps/releases/tag/${tag}`, prerelease: tag.includes('-'), ...extra });
  const LIST = [rel('v0.80.0-beta.2'), rel('v0.80.0-beta.10'), rel('v0.74.7'), rel('v0.81.0-beta.1', { draft: true }), { junk: 1 }];

  it('is off by default and remembers the switch', () => {
    const s = mem();
    expect(isBetaEnabled(s)).toBe(false);
    setBetaEnabled(s, true);
    expect(s.data.get(KEY_BETA)).toBe('1');
    expect(isBetaEnabled(s)).toBe(true);
    setBetaEnabled(s, false);
    expect(isBetaEnabled(s)).toBe(false);
  });
  it('picks the newest non-draft release by version, not by list order', () => {
    expect(parseNewestRelease(LIST)?.version).toBe('0.80.0-beta.10');
    expect(parseNewestRelease([rel('v0.80.0-beta.10'), rel('v0.80.0')])?.version).toBe('0.80.0');
    expect(parseNewestRelease(LIST)?.prerelease).toBe(true);
    expect(parseNewestRelease([])).toBeNull();
    expect(parseNewestRelease({ message: 'rate limit' })).toBeNull();
  });
  it('asks the list when on and the latest release when off', async () => {
    const urls: string[] = [];
    const run = (s: KV, current: string, body: unknown) =>
      checkForUpdate({ fetch: async (u) => (urls.push(u), { ok: true, json: async () => body }), storage: s, now: () => 1e9, current, manual: true });
    const on = mem();
    setBetaEnabled(on, true);
    const r = await run(on, '0.74.7', LIST);
    expect(urls[0]).toBe('https://api.github.com/repos/GustafMos/rsmps/releases?per_page=10');
    expect(r.status === 'newer' && r.info.version).toBe('0.80.0-beta.10');
    expect((await run(on, '0.80.0-beta.10', LIST)).status).toBe('latest');
    const off = mem();
    await run(off, '0.74.7', SAMPLE);
    expect(urls[2]).toBe('https://api.github.com/repos/GustafMos/rsmps/releases/latest');
  });
  it('with beta off, never offers a beta or a downgrade', async () => {
    const off = mem();
    const deps = { storage: off, now: () => 1e9, manual: true };
    expect((await checkForUpdate({ ...deps, current: '0.74.7', fetch: ok(rel('v0.80.0-beta.1')) })).status).toBe('failed');
    expect((await checkForUpdate({ ...deps, current: '0.80.0-beta.3', fetch: ok(rel('v0.74.7')) })).status).toBe('latest');
    expect((await checkForUpdate({ ...deps, current: '0.80.0-beta.3', fetch: ok(rel('v0.80.0')) })).status).toBe('newer');
  });
});
