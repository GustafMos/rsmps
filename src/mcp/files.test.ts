import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { anyFiles, folderFiles, type ToolFiles } from './files';

let top: string;
let dir: string;
let out: string;
let files: ToolFiles;

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), 'rsmps-files-')));
  dir = join(top, 'chosen');
  out = join(top, 'outside');
  mkdirSync(dir);
  mkdirSync(out);
  writeFileSync(join(out, 'secret.json'), '{"secret":1}');
  files = folderFiles(() => dir);
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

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
    ['a\\b.json'],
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
