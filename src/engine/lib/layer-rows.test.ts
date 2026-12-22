import { describe, expect, it } from 'vitest';
import { illegalCycleNodes } from '../cycles';
import { Registry } from '../define';
import { addNode, connect, createGraph, disconnect, validateGraph, wiresInto } from '../graph';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';
import type { GraphDoc, ImageValue } from '../types';
import { addEffect, addLayer, addToGroup, arrangeRows, duplicateRow, readRows, removeRow, removeRowMask, setRow, setRowMask, ungroup, ungroupError, groupRows, wireRowMask } from './layer-rows';
import { reconcileStackLayers, readLayers } from './stack-layers';

const registry = new Registry();
registerBuiltins(registry);

const stack = (params: Record<string, unknown> = {}) => addNode(createGraph('t'), registry, 'stack', { x: 900, y: 0 }, params);
const node = (g: GraphDoc, id: string) => g.nodes.find((n) => n.id === id)!;
const keys = (g: GraphDoc, root: string) => readRows(g, registry, root).map((r) => r.key);
const kinds = (g: GraphDoc, root: string) => readRows(g, registry, root).map((r) => r.kind[0]).join('');

/** A root Stack with `n` noise layers. */
function setup(n: number, params: Record<string, unknown> = {}) {
  const st = stack(params);
  const root = st.node.id;
  let g = st.graph;
  const k: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = addLayer(g, registry, root, 'noise');
    g = a.graph;
    k.push(a.key);
  }
  return { g, root, k };
}

/** Everything but the ids and order of the wires. */
const shape = (g: GraphDoc) => ({
  nodes: g.nodes,
  wires: g.edges.map((e) => `${e.from.node}:${e.from.port}>${e.to.node}:${e.to.port}:${e.to.port === 'images' ? wiresInto(g, e.to.node, 'images').indexOf(e) : 0}`).sort(),
});

const sound = (g: GraphDoc) => {
  expect(validateGraph(g, registry)).toEqual([]);
  expect([...illegalCycleNodes(g, registry)]).toEqual([]);
  expect(new Set(g.edges.map((e) => e.id)).size).toBe(g.edges.length);
};

describe('layer rows', () => {
  it('reads plain wires, bottom first, with resolved opacity', () => {
    const { g, root, k } = setup(3, { opacity: 0.5 });
    const rows = readRows(g, registry, root);
    expect(rows.map((r) => r.key)).toEqual(k);
    expect(rows.map((r) => [r.kind, r.stack, r.wire, r.settings.opacity])).toEqual([['layer', root, 0, 1], ['layer', root, 1, 0.5], ['layer', root, 2, 0.5]]);
  });

  it('the same source used twice gets two keys that survive a move', () => {
    const { g, root, k } = setup(2);
    const src = readRows(g, registry, root)[0].node;
    let h = addNode(g, registry, 'invert').graph;
    const inv = h.nodes[h.nodes.length - 1].id;
    h = connect(h, registry, { node: src, port: 'image' }, { node: inv, port: 'image' });
    h = { ...h, edges: [...h.edges, { id: 'zz', from: { node: src, port: 'image' }, to: { node: root, port: 'images' } }] };
    expect(keys(h, root)).toEqual([k[0], k[1], `${k[0]}#2`]);
    const moved = arrangeRows(h, registry, root, [`${k[0]}#2`, k[1], k[0]]);
    expect(keys(moved, root)).toEqual([`${k[0]}#2`, k[1], k[0]]);
  });

  it('adds layers above a row, and effects as a below stack feeding the upper one twice', () => {
    const { g, root, k } = setup(2);
    const mid = addLayer(g, registry, root, 'noise', { above: k[0], label: 'Mid' });
    expect(keys(mid.graph, root)).toEqual([k[0], mid.key, k[1]]);
    expect(node(mid.graph, mid.nodeId).label).toBe('Mid');
    const fx = addEffect(mid.graph, registry, root, 'invert');
    sound(fx.graph);
    const rows = readRows(fx.graph, registry, root);
    expect(rows.map((r) => r.key)).toEqual([k[0], mid.key, k[1], fx.key]);
    const e = rows[3];
    expect([e.kind, e.stack, e.wire, e.chain, e.settings]).toEqual(['effect', root, 1, [fx.nodeId], { blend: 'replace', opacity: 1 }]);
    expect(rows[0].stack).toBe(e.below);
    expect(node(fx.graph, e.below!).label).toBe('Below Invert');
    expect(wiresInto(fx.graph, root, 'images').map((w) => w.from.node)).toEqual([e.below, fx.nodeId]);
    // no two new nodes on top of each other
    const spots = fx.graph.nodes.map((n) => `${n.x},${n.y}`);
    expect(new Set(spots).size).toBe(spots.length);
    expect(() => addEffect(g, registry, root, 'media-in')).toThrow(/picture input/);
    const empty = stack();
    expect(() => addEffect(empty.graph, registry, empty.node.id, 'invert')).toThrow(/Add a layer first/);
  });

  it('a chain of two nodes is one effect row', () => {
    const { g, root } = setup(1);
    const fx = addEffect(g, registry, root, 'invert');
    const second = addNode(fx.graph, registry, 'blur');
    let h = second.graph;
    const wire = wiresInto(h, root, 'images')[1];
    h = { ...h, edges: h.edges.map((e) => (e.id === wire.id ? { ...e, from: { node: second.node.id, port: 'image' } } : e)) };
    h = connect(h, registry, { node: fx.nodeId, port: 'image' }, { node: second.node.id, port: 'image' });
    const rows = readRows(h, registry, root);
    expect(rows.map((r) => r.kind)).toEqual(['layer', 'effect']);
    expect([rows[1].node, rows[1].chain]).toEqual([second.node.id, [fx.nodeId, second.node.id]]);
    const gone = removeRow(h, registry, root, rows[1].key, { deleteNodes: true });
    expect(gone.nodes.map((n) => n.id).sort()).toEqual(g.nodes.map((n) => n.id).sort());
  });

  it('a tapped below stack (another consumer) falls back to plain rows', () => {
    const { g, root } = setup(2);
    const fx = addEffect(g, registry, root, 'invert');
    const below = readRows(fx.graph, registry, root)[2].below!;
    const tap = addNode(fx.graph, registry, 'blur');
    const h = connect(tap.graph, registry, { node: below, port: 'image' }, { node: tap.node.id, port: 'image' });
    expect(readRows(h, registry, root).map((r) => [r.kind, r.node])).toEqual([['layer', below], ['layer', fx.nodeId]]);
  });

  it('two nested effects; a layer moved below an effect and back leaves the graph as it was', () => {
    const { g, root, k } = setup(3);
    const one = addEffect(g, registry, root, 'invert', { above: k[0] });
    const two = addEffect(one.graph, registry, root, 'blur', { above: k[1] });
    const start = two.graph;
    sound(start);
    expect(keys(start, root)).toEqual([k[0], one.key, k[1], two.key, k[2]]);
    expect(kinds(start, root)).toBe('lelel');
    const rows = readRows(start, registry, root);
    expect(wiresInto(start, rows[3].below!, 'images').map((e) => e.from.node)).toEqual([rows[1].below, one.nodeId, rows[2].node]);
    const down = arrangeRows(start, registry, root, [k[0], k[2], one.key, k[1], two.key]);
    sound(down);
    expect(keys(down, root)).toEqual([k[0], k[2], one.key, k[1], two.key]);
    expect(reconcileStackLayers(start, down)).toEqual(down);
    const back = arrangeRows(down, registry, root, keys(start, root));
    expect(shape(back)).toEqual(shape(start));
    expect(arrangeRows(start, registry, root, keys(start, root))).toBe(start);
    expect(() => arrangeRows(start, registry, root, [k[0]])).toThrow();
  });

  it('moves an effect past layers; at the bottom it stops above the lowest layer', () => {
    const { g, root, k } = setup(3);
    const fx = addEffect(g, registry, root, 'invert');
    const moved = arrangeRows(fx.graph, registry, root, [k[0], fx.key, k[1], k[2]]);
    sound(moved);
    expect(kinds(moved, root)).toBe('lell');
    expect(readRows(moved, registry, root)[1].settings.blend).toBe('replace');
    expect(arrangeRows(moved, registry, root, [fx.key, k[0], k[1], k[2]])).toBe(moved);
    const bottom = arrangeRows(fx.graph, registry, root, [fx.key, k[1], k[0], k[2]]);
    expect(keys(bottom, root)).toEqual([k[1], fx.key, k[0], k[2]]);
  });

  it('settings travel with their row; opacity is written when the stacks differ', () => {
    let { g, root, k } = setup(3);
    g = setRow(g, registry, root, k[2], { blend: 'multiply', hidden: true });
    const fx = addEffect(g, registry, root, 'invert', { above: k[1] });
    const moved = arrangeRows(fx.graph, registry, root, [k[0], k[2], fx.key, k[1]]);
    const rows = readRows(moved, registry, root);
    expect(rows[1].settings).toEqual({ blend: 'multiply', hidden: true, opacity: 1 });
    expect(rows[2].settings).toEqual({ blend: 'replace', opacity: 1 });
    expect(reconcileStackLayers(fx.graph, moved)).toBe(moved);
    const half = { ...fx.graph, nodes: fx.graph.nodes.map((n) => (n.id === root ? { ...n, params: { ...n.params, opacity: 0.5 } } : n)) };
    const down = arrangeRows(half, registry, root, [k[0], k[2], fx.key, k[1]]);
    // k[2] leaves the root (0.5) for the below stack (1), k[1] goes the other way
    expect(readRows(down, registry, root).map((r) => r.settings.opacity)).toEqual([1, 0.5, 0.5, 1]);
  });

  it('wires that change while the settings stay equal survive the editor reconcile', () => {
    let { g, root, k } = setup(3);
    g = setRow(g, registry, root, k[1], { opacity: 0.3 });
    g = setRow(g, registry, root, k[2], { opacity: 0.3 });
    const next = arrangeRows(g, registry, root, [k[2], k[1], k[0]]);
    expect(reconcileStackLayers(g, next)).toBe(next);
    expect(readLayers(node(next, root).params.layers)).toEqual([{ opacity: 0.3 }, { opacity: 0.3 }]);
    const gone = removeRow(g, registry, root, k[0], { deleteNodes: false });
    expect(reconcileStackLayers(g, gone)).toBe(gone);
    expect(readRows(gone, registry, root).map((r) => r.settings.opacity)).toEqual([0.3, 0.3]);
  });

  it('removes a layer (its source only if asked and unused) and an effect', () => {
    const { g, root, k } = setup(2);
    const src = readRows(g, registry, root)[1].node;
    expect(removeRow(g, registry, root, k[1], { deleteNodes: false }).nodes.some((n) => n.id === src)).toBe(true);
    expect(removeRow(g, registry, root, k[1], { deleteNodes: true }).nodes.some((n) => n.id === src)).toBe(false);
    const used = addNode(g, registry, 'invert');
    const h = connect(used.graph, registry, { node: src, port: 'image' }, { node: used.node.id, port: 'image' });
    expect(removeRow(h, registry, root, k[1], { deleteNodes: true }).nodes.some((n) => n.id === src)).toBe(true);
    const fx = addEffect(g, registry, root, 'invert', { above: k[0] });
    const gone = removeRow(fx.graph, registry, root, fx.key, { deleteNodes: false });
    sound(gone);
    expect(shape(gone).nodes.map((n) => n.id).sort()).toEqual(g.nodes.map((n) => n.id).sort());
    expect(keys(gone, root)).toEqual(k);
    // removing the only layer under an effect lifts the effect over the next one
    expect(kinds(removeRow(fx.graph, registry, root, k[0], { deleteNodes: true }), root)).toBe('le');
  });

  it('duplicates a layer and an effect, just above', () => {
    let { g, root, k } = setup(2);
    g = setRow(g, registry, root, k[0], { blend: 'screen' });
    const d = duplicateRow(g, registry, root, k[0]);
    sound(d.graph);
    expect(keys(d.graph, root)).toEqual([k[0], d.key, k[1]]);
    expect(readRows(d.graph, registry, root)[1].settings.blend).toBe('screen');
    expect(node(d.graph, d.nodeId).params).toEqual(node(g, readRows(g, registry, root)[0].node).params);
    const fx = addEffect(d.graph, registry, root, 'blur', { params: { radius: 7 } });
    const two = duplicateRow(fx.graph, registry, root, fx.key);
    sound(two.graph);
    expect(keys(two.graph, root)).toEqual([k[0], d.key, k[1], fx.key, two.key]);
    expect(kinds(two.graph, root)).toBe('lllee');
    const rows = readRows(two.graph, registry, root);
    expect(rows[4].below).not.toBe(rows[3].below);
    expect(node(two.graph, two.nodeId).params.radius).toBe(7);
  });

  it('200 random operations never make a loop and the list follows the asked order', () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    let { g, root } = setup(2, { opacity: 0.8 });
    for (let step = 0; step < 200; step++) {
      const rows = readRows(g, registry, root);
      const ks = rows.map((r) => r.key);
      const pick = ks[rnd(ks.length)];
      const op = ks.length === 0 ? 0 : ks.length > 9 ? 3 + rnd(2) : rnd(6);
      const before = g;
      let want: string[] | null = null;
      const at = ks.indexOf(pick) + 1;
      if (op === 0 || (op === 1 && !rows.some((r) => r.kind === 'layer'))) {
        const a = addLayer(g, registry, root, 'noise', { above: pick });
        g = a.graph;
        want = pick ? [...ks.slice(0, at), a.key, ...ks.slice(at)] : [a.key];
      } else if (op === 1) {
        const a = addEffect(g, registry, root, 'invert', { above: pick });
        g = a.graph;
        want = [...ks.slice(0, at), a.key, ...ks.slice(at)];
      } else if (op === 2) {
        const a = duplicateRow(g, registry, root, pick);
        g = a.graph;
        want = [...ks.slice(0, at), a.key, ...ks.slice(at)];
      } else if (op === 3) {
        g = removeRow(g, registry, root, pick, { deleteNodes: rnd(2) === 0 });
        want = ks.filter((x) => x !== pick);
      } else if (op === 4) {
        const order = ks.map((x) => [rnd(1000), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
        g = arrangeRows(g, registry, root, order);
        want = order;
      } else g = setRow(g, registry, root, pick, { opacity: rnd(10) / 10, hidden: rnd(2) === 0 });
      sound(g);
      expect(reconcileStackLayers(before, g)).toBe(g);
      const now = readRows(g, registry, root);
      if (want) {
        const layer = new Set(now.filter((r) => r.kind === 'layer').map((r) => r.key));
        const i = want.findIndex((x) => layer.has(x));
        if (i > 0) want = [want[i], ...want.slice(0, i), ...want.slice(i + 1)];
        expect(now.map((r) => r.key)).toEqual(want);
        // every row keeps what was set on it
        for (const r of now) {
          const was = rows.find((x) => x.key === r.key);
          if (was) expect([r.kind, r.settings.blend, r.settings.hidden]).toEqual([was.kind, was.settings.blend, was.settings.hidden]);
        }
      }
    }
  });
});

describe('layer rows on the GPU', () => {
  it('Replace: 1 is the layer, 0 what is below, 0.5 halfway, alpha too; past the layer is see-through', async () => {
    const t = await harness();
    const images = [t.solid(8, 8, [0, 0, 255, 255]), t.solid(8, 8, [255, 0, 0, 0])];
    const at = async (opacity: number, imgs: ImageValue[] = images, x = 4, y = 4) =>
      (await t.pixels((await t.run('stack', { layers: [null, { blend: 'replace', opacity }] }, { images: imgs })).image as never)).at(x, y);
    expect((await at(1))[3]).toBe(0);
    expect(await at(0)).toEqual([0, 0, 255, 255]);
    expect(Math.abs((await at(0.5))[3] - 128)).toBeLessThanOrEqual(1);
    const solid = [images[0], t.solid(16, 8, [255, 0, 0, 255])];
    expect(await at(1, solid)).toEqual([255, 0, 0, 255]);
    expect((await at(1, solid, 4, 0))[3]).toBe(0);
    const half = await at(0.5, solid);
    expect(Math.abs(half[0] - 128)).toBeLessThanOrEqual(1);
    expect(half[3]).toBe(255);
  });

  it('an effect layer over two layers renders the same as the effect on a plain Stack of the two', async () => {
    const t = await harness();
    const a = t.solid(8, 8, [200, 100, 50, 255]);
    const b = t.fromFn(8, 8, (x) => [0, 255, 0, x < 4 ? 160 : 0]);
    let g = createGraph('t');
    const add = (type: string) => {
      const n = addNode(g, t.registry, type);
      g = n.graph;
      return n.node.id;
    };
    const srcA = t.source(a);
    const srcB = t.source(b);
    const root = add('stack');
    for (const s of [srcA, srcB]) {
      const node = add(s);
      g = connect(g, t.registry, { node, port: 'out' }, { node: root, port: 'images' });
    }
    const plain = add('invert');
    g = connect(g, t.registry, { node: root, port: 'image' }, { node: plain, port: 'image' });
    const want = await t.pixels((await t.evalGraph(g, plain)) as never);
    g = { ...g, nodes: g.nodes.filter((n) => n.id !== plain), edges: g.edges.filter((e) => e.to.node !== plain) };
    const fx = addEffect(g, t.registry, root, 'invert');
    expect(readRows(fx.graph, t.registry, root).map((r) => r.kind)).toEqual(['layer', 'layer', 'effect']);
    const got = await t.pixels((await t.evalGraph(fx.graph, root)) as never);
    expect(Array.from(got.data)).toEqual(Array.from(want.data));
  });
});

/** Per row, bottom first: the mask node's type (or -). */
const masked = (g: GraphDoc, root: string) => readRows(g, registry, root).map((r) => (r.mask ? node(g, r.mask.node).type : '-'));
const maskWires = (g: GraphDoc) => g.edges.filter((e) => e.to.port === 'masks').length;

describe('layer masks', () => {
  it('a mask goes with its row: reorder, into and out of an effect, duplicate, delete', () => {
    const { g, root, k } = setup(3);
    let h = setRowMask(g, registry, root, k[1], 'shape-mask').graph;
    h = setRowMask(h, registry, root, k[2], 'key-luma').graph;
    sound(h);
    expect(masked(h, root)).toEqual(['-', 'shape-mask', 'key-luma']);
    const rows = readRows(h, registry, root);
    // the picture mask reads its own layer and sits where the layer sits; the shape is over the frame
    expect(wiresInto(h, rows[2].mask!.node, 'image').map((e) => e.from.node)).toEqual([rows[2].node]);
    expect(rows.map((r) => r.settings.maskFit)).toEqual([undefined, undefined, true]);
    const swapped = arrangeRows(h, registry, root, [k[2], k[0], k[1]]);
    expect(masked(swapped, root)).toEqual(['key-luma', '-', 'shape-mask']);
    expect(reconcileStackLayers(h, swapped)).toBe(swapped);
    const fx = addEffect(h, registry, root, 'invert', { above: k[1] });
    sound(fx.graph);
    expect(masked(fx.graph, root)).toEqual(['-', 'shape-mask', '-', 'key-luma']);
    const down = arrangeRows(fx.graph, registry, root, [k[0], k[2], k[1], fx.key]);
    sound(down);
    expect(masked(down, root)).toEqual(['-', 'key-luma', 'shape-mask', '-']);
    const two = duplicateRow(h, registry, root, k[2]);
    sound(two.graph);
    const r = readRows(two.graph, registry, root);
    expect(masked(two.graph, root)).toEqual(['-', 'shape-mask', 'key-luma', 'key-luma']);
    expect(r[3].mask!.node).not.toBe(r[2].mask!.node);
    expect(wiresInto(two.graph, r[3].mask!.node, 'image').map((e) => e.from.node)).toEqual([r[3].node]);
    const gone = removeRow(h, registry, root, k[2], { deleteNodes: true });
    expect(gone.nodes.length).toBe(h.nodes.length - 2);
    expect(maskWires(gone)).toBe(1);
    const kept = removeRow(h, registry, root, k[2], { deleteNodes: false });
    expect(kept.nodes.length).toBe(h.nodes.length);
    expect(maskWires(kept)).toBe(1);
  });

  it('an effect takes a picture mask from what is below it and stays an effect', () => {
    const { g, root } = setup(1);
    const fx = addEffect(g, registry, root, 'invert');
    const made = setRowMask(fx.graph, registry, root, fx.key, 'key-luma');
    sound(made.graph);
    const rows = readRows(made.graph, registry, root);
    expect(rows.map((r) => r.kind)).toEqual(['layer', 'effect']);
    expect(wiresInto(made.graph, made.nodeId, 'image').map((e) => e.from.node)).toEqual([rows[1].below]);
    const two = duplicateRow(made.graph, registry, root, fx.key);
    sound(two.graph);
    const r = readRows(two.graph, registry, root);
    expect(r.map((x) => x.kind)).toEqual(['layer', 'effect', 'effect']);
    expect(wiresInto(two.graph, r[2].mask!.node, 'image').map((e) => e.from.node)).toEqual([r[2].below]);
    const gone = removeRow(made.graph, registry, root, fx.key, { deleteNodes: true });
    expect(gone.nodes.map((n) => n.id).sort()).toEqual(g.nodes.map((n) => n.id).sort());
  });

  it('replace, invert and remove; an old mask node goes only if nothing else uses it', () => {
    const { g, root, k } = setup(2);
    const one = setRowMask(g, registry, root, k[1], 'shape-mask');
    let h = setRow(one.graph, registry, root, k[1], { maskInvert: true });
    expect(readRows(h, registry, root)[1].mask!.invert).toBe(true);
    const other = setRowMask(h, registry, root, k[1], 'gradient-mask');
    expect(masked(other.graph, root)).toEqual(['-', 'gradient-mask']);
    expect(other.graph.nodes.some((n) => n.id === one.nodeId)).toBe(false);
    expect(readRows(other.graph, registry, root)[1].mask!.invert).toBe(false);
    h = wireRowMask(other.graph, registry, root, k[0], { node: other.nodeId, port: 'mask' });
    const off = removeRowMask(h, registry, root, k[1]);
    expect(off.nodes.some((n) => n.id === other.nodeId)).toBe(true);
    expect(masked(off, root)).toEqual(['gradient-mask', '-']);
    expect(removeRowMask(off, registry, root, k[0]).nodes.some((n) => n.id === other.nodeId)).toBe(false);
  });

  it('wires changed by hand: a new mask goes to the top layer without one, one layer gone takes its mask wire', () => {
    const { g, root, k } = setup(3);
    const made = addNode(g, registry, 'shape-mask');
    const wire = (h: GraphDoc, from: string) => reconcileStackLayers(h, connect(h, registry, { node: from, port: 'mask' }, { node: root, port: 'masks' }));
    let h = wire(made.graph, made.node.id);
    expect(masked(h, root)).toEqual(['-', '-', 'shape-mask']);
    const second = addNode(h, registry, 'gradient-mask');
    h = wire(second.graph, second.node.id);
    expect(masked(h, root)).toEqual(['-', 'gradient-mask', 'shape-mask']);
    // the first mask wire pulled out: the other keeps its layer
    const first = wiresInto(h, root, 'masks')[0].id;
    expect(masked(reconcileStackLayers(h, disconnect(h, first)), root)).toEqual(['-', 'gradient-mask', '-']);
    // the top layer's wire pulled out: its mask wire goes too
    const top = readRows(h, registry, root)[2];
    const cut = reconcileStackLayers(h, disconnect(h, top.edge));
    expect(masked(cut, root)).toEqual(['-', 'gradient-mask']);
    expect(maskWires(cut)).toBe(1);
    expect(k.length).toBe(3);
    // no layer free: the wire stays, unowned
    let full = h;
    for (const type of ['shape-mask', 'shape-mask']) {
      const n = addNode(full, registry, type);
      full = wire(n.graph, n.node.id);
    }
    expect(maskWires(full)).toBe(4);
    expect(readRows(full, registry, root).every((r) => r.mask)).toBe(true);
    const moved = arrangeRows(full, registry, root, keys(full, root).reverse());
    expect(maskWires(moved)).toBe(4);
  });
});

/** What a list looks like, its groups too: kind, source (a group as its own list), settings and mask. */
type Seen = [string, unknown, unknown, string | null];
const picture = (g: GraphDoc, root: string): Seen[] =>
  readRows(g, registry, root).map((r) => {
    const { mask: _at, ...set } = r.settings;
    return [r.kind, node(g, r.node).type === 'stack' ? picture(g, r.node) : r.node, set, r.mask?.node ?? null];
  });
const sizedFrom = (g: GraphDoc, id: string) => wiresInto(g, id, 'sizeFrom').map((e) => e.from.node);

describe('groups', () => {
  it('group and ungroup give the same rows back, masks and settings with them', () => {
    for (const opacity of [1, 0.5]) {
      let { g, root, k } = setup(4, { opacity });
      g = setRow(g, registry, root, k[2], { blend: 'multiply' });
      g = setRowMask(g, registry, root, k[1], 'shape-mask').graph;
      const made = groupRows(g, registry, root, [k[2], k[1]]);
      sound(made.graph);
      const rows = readRows(made.graph, registry, root);
      expect(rows.map((r) => r.node)).toEqual([rows[0].node, made.nodeId, rows[2].node]);
      // Upper opacity is not applied a second time to the group itself
      expect(rows[1].settings.opacity).toBe(1);
      expect(node(made.graph, made.nodeId).label).toBe('Group');
      expect(readRows(made.graph, registry, made.nodeId).map((r) => r.settings.opacity)).toEqual([opacity, opacity]);
      expect(masked(made.graph, made.nodeId)).toEqual(['shape-mask', '-']);
      expect(sizedFrom(made.graph, made.nodeId)).toEqual([rows[0].node]);
      const back = ungroup(made.graph, registry, root, made.key);
      sound(back);
      expect(picture(back, root)).toEqual(picture(g, root));
      expect(back.nodes.length).toBe(g.nodes.length);
    }
  });

  it('a group with the bottom layer is sized by its own; an effect can be in a group but not lowest', () => {
    const { g, root, k } = setup(3);
    const low = groupRows(g, registry, root, [k[0], k[1]]);
    expect(sizedFrom(low.graph, low.nodeId)).toEqual([]);
    const fx = addEffect(g, registry, root, 'invert', { above: k[1] });
    expect(() => groupRows(fx.graph, registry, root, [fx.key, k[2]])).toThrow(/lowest/);
    expect(() => groupRows(fx.graph, registry, root, [k[0], k[2]])).toThrow(/next to/);
    const made = groupRows(fx.graph, registry, root, [k[1], fx.key]);
    sound(made.graph);
    expect(kinds(made.graph, made.nodeId)).toBe('le');
    expect(kinds(made.graph, root)).toBe('lll');
    const back = ungroup(made.graph, registry, root, made.key);
    sound(back);
    expect(picture(back, root).map((r) => [r[0], r[2]])).toEqual(picture(fx.graph, root).map((r) => [r[0], r[2]]));
  });

  it('adds the row above into a group; the Top mask goes with the top layer', () => {
    const { g, root, k } = setup(3);
    const m = addNode(g, registry, 'shape-mask');
    const h = connect(m.graph, registry, { node: m.node.id, port: 'mask' }, { node: root, port: 'topMask' });
    const made = groupRows(h, registry, root, [k[0], k[1]]);
    expect(wiresInto(made.graph, root, 'topMask').length).toBe(1);
    const more = addToGroup(made.graph, registry, root, made.key, k[2]);
    sound(more.graph);
    expect(keys(more.graph, root)).toEqual([made.key]);
    expect(keys(more.graph, made.nodeId)).toEqual(k);
    expect(wiresInto(more.graph, made.nodeId, 'topMask').length).toBe(1);
    const back = ungroup(more.graph, registry, root, made.key);
    expect(keys(back, root)).toEqual(k);
    expect(wiresInto(back, root, 'topMask').length).toBe(1);
  });

  it('ungroup passes opacity and the eye on, and refuses a blend or a mask', () => {
    const { g, root, k } = setup(3);
    const made = groupRows(g, registry, root, [k[1], k[2]]);
    const dim = setRow(made.graph, registry, root, made.key, { opacity: 0.5, hidden: true });
    const back = ungroup(dim, registry, root, made.key);
    expect(readRows(back, registry, root).map((r) => [r.settings.opacity, !!r.settings.hidden])).toEqual([[1, false], [0.5, true], [0.5, true]]);
    const blended = setRow(made.graph, registry, root, made.key, { blend: 'screen' });
    expect(ungroupError(blended, registry, root, made.key)).toMatch(/Normal/);
    expect(() => ungroup(blended, registry, root, made.key)).toThrow();
    expect(ungroupError(setRowMask(made.graph, registry, root, made.key, 'shape-mask').graph, registry, root, made.key)).toMatch(/mask/);
  });

  it('the groups follow the bottom layer when it is removed or moved', () => {
    const { g, root, k } = setup(4);
    const made = groupRows(g, registry, root, [k[2], k[3]]);
    const src = readRows(made.graph, registry, root).map((r) => r.node);
    const cut = removeRow(made.graph, registry, root, k[0], { deleteNodes: true });
    sound(cut);
    expect(cut.nodes.some((n) => n.id === src[0])).toBe(false);
    expect(sizedFrom(cut, made.nodeId)).toEqual([src[1]]);
    const last = removeRow(cut, registry, root, k[1], { deleteNodes: true });
    expect(sizedFrom(last, made.nodeId)).toEqual([]);
    expect(last.nodes.some((n) => n.id === src[1])).toBe(false);
    expect(sizedFrom(arrangeRows(made.graph, registry, root, [k[1], k[0], made.key]), made.nodeId)).toEqual([src[1]]);
  });
});
