import { describe, expect, it } from 'vitest';
import { addNode, connect, connectError, createGraph, setWireConversion } from '../graph';
import { harness } from '../testing';
import type { ImageValue } from '../types';

/** Pictures and colors are interchangeable (docs/ENGINE.md, "Pictures and colors are interchangeable"). */

const redBlue = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));

type T = Awaited<ReturnType<typeof harness>>;
function build(t: T, pic: ImageValue, targetType: string, targetParams: Record<string, unknown>, port: string) {
  let g = createGraph('t');
  g.project = { ...g.project, width: 24, height: 16 };
  const srcType = t.source(pic);
  const s = addNode(g, t.registry, srcType, { x: 0, y: 0 });
  const n = addNode(s.graph, t.registry, targetType, { x: 0, y: 0 }, targetParams);
  g = connect(n.graph, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port });
  return { g, node: n.node.id };
}

describe('a picture wired into a color', () => {
  it('a perPixel color param reads the picture pixel by pixel (Tint)', async () => {
    const t = await harness();
    const out = await t.run('tint', { amount: 1, preserveLuma: false }, { image: t.solid(32, 32, [128, 128, 128, 255]), color: redBlue(t) });
    const px = await t.pixels(out.image as never);
    expect(px.at(2, 10).slice(0, 3)).toEqual([255, 0, 0]);
    expect(px.at(30, 10).slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('a color param without perPixel gets the average color of the picture (Mix Color)', async () => {
    // Solid now reads its picture pixel by pixel; Mix Color's A is a plain color setting, so it still averages
    const t = await harness();
    const m = build(t, redBlue(t), 'mix-color', { factor: 0, space: 'srgb' }, 'a');
    const c = (await t.evalGraph(m.g, m.node)) as unknown as number[];
    expect(Math.abs(c[0] - 0.5)).toBeLessThanOrEqual(0.02);
    expect(c[1]).toBeLessThanOrEqual(0.02);
    expect(Math.abs(c[2] - 0.5)).toBeLessThanOrEqual(0.02);
    expect(c[3]).toBeCloseTo(1, 2);
  });

  it('an input of type color gets the average too (alpha averaged, colors un-premultiplied)', async () => {
    const t = await harness();
    // right half see-through: only the red half counts toward the color, alpha averages to a half
    const half = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 255, 0, 0]));
    const out = await t.run('separate-color', {}, { color: half });
    expect(out.r as number).toBeGreaterThan(0.98);
    expect(out.g as number).toBeLessThan(0.02);
    expect(Math.abs((out.a as number) - 0.5)).toBeLessThan(0.02);
  });

  it('a mask works like a picture', async () => {
    const t = await harness();
    const m = t.maskFn(16, 16, (x) => (x < 8 ? 1 : 0));
    const out = await t.run('separate-color', {}, { color: m });
    expect(Math.abs((out.r as number) - 0.5)).toBeLessThan(0.02);
  });
});

describe('a color wired into a picture input', () => {
  it('arrives as a flat picture the size of the canvas', async () => {
    const t = await harness();
    let g = createGraph('c');
    g.project = { ...g.project, width: 24, height: 16 };
    const c = addNode(g, t.registry, 'color', { x: 0, y: 0 }, { color: [0, 1, 0, 1] });
    const f = addNode(c.graph, t.registry, 'invert', { x: 0, y: 0 });
    g = connect(f.graph, t.registry, { node: c.node.id, port: 'color' }, { node: f.node.id, port: 'image' });
    const img = (await t.evalGraph(g, f.node.id)) as ImageValue;
    expect([img.width, img.height]).toEqual([24, 16]);
    const px = await t.pixels(img);
    expect(px.at(0, 0).slice(0, 3)).toEqual([255, 0, 255]);
    expect(px.at(23, 15).slice(0, 3)).toEqual([255, 0, 255]);
  });

  it('is the same as Solid Color with nothing wired into Size from', async () => {
    const t = await harness();
    let g = createGraph('c');
    g.project = { ...g.project, width: 20, height: 12 };
    const c = addNode(g, t.registry, 'color', { x: 0, y: 0 }, { color: [0.2, 0.6, 0.9, 0.5] });
    const s = addNode(c.graph, t.registry, 'solid', { x: 0, y: 0 }, { color: [0.2, 0.6, 0.9, 0.5] });
    const a = addNode(s.graph, t.registry, 'tint', { x: 0, y: 0 }, { amount: 0 });
    const b = addNode(a.graph, t.registry, 'tint', { x: 0, y: 0 }, { amount: 0 });
    g = connect(b.graph, t.registry, { node: c.node.id, port: 'color' }, { node: a.node.id, port: 'image' });
    g = connect(g, t.registry, { node: s.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    const viaColor = (await t.evalGraph(g, a.node.id)) as ImageValue;
    const viaSolid = (await t.evalGraph(g, b.node.id)) as ImageValue;
    expect(await t.diff(viaColor, viaSolid)).toBe(0);
  });

  it('works for a lazy picture input and a bypassed node too', async () => {
    const t = await harness();
    let g = createGraph('c');
    g.project = { ...g.project, width: 24, height: 16 };
    const c = addNode(g, t.registry, 'color', { x: 0, y: 0 }, { color: [1, 0, 0, 1] });
    const rs = addNode(c.graph, t.registry, 'render-scale', { x: 0, y: 0 }, { scale: 1 });
    g = connect(rs.graph, t.registry, { node: c.node.id, port: 'color' }, { node: rs.node.id, port: 'image' });
    const px = await t.pixels((await t.evalGraph(g, rs.node.id)) as ImageValue);
    expect(px.at(5, 5).slice(0, 3)).toEqual([255, 0, 0]);
    const tn = addNode(g, t.registry, 'tint', { x: 0, y: 0 });
    g = connect(tn.graph, t.registry, { node: c.node.id, port: 'color' }, { node: tn.node.id, port: 'image' });
    g = { ...g, nodes: g.nodes.map((n) => (n.id === tn.node.id ? { ...n, bypass: true } : n)) };
    const bp = await t.pixels((await t.evalGraph(g, tn.node.id)) as ImageValue);
    expect(bp.width).toBe(24);
    expect(bp.at(5, 5).slice(0, 3)).toEqual([255, 0, 0]);
  });
});

describe('caching', () => {
  it('changing the upstream picture changes the result, and a still picture is reduced once', async () => {
    const t = await harness();
    const a = build(t, redBlue(t), 'mix-color', { factor: 0, space: 'srgb' }, 'a');
    const before = t.engine.colorReductions;
    const r1 = (await t.evalGraph(a.g, a.node)) as unknown as number[];
    for (let i = 0; i < 5; i++) await t.evalGraph(a.g, a.node, { seconds: i / 30 });
    expect(t.engine.colorReductions - before).toBe(1);
    expect(Math.abs(r1[0] - 0.5)).toBeLessThanOrEqual(0.02);
    const b = build(t, t.solid(32, 32, [0, 200, 0, 255]), 'mix-color', { factor: 0, space: 'srgb' }, 'a');
    const r2 = (await t.evalGraph(b.g, b.node)) as unknown as number[];
    expect(Math.abs(r2[1] - 200 / 255)).toBeLessThanOrEqual(0.02);
    expect(t.engine.colorReductions - before).toBe(2);
  });

  it('a perPixel picture is part of the key: swapping it changes the result', async () => {
    const t = await harness();
    const one = await t.run('tint', { amount: 1, preserveLuma: false }, { image: t.solid(8, 8, [128, 128, 128, 255]), color: t.solid(8, 8, [255, 0, 0, 255]) });
    const two = await t.run('tint', { amount: 1, preserveLuma: false }, { image: t.solid(8, 8, [128, 128, 128, 255]), color: t.solid(8, 8, [0, 255, 0, 255]) });
    expect((await t.pixels(one.image as never)).at(1, 1).slice(0, 3)).toEqual([255, 0, 0]);
    expect((await t.pixels(two.image as never)).at(1, 1).slice(0, 3)).toEqual([0, 255, 0]);
  });
});

describe('connection rules', () => {
  it('accepts picture <-> color and still rejects unrelated types', async () => {
    const t = await harness();
    const g0 = createGraph('r');
    let g = g0;
    const add = (type: string) => {
      const r = addNode(g, t.registry, type, { x: 0, y: 0 });
      g = r.graph;
      return r.node.id;
    };
    const color = add('color');
    const solid = add('solid');
    const tint = add('tint');
    const thr = add('threshold');
    const sep = add('separate-color');
    const gradient = add('gradient');
    expect(connectError(g, t.registry, { node: gradient, port: 'image' }, { node: tint, port: 'color' })).toBeNull();
    expect(connectError(g, t.registry, { node: thr, port: 'mask' }, { node: tint, port: 'color' })).toBeNull();
    expect(connectError(g, t.registry, { node: gradient, port: 'image' }, { node: sep, port: 'color' })).toBeNull();
    expect(connectError(g, t.registry, { node: color, port: 'color' }, { node: tint, port: 'image' })).toBeNull();
    expect(connectError(g, t.registry, { node: color, port: 'color' }, { node: solid, port: 'size' })).toBeNull();
    expect(connectError(g, t.registry, { node: sep, port: 'r' }, { node: tint, port: 'color' })).not.toBeNull();
    expect(connectError(g, t.registry, { node: color, port: 'color' }, { node: thr, port: 'mask' })).not.toBeNull();
  });
});

describe('choosing the way of a wire', () => {
  it('"average color" on a picture into a per-pixel color param gives one flat color', async () => {
    const t = await harness();
    const srcType = t.source(redBlue(t));
    let g = createGraph('t');
    g.project = { ...g.project, width: 24, height: 16 };
    const s = addNode(g, t.registry, srcType, { x: 0, y: 0 });
    const n = addNode(s.graph, t.registry, 'tint', { x: 0, y: 0 }, { amount: 1, preserveLuma: false });
    const base = addNode(n.graph, t.registry, srcType, { x: 0, y: 0 });
    g = connect(base.graph, t.registry, { node: base.node.id, port: 'out' }, { node: n.node.id, port: 'image' });
    g = connect(g, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port: 'color' });
    g = setWireConversion(g, g.edges.find((e) => e.to.port === 'color')!.id, 'average-color');
    const img = (await t.evalGraph(g, n.node.id)) as ImageValue;
    const px = await t.pixels(img);
    const a = px.at(2, 8), b = px.at(20, 8);
    expect(Math.abs(a[0] - b[0])).toBeLessThanOrEqual(2);
    expect(Math.abs(a[2] - b[2])).toBeLessThanOrEqual(2);
  });
});
