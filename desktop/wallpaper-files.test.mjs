import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLimiter, createStore, isRunning, parseHelperLine, pauseReason, trayModel, validId, validPath } from './wallpaper-files.mjs';
import { helperPath } from './wallpaper-helper.mjs';
import { createWallpaperRoutes } from './wallpaper-routes.mjs';

let root;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'rsmps-wp-test-'))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

const bytes = (text) => [new TextEncoder().encode(text)];

describe('ids and paths', () => {
  it('accepts only the files of a wallpaper', () => {
    for (const p of ['game.json', 'media/a.png', 'media/A_b-1.mp4', 'media/seq/00001.png']) expect(validPath(p), p).toBe(true);
    for (const p of ['', 'x.json', '../game.json', 'media/../game.json', 'media/a', 'media/a.b/c.png', 'media/seq/1.png', 'media/a/00001/x.png', '/game.json', 'media\\a.png', 'media/a.png/', null]) expect(validPath(p), String(p)).toBe(false);
  });
  it('refuses ids that could leave the slots folder', () => {
    expect(validId('lz3f-abc123')).toBe(true);
    for (const id of ['', '..', 'a/b', 'a.b', 'A', null, 'x'.repeat(65)]) expect(validId(id), String(id)).toBe(false);
  });
});

describe('store', () => {
  const upload = async (store, title) => {
    const id = store.begin(title);
    await store.file(id, 'game.json', bytes('{}'));
    await store.file(id, 'media/seq/00001.png', bytes('png'));
    return id;
  };

  it('commits a new slot, switches current.json and deletes the older one', async () => {
    const store = createStore(root);
    const first = await upload(store, 'One');
    store.commit(first);
    expect(store.current()).toEqual({ slot: first, title: 'One' });
    const second = await upload(store, 'Two');
    expect(store.current().slot).toBe(first); // still the old one until commit
    store.commit(second);
    expect(store.current()).toEqual({ slot: second, title: 'Two' });
    expect(readdirSync(join(root, 'slots'))).toEqual([second]);
    expect(readFileSync(join(store.slotDir(second), 'media', 'seq', '00001.png'), 'utf8')).toBe('png');
  });

  it('clears an upload left half done, keeping the current one', async () => {
    const store = createStore(root);
    const first = await upload(store, 'One');
    store.commit(first);
    const half = await upload(store, 'Half');
    const next = store.begin('Next');
    expect(readdirSync(join(root, 'slots')).sort()).toEqual([first, next].sort());
    expect(() => store.commit(half)).toThrow(/not open/);
  });

  it('refuses a commit without game.json, a bad path and an unknown id', async () => {
    const store = createStore(root);
    const id = store.begin('x');
    expect(() => store.commit(id)).toThrow(/game\.json/);
    await expect(store.file(id, 'media/../../evil.png', bytes('x'))).rejects.toThrow(/does not belong/);
    await expect(store.file('nope', 'game.json', bytes('x'))).rejects.toThrow(/not open/);
  });

  it('caps the total size and removes what was written', async () => {
    const store = createStore(root, { maxTotal: 10 });
    const id = store.begin('big');
    await store.file(id, 'game.json', bytes('123456'));
    await expect(store.file(id, 'media/a.png', bytes('123456'))).rejects.toMatchObject({ status: 413, message: expect.stringMatching(/too large/) });
    expect(existsSync(store.slotDir(id))).toBe(false);
  });

  it('writes state.json and knows whether it runs', () => {
    const store = createStore(root);
    expect(isRunning(store.readState())).toBe(false);
    store.writeState({ pid: process.pid, state: 'playing' });
    expect(isRunning(store.readState())).toBe(true);
    expect(store.readState().at).toMatch(/^\d{4}-/);
    store.writeState({ pid: process.pid, state: 'stopped' });
    expect(isRunning(store.readState())).toBe(false);
    expect(isRunning({ pid: 5, state: 'playing' }, () => false)).toBe(false);
  });
});

describe('decisions', () => {
  it('keeps the pause reasons apart', () => {
    expect(pauseReason({ cover: 'none' })).toBe(null);
    expect(pauseReason({ cover: 'maximized' })).toBe('maximized');
    expect(pauseReason({ cover: 'fullscreen', locked: true })).toBe('locked');
    expect(pauseReason({ cover: 'fullscreen', asleep: true, user: true })).toBe('user');
    expect(pauseReason({ locked: true, asleep: false })).toBe('locked'); // waking up does not unlock
  });
  it('reads the helper lines', () => {
    expect(parseHelperLine('attached raised\r')).toEqual({ type: 'attached', desktop: 'raised' });
    expect(parseHelperLine('cover fullscreen')).toEqual({ type: 'cover', cover: 'fullscreen' });
    expect(parseHelperLine('lost')).toEqual({ type: 'lost' });
    expect(parseHelperLine('error no desktop window')).toEqual({ type: 'error', message: 'no desktop window' });
    expect(parseHelperLine('cover sideways')).toBe(null);
  });
  it('allows five retries in five minutes', () => {
    let t = 0;
    const l = createLimiter({ now: () => t });
    for (let i = 0; i < 5; i++) expect(l.take()).toBe(true);
    expect(l.take()).toBe(false);
    t = 5 * 60_000;
    expect(l.take()).toBe(true);
  });
  it('builds the tray menu', () => {
    const labels = (o) => trayModel(o).map((i) => i.label ?? '-');
    expect(labels({ title: 'Sky', paused: false, autostart: false })).toEqual(['Sky', '-', 'Pause', 'Start with Windows', '-', 'Open RSMPS', 'Stop wallpaper']);
    expect(labels({ title: '', paused: true, autostart: null })).toEqual(['RSMPS wallpaper', '-', 'Play', '-', 'Open RSMPS', 'Stop wallpaper']);
    expect(trayModel({ title: 'Sky', paused: false, autostart: false })[0].enabled).toBe(false);
  });
  it('finds the helper only where there can be one', () => {
    const exists = () => true;
    const packaged = { isPackaged: true, getAppPath: () => '/app' };
    expect(helperPath(packaged, { platform: 'linux', exists, env: { RSMPS_WALLPAPER_HELPER: '/x.mjs' } })).toBe(null);
    expect(helperPath(packaged, { platform: 'win32', resourcesPath: '/res', exists })).toBe(join('/res', 'wallpaper', 'rsmps-wallpaper.exe'));
    expect(helperPath({ ...packaged, isPackaged: false }, { platform: 'linux', exists, env: { RSMPS_WALLPAPER_HELPER: '/x.mjs' } })).toBe('/x.mjs');
    expect(helperPath(packaged, { platform: 'win32', resourcesPath: '/res', exists: () => false })).toBe(null);
  });
});

describe('routes', () => {
  const launched = [];
  const routes = (available = true) => createWallpaperRoutes({ userData: () => root, available: () => available, launch: (a) => launched.push(a) });
  const call = (r, op, { method = 'POST', query = '', body } = {}) => {
    const url = new URL(`app://rsmps/__rsmps/wallpaper${op ? `/${op}` : ''}${query}`);
    return r(new Request(`http://x${url.pathname}`, { method, body, duplex: 'half' }), url.pathname, url);
  };

  it('uploads, commits, starts the wallpaper and stops it', async () => {
    launched.length = 0;
    const r = routes();
    expect((await call(r, '', { method: 'GET' })).body).toMatchObject({ available: true, running: false, state: 'stopped', title: '' });
    const { id } = (await call(r, 'begin', { body: JSON.stringify({ title: 'Sky' }) })).body;
    expect((await call(r, 'file', { query: `?id=${id}&path=game.json`, body: '{}' })).body).toEqual({ ok: true });
    expect((await call(r, 'commit', { body: JSON.stringify({ id }) })).body).toEqual({ ok: true });
    createStore(join(root, 'wallpaper')).writeState({ pid: process.pid, state: 'paused', reason: 'user' });
    expect((await call(r, '', { method: 'GET' })).body).toMatchObject({ running: true, title: 'Sky', state: 'paused', reason: 'user' });
    await call(r, 'stop');
    expect(launched).toEqual([['--wallpaper'], ['--wallpaper', '--stop']]);
  });

  it('answers problems in words', async () => {
    const r = routes();
    expect(await call(r, 'file', { query: '?id=nope&path=game.json', body: 'x' })).toMatchObject({ status: 404 });
    expect(await call(r, 'commit', { body: 'not json' })).toMatchObject({ status: 404 });
    expect(await call(r, 'begin', { method: 'GET' })).toMatchObject({ status: 405 });
    expect(await call(r, 'nothing')).toMatchObject({ status: 404 });
    expect(await call(routes(false), 'begin', { body: '{}' })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/not available/) } });
  });
});
