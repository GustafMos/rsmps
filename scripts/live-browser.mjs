/**
 * Headless browsers without WebGPU for the live page scripts: Playwright's Chromium (software GL), or a stock Firefox driven
 * through geckodriver under Xvfb (put both under FIREFOX_ROOT, default /opt/ff/root/bin; conda-forge has `firefox` and
 * `geckodriver`). Both hand out pages with the few Playwright-like calls the scripts use.
 */
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const at of ['playwright', process.env.PLAYWRIGHT_PATH, '/opt/node-tools/node_modules/playwright']) {
    if (!at) continue;
    try {
      return require(at);
    } catch {
      /* next */
    }
  }
  try {
    return require(`${execFileSync('npm', ['root', '-g']).toString().trim()}/playwright`);
  } catch {
    throw new Error('Playwright is not installed (set PLAYWRIGHT_PATH)');
  }
}

export function launch(name = 'chromium') {
  if (name === 'firefox') return firefox();
  return chromium();
}

async function chromium() {
  const browser = await loadPlaywright().chromium.launch({
    headless: true,
    args: ['--disable-features=WebGPU', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (options) => {
    const page = await newPage(options);
    // the switch above does not take navigator.gpu away on a secure address (localhost): remove it, as on a browser without
    await page.addInitScript(() => {
      delete Navigator.prototype.gpu;
    });
    return page;
  };
  return browser;
}

async function firefox() {
  const root = process.env.FIREFOX_ROOT ?? '/opt/ff/root/bin';
  const app = join(root, 'FirefoxApp');
  if (!existsSync(join(app, 'firefox'))) throw new Error(`No Firefox in ${root}`);
  const display = `:${90 + (process.pid % 8)}`;
  const port = 4400 + (process.pid % 500);
  const x = spawn('Xvfb', [display, '-screen', '0', '1600x1100x24'], { stdio: 'ignore' });
  const home = mkdtempSync(join(tmpdir(), 'ff-home-'));
  const driver = spawn(join(root, 'geckodriver'), ['--port', String(port)], { env: { ...process.env, DISPLAY: display, HOME: home, LD_LIBRARY_PATH: app, LIBGL_ALWAYS_SOFTWARE: '1' }, stdio: 'ignore' });
  const call = async (method, path, body) => {
    const r = await (await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } })).json();
    if (r.value?.error) throw new Error(`${r.value.error}: ${r.value.message}`);
    return r.value;
  };
  for (let i = 0; ; i++) {
    try {
      await call('GET', '/status');
      break;
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const prefs = { 'dom.webgpu.enabled': false, 'webgl.force-enabled': true, 'webgl.forbid-software': false, 'services.settings.server': 'data:,' };
  const session = await call('POST', '/session', { capabilities: { alwaysMatch: { 'moz:firefoxOptions': { binary: join(app, 'firefox'), prefs } } } });
  const base = `/session/${session.sessionId}`;
  await call('POST', `${base}/timeouts`, { script: 120_000 });
  const run = (script, args = []) => call('POST', `${base}/execute/sync`, { script, args });
  const page = {
    on() {},
    async goto(url) {
      await call('POST', `${base}/url`, { url });
    },
    async setContent(html) {
      const file = join(home, 'page.html');
      writeFileSync(file, html);
      await page.goto(`file://${file}`);
    },
    async addScriptTag({ content }) {
      await run('const s = document.createElement("script"); s.textContent = arguments[0]; document.head.appendChild(s);', [content]);
    },
    async evaluate(fn, arg) {
      const script = `const done = arguments[arguments.length - 1]; Promise.resolve((${fn.toString()})(arguments[0])).then((v) => done({ ok: v }), (e) => done({ failed: String(e && e.message || e) }));`;
      const r = await call('POST', `${base}/execute/async`, { script, args: [arg ?? null] });
      if (r?.failed) throw new Error(r.failed);
      return r?.ok;
    },
    async setViewportSize({ width, height }) {
      // the window has a frame: ask, measure what is inside, and correct
      await call('POST', `${base}/window/rect`, { width, height });
      const [w, h] = await run('return [innerWidth, innerHeight];');
      await call('POST', `${base}/window/rect`, { width: width + (width - w), height: height + (height - h) });
    },
    async screenshot({ path }) {
      writeFileSync(path, Buffer.from(await call('GET', `${base}/screenshot`), 'base64'));
    },
    async close() {},
  };
  return {
    async newPage() {
      return page;
    },
    async close() {
      try {
        await call('DELETE', base);
      } catch {
        /* gone */
      }
      driver.kill();
      x.kill();
    },
  };
}
