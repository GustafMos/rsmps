import { describe, expect, it } from 'vitest';
import { decodePng16 } from './terrain-export-testutil';
import {
  DEFAULT_SETTINGS,
  buildReadme,
  crc32,
  encodeExr,
  encodeGlb,
  encodeObj,
  encodePng16,
  encodeR16,
  heightMesh,
  heightsToU16,
  joinEdges,
  lastColumn,
  lastRow,
  meshStride,
  planExport,
  sizeFor,
  usableSize,
  zipFiles,
} from './terrain-export';

describe('terrain export writers', () => {
  it('a 16-bit PNG round-trips every value', async () => {
    const n = 33;
    const v = new Uint16Array(n * n).map((_, i) => (i * 1999) % 65536);
    const png = await encodePng16(v, n);
    const d = decodePng16(png);
    expect([d.width, d.height, d.depth, d.type]).toEqual([n, n, 16, 0]);
    expect(Array.from(d.values)).toEqual(Array.from(v));
  });
  it('heights use the whole 16-bit range and RAW is little-endian', () => {
    const u = heightsToU16(Float32Array.from([2, 3, 4]), 2, 4);
    expect(Array.from(u)).toEqual([0, 32768, 65535]);
    expect(Array.from(encodeR16(Uint16Array.of(0x1234)))).toEqual([0x34, 0x12]);
  });
  it('EXR has the magic number, one float channel and the heights', () => {
    const e = encodeExr(Float32Array.from([1, 2, 3, 4]), 2);
    expect(Array.from(e.subarray(0, 4))).toEqual([0x76, 0x2f, 0x31, 0x01]);
    const dv = new DataView(e.buffer);
    expect(dv.getFloat32(e.length - 4, true)).toBe(4);
    expect(dv.getFloat32(e.length - 8, true)).toBe(3);
    expect(new TextDecoder().decode(e.subarray(8, 30))).toContain('channels');
  });
  it('the mesh has UVs, up-facing normals and counts', async () => {
    const px = 9;
    const h = new Float32Array(px * px).map((_, i) => (i % px) / 8);
    const m = heightMesh(h, px, 2, { tileWidth: 100, heightMetres: 10, col: 0, row: 0, tiles: 1 });
    expect(m.n).toBe(5);
    expect(m.indices.length).toBe(4 * 4 * 6);
    expect(m.normals[1]).toBeGreaterThan(0);
    expect(m.positions[3 * 4 + 1]).toBeCloseTo(10); // last vertex of the first row: height 1 * 10 m
    const obj = await encodeObj(m, 'terrain').text();
    expect(obj.match(/^v /gm)?.length).toBe(25);
    expect(obj.match(/^f /gm)?.length).toBe(32);
    const glb = encodeGlb(m, 'terrain');
    const dv = new DataView(glb.buffer);
    expect(dv.getUint32(0, true)).toBe(0x46546c67);
    expect(dv.getUint32(8, true)).toBe(glb.length);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + dv.getUint32(12, true))));
    expect(json.accessors[0].count).toBe(25);
    expect(json.accessors[0].max[1]).toBeCloseTo(10);
  });
  it('a zip lists every file with the right CRC', async () => {
    const a = new TextEncoder().encode('hello');
    const z = new Uint8Array(await (await zipFiles([{ name: 'a.txt', data: a }, { name: 'b.bin', data: new Blob([new Uint8Array([1, 2, 3])]) }])).arrayBuffer());
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(14, true)).toBe(crc32(a));
    expect(dv.getUint16(z.length - 22 + 10, true)).toBe(2);
  });
  it('shared edges are made identical', () => {
    const px = 5;
    const a = new Float32Array(px * px).map((_, i) => i);
    const b = new Float32Array(px * px).map((_, i) => i + 0.001);
    joinEdges(b, px, lastColumn(a, px), null);
    for (let y = 0; y < px; y++) expect(b[y * px]).toBe(a[y * px + px - 1]);
    const c = new Float32Array(px * px).fill(9);
    joinEdges(c, px, null, lastRow(a, px));
    expect(Array.from(c.subarray(0, px))).toEqual(Array.from(lastRow(a, px)));
  });
});

describe('terrain export plan', () => {
  it('follows the engine size rules', () => {
    expect([sizeFor('unreal', '1k'), sizeFor('unreal', '2k'), sizeFor('unreal', '4k'), sizeFor('unreal', '8k')]).toEqual([1009, 2017, 4033, 8129]);
    expect(sizeFor('unity', '2k')).toBe(2049);
    expect(sizeFor('blender', '4k')).toBe(4096);
    expect(usableSize('unity', '8k', 8192)).toEqual({ px: 4097, key: '4k', reducedFrom: 8193 });
  });
  it('the summary says what is saved', () => {
    expect(planExport({ ...DEFAULT_SETTINGS, target: 'unreal', size: '2k' }).summary).toBe('Saves a 16-bit height map, 2017 px, for Unreal');
    expect(planExport({ ...DEFAULT_SETTINGS, tiles: 2, model: 'glb' }).summary).toContain('2 x 2 tiles');
    expect(planExport({ ...DEFAULT_SETTINGS, heightFile: 'none' }).error).toMatch(/Nothing to save/);
  });
  it('the model stays under the triangle cap and says so', () => {
    const p = planExport({ ...DEFAULT_SETTINGS, size: '8k', model: 'obj', modelDetail: 'full', tiles: 2 });
    expect(p.triangles).toBeLessThanOrEqual(4_000_000);
    expect(p.warnings.join(' ')).toMatch(/simpler/);
    expect((p.px - 1) % p.stride).toBe(0);
    expect(meshStride(1009, 129)).toBeGreaterThan(1);
  });
  it('a huge export is refused with words', () => {
    expect(planExport({ ...DEFAULT_SETTINGS, size: '8k', tiles: 8, heightFile: 'exr' }).error).toMatch(/Choose fewer Tiles/);
  });
  it('the readme gives the real height and width', () => {
    const s = { ...DEFAULT_SETTINGS, target: 'unreal' as const };
    const text = buildReadme({ settings: s, plan: planExport(s), min: 0.1, max: 0.9, fileNames: ['terrain.png'], notes: [] });
    expect(text).toContain('500 m');
    expect(text).toContain('Scale Z');
  });
});
