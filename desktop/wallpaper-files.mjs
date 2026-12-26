// The wallpaper's files and decisions (docs/WALLPAPER.md), shared by the editor's process (wallpaper-routes.mjs) and the wallpaper's
// (wallpaper.mjs). Nothing here imports Electron: it is all unit-tested.
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** All the files of one wallpaper together. */
export const MAX_TOTAL = 4 * 1024 ** 3;

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const validId = (id) => typeof id === 'string' && ID.test(id);

const MEDIA = /^media\/[A-Za-z0-9_-]{1,128}(\/\d{5})?\.[A-Za-z0-9]{1,10}$/;
/** `game.json`, `media/<name>.<ext>` or `media/<name>/<00001>.<ext>`: nothing else is written or served. */
export const validPath = (path) => typeof path === 'string' && (path === 'game.json' || MEDIA.test(path));

export class WallpaperError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** Write beside the target, then rename over it: a reader sees the old file or the new one, never half of one. */
function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  try {
    renameSync(tmp, file);
  } catch {
    // Windows refuses to rename over a file another process has open: the plain write still gets it there
    writeFileSync(file, JSON.stringify(value));
    rmSync(tmp, { force: true });
  }
}

const diskText = (err) => {
  if (err?.code === 'ENOSPC') return 'There is not enough free disk space for this wallpaper.';
  return `The wallpaper could not be saved: ${err?.message ?? err}`;
};

/**
 * `root` is `<userData>/wallpaper`: slots/<id>/, current.json, state.json.
 * @param {string} root
 * @param {{ maxTotal?: number }} [opts]
 */
export function createStore(root, { maxTotal = MAX_TOTAL } = {}) {
  const slots = join(root, 'slots');
  const currentFile = join(root, 'current.json');
  const stateFile = join(root, 'state.json');
  /** Wallpapers being uploaded: id -> { title, bytes } */
  const open = new Map();

  const slotDir = (id) => join(slots, id);
  const current = () => {
    const c = readJson(currentFile);
    return c && validId(c.slot) ? { slot: c.slot, title: String(c.title ?? '') } : null;
  };

  /** Delete every slot but the current one and those being uploaded. A file still being read (Windows) is left for next time. */
  function cleanup() {
    let names = [];
    try {
      names = readdirSync(slots);
    } catch {
      return;
    }
    const keep = current()?.slot;
    for (const name of names) {
      if (name === keep || open.has(name)) continue;
      try {
        rmSync(slotDir(name), { recursive: true, force: true });
      } catch {
        /* next time */
      }
    }
  }

  const known = (id) => {
    const o = validId(id) ? open.get(id) : null;
    if (!o) throw new WallpaperError('That wallpaper upload is not open any more. Try again.', 404);
    return o;
  };

  return {
    root,
    slotDir,
    current,
    cleanup,

    begin(title) {
      open.clear(); // one upload at a time: a new one replaces whatever was left half done
      cleanup();
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      mkdirSync(slotDir(id), { recursive: true });
      open.set(id, { title: String(title ?? '').slice(0, 200) || 'Wallpaper', bytes: 0 });
      return id;
    },

    /** Stream one file to disk. `body` is a web ReadableStream or any (async) iterable of byte chunks; null = an empty file. */
    async file(id, path, body) {
      const upload = known(id);
      if (!validPath(path)) throw new WallpaperError('That file does not belong in a wallpaper.');
      const target = join(slotDir(id), ...path.split('/'));
      let out = null;
      try {
        mkdirSync(dirname(target), { recursive: true });
        if (existsSync(target)) upload.bytes -= statSync(target).size;
        out = createWriteStream(target);
        const failed = new Promise((_resolve, reject) => out.once('error', reject));
        failed.catch(() => undefined);
        for await (const chunk of body ?? []) {
          upload.bytes += chunk.byteLength;
          if (upload.bytes > maxTotal) throw new WallpaperError(`This wallpaper is too large: its media may be at most ${Math.round(maxTotal / 1024 ** 3) || 1} GB. Use shorter or smaller clips.`, 413);
          if (!out.write(chunk)) await Promise.race([new Promise((r) => out.once('drain', r)), failed]);
        }
        await Promise.race([new Promise((r) => out.end(r)), failed]);
        if (out.errored) throw out.errored;
      } catch (err) {
        out?.destroy();
        open.delete(id);
        try {
          rmSync(slotDir(id), { recursive: true, force: true });
        } catch {
          /* cleanup() takes it next time */
        }
        throw err instanceof WallpaperError ? err : new WallpaperError(diskText(err), 500);
      }
    },

    /** Make the uploaded wallpaper the current one, then delete the older ones. */
    commit(id) {
      const upload = known(id);
      if (!existsSync(join(slotDir(id), 'game.json'))) throw new WallpaperError('The wallpaper is not complete (game.json is missing).');
      try {
        writeJson(currentFile, { slot: id, title: upload.title });
      } catch (err) {
        throw new WallpaperError(diskText(err), 500);
      }
      open.delete(id);
      cleanup();
      return { slot: id, title: upload.title };
    },

    readState: () => readJson(stateFile),
    writeState(state) {
      writeJson(stateFile, { ...state, at: new Date().toISOString() });
    },
  };
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0); // signal 0: only asks
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/** Running: the wallpaper process of state.json is alive and has not said it stopped. */
export const isRunning = (state, alive = pidAlive) => !!state && state.state !== 'stopped' && alive(state.pid);

/**
 * Why the wallpaper is paused, or null. Each reason is a flag of its own, so that one ending does not resume while another holds.
 * @param {{ user?: boolean, locked?: boolean, asleep?: boolean, cover?: 'none' | 'maximized' | 'fullscreen' }} flags
 */
export function pauseReason({ user, locked, asleep, cover } = {}) {
  if (user) return 'user';
  if (locked || asleep) return 'locked';
  return cover === 'fullscreen' || cover === 'maximized' ? cover : null;
}

/** One line of the native helper's stdout, or null for a line this version does not know. */
export function parseHelperLine(line) {
  const [word, ...rest] = String(line).trim().split(' ');
  const arg = rest.join(' ');
  if (word === 'attached' && (arg === 'raised' || arg === 'classic')) return { type: 'attached', desktop: arg };
  if (word === 'cover' && ['none', 'maximized', 'fullscreen'].includes(arg)) return { type: 'cover', cover: arg };
  if (word === 'lost') return { type: 'lost' };
  if (word === 'error') return { type: 'error', message: arg || 'The wallpaper helper failed.' };
  return null;
}

/** At most `max` tries in `windowMs`: `take()` says whether one more is allowed, and counts it. */
export function createLimiter({ max = 5, windowMs = 5 * 60_000, now = Date.now } = {}) {
  let times = [];
  return {
    take() {
      const t = now();
      times = times.filter((x) => t - x < windowMs);
      if (times.length >= max) return false;
      times.push(t);
      return true;
    },
    reset() {
      times = [];
    },
  };
}

/** The tray icon's menu as plain data (wallpaper.mjs turns `id` into what a click does). `autostart` null = not offered here. */
export function trayModel({ title, paused, autostart }) {
  return [
    { id: 'title', label: (title || 'RSMPS wallpaper').slice(0, 60), enabled: false },
    { type: 'separator' },
    { id: paused ? 'play' : 'pause', label: paused ? 'Play' : 'Pause' },
    ...(autostart === null ? [] : [{ id: 'autostart', label: 'Start with Windows', type: 'checkbox', checked: autostart }]),
    { type: 'separator' },
    { id: 'open', label: 'Open RSMPS' },
    { id: 'stop', label: 'Stop wallpaper' },
  ];
}
