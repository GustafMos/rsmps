// The desktop app's built-in MCP server for AI assistants on this computer (bundled to desktop/build/mcp-server.mjs).
// Stateless Streamable HTTP on 127.0.0.1 only, with Host and Origin checks against DNS rebinding.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startHttp } from '../../src/mcp/server';
import { DEFAULT_APP_URL } from '../../src/mcp/tools';

const DEFAULTS = { port: 47832, autoStart: false };
const validPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;

export function createMcpService({ userData, appUrl = DEFAULT_APP_URL }) {
  const file = join(userData, 'mcp-settings.json');
  let settings = { ...DEFAULTS };
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (validPort(raw.port)) settings.port = raw.port;
    if (typeof raw.autoStart === 'boolean') settings.autoStart = raw.autoStart;
  } catch {
    /* first run or unreadable: defaults */
  }
  let state = 'off';
  let error = '';
  let server = null;
  let runningPort = 0;
  const listeners = new Set();
  const emit = () => listeners.forEach((l) => { try { l(); } catch { /* listener bug */ } });
  const save = () => {
    try {
      mkdirSync(userData, { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify(settings));
      renameSync(file + '.tmp', file);
    } catch { /* settings just do not persist */ }
  };
  const info = () => ({
    available: true,
    state,
    port: settings.port,
    url: state === 'on' ? `http://127.0.0.1:${runningPort}/mcp` : '',
    autoStart: settings.autoStart,
    ...(state === 'error' && error ? { error } : {}),
  });

  async function start() {
    if (state === 'on' || state === 'starting') return info();
    const port = settings.port;
    state = 'starting';
    error = '';
    emit();
    const filter = (req) => {
      const host = String(req.headers.host ?? '').toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return 'Forbidden: unexpected Host header';
      const origin = req.headers.origin;
      if (origin !== undefined && origin !== 'null') return 'Forbidden: browser requests are not allowed';
      return null;
    };
    try {
      server = await startHttp(port, { appUrl, allowFiles: false }, '127.0.0.1', filter, true);
      runningPort = port;
      state = 'on';
    } catch (err) {
      server = null;
      state = 'error';
      error = err && err.code === 'EADDRINUSE' ? `Port ${port} is in use by another program. Choose another port.` : `The assistant connection could not start: ${err?.message ?? err}`;
    }
    emit();
    return info();
  }

  async function stop() {
    const s = server;
    server = null;
    if (s) {
      s.closeAllConnections?.();
      await new Promise((ok) => s.close(() => ok()));
    }
    runningPort = 0;
    if (state !== 'off') {
      state = 'off';
      error = '';
      emit();
    }
    return info();
  }

  async function setSettings(patch = {}) {
    const next = { ...settings };
    if (patch.port !== undefined) {
      if (!validPort(patch.port)) throw new Error('The port must be a whole number from 1024 to 65535.');
      next.port = patch.port;
    }
    if (patch.autoStart !== undefined) {
      if (typeof patch.autoStart !== 'boolean') throw new Error('Start automatically must be on or off.');
      next.autoStart = patch.autoStart;
    }
    const portChanged = next.port !== settings.port;
    settings = next;
    save();
    if (portChanged) {
      if (state === 'on') {
        await stop();
        return start();
      }
      if (state === 'error') {
        state = 'off';
        error = '';
      }
    }
    emit();
    return info();
  }

  return {
    info,
    start,
    stop,
    setSettings,
    get settings() { return { ...settings }; },
    get state() { return state; },
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
  };
}
