import { describe, expect, it } from 'vitest';
import { IDLE_MS, MAX_PAGES, createWebPages, loadErrorWords, plainUserAgent, validOpen, validPageUrl } from './webpage.mjs';

describe('desktop web page helpers', () => {
  it('opens only http and https addresses', () => {
    expect(validPageUrl(' https://example.com/a?b=1 ')).toBe('https://example.com/a?b=1');
    expect(validPageUrl('http://127.0.0.1:5781/')).toBe('http://127.0.0.1:5781/');
    for (const bad of ['', 'file:///etc/passwd', 'javascript:alert(1)', 'app://rsmps/', 'ftp://x.org/', 'not a url', 5, null]) expect(validPageUrl(bad)).toBeNull();
  });

  it('cleans the open request and caps sizes, frame rate and zoom', () => {
    const o = validOpen({ id: 'n_1', url: 'https://example.com', width: 99999, height: 2, fps: 500, zoom: 99, css: 'a{}' });
    expect(o).toEqual({ id: 'n_1', url: 'https://example.com/', width: 3840, height: 16, fps: 60, transparent: true, css: 'a{}', zoom: 5 });
    expect(validOpen({ id: 'n', url: 'https://x.org', transparent: false }).transparent).toBe(false);
    expect(validOpen({ id: 'n', url: 'https://x.org' })).toMatchObject({ width: 1280, height: 720, fps: 30, zoom: 1, css: '' });
    for (const bad of [null, {}, { id: 'a b', url: 'https://x.org' }, { id: 'a', url: 'file:///x' }, { id: '', url: 'https://x.org' }]) expect(validOpen(bad)).toBeNull();
  });

  it('gives the pages a plain browser name', () => {
    const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) rsmps/0.80.0 Chrome/140.0.0.0 Electron/45.0.0 Safari/537.36';
    expect(plainUserAgent(ua)).toBe('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
  });

  it('says plainly why a page did not open', () => {
    expect(loadErrorWords(-105, 'ERR_NAME_NOT_RESOLVED', 'https://nope.invalid/x')).toContain('nope.invalid');
    expect(loadErrorWords(-106, 'ERR_INTERNET_DISCONNECTED', 'https://a.org')).toContain('internet');
    expect(loadErrorWords(-201, 'ERR_CERT_DATE_INVALID', 'https://a.org')).toContain('certificate');
    expect(loadErrorWords(-999, 'ERR_SOMETHING_ODD', 'https://a.org')).toBe('Could not open the page (something odd).');
  });
});

/** A stand-in window that records what was asked of it. */
function fakeWindow(opts) {
  const handlers = {};
  const wc = {
    loads: [],
    destroyed: false,
    setUserAgent() {},
    getUserAgent: () => 'x',
    setAudioMuted(v) {
      wc.muted = v;
    },
    setFrameRate(v) {
      wc.fps = v;
    },
    on(name, fn) {
      handlers[name] = fn;
    },
    loadURL(u) {
      wc.loads.push(u);
      return Promise.resolve();
    },
    isDestroyed: () => wc.destroyed,
    setZoomFactor() {},
    insertCSS: () => Promise.resolve('k'),
    removeInsertedCSS: () => Promise.resolve(),
    getMediaSourceId: () => 'tab-id',
  };
  const win = { opts, webContents: wc, handlers, setBackgroundColor() {}, setContentSize() {}, on() {}, isDestroyed: () => wc.destroyed, destroy: () => (wc.destroyed = true) };
  return win;
}

describe('createWebPages', () => {
  const setup = () => {
    let t = 1000;
    const made = [];
    const pages = createWebPages({ BrowserWindow: function (o) { const w = fakeWindow(o); made.push(w); return w; }, getSession: () => 'ses', getMain: () => ({ isDestroyed: () => false }), now: () => t });
    return { pages, made, tick: (ms) => (t += ms) };
  };
  const req = (id, over = {}) => validOpen({ id, url: 'https://example.com/', ...over });

  it('makes a muted, transparent, off-screen page and hands the sound source out', () => {
    const { pages, made } = setup();
    const r = pages.open(req('a'));
    expect(r).toEqual({ ok: true, mediaSourceId: 'tab-id' });
    expect(made[0].opts.webPreferences).toMatchObject({ offscreen: true, sandbox: true, nodeIntegration: false, contextIsolation: true, session: 'ses' });
    expect(made[0].opts.show).toBe(false);
    expect(made[0].webContents.muted).toBe(true);
    expect(made[0].webContents.loads).toEqual(['https://example.com/']);
  });

  it('loads again only when the address changes, and keeps the newest picture', () => {
    const { pages, made } = setup();
    pages.open(req('a'));
    pages.open(req('a', { fps: 15 }));
    expect(made).toHaveLength(1);
    expect(made[0].webContents.loads).toHaveLength(1);
    expect(made[0].webContents.fps).toBe(15);
    pages.open(req('a', { url: 'https://example.org/' }));
    expect(made[0].webContents.loads).toHaveLength(2);
    const image = (w) => ({ getSize: () => ({ width: w, height: 1 }), toBitmap: () => new Uint8Array(w * 4) });
    expect(pages.frame('a', -1)).toBeNull();
    made[0].handlers.paint({}, null, image(2));
    const f = pages.frame('a', -1);
    expect(f).toMatchObject({ width: 2, height: 1, version: 1 });
    expect(pages.frame('a', 1)).toBeNull();
    pages.reload('a');
    expect(made[0].webContents.loads).toHaveLength(3);
  });

  it('reports a load error in plain words', () => {
    const { pages, made } = setup();
    pages.open(req('a'));
    made[0].handlers['did-fail-load']({}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.com/', true);
    expect(pages.state('a')).toMatchObject({ open: true, state: 'error' });
    expect(pages.state('a').error).toContain('example.com');
    expect(pages.state('nope')).toMatchObject({ open: false, state: 'closed' });
  });

  it('limits the number of pages and closes pages nobody asks for', () => {
    const { pages, made, tick } = setup();
    for (let i = 0; i < MAX_PAGES; i++) expect(pages.open(req(`p${i}`)).ok).toBe(true);
    expect(pages.open(req('extra')).ok).toBe(false);
    expect(pages.close('p0')).toBe(true);
    expect(made[0].webContents.destroyed).toBe(true);
    expect(pages.count()).toBe(MAX_PAGES - 1);
    tick(IDLE_MS + 5000);
    pages.closeAll();
    expect(pages.count()).toBe(0);
  });
});
