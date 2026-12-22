import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

describe('stack', () => {
  it('layers bottom to top, fitting upper layers inside', async () => {
    const t = await harness();
    const bottom = t.solid(8, 8, [0, 0, 255, 255], 2);
    const top = t.solid(16, 8, [255, 0, 0, 255]);
    const out = await t.run('stack', {}, { images: [bottom, top] });
    const img = out.image as { width: number; height: number; unit: number };
    expect([img.width, img.height, img.unit]).toEqual([8, 8, 2]);
    const px = await t.pixels(img as never);
    expect(px.at(4, 4)).toEqual([255, 0, 0, 255]);
    expect(px.at(4, 0)).toEqual([0, 0, 255, 255]);
    expect(px.at(4, 7)).toEqual([0, 0, 255, 255]);
  });

  it('puts later layers on top and respects transparency', async () => {
    const t = await harness();
    const a = t.solid(4, 4, [255, 0, 0, 255]);
    const b = t.fromFn(4, 4, (x) => [0, 255, 0, x < 2 ? 255 : 0]);
    const c = t.solid(4, 4, [0, 0, 255, 128]);
    const px = await t.pixels((await t.run('stack', {}, { images: [a, b, c] })).image as never);
    // left: blue 50% over green; right: blue 50% over red
    expect(Math.abs(px.at(0, 0)[1] - 127)).toBeLessThanOrEqual(2);
    expect(Math.abs(px.at(0, 0)[2] - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(px.at(3, 0)[0] - 127)).toBeLessThanOrEqual(2);
    expect(px.at(3, 0)[3]).toBe(255);
  });

  it('fills with cover, stretches, and passes a single layer through', async () => {
    const t = await harness();
    const bottom = t.solid(8, 8, [0, 0, 255, 255]);
    const top = t.solid(16, 8, [255, 0, 0, 255]);
    const cover = await t.pixels((await t.run('stack', { fit: 'cover' }, { images: [bottom, top] })).image as never);
    expect(cover.at(0, 0)).toEqual([255, 0, 0, 255]);
    const only = t.solid(2, 2, [1, 2, 3, 255]);
    expect((await t.run('stack', {}, { images: [only] })).image).toBe(only);
    const half = await t.pixels((await t.run('stack', { fit: 'stretch', opacity: 0.5 }, { images: [bottom, top] })).image as never);
    expect(Math.abs(half.at(0, 0)[0] - 128)).toBeLessThanOrEqual(2);
  });
});

describe('stack: the bottom picture sets the frame for the layers on top', () => {
  it('a color through Transform on top of a portrait picture covers the whole portrait frame (Fit inside)', async () => {
    const { addNode, connect, createGraph } = await import('../../graph');
    const t = await harness();
    // Project frame is landscape 24 x 16; the bottom picture is portrait 8 x 16.
    const portrait = t.solid(8, 16, [0, 0, 255, 255]);
    let g = createGraph('t');
    g.project = { ...g.project, width: 24, height: 16 };
    const b = addNode(g, t.registry, t.source(portrait), { x: 0, y: 0 });
    const c = addNode(b.graph, t.registry, 'color', { x: 0, y: 0 }, { color: [1, 0, 0, 1] });
    const tr = addNode(c.graph, t.registry, 'transform', { x: 0, y: 0 }, { scale: 1.4 });
    const st = addNode(tr.graph, t.registry, 'stack', { x: 0, y: 0 }, { fit: 'contain' });
    g = connect(st.graph, t.registry, { node: b.node.id, port: 'out' }, { node: st.node.id, port: 'images' });
    g = connect(g, t.registry, { node: c.node.id, port: 'color' }, { node: tr.node.id, port: 'image' });
    g = connect(g, t.registry, { node: tr.node.id, port: 'image' }, { node: st.node.id, port: 'images' });
    const img = (await t.evalGraph(g, st.node.id)) as { width: number; height: number };
    expect([img.width, img.height]).toEqual([8, 16]);
    const px = await t.pixels(img as never);
    for (const [x, y] of [[0, 0], [7, 0], [0, 15], [7, 15], [4, 8], [4, 1], [4, 14]]) expect(px.at(x, y)).toEqual([255, 0, 0, 255]);
  });
});

describe('stack: settings for each layer', () => {
  const blue: [number, number, number, number] = [0, 0, 255, 255];
  const solids = async () => {
    const t = await harness();
    return { t, bottom: t.solid(4, 4, [200, 100, 50, 255]), top: t.solid(4, 4, [128, 255, 0, 255]) };
  };
  const run = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>, inputs: Record<string, unknown>) =>
    t.pixels((await t.run('stack', params, inputs as never)).image as never);

  it('a project without layer settings is unchanged, the single Opacity still on the upper layers', async () => {
    const t = await harness();
    const images = [t.solid(8, 8, blue), t.solid(8, 8, [255, 0, 0, 255])];
    for (const layers of [undefined, null, [], [null, null]]) {
      const px = await run(t, { opacity: 0.5, ...(layers === undefined ? {} : { layers }) }, { images });
      expect(Math.abs(px.at(0, 0)[0] - 128)).toBeLessThanOrEqual(1);
      expect(Math.abs(px.at(0, 0)[2] - 127)).toBeLessThanOrEqual(1);
      expect(px.at(0, 0)[3]).toBe(255);
    }
  });

  it('multiplies a layer', async () => {
    const { t, bottom, top } = await solids();
    const px = (await run(t, { layers: [null, { blend: 'multiply' }] }, { images: [bottom, top] })).at(1, 1);
    [100, 100, 0, 255].forEach((v, i) => expect(Math.abs(px[i] - v)).toBeLessThanOrEqual(2));
  });

  it('a layer opacity wins over Upper opacity, also on the bottom', async () => {
    const t = await harness();
    const images = [t.solid(4, 4, blue), t.solid(4, 4, [255, 0, 0, 255])];
    expect((await run(t, { opacity: 0.2, layers: [null, { opacity: 1 }] }, { images })).at(0, 0)).toEqual([255, 0, 0, 255]);
    const half = await run(t, { layers: [{ opacity: 0.5 }] }, { images: [images[0]] });
    expect(Math.abs(half.at(0, 0)[3] - 128)).toBeLessThanOrEqual(1);
  });

  it('a hidden layer is skipped; a hidden bottom still sets the size', async () => {
    const t = await harness();
    const images = [t.solid(8, 8, blue), t.solid(4, 4, [255, 0, 0, 255])];
    expect((await run(t, { layers: [null, { hidden: true }] }, { images })).at(4, 4)).toEqual(blue);
    const px = await run(t, { layers: [{ hidden: true }] }, { images: [images[1], images[0]] });
    expect(px.at(0, 0)).toEqual(blue);
    const none = await run(t, { layers: [{ hidden: true }, { hidden: true }] }, { images });
    expect(none.at(4, 4)).toEqual([0, 0, 0, 0]);
  });

  it('Top mask limits the top layer only', async () => {
    const t = await harness();
    const images = [t.solid(4, 4, blue), t.solid(4, 4, [0, 255, 0, 255]), t.solid(4, 4, [255, 0, 0, 255])];
    const topMask = { ...t.fromFn(4, 4, (x) => [x < 2 ? 255 : 0, 0, 0, 255]), kind: 'mask' };
    for (const blend of ['normal', 'lighten']) {
      const px = await run(t, { layers: [null, null, { blend }] }, { images, topMask });
      expect(px.at(0, 0)).toEqual(blend === 'normal' ? [255, 0, 0, 255] : [255, 255, 0, 255]);
      expect(px.at(3, 0)).toEqual([0, 255, 0, 255]);
    }
  });

  it('a wire that carries nothing keeps its place, so settings stay with their layer', async () => {
    const { addNode, connect, createGraph } = await import('../../graph');
    const t = await harness();
    let g = createGraph('t');
    const add = (type: string, params = {}) => {
      const n = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
      g = n.graph;
      return n.node.id;
    };
    const a = add(t.source(t.solid(4, 4, blue)));
    const empty = add('media-in');
    const c = add(t.source(t.solid(4, 4, [255, 0, 0, 255])));
    const st = add('stack', { layers: [null, null, { opacity: 0 }] });
    for (const [node, port] of [[a, 'out'], [empty, 'image'], [c, 'out']]) g = connect(g, t.registry, { node, port }, { node: st, port: 'images' });
    const px = await t.pixels((await t.evalGraph(g, st)) as never);
    expect(px.at(0, 0)).toEqual(blue);
  });
});

describe('stack: a mask per layer', () => {
  /** Left half white, right half black. */
  const half = async () => {
    const t = await harness();
    const m = t.fromFn(8, 8, (x) => [x < 4 ? 255 : 0, x < 4 ? 255 : 0, x < 4 ? 255 : 0, 255]);
    return { t, mask: { ...m, kind: 'mask' as const } };
  };
  const red = [255, 0, 0, 255] as const;
  const blue = [0, 0, 255, 255] as const;

  it('limits the bottom, a middle, a blended and a replacing layer, inverted when asked', async () => {
    const { t, mask } = await half();
    const images = [t.solid(8, 8, [...blue]), t.solid(8, 8, [...red]), t.solid(8, 8, [0, 0, 0, 0])];
    const px = async (layers: unknown[], masks = [mask]) => {
      const p = await t.pixels((await t.run('stack', { layers }, { images, masks })).image as never);
      return [p.at(0, 0), p.at(7, 0)];
    };
    expect(await px([{ mask: 0 }])).toEqual([[...red], [...red]]);
    expect(await px([null, { mask: 0 }])).toEqual([[...red], [...blue]]);
    expect(await px([null, { mask: 0, maskInvert: true }])).toEqual([[...blue], [...red]]);
    expect(await px([null, { mask: 0, blend: 'add' }])).toEqual([[255, 0, 255, 255], [...blue]]);
    // the bottom layer alone
    expect(await px([{ mask: 0 }, { hidden: true }])).toEqual([[...blue], [0, 0, 0, 0]]);
    // replace with a see-through layer: clears where the mask is, leaves what is below elsewhere
    expect(await px([null, null, { mask: 0, blend: 'replace', opacity: 1 }])).toEqual([[0, 0, 0, 0], [...red]]);
    // no wire at that place: no mask
    expect(await px([null, { mask: 3 }])).toEqual([[...red], [...red]]);
  });

  it('multiplies with the Top mask, and can sit where a layer of another shape sits', async () => {
    const { t, mask } = await half();
    const bottom = t.solid(8, 8, [...blue]);
    const top = t.solid(8, 8, [...red]);
    const both = await t.pixels((await t.run('stack', { layers: [null, { mask: 0, maskInvert: true }] }, { images: [bottom, top], masks: [mask], topMask: mask })).image as never);
    expect([both.at(0, 0), both.at(7, 0)]).toEqual([[...blue], [...blue]]);
    // an 8 x 4 layer in the middle of an 8 x 8 frame; its mask keeps its own top half
    const wide = t.solid(8, 4, [...red]);
    const own = { ...t.fromFn(8, 4, (_x, y) => (y < 2 ? [255, 255, 255, 255] : [0, 0, 0, 255])), kind: 'mask' as const };
    const p = await t.pixels((await t.run('stack', { layers: [null, { mask: 0, maskFit: true }] }, { images: [bottom, wide], masks: [own] })).image as never);
    expect([p.at(0, 2), p.at(0, 3), p.at(0, 4), p.at(0, 5)]).toEqual([[...red], [...red], [...blue], [...blue]]);
  });
});

describe('stack: groups', () => {
  it('a group of layers of different sizes looks as before, and again when ungrouped', async () => {
    const { addNode, connect, createGraph } = await import('../../graph');
    const { groupRows, readRows, ungroup } = await import('../../lib/layer-rows');
    const t = await harness();
    let g = createGraph('t');
    g.project = { ...g.project, width: 24, height: 16 };
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const n = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
      g = n.graph;
      return n.node.id;
    };
    const root = add('stack', { opacity: 0.5 });
    const layer = (node: string, port = 'out') => (g = connect(g, t.registry, { node, port }, { node: root, port: 'images' }));
    layer(add(t.source(t.solid(8, 16, [0, 0, 255, 255]))));
    // smaller than the frame, then a color that has no size of its own
    layer(add(t.source(t.solid(8, 4, [0, 255, 0, 255]))));
    const color = add('color', { color: [1, 0, 0, 1] });
    const tr = add('transform', { scale: 0.5 });
    g = connect(g, t.registry, { node: color, port: 'color' }, { node: tr, port: 'image' });
    layer(tr, 'image');
    const shot = async () => {
      const img = (await t.evalGraph(g, root)) as { width: number; height: number };
      return { size: [img.width, img.height], data: Array.from((await t.pixels(img as never)).data) };
    };
    const before = await shot();
    const keys = readRows(g, t.registry, root).map((r) => r.key);
    const made = groupRows(g, t.registry, root, [keys[1], keys[2]]);
    g = made.graph;
    const grouped = await shot();
    expect(grouped.size).toEqual(before.size);
    // (8-bit rounding: two half layers put together first, then over the bottom)
    expect(Math.max(...grouped.data.map((v, i) => Math.abs(v - before.data[i])))).toBeLessThanOrEqual(1);
    g = ungroup(g, t.registry, root, made.key);
    expect(await shot()).toEqual(before);
  });
});
