/** The live page's pictures: tiers, depth maps never tiny, versions on upgrades, the memory budget and what is fetched ahead. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gpu } from '../engine/gpu/gpu';
import type { GraphDoc } from '../engine/types';
import { LiveHost, blobOfDataUrl } from './host';
import type { MediaEntry } from './media';
import { mediaLists, preloadPlan } from './media-plan';

const fetched: string[] = [];
let hold: ((url: string) => boolean) | null = null;
const waiting: (() => void)[] = [];

const gpu = {
  alloc: (width: number, height: number) => ({ kind: 'image', texture: { width, height } as unknown as GPUTexture, width, height, unit: 1 }),
  retain: () => undefined,
  release: () => undefined,
  device: { queue: { copyExternalImageToTexture: () => undefined, writeTexture: () => undefined } },
} as unknown as Gpu;

beforeEach(() => {
  fetched.length = 0;
  waiting.length = 0;
  hold = null;
  vi.stubGlobal('createImageBitmap', async () => ({ close: () => undefined }));
  vi.stubGlobal('fetch', async (url: URL) => {
    const name = url.pathname.slice(1);
    fetched.push(name);
    if (hold?.(name)) await new Promise<void>((go) => waiting.push(go));
    return { ok: true, blob: async () => new Blob() };
  });
});
afterEach(() => vi.unstubAllGlobals());

const entry = (id: string, medium = false): MediaEntry => ({ id, name: id, kind: 'image', width: 1000, height: 500, small: `${id}-s`, ...(medium ? { medium: `${id}-m` } : {}), large: `${id}-l` });
const host = (media: MediaEntry[]) => new LiveHost(gpu, media, 'http://page/');
const settle = () => new Promise((r) => setTimeout(r, 10));

describe('LiveHost pictures', () => {
  it('shows the tiny picture first, then the large one, and counts the change once', async () => {
    hold = (n) => n === 'a-l';
    const h = host([entry('a')]);
    let upgrades = 0;
    h.onUpgrade = () => upgrades++;
    const first = await h.assetFrame('a', 0, 0);
    expect(fetched).toContain('a-s');
    expect(h.assetVersion('a')).toBe(0);
    waiting.forEach((go) => go());
    await settle();
    expect(h.assetVersion('a')).toBe(1);
    expect(upgrades).toBe(1);
    const second = await h.assetFrame('a', 0, 0);
    expect(second!.texture).not.toBe(first!.texture);
    expect(second!.width).toBe(first!.width);
    expect(h.idle).toBe(true);
  });

  it('fetches what the first picture needs side by side, the middle size where there is one', () => {
    hold = () => true;
    const h = host([entry('a', true), entry('b')]);
    h.prefetch(['a', 'b', 'missing']);
    expect(fetched).toEqual(['a-m', 'b-l']);
  });

  it('never draws a depth map from the tiny file: it waits before the first picture, stays flat afterwards', async () => {
    const h = host([entry('d'), entry('e')]);
    h.depthIds.add('d').add('e');
    const first = await h.assetFrame('d', 0, 0);
    expect(first!.width).toBe(1000);
    expect(fetched).not.toContain('d-s');
    h.blocking = false;
    hold = (n) => n === 'e-l';
    const flat = await h.assetFrame('e', 0, 0);
    expect(Math.max(flat!.width, flat!.height)).toBeLessThanOrEqual(4);
    waiting.forEach((go) => go());
    await settle();
    expect(h.assetVersion('e')).toBe(1);
    expect((await h.assetFrame('e', 0, 0))!.width).toBe(1000);
    expect(fetched).not.toContain('e-s');
  });

  it('takes the middle file for a depth map when there is one', async () => {
    hold = (n) => n === 'd-l';
    const h = host([entry('d', true)]);
    h.depthIds.add('d');
    await h.assetFrame('d', 0, 0);
    expect(fetched).toContain('d-m');
    expect(fetched).not.toContain('d-s');
  });

  it('fetching ahead loads the full file and changes no version', async () => {
    const h = host([entry('a')]);
    expect(h.preload('a', 0)).toBe(true);
    await settle();
    expect(fetched).toEqual(['a-l']);
    expect(h.assetVersion('a')).toBe(0);
    expect(h.preload('a', 0)).toBe(false);
  });

  it('keeps within its budget, dropping what was used longest ago', async () => {
    const h = host([entry('a'), entry('b'), entry('c')]);
    h.budget = 2 * 1000 * 500 * 4;
    for (const id of ['a', 'b', 'c']) {
      h.preload(id, 0);
      await settle();
    }
    expect(h.preload('c', 0)).toBe(false);
    expect(h.preload('a', 0)).toBe(true);
  });
});

describe('what is fetched ahead', () => {
  const list = (id: string, assets: string[]) => ({ id, type: 'media-pick', x: 0, y: 0, params: { assets } });
  const graph = {
    nodes: [{ id: 'page', type: 'page-input', x: 0, y: 0, params: {} }, list('still', ['a0', 'a1', 'a2', 'a3']), list('dep', ['d0', 'd1', 'd2', 'd3']), { id: 'f', type: 'depth-flight', x: 0, y: 0, params: {} }],
    edges: [
      { id: '1', from: { node: 'page', port: 'section' }, to: { node: 'still', port: 'index' } },
      { id: '2', from: { node: 'page', port: 'section' }, to: { node: 'dep', port: 'index' } },
      { id: '3', from: { node: 'dep', port: 'image' }, to: { node: 'f', port: 'depth' } },
    ],
  } as unknown as GraphDoc;

  it('takes the current and next two of every list, nearest first, wrapping', () => {
    const lists = mediaLists(graph);
    expect(lists.map((l) => [l.node, l.depth, l.index])).toEqual([['still', false, 'section'], ['dep', true, 'section']]);
    expect(preloadPlan(lists, 3, 0, () => 0).map((p) => p.id)).toEqual(['a3', 'd3', 'a0', 'd0', 'a1', 'd1']);
  });

  it('also takes the one before while going back up', () => {
    expect(preloadPlan(mediaLists(graph).slice(0, 1), 1, -0.4, () => 0).map((p) => p.id)).toEqual(['a1', 'a0', 'a2', 'a3']);
  });
});

describe('pictures inside the page', () => {
  it('reads them without fetch', async () => {
    const b = blobOfDataUrl('data:image/webp;base64,AAEC/w==')!;
    expect(b.type).toBe('image/webp');
    expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([0, 1, 2, 255]);
    expect(blobOfDataUrl('media/a.webp')).toBeNull();
  });
});

describe('pictures of nested rooms', () => {
  it('fetches the rooms near the visitor, at the sizes they are drawn', () => {
    const room = (id: string) => ({ id, type: 'room-set', x: 0, y: 0, params: { pictures: [`${id}-a`, `${id}-b`, `${id}-c`], figures: [`${id}-f`] } });
    const nodes = [room('one'), room('two'), room('three'), room('four'), { id: 'n', type: 'nested-rooms', x: 0, y: 0, params: {} }];
    const edges = ['one', 'two', 'three', 'four'].map((from) => ({ id: from, from: { node: from, port: 'room' }, to: { node: 'n', port: 'rooms' } }));
    const lists = mediaLists({ schema: 'rsmps/graph', version: 2, name: '', project: {} as never, nodes, edges });
    const plan = preloadPlan(lists, 3, 0, () => 0, 1);
    expect(plan.map((p) => p.id)).toEqual(['four-a', 'four-b', 'four-f', 'one-a', 'one-b', 'one-f']);
    expect(plan.map((p) => p.list.side)).toEqual([640, 640, 1024, 640, 640, 1024]);
  });

  it('once the page moves never waits for a depth map, whatever its size of file', async () => {
    const h = host([entry('m', true)]);
    h.depthIds.add('m');
    h.blocking = false;
    hold = () => true;
    let upgrades = 0;
    h.onUpgrade = () => upgrades++;
    const flat = await h.assetFrame('m', 0, 0);
    await h.assetFrame('m', 0, 0);
    expect(flat!.width).toBe(2);
    await settle();
    hold = null;
    waiting.forEach((go) => go());
    await settle();
    expect(upgrades).toBe(1);
    expect((await h.assetFrame('m', 0, 0))!.width).toBe(1000);
  });
});
