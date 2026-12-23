/** `--input` with files that nodes read whole: 3D models, LUTs, splats, subtitles. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Gpu } from '../../engine/gpu/gpu';
import { skinnedStripGlb } from '../../engine/lib/character-testutil';
import { makeGroup } from '../../engine/group';
import { cubeText } from '../../engine/lib/color-math';
import { parseGltf } from '../../engine/lib/gen-gltf';
import { buildGltfParts, cubeMesh, toGlb } from '../../engine/lib/gen-model-testutil';
import { testGpu } from '../../engine/testing';
import type { GraphDoc } from '../../engine/types';
import { detectKind } from '../../io/library';
import { NodeHost } from '../host';
import { main } from '../main';
import { DATA_EXT, expandInputs, kindByExtension } from '../media';
import { assignInputs } from '../prepare';
import { renderGraphBatch } from '../render';
import { builtinRegistry, chain, readRaw, tempDir, writeSprite } from './testkit';

const registry = builtinRegistry();
let gpu: Gpu;
/** main() makes its own device and replaces the global that keeps ours alive; without a reference the shared GPU hangs. */
let instance: unknown;

beforeAll(async () => {
  gpu = await testGpu();
  instance = (globalThis as Record<string, unknown>).__rsmpsGpuInstance;
}, 60_000);

const hero = () => chain(registry, [{ type: 'character-3d', label: 'Hero', params: { shading: 'unlit', colorMode: 'override', baseColor: [1, 0, 0, 1], scale: 0.9 } }]).graph;

/** A cube with a white material and a solid green PNG inside of the .glb. */
async function texturedGlb(): Promise<ArrayBuffer> {
  const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: '#00ff00' } }).png().toBuffer();
  const parts = buildGltfParts([cubeMesh(0.5, { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } })]);
  const bin = new Uint8Array(parts.bin.length + ((png.length + 3) & ~3));
  bin.set(parts.bin);
  bin.set(png, parts.bin.length);
  parts.json.bufferViews.push({ buffer: 0, byteOffset: parts.bin.length, byteLength: png.length });
  parts.json.buffers[0].byteLength = bin.length;
  parts.json.images = [{ bufferView: parts.json.bufferViews.length - 1, mimeType: 'image/png' }];
  parts.json.textures = [{ source: 0 }];
  (parts.json.materials[0] as { pbrMetallicRoughness: Record<string, unknown> }).pbrMetallicRoughness.baseColorTexture = { index: 0 };
  return toGlb(parts.json, bin);
}

/** One still of the graph with these inputs. */
async function still(graph: GraphDoc, targeted: { node: string; paths: string[] }[] = [], positional: string[] = []) {
  const out = tempDir();
  const a = assignInputs(graph, registry, { positional, targeted });
  const sum = await renderGraphBatch({ graph: a.graph, registry, outDir: out, sequenceFps: 12, gpu, overrides: { kind: 'image' } });
  expect(sum.errors).toEqual([]);
  return readRaw(join(out, readdirSync(out)[0]));
}

async function mixedFolder() {
  const dir = join(tempDir(), 'mixed');
  mkdirSync(dir);
  await writeSprite(join(dir, 'clip.png'), 8, 8, '#f00');
  writeFileSync(join(dir, 'clip.srt'), '1\n00:00:00,000 --> 00:00:01,000\nhi\n');
  writeFileSync(join(dir, 'look.cube'), cubeText('3d', 2, (r, g, b) => [r, g, b]));
  writeFileSync(join(dir, 'hero.glb'), new Uint8Array(skinnedStripGlb()));
  return dir;
}

describe('data files as inputs', () => {
  it('names the same kind as the app for every data extension', () => {
    for (const [ext, kind] of Object.entries(DATA_EXT)) {
      expect(kindByExtension(`a${ext.toUpperCase()}`), ext).toBe(kind);
      expect(detectKind({ name: `a${ext}`, type: '' }), ext).toBe(kind);
    }
  });

  it('gives each node only the files it takes from a mixed folder', async () => {
    const dir = await mixedFolder();
    const c = chain(registry, [{ type: 'media-in', label: 'Sprites' }]);
    const withHero = chain(registry, [{ type: 'character-3d', label: 'Hero' }]);
    const media = assignInputs(c.graph, registry, { positional: [dir], targeted: [] });
    const model = assignInputs(withHero.graph, registry, { positional: [], targeted: [{ node: 'Hero', paths: [dir] }], sequence: true });
    const names = (g: GraphDoc, label: string, key: string) => (g.nodes.find((n) => n.label === label)!.params[key] as string[]).map((f) => basename(f));
    expect(names(media.graph, 'Sprites', 'assets')).toEqual(['clip.png']);
    expect(names(model.graph, 'Hero', 'character')).toEqual(['hero.glb']);
    expect(media.assigned[0].skipped).toEqual([]);
    expect(expandInputs([dir]).map((f) => basename(f))).toEqual(['clip.png']);
  });

  it('refuses a wrong file and reports the unusable part of a list', async () => {
    const dir = await mixedFolder();
    writeFileSync(join(dir, 'walk.fbx'), 'x');
    const give = (paths: string[]) => assignInputs(hero(), registry, { positional: [], targeted: [{ node: 'Hero', paths }] });
    expect(() => give([join(dir, 'walk.fbx')])).toThrow('Hero takes 3D models (.glb, .gltf, .vrm, .obj), not walk.fbx.');
    const part = give([join(dir, 'hero.glb'), join(dir, 'clip.png')]);
    expect(part.assigned[0].count).toBe(1);
    expect(part.assigned[0].skipped.map((f) => basename(f))).toEqual(['clip.png']);
  });

  it('`model save` reads a character from the project, inside a group too, and from --input', async () => {
    const dir = await mixedFolder();
    const file = join(dir, 'graph.json');
    const out = join(dir, 'out.glb');
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    const given = assignInputs(hero(), registry, { positional: [], targeted: [{ node: 'Hero', paths: [join(dir, 'hero.glb')] }] }).graph;
    const id = given.nodes.find((n) => n.label === 'Hero')!.id;
    const inGroup = makeGroup(given, registry, [id]);
    const save = async (graph: GraphDoc, ...more: string[]) => {
      writeFileSync(file, JSON.stringify(graph));
      expect(await main(['model', 'save', file, '--out', out, ...more])).toBe(0);
      return parseGltf(new Uint8Array(readFileSync(out)).buffer).triangleCount;
    };
    const own = parseGltf(skinnedStripGlb()).triangleCount;
    expect(await save(given)).toBe(own);
    expect(await save(inGroup.graph, '--node', `${inGroup.group.id}/${id}`)).toBe(own);
    expect(await save(hero(), '--input', `Hero=${join(dir, 'hero.glb')}`)).toBe(own);
    said.mockRestore();
  });

  it('`render --input Hero=hero.glb` loads the model', async () => {
    const dir = await mixedFolder();
    const file = join(dir, 'graph.json');
    writeFileSync(file, JSON.stringify(hero()));
    const [plain, loaded] = [join(dir, 'plain'), join(dir, 'loaded')];
    expect(instance).toBeTruthy();
    const warn = vi.spyOn(console, 'error');
    expect(await main(['render', file, '--out', plain, '--kind', 'image', '--quiet'])).toBe(0);
    expect(await main(['render', file, '--out', loaded, '--kind', 'image', '--input', `Hero=${join(dir, 'hero.glb')}`, join(dir, 'clip.png')])).toBe(0);
    const log = warn.mock.calls.flat().join('\n');
    warn.mockRestore();
    expect(log).toContain('clip.png: skipped');
    const a = await readRaw(join(plain, readdirSync(plain)[0]));
    const b = await readRaw(join(loaded, readdirSync(loaded)[0]));
    expect(a.data.equals(b.data)).toBe(false);
  }, 60_000);

  it('applies a .cube LUT and shows a texture embedded in a model', async () => {
    const dir = tempDir();
    await writeSprite(join(dir, 'a.png'), 16, 16, '#ff0000');
    writeFileSync(join(dir, 'invert.cube'), cubeText('1d', 64, (r, g, b) => [1 - r, 1 - g, 1 - b]));
    writeFileSync(join(dir, 'tex.glb'), new Uint8Array(await texturedGlb()));
    const c = chain(registry, [{ type: 'media-in' }, { type: 'lut', label: 'Look' }]);
    const before = await still(c.graph, [], [join(dir, 'a.png')]);
    const after = await still(c.graph, [{ node: 'Look', paths: [join(dir, 'invert.cube')] }], [join(dir, 'a.png')]);
    expect(before.at(8, 8)[0]).toBeGreaterThan(240);
    expect(after.at(8, 8)[0]).toBeLessThan(15);
    expect(after.at(8, 8)[1]).toBeGreaterThan(240);
    const m = chain(registry, [{ type: 'model-3d', label: 'Box', params: { shading: 'unlit', cameraType: 'orthographic', scale: 0.5, spinY: 0 } }]);
    const box = await still(m.graph, [{ node: 'Box', paths: [join(dir, 'tex.glb')] }]);
    expect(box.at(32, 24)).toEqual([0, 255, 0, 255]);
  });
});

describe('NodeHost', () => {
  it('hands out one buffer per file', async () => {
    const dir = await mixedFolder();
    const file = join(dir, 'hero.glb');
    const host = new NodeHost(gpu, { sequenceFps: 12 });
    expect(await host.assetBytes(file)).toBeNull();
    await host.register(file);
    const [a, b] = await Promise.all([host.assetBytes(file), host.assetBytes(file)]);
    expect(a).toBeInstanceOf(ArrayBuffer);
    expect(b).toBe(a);
    expect(await host.assetBytes(file)).toBe(a);
    host.attachProcessStore({ assetInfo: () => null, assetBytes: async () => null });
    expect(await host.assetBytes(file)).toBe(a);
    host.forget(file);
    expect(await host.assetBytes(file)).not.toBe(a);
  });

  it('keeps one texture per picture buffer and releases it with the caches', async () => {
    const host = new NodeHost(gpu, { sequenceFps: 12 });
    const png = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).png().toBuffer()).buffer as ArrayBuffer;
    const held = () => gpu.stats().retainedTextures;
    const before = held();
    const [a, b] = await Promise.all([host.decodeImageBytes(png), host.decodeImageBytes(png)]);
    expect(a).not.toBeNull();
    expect(b!.texture).toBe(a!.texture);
    for (let i = 0; i < 3; i++) expect((await host.decodeImageBytes(png))!.texture).toBe(a!.texture);
    expect(held()).toBe(before + 1);
    expect(await host.decodeImageBytes(new TextEncoder().encode('no picture').buffer as ArrayBuffer)).toBeNull();
    host.dropCaches();
    expect(held()).toBe(before);
    const late = host.decodeImageBytes(png);
    host.dropCaches();
    expect(await late).toBeNull();
    expect(held()).toBe(before);
  });
});
