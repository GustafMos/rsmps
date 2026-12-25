// The desktop app's built-in MCP server for AI assistants on this computer (bundled to desktop/build/mcp-server.mjs).
// Stateless Streamable HTTP on 127.0.0.1 only, with Host and Origin checks against DNS rebinding.
import { mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path, { isAbsolute, join } from 'node:path';
import { createRegistry } from '../../src/cli/nodes';
import { folderFiles, sweepTemps, whileOpen } from '../../src/mcp/files';
import { createFolderMedia } from '../../src/mcp/folder-media';
import { createFolderWebsite } from '../../src/mcp/folder-website';
import { createJobs } from '../../src/mcp/jobs';
import { startHttp } from '../../src/mcp/server';
import { DEFAULT_APP_URL } from '../../src/mcp/tools';

export { createShooter } from '../shot.mjs';

const DEFAULTS = { port: 47832, autoStart: false, folder: '' };
const validPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;

/**
 * Why `folder` (a real path) may not be the folder assistants use, in plain words, or null. `protect` are the app's own
 * folders (its data and its program): nothing there may be written, nor may a folder that holds them be chosen.
 */
export function folderProblem(folder, { home = homedir(), protect = [], platform = process.platform, env = process.env } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const low = (s) => (platform === 'win32' || platform === 'darwin' ? s.toLowerCase() : s);
  const at = (s) => low(p.resolve(s));
  /** `inner` is `outer` or lies in it. */
  const within = (inner, outer) => {
    const rel = p.relative(at(outer), at(inner));
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel));
  };
  if (at(folder) === low(p.parse(p.resolve(folder)).root)) return 'A whole drive cannot be used. Choose a folder in it.';
  if (at(folder) === at(home)) return 'Your whole home folder cannot be used. Choose or make a folder in it, for example in Documents.';
  if (protect.some((own) => within(folder, own) || within(own, folder))) return 'That folder holds RSMPS itself or its data. Choose another one.';
  if (platform === 'win32') {
    const system = [env.WINDIR, env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].filter(Boolean);
    if (system.some((s) => within(folder, s))) return 'Folders of Windows and of installed programs cannot be used. Choose another one.';
  }
  return null;
}

/**
 * The server's options for one running connection. With a chosen folder it reads media from it (`media`) and, with the app's hidden
 * windows (`draw`, `shot`), makes and looks at websites in it; media are offered only while a folder is chosen (asked anew for
 * every request).
 */
export function assistantOptions({ appUrl, files, folder, draw, shot }) {
  const media = createFolderMedia(createRegistry(), files);
  const picture = draw && ((graph, opts) => draw.picture(graph, opts, media.forJob(graph)));
  const jobs = draw ? createJobs(picture, (ask, on) => draw.clip(ask, on, media.forJob(ask.graph))) : null;
  const website = draw && shot ? createFolderWebsite(files, media, { site: draw.site, shoot: shot.shoot }) : undefined;
  return {
    appUrl,
    files,
    local: true,
    website,
    get media() {
      return folder() ? media : undefined;
    },
    ...(draw ? { picture, jobs } : {}),
  };
}

export function createMcpService({ userData, appUrl = DEFAULT_APP_URL, draw, shot, appDirs = [] }) {
  const file = join(userData, 'mcp-settings.json');
  let settings = { ...DEFAULTS };
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (validPort(raw.port)) settings.port = raw.port;
    if (typeof raw.autoStart === 'boolean') settings.autoStart = raw.autoStart;
    if (typeof raw.folder === 'string' && isAbsolute(raw.folder)) settings.folder = raw.folder;
  } catch {
    /* first run or unreadable: defaults */
  }
  let state = 'off';
  let error = '';
  let server = null;
  let jobs = null;
  /** The running connection's switch: once closed, nothing of it is saved any more. */
  let gate = null;
  /** One for the life of this service: it remembers which files it saved, and only those it replaces. */
  const files = folderFiles(() => settings.folder || null);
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
    folder: settings.folder,
    draws: !!draw,
    ...(state === 'error' && error ? { error } : {}),
  });

  async function start() {
    if (state === 'on' || state === 'starting') return info();
    const port = settings.port;
    state = 'starting';
    error = '';
    emit();
    const mine = (gate = { closed: false });
    const filter = (req) => {
      const host = String(req.headers.host ?? '').toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return 'Forbidden: unexpected Host header';
      // browsers send these; programs do not. 'null' is what a sandboxed frame of any web page sends.
      if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) return 'Forbidden: browser requests are not allowed';
      // a web page can only send other kinds of content without asking first
      if (req.method === 'POST' && String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return 'Forbidden: send application/json';
      return null;
    };
    try {
      const options = assistantOptions({ appUrl, files: whileOpen(files, () => mine.closed), folder: () => settings.folder, draw, shot });
      jobs = options.jobs ?? null;
      if (settings.folder) void sweepTemps(settings.folder);
      const started = await startHttp(port, options, '127.0.0.1', filter, true);
      // switched off again while it was starting
      if (mine.closed) {
        started.close();
        return info();
      }
      server = started;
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
    // first: whatever is still being made must not be saved
    if (gate) gate.closed = true;
    const s = server;
    server = null;
    const j = jobs;
    jobs = null;
    if (j) await j.close();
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

  /** The folder assistants may read media from and save into; '' = none. Only the app's own folder dialog gets here, never a request. */
  function setFolder(folder) {
    if (folder !== '') {
      if (typeof folder !== 'string' || !isAbsolute(folder)) throw new Error('That is not a folder.');
      let real;
      try {
        real = realpathSync(folder);
        if (!statSync(real).isDirectory()) throw new Error('not a folder');
      } catch {
        throw new Error('That folder cannot be opened.');
      }
      const resolved = (p) => {
        try {
          return realpathSync(p);
        } catch {
          return p;
        }
      };
      const problem = folderProblem(real, { home: resolved(homedir()), protect: [userData, ...appDirs].map(resolved) });
      if (problem) throw new Error(problem);
    }
    settings = { ...settings, folder };
    save();
    if (folder) void sweepTemps(folder);
    emit();
    return info();
  }

  return {
    info,
    start,
    stop,
    setSettings,
    setFolder,
    get settings() { return { ...settings }; },
    get state() { return state; },
    get busy() { return jobs?.busy() ?? false; },
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
  };
}
