import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMacUpdater, plistString, sumFor, zipName } from './mac-updater.mjs';

const ZIP = 'not really a zip';
const SUM = createHash('sha256').update(ZIP).digest('hex');
const release = (tag, prerelease) => ({ tag_name: tag, prerelease, html_url: `https://github.com/GustafMos/rsmps/releases/tag/${tag}` });
const plist = (v) => `<key>CFBundleIdentifier</key>\n<string>rip.scorpy.rsmps</string>\n<key>CFBundleShortVersionString</key>\n<string>${v}</string>`;

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'rsmps-upd-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function make({ current = '1.0.0', sum = SUM } = {}) {
  const asked = [];
  const answer = (url) => {
    if (url.endsWith('/releases/latest')) return JSON.stringify(release('v1.1.0', false));
    if (url.includes('/releases?')) return JSON.stringify([release('v1.2.0-beta.1', true), release('v1.1.0', false)]);
    if (url.endsWith('SHA256SUMS.txt')) return `${sum}  ${zipName(url.split('/').at(-2).slice(1))}\n`;
    return ZIP;
  };
  const up = createMacUpdater({
    current,
    bundle: join(dir, 'RSMPS.app'),
    workDir: join(dir, 'work'),
    fetch: async (url) => (asked.push(url), new Response(answer(url))),
    extract: async (zip, out) => {
      mkdirSync(join(out, 'RSMPS.app', 'Contents'), { recursive: true });
      writeFileSync(join(out, 'RSMPS.app', 'Contents', 'Info.plist'), plist(/RSMPS-(.*)-mac/.exec(zip)[1]));
    },
  });
  return { up, asked };
}

async function settle(up) {
  while (up.state().phase === 'downloading') await new Promise((r) => setTimeout(r, 5));
  return up.state();
}

describe('mac self-update', () => {
  it('reads checksums and plists', () => {
    expect(sumFor(`${SUM}  a.zip\n`, 'a.zip')).toBe(SUM);
    expect(sumFor(`${SUM}  a.zip\n`, 'b.zip')).toBe(null);
    expect(plistString(plist('1.2.3'), 'CFBundleShortVersionString')).toBe('1.2.3');
  });

  it('takes the full release with betas off, the beta with betas on', async () => {
    const full = make();
    await full.up.check({ beta: false });
    expect(await settle(full.up)).toMatchObject({ phase: 'ready', version: '1.1.0' });
    const beta = make();
    await beta.up.check({ beta: true });
    expect(await settle(beta.up)).toMatchObject({ phase: 'ready', version: '1.2.0-beta.1' });
  });

  it('drops a downloaded beta once betas are turned off', async () => {
    const { up } = make();
    await up.check({ beta: true });
    await settle(up);
    await up.check({ beta: false });
    expect(await settle(up)).toMatchObject({ phase: 'ready', version: '1.1.0' });
  });

  it('never goes back a version', async () => {
    const { up } = make({ current: '1.2.0-beta.1' });
    await up.check({ beta: false });
    expect(up.state().phase).toBe('latest');
  });

  it('refuses a download that does not match its checksum, and swaps nothing', async () => {
    const { up } = make({ sum: '0'.repeat(64) });
    await up.check();
    expect((await settle(up)).phase).toBe('error');
    expect(up.swapOnQuit({ pid: 1 })).toBe(false);
  });

  it('starts the swap once, only when a version is ready', async () => {
    const { up } = make();
    expect(up.swapOnQuit({ pid: 1 })).toBe(false);
    await up.check();
    await settle(up);
    const started = [];
    const start = (cmd, args) => (started.push([cmd, ...args]), { unref() {} });
    expect(up.swapOnQuit({ pid: 42, relaunch: true, start })).toBe(true);
    expect(up.swapOnQuit({ pid: 42, start })).toBe(false);
    expect(started).toHaveLength(1);
    expect(started[0].slice(-4)).toEqual(['42', join(dir, 'work', 'new', 'RSMPS.app'), join(dir, 'RSMPS.app'), '1']);
  });
});
