/**
 * How the MCP server reads and writes files: any path (the command line, run by the person themselves), or only inside the one folder
 * the person chose (the desktop app, where the assistant connection has no sign-in, so every path it sends is untrusted).
 */
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readdir, realpath, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, win32 } from 'node:path';

export interface ToolFiles {
  /** Words for tool descriptions, e.g. "a path on this computer" / "a name inside the folder the person chose". */
  readonly saveHint: string;
  /** Name for a file nobody named (a clip without save_to); absent: the caller uses a temporary folder. */
  readonly fallbackName?: string;
  /** Throws an Error in plain words. */
  readText(path: string, maxBytes: number): Promise<{ path: string; text: string }>;
  /** Where a file will go: opens nothing outside. Write to `temp`, then commit() (returns the final absolute path) or abort(). */
  begin(path: string, ext: string): Promise<{ temp: string; commit(): Promise<string>; abort(): Promise<void> }>;
  write(path: string, ext: string, data: Uint8Array | string): Promise<string>;
}

const ENDINGS = ['.rsmps.json', '.scene.json', '.png', '.mp4', '.webm', '.glb'];

/** `path` with the ending of what is being saved; another known ending is taken off first. */
function withEnding(path: string, ext: string): string {
  const has = (e: string) => path.toLowerCase().endsWith(e);
  if (has(ext)) return path;
  const old = [...ENDINGS, '.json'].find(has);
  return (old ? path.slice(0, -old.length) : path) + ext;
}

const tempIn = (dir: string) => join(dir, `.rsmps-${randomBytes(8).toString('hex')}.part`);
const TEMP_NAME = /^\.rsmps-[0-9a-f]{16}\.part$/;
const STALE_MS = 24 * 60 * 60 * 1000;
const codeOf = (err: unknown): string => (err as NodeJS.ErrnoException)?.code ?? '';

/** The text of a regular file of at most `maxBytes`, checked and read through one handle. */
async function readSmall(file: string, maxBytes: number, flags: number): Promise<string> {
  const cannot = new Error(`Cannot read the file ${file}.`);
  const big = new Error(`${file} is too big to read.`);
  // O_NONBLOCK: a pipe is refused below instead of being waited for
  const handle = await open(file, flags | (constants.O_NONBLOCK ?? 0)).catch(() => {
    throw cannot;
  });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw cannot;
    if (info.size > maxBytes) throw big;
    const data = await handle.readFile();
    if (data.length > maxBytes) throw big;
    return data.toString('utf8');
  } finally {
    await handle.close();
  }
}

/**
 * Removes temporary files that a crash or a quit left in `folder`: only ordinary files with exactly our temporary name, over a day old.
 * The folder itself only, not the folders in it (walking a large folder is not worth it); links are never followed.
 */
export async function sweepTemps(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !TEMP_NAME.test(entry.name)) continue;
    const file = join(folder, entry.name);
    const info = await lstat(file).catch(() => null);
    if (info?.isFile() && Date.now() - info.mtimeMs > STALE_MS) await rm(file, { force: true }).catch(() => undefined);
  }
}

/** `files` that save nothing once `closed()`: the assistant connection was switched off, perhaps while something was being made. */
export function whileOpen(files: ToolFiles, closed: () => boolean): ToolFiles {
  const check = () => {
    if (closed()) throw new Error('The assistant connection was switched off: not saved.');
  };
  const begin: ToolFiles['begin'] = async (path, ext) => {
    check();
    const out = await files.begin(path, ext);
    return {
      ...out,
      commit: async () => {
        check();
        return out.commit();
      },
    };
  };
  return {
    ...files,
    begin,
    async write(path, ext, data) {
      const out = await begin(path, ext);
      try {
        await writeFile(out.temp, data);
        return await out.commit();
      } finally {
        await out.abort();
      }
    },
  };
}

/** Command line: any path, overwrites, makes folders. */
export function anyFiles(): ToolFiles {
  // a project may be given any .json name, and keeps it
  const target = (path: string, ext: string) => resolve(ext === '.rsmps.json' && path.endsWith('.json') ? path : withEnding(path, ext));
  return {
    saveHint: 'a path on this computer',
    async readText(path, maxBytes) {
      const file = resolve(path);
      return { path: file, text: await readSmall(file, maxBytes, constants.O_RDONLY) };
    },
    async begin(path, ext) {
      const file = target(path, ext);
      await mkdir(dirname(file), { recursive: true });
      const temp = tempIn(dirname(file));
      await writeFile(temp, '', { flag: 'wx' });
      return {
        temp,
        commit: () => rename(temp, file).then(() => file),
        abort: () => rm(temp, { force: true }),
      };
    },
    async write(path, ext, data) {
      const file = target(path, ext);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, data);
      return file;
    },
  };
}

const NO_FOLDER = 'No folder is chosen yet. Ask the person to choose one in RSMPS: Settings > AI assistant > Folder.';
const MAX_LEVELS = 8;
const MAX_NAME = 150;
const MIN_FREE = 1024 ** 3;
const DEVICE = /^(con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i;

/** What is wrong with one name below the chosen folder, on any system (a folder may be synced to another). */
function badName(name: string): string | null {
  if (/[<>:"|?*]/.test(name)) return 'it has one of the characters < > : " | ? *';
  if (/[. ]$/.test(name)) return 'a name ends in a dot or a space';
  if (name.startsWith('.')) return 'hidden names (starting with a dot) are not used';
  if (DEVICE.test(name)) return `"${name}" is a name Windows keeps for itself`;
  if (name.length > MAX_NAME) return 'a name is too long';
  return null;
}

/**
 * Windows: `path` is textually the network folder `root` or in it. A mapped drive's real place is `\\\\server\\share\\...`, and that is
 * what the person and the assistant are told. `\\\\?\\` and `\\\\.\\` paths never count.
 */
export function inNetworkFolder(root: string, path: string): boolean {
  const network = /^[\\/]{2}(?![?.]([\\/]|$))/;
  if (!network.test(root) || !network.test(path)) return false;
  const rel = win32.relative(root, path);
  return rel !== '..' && !rel.startsWith('..\\') && !win32.isAbsolute(rel);
}

interface Root {
  real: string;
  dev: bigint;
  ino: bigint;
}

/**
 * The names below `root` that lead to `path`, or null when it is not inside. Folders are also known by their identity, so another
 * spelling of the same folder works (upper and lower case on Windows and macOS).
 */
async function below(root: Root, path: string): Promise<string[] | null> {
  const names: string[] = [];
  for (let at = path; ; ) {
    if (relative(root.real, at) === '') return names;
    const info = await stat(at, { bigint: true }).catch(() => null);
    if (info && info.ino !== 0n && info.ino === root.ino && info.dev === root.dev) return names;
    const up = dirname(at);
    if (up === at) return null;
    names.unshift(at.slice(up.length).replace(/^[\\/]+/, ''));
    at = up;
  }
}

/** The desktop app: inside the chosen folder and nowhere else, and nothing there that the assistant did not save is replaced. */
export function folderFiles(folder: () => string | null): ToolFiles {
  /** The files saved by this object, as they were left: only these may be replaced. */
  const mine = new Map<string, { size: bigint; mtimeMs: bigint; ino: bigint }>();
  const key = (file: string) => (process.platform === 'win32' || process.platform === 'darwin' ? file.toLowerCase() : file);

  const rootNow = async (): Promise<Root & { given: string }> => {
    const given = folder();
    if (!given) throw new Error(NO_FOLDER);
    try {
      const real = await realpath(given);
      const info = await stat(real, { bigint: true });
      if (info.isDirectory()) return { given, real, dev: info.dev, ino: info.ino };
    } catch {
      /* said below */
    }
    throw new Error(`The chosen folder ${given} is missing. Ask the person to choose it again in RSMPS: Settings > AI assistant > Folder.`);
  };

  /** What is wrong with where `at` really is (links and short Windows names such as GIT~1 resolved), or null. */
  const wrongPlace = async (root: Root, at: string): Promise<string | null> => {
    const real = await realpath(at).catch(() => null);
    const parts = real ? await below(root, real) : null;
    if (!parts) return 'it is outside the chosen folder';
    return parts.map(badName).find(Boolean) ?? null;
  };

  /** The real place of `path` inside the folder, or an Error. Links on the way that lead out are refused. */
  const locate = async (path: string): Promise<{ root: Root; file: string; names: string[] }> => {
    const root = await rootNow();
    const no = (why: string) => new Error(`Not allowed: ${JSON.stringify(path)}: ${why}. Give a name inside the folder the person chose.`);
    if (!path || /[\u0000-\u001f\u007f-\u009f]/.test(path)) throw no('it is empty or has control characters');
    if (/^~([\\/]|$)/.test(path)) throw new Error(`Not allowed: ${JSON.stringify(path)}: "~" is not used here, give a name or a path inside the folder.`);
    const windows = process.platform === 'win32';
    // also \\?\ and \\.\ paths
    if (/^[\\/]{2}/.test(path) && !(windows && inNetworkFolder(root.real, path))) throw no('network and device paths are not used');
    if (!windows && path.includes('\\')) throw no('use / between folders');
    const split = (p: string) => p.split(windows ? /[\\/]+/ : /\/+/).filter(Boolean);
    if (split(path).includes('..')) throw no('".." is not used');
    let names: string[] | null;
    if (isAbsolute(path)) {
      const rest = split(path.slice(parse(path).root.length));
      if (rest.includes('.')) throw no('"." is not used');
      names = await below(root, join(parse(path).root, ...rest));
      if (!names) throw no('it is outside the chosen folder');
    } else names = split(path);
    if (!names.length) throw no('that is the folder itself');
    if (names.length > MAX_LEVELS) throw no('too many folders deep');
    for (const name of names) {
      const why = badName(name);
      if (why) throw no(why);
    }

    const lookAt = (file: string) =>
      lstat(file).catch((err: unknown) => {
        if (codeOf(err) === 'ENOENT') return null;
        throw no(codeOf(err) === 'ENAMETOOLONG' ? 'a name is too long' : 'it cannot be looked at');
      });
    const checkPlace = async (at: string) => {
      const why = await wrongPlace(root, at);
      if (why) throw no(why);
    };

    let at = root.real;
    for (let i = 0; i < names.length; i++) {
      const next = join(at, names[i]);
      const info = await lookAt(next);
      if (!info) {
        await checkPlace(at);
        // names the system finds too long are said now, not after the picture is made
        for (const name of names.slice(i + 1)) await lookAt(join(at, name));
        return { root, file: join(at, ...names.slice(i)), names };
      }
      const last = i === names.length - 1;
      if (info.isSymbolicLink()) {
        if (last) throw no('it is a link');
        const real = await realpath(next).catch(() => null);
        if (!real || !(await below(root, real))) throw no('a link on the way leads out of the folder');
        at = real;
      } else {
        if (!last && !info.isDirectory()) throw no(`${names[i]} is a file, not a folder`);
        at = next;
      }
    }
    // whatever else the system may follow (junctions)
    await checkPlace(at);
    return { root, file: at, names };
  };

  /** Makes the folders above `file` one by one, never the chosen folder itself. */
  const makeParents = async (root: Root, file: string): Promise<string> => {
    const names = relative(root.real, dirname(file)).split(/[\\/]+/).filter(Boolean);
    let at = root.real;
    for (const name of names) {
      at = join(at, name);
      await mkdir(at).catch((err: unknown) => {
        if (codeOf(err) !== 'EEXIST') throw new Error(`The folder ${at} cannot be made.`);
      });
    }
    const why = await wrongPlace(root, at);
    if (why) throw new Error(`Not allowed: ${at}: ${why}.`);
    return realpath(at);
  };

  /** Puts `temp` at `file`, or beside it as "name 2.ext" and so on: nothing of anyone else's is overwritten. */
  const place = async (temp: string, file: string, ext: string): Promise<string> => {
    const stem = file.slice(0, -ext.length);
    const end = file.slice(-ext.length);
    const record = async (at: string) => {
      const info = await lstat(at, { bigint: true });
      mine.set(key(at), { size: info.size, mtimeMs: info.mtimeMs, ino: info.ino });
      return at;
    };
    const was = mine.get(key(file));
    if (was) {
      const info = await lstat(file, { bigint: true }).catch(() => null);
      if (info?.isFile() && info.size === was.size && info.mtimeMs === was.mtimeMs && info.ino === was.ino) {
        try {
          await rename(temp, file);
          return await record(file);
        } catch (err) {
          // another program holds it open (a video player on Windows): the next free name instead
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(err))) throw err;
        }
      }
    }
    for (let n = 1; n < 1000; n++) {
      const at = n === 1 ? file : `${stem} ${n}${end}`;
      try {
        // both fail when something is there, also something that appeared just now
        await link(temp, at).catch(async (err: unknown) => {
          if (codeOf(err) === 'EEXIST') throw err;
          // no hard links on this drive
          await copyFile(temp, at, constants.COPYFILE_EXCL);
        });
      } catch (err) {
        if (codeOf(err) === 'EEXIST') continue;
        if (codeOf(err) === 'ENAMETOOLONG') throw new Error(`Not saved: the name is too long.`);
        throw err;
      }
      await rm(temp, { force: true });
      return record(at);
    }
    throw new Error(`There are too many files named like ${file}. Give another name.`);
  };

  const files: ToolFiles = {
    saveHint: 'a name inside the folder the person chose',
    fallbackName: 'clip',
    async readText(path, maxBytes) {
      const { file } = await locate(path);
      if (!/\.json$/i.test(file)) throw new Error('Only .json files can be read.');
      return { path: file, text: await readSmall(file, maxBytes, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)) };
    },
    async begin(path, ext) {
      if (!ENDINGS.includes(ext)) throw new Error(`Files ending in ${ext} are not written.`);
      // the name as given is checked too, so that adding an ending cannot make a refused name pass
      await locate(path);
      const { root, file } = await locate(withEnding(path, ext));
      const parent = await makeParents(root, file);
      // where the free space cannot be asked, carry on
      const disk = await statfs(parent).catch(() => null);
      if (disk && disk.bavail * disk.bsize < MIN_FREE) throw new Error('There is less than 1 GB free on the disk with the chosen folder. Free some space, then try again.');
      const temp = tempIn(parent);
      await writeFile(temp, '', { flag: 'wx' });
      return {
        temp,
        async commit() {
          const now = await rootNow();
          const real = await realpath(parent).catch(() => null);
          if (real !== parent || !(await below(now, real)) || !(await lstat(temp)).isFile()) {
            throw new Error('The folder changed while the file was being made: not saved.');
          }
          return place(temp, join(parent, parse(file).base), ext);
        },
        abort: () => rm(temp, { force: true }),
      };
    },
    async write(path, ext, data) {
      const out = await files.begin(path, ext);
      try {
        await writeFile(out.temp, data);
        return await out.commit();
      } finally {
        await out.abort();
      }
    },
  };
  return files;
}
