import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { createLocalMedia } from '../cli/project-files';
import { readDrafts } from '../engine/lib/project-list';
import type { GraphDoc } from '../engine/types';
import { unpackProject } from '../io/project-package';
import { anyFiles, folderFiles } from './files';
import { keepMedia, mediaIds } from './media-guard';
import { createMcpServer, type ServerOptions } from './server';
import { getLook } from './tools';

const registry = createRegistry();
const appUrl = 'https://example.test/';
const look = (getLook({ registry, appUrl }, { id: 'road-trip' }) as { spec: unknown }).spec;

let dir: string;
let pics: string[];
let local: Client;
let sent: GraphDoc[] = [];

async function client(opts: Partial<ServerOptions>) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(registry, { appUrl, ...opts }).connect(a);
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(b);
  return c;
}
const call = async (name: string, args: Record<string, unknown>, c = local) => {
  const r = await c.callTool({ name, arguments: args });
  return { text: (r.content as { text?: string }[])[0].text!, isError: !!r.isError };
};
const zip = async (name: string) => unpackProject(new Uint8Array(await readFile(join(dir, name))), name, { registry });
const drafts = (g: GraphDoc) => {
  const p = g.nodes.find((n) => n.type === 'project-list')!.params;
  return readDrafts(p.items, p.pictures, p.subjects);
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'edit-projects-'));
  pics = ['red', 'green', 'blue'].map((c) => join(dir, `${c}.png`));
  for (const [i, c] of ['red', 'green', 'blue'].entries()) await sharp({ create: { width: 32, height: 24, channels: 3, background: c } }).png().toFile(pics[i]);
  const website = {
    async exportSite(project: string, folder: string) {
      sent.push(JSON.parse(await readFile(project, 'utf8')) as GraphDoc);
      return `ok ${folder}`;
    },
    shoot: async () => ({ pngs: [], log: '' }),
  };
  local = await client({ local: true, files: anyFiles(), media: createLocalMedia(registry), website });
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('edit_projects', () => {
  it('changes, adds, removes and reorders, keeping pictures and subjects with their project', async () => {
    const one = join(dir, 'one.rsmps.zip');
    const made = await call('edit_projects', {
      graph: look,
      change: { '1': { title: 'Blue Kites', tags: ['Film', 'Kites'], color: '#336699', links: [{ label: 'Site', link: 'https://example.test/k' }], pictures: [pics[0], pics[1]], subject: [[0.2, 0.3], [0.6, 0.7]] } },
      add: [{ title: 'Paper Boats', line: 'Short film', pictures: [pics[2]], subject: [0.5, 0.25], at: 2 }],
      save_to: one,
    });
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('added "Paper Boats" as number 2 with 1 picture');
    expect(made.text).toContain('1. Blue Kites (2 pictures)\n2. Paper Boats (1 picture)');
    expect(made.text).toContain('(3 media files');
    let got = await zip('one.rsmps.zip');
    expect(got.media.length).toBe(3);
    expect(got.missing).toBe(0);
    expect(JSON.stringify(got.graph)).not.toContain(dir);
    const before = drafts(got.graph);
    const n = before.length;

    // the zip is the input now: a move and a removal keep everyone's own pictures
    const two = join(dir, 'two.rsmps.zip');
    const moved = await call('edit_projects', { graph: one, order: ['Paper Boats'], remove: [3], change: { 'blue kites': { line: 'New line', subject: null } }, save_to: two });
    expect(moved.isError).toBe(false);
    got = await zip('two.rsmps.zip');
    const after = drafts(got.graph);
    expect(after.length).toBe(n - 1);
    expect(after.slice(0, 2).map((d) => [d.title, d.pictures.length, d.subjects])).toEqual([
      ['Paper Boats', 1, [[0.5, 0.25]]],
      ['Blue Kites', 2, [null, null]],
    ]);
    expect(got.media.length).toBe(3);
  });

  it('keeps the media through edit_graph, check_graph, media and export_website', async () => {
    const at = join(dir, 'g.rsmps.zip');
    expect((await call('edit_graph', { graph: look, changes: {}, media: { projects: [pics[0]] }, save_to: at })).isError).toBe(false);
    expect((await zip('g.rsmps.zip')).media.length).toBe(1);
    const again = join(dir, 'h.rsmps.zip');
    await call('edit_graph', { graph: at, changes: { name: 'Renamed' }, media: { projects: [pics[1]] }, save_to: again });
    const got = await zip('h.rsmps.zip');
    expect(got.graph.name).toBe('Renamed');
    expect(got.media.length).toBe(2);
    expect((await call('check_graph', { graph: again })).text).toContain('Media kept in the file: 2');
    sent = [];
    expect((await call('export_website', { graph: again, folder: join(dir, 'site') })).text).toContain('Exported to');
    expect(mediaIds(sent[0], registry).size).toBe(2);
    const built = await call('build_graph', { nodes: [{ id: 'm', type: 'media-pick' }, { id: 'o', type: 'image-out' }], wires: ['m.image -> o.image'], media: { m: [pics[2]] }, save_to: join(dir, 'b.rsmps.zip') });
    expect(built.text).not.toContain('Media the person must add');
    expect((await zip('b.rsmps.zip')).media.length).toBe(1);
  });

  it('says every problem at once, in plain words', async () => {
    const two = { nodes: [{ id: 'p', type: 'project-list', params: { items: [{ title: 'Kite' }, { title: 'Kite' }, { title: 'Slow Tide' }] } }, { id: 'o', type: 'image-out' }, { id: 'm', type: 'media-pick' }], wires: ['m.image -> o.image'] };
    const r = await call('edit_projects', {
      graph: two,
      change: { 'Slow Tied': { title: 'x' }, Kite: { colour: '#fff' }, '3': { subject: [0.5, 0.5], video: 'javascript:alert(1)' } },
      remove: [9],
      add: [{ at: 20, pictures: [join(dir, 'none.png')] }, { pictures: ['/etc/passwd'] }],
    });
    expect(r.isError).toBe(true);
    for (const words of ['there is no project "Slow Tied". The closest is "Slow Tide"', 'the title "Kite" occurs 2 times (numbers 1, 2): use the number', 'unknown field "colour"', 'there is no project 9: the list has 3', '"at" is a number from 1 to 4', 'Input not found', 'passwd: not a file this takes', 'this project has none', '"video" is not']) expect(r.text).toContain(words);
    expect((await call('edit_projects', { graph: two, remove: [1, 2, 3] })).text).toContain('At least one project has to stay');
    const none = await call('edit_projects', { graph: { nodes: [{ id: 'm', type: 'media-pick' }, { id: 'o', type: 'image-out' }], wires: ['m.image -> o.image'] } });
    expect(none.text).toContain('no Project List');
    expect(none.text).toContain('get_look');
  });

  it('makes a Project List from a Page with a Sections block', async () => {
    const old = { nodes: [{ id: 'm', type: 'media-pick' }, { id: 's', type: 'page', params: { layout: 'live', blocks: [{ id: 'b', type: 'sections', items: [{ title: 'Old One' }, { title: 'Old Two' }] }] } }, { id: 'o', type: 'image-out' }], wires: ['m.image -> s.media1', 'm.image -> o.image'] };
    const r = await call('edit_projects', { graph: old, change: { 'Old Two': { title: 'Newer' } } });
    expect(r.text).toContain('Made a Project List "projects"');
    expect(r.text).toContain('1. Old One\n2. Newer');
    expect(r.text).toContain('projects.projects -> s.');
  });
});

describe('media a graph may not name', () => {
  const secret = () => ({ schema: 'rsmps/graph', version: 2, name: 't', project: {}, edges: [], nodes: [
    { id: 'projects', type: 'project-list', x: 0, y: 0, params: { items: [{ title: 'A', count: 2 }, { title: 'B', count: 1 }], pictures: ['/etc/passwd', pics[0], pics[1]], subjects: '0.1 0.1, 0.2 0.2, 0.3 0.3' } },
    { id: 'm', type: 'media-pick', x: 0, y: 0, params: { assets: ['/etc/passwd', '../foreign.png'] } },
    { id: 'u', type: 'not-a-node', x: 0, y: 0, params: { assets: ['/etc/passwd'], edit: { clips: [{ asset: '/etc/passwd' }] } } },
  ] }) as unknown as GraphDoc;

  it('takes every one out, each project keeping its own', () => {
    const clean = keepMedia(secret(), registry, (id) => (id === pics[0] || id === pics[1] ? id : null));
    expect(JSON.stringify(clean)).not.toContain('passwd');
    expect(JSON.stringify(clean)).not.toContain('foreign');
    expect(drafts(clean).map((d) => [d.pictures, d.subjects])).toEqual([[[pics[0]], [[0.2, 0.2]]], [[pics[1]], [[0.3, 0.3]]]]);
  });

  it('never packs or passes on a file a graph names: from a .json, a spec or a .zip', async () => {
    const json = join(dir, 'foreign.rsmps.json');
    const project = secret();
    // (a node type nobody knows cannot be saved; it is covered above)
    project.nodes.pop();
    project.nodes.push({ id: 'o', type: 'image-out', x: 0, y: 0, params: {} });
    project.nodes.push({ id: 's', type: 'page', x: 0, y: 0, params: { layout: 'live' } });
    project.edges.push({ id: 'e', from: { node: 'm', port: 'image' }, to: { node: 'o', port: 'image' } }, { id: 'f', from: { node: 'm', port: 'image' }, to: { node: 's', port: 'media1' } });
    await writeFile(json, JSON.stringify(project));
    const forged = join(dir, 'forged.rsmps.zip');
    await writeFile(forged, zipSync({ 'project.rsmps.json': strToU8(JSON.stringify(project)), 'media.json': strToU8('{"format":"rsmps/media","version":1,"media":[]}') }));
    for (const graph of [json, forged]) {
      const out = join(dir, 'out.rsmps.zip');
      const r = await call('edit_projects', { graph, change: { '1': { title: 'Z' } }, save_to: out });
      expect(r.isError, r.text).toBe(false);
      const names = Object.keys(unzipSync(new Uint8Array(await readFile(out))));
      expect(names.filter((n) => n.startsWith('media/'))).toEqual([]);
      expect(strFromU8(unzipSync(new Uint8Array(await readFile(out)))['project.rsmps.json'])).not.toContain('passwd');
      sent = [];
      await call('export_website', { graph, folder: join(dir, graph === json ? 'x1' : 'x2') });
      expect(sent.length).toBe(1);
      expect(mediaIds(sent[0], registry).size).toBe(0);
    }
    // a path written into a setting by hand
    const set = await call('edit_graph', { graph: look, changes: { add_nodes: [{ id: 't', type: 'media-timeline', params: { edit: { clips: [{ asset: pics[0], track: 0 }] } } }] }, save_to: join(dir, 'set.rsmps.zip') });
    expect(set.isError, set.text).toBe(false);
    expect((await zip('set.rsmps.zip')).media.length).toBe(0);
  });

  it('a restricted or hosted server offers no media and reads no .rsmps.zip', async () => {
    for (const opts of [{ local: true, files: folderFiles(() => dir) }, {}] as Partial<ServerOptions>[]) {
      const c = await client(opts);
      for (const tool of (await c.listTools()).tools) expect(Object.keys(tool.inputSchema.properties ?? {})).not.toContain('media');
      expect((await call('edit_projects', { graph: look, change: { '1': { pictures: [pics[0]] } } }, c)).text).toContain('does not read files');
      const r = await call('check_graph', { graph: join(dir, 'one.rsmps.zip') }, c);
      expect(r.isError).toBe(true);
    }
    const c = await client({ local: true, files: folderFiles(() => dir) });
    expect((await call('check_graph', { graph: join(dir, 'one.rsmps.zip') }, c)).text).toContain('does not open .rsmps.zip');
  });
});
