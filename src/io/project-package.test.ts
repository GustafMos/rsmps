import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { GROUP_TYPE, groupData } from '../engine/group';
import type { AssetInfo, GraphDoc, NodeInstance } from '../engine/types';
import { importProjectPackage, packProject, unpackProject, type PackAsset, type PackageLibrary } from './project-package';
import { ProjectStoreImpl } from './projects';

const registry = new Registry();
registerBuiltins(registry);

const node = (id: string, type: string, params: Record<string, unknown>): NodeInstance => ({ id, type, x: 0, y: 0, params });
const graphOf = (nodes: NodeInstance[], extra: Partial<GraphDoc> = {}): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: {} as GraphDoc['project'], nodes, edges: [], ...extra });

/** Two files: `one` used twice (once inside a group inside a group), `two` once. */
const sample = () =>
  graphOf(
    [
      node('n1', 'media-in', { assets: ['one', 'two'] }),
      node('g1', GROUP_TYPE, { nodes: [node('g2', GROUP_TYPE, { nodes: [node('n2', 'media-in', { assets: ['one'] })], edges: [] })], edges: [] }),
    ],
    { media: { bins: [], assign: { one: 'b' }, project: ['one', 'two'] } },
  );
const files: Record<string, PackAsset> = {
  one: { name: '../../evil/a:b.png', kind: 'image', blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) },
  two: { name: 'Take 1', kind: 'audio', blob: new Blob([new Uint8Array([4, 5])], { type: 'audio/wav' }) },
};
const pack = async (graph = sample()) => {
  const res = await packProject(graph, registry, async (id) => files[id] ?? null);
  return { res, bytes: new Uint8Array(await res.blob.arrayBuffer()) };
};

function fakeLibrary(have: { info: AssetInfo; blob: Blob }[] = []) {
  const all = [...have];
  const added: File[] = [];
  const lib: PackageLibrary = {
    list: () => all.map((a) => a.info),
    assetRecord: (id) => all.find((a) => a.info.id === id) ?? null,
    add: async (fs) =>
      fs.map((f) => {
        added.push(f);
        const info = { id: `new${added.length}`, name: f.name, kind: f.type.startsWith('audio') ? 'audio' : 'image' } as AssetInfo;
        all.push({ info, blob: f });
        return info;
      }),
    addSequence: async (name) => ({ id: 'seq', name, kind: 'video' }) as AssetInfo,
  };
  return { lib, added };
}

const idsIn = (g: GraphDoc) => {
  const inner = groupData(groupData(g.nodes[1]).nodes[0]).nodes[0];
  return [g.nodes[0].params.assets, inner.params.assets];
};

describe('project with media', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('round trips, packing a file used twice once, under safe names', async () => {
    const { res, bytes } = await pack();
    expect([res.files, res.missing]).toEqual([2, 0]);
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['media.json', 'media/1-a_b.png', 'media/2-Take 1.wav', 'project.rsmps.json']);
    const got = unpackProject(bytes, 'x', { registry });
    expect(got.missing).toBe(0);
    expect(got.media.map((m) => [m.id, m.name, [...m.parts[0].bytes]])).toEqual([['one', '../../evil/a:b.png', [1, 2, 3]], ['two', 'Take 1.wav', [4, 5]]]);
  });

  it('adds the files to the library and points the project at them, groups and bins too', async () => {
    const { bytes } = await pack();
    const { lib, added } = fakeLibrary();
    const { graph, missing } = await importProjectPackage(bytes, lib, registry);
    expect(missing).toBe(0);
    expect(added).toHaveLength(2);
    expect(idsIn(graph)).toEqual([['new1', 'new2'], ['new1']]);
    expect(graph.media).toMatchObject({ assign: { new1: 'b' }, project: ['new1', 'new2'] });
  });

  it('uses a file that is already in the library', async () => {
    const { bytes } = await pack();
    const { lib, added } = fakeLibrary([{ info: { id: 'mine', name: 'Take 1.wav', kind: 'audio' } as AssetInfo, blob: new Blob(['ab']) }]);
    const { graph } = await importProjectPackage(bytes, lib, registry);
    expect(added).toHaveLength(1);
    expect(idsIn(graph)[0]).toEqual(['new1', 'mine']);
  });

  it('packs timeline clips and shots, not live catches', async () => {
    const g = graphOf([node('a', 'audio-timeline', { clips: { clips: [{ asset: 'two' }] } }), node('f', 'freeze-to-points', { catches: [{ asset: 'c1', at: 0, count: 1 }] })]);
    const { res } = await pack(g);
    expect([res.files, res.missing]).toEqual([1, 1]);
  });

  it('reports a file that is missing and leaves the rest', async () => {
    const g = sample();
    g.nodes[0].params.assets = ['one', 'gone'];
    const { res, bytes } = await pack(g);
    expect([res.files, res.missing]).toEqual([1, 1]);
    const got = await importProjectPackage(bytes, fakeLibrary().lib, registry);
    expect(got.missing).toBe(1);
    expect(idsIn(got.graph)[0]).toEqual(['new1', 'gone']);
  });

  const hostile = (media: unknown, extra: Record<string, Uint8Array> = {}, format = 'rsmps/media') =>
    zipSync({ 'project.rsmps.json': strToU8(JSON.stringify(sample())), 'media.json': strToU8(JSON.stringify({ format, media })), ...extra });

  it('only takes manifest names that are media/ plus one plain name, and ignores other entries', () => {
    const x = new Uint8Array([9]);
    const bad = ['../x', 'media/../x', 'media/..', 'media/a/b', 'media\\x', '/media/x', 'project.rsmps.json', '__proto__'];
    const zip = hostile(
      [...bad.map((file, i) => ({ id: `bad${i}`, file })), { id: '__proto__', file: 'media/ok' }, null, 5],
      { '../x': x, 'media/a/b': x, 'media/ok': x, 'other.txt': x },
    );
    const got = unpackProject(zip, 'x', { registry });
    expect(got.media.map((m) => m.id)).toEqual(['__proto__']);
    expect(got.missing).toBe(2);
    expect(({} as { file?: unknown }).file).toBeUndefined();
  });

  it('refuses too much data, too many entries, a bad manifest and no project', async () => {
    const big = hostile([{ id: 'one', file: 'media/big' }], { 'media/big': new Uint8Array(100_000) });
    expect(big.length).toBeLessThan(20_000); // deflated: small to send, large to unpack
    expect(() => unpackProject(big, 'x', { maxBytes: 50_000 })).toThrow(/too large/);
    expect(() => unpackProject(big, 'x', { maxBytes: 1000 })).toThrow(/too large/);
    expect(() => unpackProject(big, 'x', { maxFiles: 2 })).toThrow(/too large/);
    expect(() => unpackProject(hostile([], {}, 'other'), 'x')).toThrow(/damaged list/);
    expect(() => unpackProject(hostile('no'), 'x')).toThrow(/damaged list/);
    expect(() => unpackProject(zipSync({ 'media.json': strToU8('{}') }), 'x')).toThrow(/no project/);
    expect(() => unpackProject(new Uint8Array([80, 75, 3, 4, 0]), 'x')).toThrow(/damaged|no project/);
  });

  it('File > Open reads the zip', async () => {
    const { bytes } = await pack();
    vi.stubGlobal('window', { addEventListener: () => undefined, showOpenFilePicker: async () => [{ getFile: async () => new File([bytes as BlobPart], 't.rsmps.zip') }] });
    vi.stubGlobal('document', { addEventListener: () => undefined });
    const store = new ProjectStoreImpl(registry);
    store.media = fakeLibrary().lib;
    const graph = await store.openFromFile();
    expect(idsIn(graph!)[1]).toEqual(['new1']);
    expect(store.lastOpenMissing).toBe(0);
  });
});
