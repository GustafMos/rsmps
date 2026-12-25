import { mkdir, mkdtemp, readFile, readdir, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { strToU8, zipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import type { GraphDoc } from '../engine/types';
import { unpackProject } from '../io/project-package';
import { folderFiles, whileOpen } from './files';
import { createFolderMedia } from './folder-media';
import { createFolderWebsite, unzipSite, type SiteWindows } from './folder-website';
import { mediaIds } from './media-guard';
import { createMcpServer } from './server';
import { getLook } from './tools';

const registry = createRegistry();
const appUrl = 'https://example.test/';
const look = (getLook({ registry, appUrl }, { id: 'road-trip' }) as { spec: unknown }).spec;

let base: string;
let folder: string;
let png: Buffer;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'folder-media-'));
  folder = join(base, 'folder');
  await mkdir(join(folder, 'trip'), { recursive: true });
  png = await sharp({ create: { width: 32, height: 24, channels: 3, background: 'red' } }).png().toBuffer();
  for (const f of ['folder/a.png', 'folder/trip/1.png', 'folder/trip/2.png', 'folder/.hidden.png', 'secret.png']) await writeFile(join(base, f), png);
  await symlink(join(base, 'secret.png'), join(folder, 'out.png'));
  await symlink(base, join(folder, 'away'));
  await writeFile(join(folder, 'notes.txt'), 'x');
});
afterAll(() => rm(base, { recursive: true, force: true }));

const graphWith = (assets: string[]) => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { width: 64, height: 36, fps: 24, duration: 1 }, edges: [], nodes: [{ id: 'm', type: 'media-in', x: 0, y: 0, params: { assets } }] }) as unknown as GraphDoc;

function setup(chosen: () => string | null = () => folder) {
  const files = folderFiles(chosen);
  const media = createFolderMedia(registry, files);
  const given = async (paths: string[]) => {
    await media.prepare!(paths);
    return media.files(paths, 'image-video');
  };
  return { files, media, given };
}

describe('media of the chosen folder', () => {
  it('takes files and folders inside it, under ids that are not paths', async () => {
    const { media, given } = setup();
    const ids = await given(['a.png', 'trip', join(folder, 'a.png')]);
    expect(ids.length).toBe(4);
    expect(ids[3]).toBe(ids[0]);
    for (const id of ids) expect(id).toMatch(/^local_[0-9a-f]{18}$/);
    const job = media.forJob(graphWith(ids));
    expect(job.map((m) => m.name)).toEqual(['a.png', '1.png', '2.png']);
    expect(Buffer.from(await job[0].parts[0].read())).toEqual(png);
  });

  it('refuses everything outside it', async () => {
    const { given } = setup();
    for (const [path, why] of [
      ['../secret.png', '".." is not used'],
      [join(base, 'secret.png'), 'outside the chosen folder'],
      ['out.png', 'it is a link'],
      ['away/secret.png', 'leads out of the folder'],
      ['.hidden.png', 'hidden names'],
      ['~/a.png', '"~" is not used'],
      ['*.png', 'characters'],
      ['nothing.png', 'no file or folder'],
      ['notes.txt', 'not a file this takes'],
    ]) await expect(given([path]), path).rejects.toThrow(why);
    await expect(setup(() => null).given(['a.png'])).rejects.toThrow('No folder is chosen');
  });

  it('reads nothing for a path written into a graph, and checks a file again when it is read', async () => {
    let now = folder;
    const { media, given } = setup(() => now);
    expect(media.forJob(graphWith([join(base, 'secret.png'), join(folder, 'a.png'), 'a.png']))).toEqual([]);
    const job = media.forJob(graphWith(await given(['a.png'])));
    now = join(folder, 'trip');
    await expect(job[0].parts[0].read()).rejects.toThrow('outside the chosen folder');
  });

  it('refuses a file over 512 MB and a project over 2 GB', async () => {
    const big = join(folder, 'big');
    await mkdir(big);
    try {
      await writeFile(join(big, 'huge.png'), '');
      await truncate(join(big, 'huge.png'), 513 * 1024 * 1024);
      const { media, given } = setup();
      await expect(given(['big/huge.png'])).rejects.toThrow('larger than 512 MB');
      for (let i = 0; i < 5; i++) {
        await writeFile(join(big, `${i}.png`), '');
        await truncate(join(big, `${i}.png`), 500 * 1024 * 1024);
      }
      await rm(join(big, 'huge.png'));
      const ids = await given(['big']);
      expect(() => media.forJob(graphWith(ids))).toThrow('more than 2 GB');
    } finally {
      await rm(big, { recursive: true, force: true });
    }
  });

  it('saves a .rsmps.zip into the folder and opens it again, replacing nothing it did not save', async () => {
    const { files, media, given } = setup();
    const pack = await media.pack(graphWith(await given(['a.png'])));
    await writeFile(join(folder, 'trip.rsmps.zip'), 'the person’s own');
    const path = await files.write('trip.rsmps.zip', '.rsmps.zip', pack.bytes);
    expect(path).toBe(join(folder, 'trip 2.rsmps.zip'));
    expect(await readFile(join(folder, 'trip.rsmps.zip'), 'utf8')).toBe('the person’s own');
    expect(unpackProject(new Uint8Array(await readFile(path)), 'x').media.map((m) => m.name)).toEqual(['a.png']);
    const open = await media.open('trip 2.rsmps.zip');
    expect(media.forJob(open.graph).map((m) => m.name)).toEqual(['a.png']);
    expect(Buffer.from(await media.forJob(open.graph)[0].parts[0].read())).toEqual(png);
    // a clip named after the project keeps one ending
    expect(await files.write('trip 2.rsmps.zip', '.png', png)).toBe(join(folder, 'trip 2.png'));
    await expect(media.open('../secret.png')).rejects.toThrow('".." is not used');
    await expect(media.open('a.png')).rejects.toThrow('not a .rsmps.zip');
  });

  it('never follows a name inside a zip', async () => {
    const { media } = setup();
    const project = JSON.stringify(graphWith(['x']));
    await writeFile(join(folder, 'evil.rsmps.zip'), zipSync({
      'project.rsmps.json': strToU8(project),
      'media.json': strToU8(JSON.stringify({ format: 'rsmps/media', version: 1, media: [{ id: 'x', name: '../../evil.png', kind: 'image', file: 'media/../../evil.png' }] })),
      'media/../../evil.png': png,
    }));
    const open = await media.open('evil.rsmps.zip');
    expect(mediaIds(open.graph, registry).size).toBe(0);
    expect((await readdir(base)).sort()).toEqual(['folder', 'secret.png']);
  });
});

describe('websites in the chosen folder', () => {
  const site = () => zipSync({ 'index.html': strToU8('<p>hi</p>'), 'js/start.js': strToU8('1') });
  const windows = (zip = site): SiteWindows => ({
    async site({ file }) {
      await writeFile(file, zip());
      return { programBytes: 2048, baked: [], notes: [] };
    },
    async shoot(read) {
      return { pngs: [new Uint8Array((await read('index.html'))!)], log: String(await read('../../secret.png')) };
    },
  });
  const make = (files = folderFiles(() => folder), w = windows()) => createFolderWebsite(files, createFolderMedia(registry, files), w);
  const ask = { graph: graphWith([]), pageId: 'p' };

  it('writes into a new folder, again only while nothing in it changed, and shoots only those', async () => {
    const web = make();
    const made = await web.export(ask, 'web/site');
    expect(made.folder).toBe(join(folder, 'web', 'site'));
    expect(made.log).toContain('2 files');
    expect(await readFile(join(made.folder, 'js', 'start.js'), 'utf8')).toBe('1');
    expect((await web.export(ask, 'web/site')).folder).toBe(made.folder);
    expect(await readdir(join(folder, 'web'))).toEqual(['site']);
    const shot = await web.shoot('web/site', { size: '360x780', positions: [0] });
    expect(Buffer.from(shot.pngs[0]).toString()).toBe('<p>hi</p>');
    expect(shot.log).toBe('null');
    await writeFile(join(made.folder, 'mine.txt'), 'x');
    await expect(web.export(ask, 'web/site')).rejects.toThrow('already there');
    // after a restart nothing is known to be its own
    await expect(make().export(ask, 'web/site')).rejects.toThrow('already there');
    await expect(make().shoot('web/site', { size: '360x780', positions: [0] })).rejects.toThrow('export_website');
  });

  it('writes into no folder that is there, and nowhere outside', async () => {
    const web = make();
    await mkdir(join(folder, 'empty'));
    for (const [path, why] of [['empty', 'already there'], ['a.png', 'already there'], ['trip', 'already there'], ['../x', '".." is not used'], [join(base, 'x'), 'outside'], ['away/x', 'leads out'], ['.x', 'hidden'], ['.', 'ends in a dot']]) {
      await expect(web.export(ask, path), path).rejects.toThrow(why);
    }
    await expect(web.shoot('trip', { size: '360x780', positions: [0] })).rejects.toThrow('export_website');
    await expect(make(folderFiles(() => null)).export(ask, 'x')).rejects.toThrow('No folder is chosen');
    let closed = false;
    const gated = whileOpen(folderFiles(() => folder), () => closed);
    closed = true;
    await expect(gated.writeSite('late', new Map())).rejects.toThrow('switched off');
    expect((await readdir(base)).sort()).toEqual(['folder', 'secret.png']);
  });

  it('unpacks no name that leaves the folder, and no more than its limits', async () => {
    for (const name of ['../x', '/x', 'a/../../x', 'a\\..\\x', '.env']) expect(() => unzipSite(zipSync({ [name]: strToU8('x') })), name).toThrow('not a file name');
    expect(() => unzipSite(site(), { entries: 1 })).toThrow('too many files');
    expect(() => unzipSite(site(), { total: 5 })).toThrow('too large');
    const files = folderFiles(() => folder);
    await expect(files.writeSite('bad', new Map([['../x', new Uint8Array(1)]]))).rejects.toThrow('not a file name');
    expect((await readdir(folder)).filter((n) => n === 'bad' || n.endsWith('.part'))).toEqual([]);
  });
});

describe('the tools with a chosen folder', () => {
  it('put pictures of the folder into a website and keep no path a graph names', async () => {
    let chosen: string | null = folder;
    const files = folderFiles(() => chosen);
    const media = createFolderMedia(registry, files);
    const sent: { graph: GraphDoc; names: string[] }[] = [];
    const website = createFolderWebsite(files, media, {
      async site({ graph, file }, job) {
        sent.push({ graph, names: job.map((m) => m.name) });
        await writeFile(file, zipSync({ 'index.html': strToU8('x') }));
        return { programBytes: 1, baked: [], notes: [] };
      },
      shoot: async () => ({ pngs: [], log: '' }),
    });
    const client = async () => {
      const [a, b] = InMemoryTransport.createLinkedPair();
      await createMcpServer(registry, { appUrl, local: true, files, website, ...(chosen ? { media } : {}) }).connect(a);
      const c = new Client({ name: 'test', version: '1' });
      await c.connect(b);
      return c;
    };
    let c = await client();
    const call = async (name: string, args: Record<string, unknown>) => ((await c.callTool({ name, arguments: args })).content as { text: string }[])[0].text;
    expect(await call('edit_projects', { graph: look, change: { 1: { pictures: ['a.png'] }, 2: { pictures: ['trip'] } }, save_to: 'web.rsmps.zip' })).toContain('(3 media files');
    expect(await call('export_website', { graph: 'web.rsmps.zip', folder: 'out-site' })).toContain('Exported to');
    expect(sent[0].names).toEqual(['a.png', '1.png', '2.png']);
    expect(await call('edit_projects', { graph: look, change: { 1: { pictures: ['../secret.png'] } } })).toContain('".." is not used');
    // ids written into a graph itself are dropped, paths and all
    const named = { nodes: [{ id: 'm', type: 'media-in', params: { assets: [join(base, 'secret.png')] } }, { id: 's', type: 'page', params: { layout: 'live' } }], wires: ['m.image -> s.media1'] };
    await call('export_website', { graph: named, folder: 'named' });
    expect(sent.slice(1).flatMap((s) => s.names)).toEqual([]);
    chosen = null;
    c = await client();
    for (const tool of (await c.listTools()).tools) expect(Object.keys(tool.inputSchema.properties ?? {})).not.toContain('media');
    expect(await call('check_graph', { graph: 'web.rsmps.zip' })).toContain('chooses a folder first');
    expect(await call('export_website', { graph: look, folder: 'x' })).toContain('No folder is chosen');
  });
});
