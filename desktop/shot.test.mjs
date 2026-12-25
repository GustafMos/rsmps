import { describe, expect, it } from 'vitest';
import { createShooter, siteName } from './shot.mjs';

describe('the window that looks at a website', () => {
  it('names only files of the website', () => {
    expect(siteName('app://site/')).toBe('index.html');
    expect(siteName('app://site/js/start.js?v=1#x')).toBe('js/start.js');
    for (const bad of ['app://rsmps/index.html', 'https://example.test/x', 'file:///etc/passwd', 'app://site/a%2F..%2F..%2Fx', 'app://site/.env', 'app://site/a%5Cb', 'app://site/%00', 'app://site/%']) expect(siteName(bad), bad).toBeNull();
  });

  it('is locked down: its own session, no other address, permission or window', async () => {
    const got = { blocked: {}, handlers: {}, on: [] };
    const session = {
      setPermissionRequestHandler: (f) => f(null, 'camera', (v) => (got.permission = v)),
      setPermissionCheckHandler: (f) => (got.check = f()),
      setDevicePermissionHandler: (f) => (got.device = f()),
      setDisplayMediaRequestHandler: () => undefined,
      on: (n) => got.on.push(n),
      webRequest: { onBeforeRequest: (f) => (got.filter = (url) => new Promise((ok) => f({ url }, ok))) },
      protocol: { handle: (_scheme, f) => (got.serve = f) },
    };
    let served;
    function BrowserWindow(opts) {
      got.opts = opts;
      return {
        loadURL: async (url) => {
          got.url = url;
          served = [await got.serve(new Request('app://site/index.html')), await got.serve(new Request('app://site/none')), await got.serve(new Request('app://rsmps/index.html'))];
        },
        setContentSize: () => undefined,
        isDestroyed: () => false,
        destroy: () => (got.destroyed = true),
        webContents: {
          setWebRTCIPHandlingPolicy: (p) => (got.rtc = p),
          setWindowOpenHandler: (f) => (got.opened = f()),
          setAudioMuted: () => undefined,
          on: (n, f) => (got.handlers[n] = f),
          executeJavaScript: async (js) => (js.startsWith('new Promise') ? true : js.includes('({ ...') ? { width: 360, height: 780, frameMs: 1 } : 1),
          capturePage: async () => ({ getSize: () => ({ width: 360 }), toPNG: () => Buffer.from('PNG') }),
        },
      };
    }
    const shooter = createShooter({ BrowserWindow, getSession: () => session });
    const read = async (name) => (name === 'index.html' ? Buffer.from('<p>') : null);
    const r = await shooter.shoot(read, { size: '360x780', positions: [0], page: 'about' });
    expect(r.pngs).toHaveLength(1);
    expect(got.url).toBe('app://site/index.html#about');
    expect(served.map((s) => s.status)).toEqual([200, 404, 404]);
    expect(served[0].headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(got.opts.show).toBe(false);
    expect(got.opts.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, session });
    expect(got.opts.webPreferences.preload).toBeUndefined();
    expect([got.permission, got.check, got.device, got.opened]).toEqual([false, false, false, { action: 'deny' }]);
    expect(got.destroyed).toBe(true);
    for (const [url, cancel] of [['app://site/x.js', false], ['blob:app://site/1', false], ['app://rsmps/index.html', true], ['https://example.test/', true], ['wss://example.test/', true], ['file:///etc/passwd', true]]) {
      expect(await got.filter(url), url).toEqual({ cancel });
    }
    let stopped = false;
    got.handlers['will-navigate']({ preventDefault: () => (stopped = true) });
    expect(stopped).toBe(true);
    shooter.dispose();
    await expect(shooter.shoot(read, { size: '360x780', positions: [0] })).rejects.toThrow(/closing/);
  });
});
