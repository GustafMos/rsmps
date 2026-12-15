/**
 * Depth nodes (Lens Blur, Depth Slice, Depth Scan) use the picture's Depth layer when Depth is unwired; a wired Depth always wins. GPU tests.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { depthFor, withLayers } from './layers';
import { harness, type Harness } from '../testing';
import type { ImageValue } from '../types';

let t: Harness;
let pic: ImageValue;
let depthA: ImageValue;
let depthB: ImageValue;
let withA: ImageValue;
let withB: ImageValue;

const layerOf = (d: ImageValue) => ({ depth: { texture: d.texture, format: d.texture.format } });

beforeAll(async () => {
  t = await harness();
  pic = t.fromFn(96, 48, (x, y) => [(x * 2) % 256, (y * 5) % 256, 120, 255]);
  depthA = t.fromFn(96, 48, (x) => { const v = Math.round(255 * (1 - x / 95)); return [v, v, v, 255]; });
  depthB = t.fromFn(96, 48, (_x, y) => { const v = Math.round(255 * (y / 47)); return [v, v, v, 255]; });
  withA = withLayers(pic, layerOf(depthA));
  withB = withLayers(pic, layerOf(depthB));
});

const same = async (a: unknown, b: unknown) => {
  const pa = await t.pixels(a as ImageValue);
  const pb = await t.pixels(b as ImageValue);
  expect(Array.from(pa.data)).toEqual(Array.from(pb.data));
  return pa;
};
const differ = async (a: unknown, b: unknown) => {
  const pa = await t.pixels(a as ImageValue);
  const pb = await t.pixels(b as ImageValue);
  expect(Array.from(pa.data)).not.toEqual(Array.from(pb.data));
};

describe('depthFor', () => {
  it('wired wins, then the layer as a new plain picture, then null', () => {
    expect(depthFor(depthB, withA)).toBe(depthB);
    const d = depthFor(null, withA)!;
    expect(d.kind).toBe('image');
    expect(d.texture).toBe(depthA.texture);
    expect(d.layers).toBeUndefined();
    expect(d).not.toBe(withA);
    expect(depthFor(null, pic)).toBeNull();
    expect(depthFor(undefined, null)).toBeNull();
  });
});

describe('lens-blur', () => {
  const P = { radius: 10, highlightGain: 0, quality: 'draft', focus: 0.5, range: 0.05 };
  it('layer with Depth unwired = the same depth wired', async () => {
    const viaLayer = (await t.run('lens-blur', P, { image: withA })).image;
    const wired = (await t.run('lens-blur', P, { image: pic, depth: depthA })).image;
    await same(viaLayer, wired);
    const plain = (await t.run('lens-blur', P, { image: pic })).image;
    await differ(viaLayer, plain);
  });
  it('a wired depth wins over a different layer', async () => {
    const a = (await t.run('lens-blur', P, { image: withB, depth: depthA })).image;
    const b = (await t.run('lens-blur', P, { image: pic, depth: depthA })).image;
    await same(a, b);
  });
  it('no layer and no wire: the old plain blur', async () => {
    const out = (await t.run('lens-blur', P, { image: pic })).image;
    expect((out as ImageValue).layers).toBeUndefined();
    await differ(out, pic);
  });
  it('says so on the node', async () => {
    const r = await t.engine.evaluate({ ...(await graphFor('lens-blur', P, { image: withA })) });
    expect([...r.notes!.values()]).toContain("Using the picture's Depth layer");
  });
});

describe('depth-scan', () => {
  const P = { smooth: 0, glow: 0, sweep: 0, position: 0.5, trail: 0 };
  it('layer with Depth unwired = the same depth wired', async () => {
    const viaLayer = (await t.run('depth-scan', P, { image: withA })).image;
    const wired = (await t.run('depth-scan', P, { image: pic, depth: depthA })).image;
    await same(viaLayer, wired);
  });
  it('a wired depth wins over a different layer', async () => {
    const a = (await t.run('depth-scan', P, { image: withB, depth: depthA })).image;
    const b = (await t.run('depth-scan', P, { image: pic, depth: depthA })).image;
    await same(a, b);
    const c = (await t.run('depth-scan', P, { image: withB })).image;
    await differ(a, c);
  });
  it('no layer and no wire: nothing is made, as before, and the node says what is missing', async () => {
    expect((await t.run('depth-scan', P, { image: pic })).image).toBeNull();
    const r = await t.engine.evaluate({ ...(await graphFor('depth-scan', P, { image: pic })) });
    expect(r.value).toBeNull();
    expect([...r.notes!.values()].join(' ')).toContain('Depth layer');
  });
});

describe('depth-slice', () => {
  const P = { layers: 3, distribution: 'even', grow: 1, texture: 0, softness: 0.01 };
  it('layer with Depth unwired = the same depth wired', async () => {
    const viaLayer = await t.run('depth-slice', P, { image: withA });
    const wired = await t.run('depth-slice', P, { image: pic, depth: depthA });
    for (const k of ['layer1', 'layer2', 'layer3', 'depth']) await same(viaLayer[k], wired[k]);
    const heur = await t.run('depth-slice', P, { image: pic });
    await differ(viaLayer.layer1, heur.layer1);
  });
  it('a wired depth wins over a different layer', async () => {
    const a = await t.run('depth-slice', P, { image: withB, depth: depthA });
    const b = await t.run('depth-slice', P, { image: pic, depth: depthA });
    for (const k of ['layer1', 'layer2', 'layer3', 'depth']) await same(a[k], b[k]);
  });
  it('no layer and no wire: the cue heuristic still runs', async () => {
    const out = await t.run('depth-slice', P, { image: pic });
    expect((out.layer1 as ImageValue).kind).toBe('image');
    expect(out.depth).not.toBeNull();
  });
});

/** Build a one-node graph the way the harness does, to read the engine's notes (t.run returns values only). */
async function graphFor(type: string, params: Record<string, unknown>, inputs: Record<string, unknown>) {
  const { createGraph, addNode, connect } = await import('../graph');
  let graph = createGraph('test');
  const added = addNode(graph, t.registry, type, { x: 0, y: 0 }, params);
  graph = added.graph;
  for (const [port, v] of Object.entries(inputs)) {
    const id = t.source(v as ImageValue);
    const s = addNode(graph, t.registry, id, { x: 0, y: 0 });
    graph = connect(s.graph, t.registry, { node: s.node.id, port: 'out' }, { node: added.node.id, port });
  }
  return { graph, node: added.node.id, port: 'image' };
}
