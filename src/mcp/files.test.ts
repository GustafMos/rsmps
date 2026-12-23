import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anyFiles, folderFiles, inNetworkFolder, sweepTemps, whileOpen, type ToolFiles } from './files';

/** What the disk does in a test: a held file (rename fails once), the free bytes. */
const fault = vi.hoisted(() => ({ rename: '', free: null as number | null }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof FsPromises>();
  return {
    ...real,
    rename: async (from: string, to: string) => {
      const code = fault.rename;
      fault.rename = '';
      if (code) throw Object.assign(new Error(code), { code });
      return real.rename(from, to);
    },
    statfs: async (path: string) => {
      if (fault.free === -1) throw new Error('no statfs here');
      return fault.free === null ? real.statfs(path) : { bavail: fault.free, bsize: 1 };
    },
  };
});

let top: string;
let dir: string;
let out: string;
let files: ToolFiles;

beforeEach(() => {
  // the native one also spells out Windows short names (RUNNER~1), as files.ts does
  top = realpathSync.native(mkdtempSync(join(tmpdir(), 'rsmps-files-')));
  dir = join(top, 'chosen');
  out = join(top, 'outside');
  mkdirSync(dir);
  mkdirSync(out);
  writeFileSync(join(out, 'secret.json'), '{"secret":1}');
  files = folderFiles(() => dir);
});
afterEach(() => {
  fault.rename = '';
  fault.free = null;
  rmSync(top, { recursive: true, force: true });
});

const read = (path: string) => files.readText(path, 1000);
const write = (path: string, ext = '.png', data = 'x') => files.write(path, ext, data);
/** Both ways in are refused. */
const refused = async (path: string, why: RegExp = /Not allowed/) => {
  await expect(read(path)).rejects.toThrow(why);
  await expect(write(path)).rejects.toThrow(why);
};

describe('the chosen folder', () => {
  it('saves and reads by name or by a path inside, making folders below it', async () => {
    expect(await write('card')).toBe(join(dir, 'card.png'));
    expect(await write('a/b/scene', '.scene.json', '{}')).toBe(join(dir, 'a/b/scene.scene.json'));
    expect((await read(join(dir, 'a/b/scene.scene.json'))).text).toBe('{}');
    expect(await write(join(dir, 'abs.png'))).toBe(join(dir, 'abs.png'));
    expect(readdirSync(dir).filter((f) => f.endsWith('.part'))).toEqual([]);
  });

  it('gives the file the ending of what is saved', async () => {
    expect(await write('one.png', '.rsmps.json')).toBe(join(dir, 'one.rsmps.json'));
    expect(await write('two.json', '.rsmps.json')).toBe(join(dir, 'two.rsmps.json'));
    expect(await write('three.v2', '.mp4')).toBe(join(dir, 'three.v2.mp4'));
    expect(await write('four.exe', '.png')).toBe(join(dir, 'four.exe.png'));
    await expect(write('a', '.exe')).rejects.toThrow(/not written/);
  });

  it('asks for a folder when none is chosen, and never makes it', async () => {
    files = folderFiles(() => null);
    await refused('a.json', /Settings > AI assistant > Folder/);
    files = folderFiles(() => join(top, 'gone'));
    await refused('a.json', /is missing/);
    expect(existsSync(join(top, 'gone'))).toBe(false);
    files = folderFiles(() => join(out, 'secret.json'));
    await refused('a.json', /is missing/);
  });

  it.each([
    ['../outside/secret.json'],
    ['a/../../outside/secret.json'],
    ['/etc/passwd.json'],
    ['a\u0000.json'],
    ['a\nb.json'],
    ['a<b.json'],
    ['a>b.json'],
    ['a:stream.json'],
    ['a"b.json'],
    ['a|b.json'],
    ['a?.json'],
    ['a*.json'],
    ['folder./a.json'],
    ['folder /a.json'],
    ['a.json.'],
    ['a.json '],
    ['CON.json'],
    ['nul'],
    ['com1.json'],
    ['lpt0'],
    ['conin$'],
    ['x/aux/a.json'],
    ['prn .json'],
    ['//server/share/a.json'],
    ['\\\\?\\C:\\a.json'],
    ['\\\\.\\pipe\\a'],
    // on Windows a backslash is an ordinary separator
    ...(process.platform === 'win32' ? [] : [['a\\b.json']]),
    ['.hidden.json'],
    ['.ssh/a.json'],
    ['./a.json'],
    ['1/2/3/4/5/6/7/8/9.json'],
    [`${'n'.repeat(151)}.json`],
    [''],
  ])('refuses %j', async (path) => {
    await refused(path);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('refuses a path beside the folder that only starts the same', async () => {
    mkdirSync(`${dir}-2`);
    await refused(join(`${dir}-2`, 'a.json'), /outside/);
  });

  it('refuses links that lead out, link targets and dangling links', async () => {
    symlinkSync(out, join(dir, 'door'));
    symlinkSync(join(out, 'secret.json'), join(dir, 'peek.json'));
    symlinkSync(join(out, 'none'), join(dir, 'dangling'));
    await refused('door/secret.json', /leads out/);
    await refused('door/deeper/a.json', /leads out/);
    await refused(join(dir, 'door/secret.json'), /leads out/);
    await refused('dangling/a.json', /leads out/);
    await expect(read('peek.json')).rejects.toThrow(/is a link/);
    await expect(write('peek', '.scene.json')).resolves.toBe(join(dir, 'peek.scene.json'));
    await expect(files.write('peek.json', '.rsmps.json', 'x')).rejects.toThrow(/is a link/);
    expect(readFileSync(join(out, 'secret.json'), 'utf8')).toBe('{"secret":1}');
    expect(readdirSync(out)).toEqual(['secret.json']);
  });

  it('follows a link that stays inside, and a folder chosen through a link', async () => {
    mkdirSync(join(dir, 'real'));
    symlinkSync(join(dir, 'real'), join(dir, 'short'));
    expect(await write('short/a')).toBe(join(dir, 'real/a.png'));
    symlinkSync(dir, join(top, 'alias'));
    files = folderFiles(() => join(top, 'alias'));
    expect(await write(join(top, 'alias', 'b'))).toBe(join(dir, 'b.png'));
    expect(await write(join(dir, 'c'))).toBe(join(dir, 'c.png'));
  });

  it('reads only .json, only real files, and only small ones', async () => {
    await write('a');
    await expect(read('a.png')).rejects.toThrow(/Only .json/);
    mkdirSync(join(dir, 'd.json'));
    await expect(read('d.json')).rejects.toThrow(/Cannot read/);
    writeFileSync(join(dir, 'big.json'), 'x'.repeat(1001));
    await expect(read('big.json')).rejects.toThrow(/too big/);
    await expect(read('none.json')).rejects.toThrow(/Cannot read/);
  });

  it('never replaces a file it did not save', async () => {
    writeFileSync(join(dir, 'card.png'), 'theirs');
    expect(await write('card', '.png', 'one')).toBe(join(dir, 'card 2.png'));
    expect(await write('card', '.png', 'two')).toBe(join(dir, 'card 3.png'));
    expect(readFileSync(join(dir, 'card.png'), 'utf8')).toBe('theirs');
    writeFileSync(join(dir, 'p.rsmps.json'), '{}');
    expect(await write('p', '.rsmps.json')).toBe(join(dir, 'p 2.rsmps.json'));
  });

  it('replaces its own file, unless the person changed it since', async () => {
    const at = await write('card', '.png', 'one');
    expect(await write('card', '.png', 'two')).toBe(at);
    expect(readFileSync(at, 'utf8')).toBe('two');
    utimesSync(at, new Date(0), new Date(0));
    expect(await write('card', '.png', 'three')).toBe(join(dir, 'card 2.png'));
    expect(readFileSync(at, 'utf8')).toBe('two');
  });

  it.each(['EPERM', 'EACCES', 'EBUSY'])('takes the next name when its own file is held open (%s)', async (code) => {
    const at = await write('card', '.png', 'one');
    fault.rename = code;
    expect(await write('card', '.png', 'two')).toBe(join(dir, 'card 2.png'));
    expect(readFileSync(at, 'utf8')).toBe('one');
    expect(readFileSync(join(dir, 'card 2.png'), 'utf8')).toBe('two');
    expect(readdirSync(dir).filter((f) => f.endsWith('.part'))).toEqual([]);
  });

  it('refuses to start a save with less than 1 GB free, and carries on when it cannot tell', async () => {
    fault.free = 1024 ** 3 - 1;
    await expect(write('a')).rejects.toThrow(/less than 1 GB free/);
    expect(readdirSync(dir)).toEqual([]);
    fault.free = -1;
    expect(await write('a')).toBe(join(dir, 'a.png'));
  });

  it('gives a hint for "~" and makes no folder of that name', async () => {
    for (const path of ['~', '~/x.png', '~\\x.png']) await refused(path, /give a name or a path inside the folder/);
    expect(readdirSync(dir)).toEqual([]);
  });

  // 300 bytes in 100 characters: more than Linux takes, though the name is short enough here
  it.runIf(process.platform === 'linux')('says in words that a name is too long for the disk', async () => {
    const long = '\u20ac'.repeat(100);
    await refused(`${long}.json`, /name is too long/);
    await expect(write(`new/${long}`)).rejects.toThrow(/name is too long/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('does not reach a hidden folder through another name for it', async () => {
    mkdirSync(join(dir, '.git/hooks'), { recursive: true });
    writeFileSync(join(dir, '.git/c.json'), '{}');
    symlinkSync(join(dir, '.git'), join(dir, 'plain'));
    for (const path of ['plain/c.json', 'plain/new/a.json', 'plain/hooks/a.json']) await refused(path, /hidden names/);
    expect(readdirSync(join(dir, '.git')).sort()).toEqual(['c.json', 'hooks']);
    expect(readdirSync(join(dir, '.git/hooks'))).toEqual([]);
  });

  it('saves nothing once the connection is off, also what was begun before', async () => {
    let off = false;
    const open = whileOpen(files, () => off);
    const made = await open.begin('film', '.mp4');
    writeFileSync(made.temp, 'video');
    expect(await open.write('before', '.png', 'x')).toBe(join(dir, 'before.png'));
    off = true;
    await expect(made.commit()).rejects.toThrow(/switched off/);
    await made.abort();
    await expect(open.write('after', '.png', 'x')).rejects.toThrow(/switched off/);
    await expect(open.begin('after', '.mp4')).rejects.toThrow(/switched off/);
    expect(readdirSync(dir)).toEqual(['before.png']);
  });

  it('removes only its own day-old temporary files', async () => {
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const stale = '.rsmps-0123456789abcdef.part';
    const keep = ['.rsmps-fedcba9876543210.part', 'old.part', '.rsmps-0123456789abcdef.part.png', '.rsmps-00.part'];
    for (const name of [stale, ...keep]) writeFileSync(join(dir, name), 'x');
    for (const name of [stale, ...keep.slice(1)]) utimesSync(join(dir, name), old, old);
    const linked = join(dir, '.rsmps-1111111111111111.part');
    utimesSync(join(out, 'secret.json'), old, old);
    symlinkSync(join(out, 'secret.json'), linked);
    await sweepTemps(dir);
    expect(readdirSync(dir).sort()).toEqual([...keep, '.rsmps-1111111111111111.part'].sort());
    expect(existsSync(join(out, 'secret.json'))).toBe(true);
  });

  it('knows a path inside a mapped network folder by its text', () => {
    const root = '\\\\server\\share\\cards';
    for (const yes of [root, `${root}\\a.png`, '\\\\SERVER\\Share\\Cards\\sub\\a.png', '//server/share/cards/a.png']) expect(inNetworkFolder(root, yes), yes).toBe(true);
    for (const no of ['\\\\server\\share\\cards-2\\a', '\\\\server\\share\\a', '\\\\other\\share\\cards\\a', `${root}\\..\\a`, '\\\\?\\C:\\a', '\\\\.\\pipe\\a', '\\\\?\\UNC\\server\\share\\cards\\a', 'C:\\a']) expect(inNetworkFolder(root, no), no).toBe(false);
    expect(inNetworkFolder('C:\\cards', 'C:\\cards\\a')).toBe(false);
    expect(inNetworkFolder(win32.join(root, '/'), `${root}\\a`)).toBe(true);
  });

  it('does not overwrite what appears while a file is being made', async () => {
    const made = await files.begin('late', '.mp4');
    writeFileSync(made.temp, 'video');
    writeFileSync(join(dir, 'late.mp4'), 'theirs');
    expect(await made.commit()).toBe(join(dir, 'late 2.mp4'));
    expect(readFileSync(join(dir, 'late.mp4'), 'utf8')).toBe('theirs');
  });

  it('does not save when the folder above was swapped for a link meanwhile', async () => {
    const made = await files.begin('sub/a', '.png');
    rmSync(join(dir, 'sub'), { recursive: true });
    symlinkSync(out, join(dir, 'sub'));
    linkSync(join(out, 'secret.json'), made.temp);
    await expect(made.commit()).rejects.toThrow(/changed/);
    expect(existsSync(join(out, 'a.png'))).toBe(false);
  });

  it('abort leaves nothing behind', async () => {
    const made = await files.begin('a', '.png');
    await made.abort();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('any files (command line)', () => {
  it('overwrites, makes folders and keeps a .json name for a project', async () => {
    const any = anyFiles();
    const at = join(out, 'x/y/p.json');
    expect(await any.write(at, '.rsmps.json', 'a')).toBe(at);
    expect(await any.write(at, '.rsmps.json', 'b')).toBe(at);
    expect((await any.readText(at, 10)).text).toBe('b');
    expect(await any.write(join(out, 'p'), '.rsmps.json', 'a')).toBe(join(out, 'p.rsmps.json'));
    expect(await any.write(join(out, 'p.rsmps.json'), '.png', 'a')).toBe(join(out, 'p.png'));
    const made = await any.begin(at, '.mp4');
    writeFileSync(made.temp, 'v');
    expect(await made.commit()).toBe(join(out, 'x/y/p.mp4'));
  });
});
