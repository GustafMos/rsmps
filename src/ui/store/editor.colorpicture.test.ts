import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry, canConnect } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph, disconnect } = await import('../../engine/graph');
const { makeGroup, exposeParam } = await import('../../engine/group');
const { chipFor, wayMenuItems } = await import('../graph/wireChipModel');
const { changeChip } = await import('../graph/wireStates');
const { slotPerPixel } = await import('../lib/colorSlot');
import type { Edge, GraphDoc } from '../../engine/types';
import type { Io } from '../../io/api';

/** A picture or mask wired by a person into a color: per pixel where the setting can, else through a real Average Color node. */

const registry = new Registry();
registerBuiltins(registry);

const newEditor = () => new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, capabilities: () => new Set() } as unknown as Io);

/** A picture (Noise), a mask (Polygon Mask), and the target nodes. */
function setup(...targets: [string, Record<string, unknown>?][]) {
  const ed = newEditor();
  let g = createGraph('t');
  const add = (type: string, params?: Record<string, unknown>) => {
    const a = addNode(g, registry, type, { x: 0, y: 0 }, params);
    g = a.graph;
    return a.node.id;
  };
  const pic = { node: add('noise'), port: 'image' };
  const mask = { node: add('polygon-mask'), port: 'mask' };
  const ids = targets.map(([type, params]) => add(type, params));
  ed.loadGraph(g);
  return { ed, pic, mask, ids };
}
const edges = (ed: InstanceType<typeof Editor>) => ed.state.level.edges;
const into = (ed: InstanceType<typeof Editor>, node: string, port: string) => edges(ed).find((e) => e.to.node === node && e.to.port === port)!;
const averages = (ed: InstanceType<typeof Editor>) => ed.state.level.nodes.filter((n) => n.type === 'average-color');
const said = (ed: InstanceType<typeof Editor>) => ed.state.toasts.map((t) => t.text);

describe('a picture wired by hand into a color setting that can read it pixel by pixel', () => {
  it('saves "per pixel" on the wire: a picture and a mask, old and newly per-pixel settings', () => {
    const { ed, pic, mask, ids } = setup(['clouds'], ['tint']);
    expect(ed.connect(pic, { node: ids[0], port: 'skyTop' })).toBe(true);
    expect(into(ed, ids[0], 'skyTop').convert).toBe('picture-pixels');
    ed.connect(mask, { node: ids[0], port: 'skyHorizon' });
    expect(into(ed, ids[0], 'skyHorizon').convert).toBe('mask-pixels');
    ed.connect(pic, { node: ids[1], port: 'color' });
    expect(into(ed, ids[1], 'color').convert).toBe('picture-pixels');
    expect(averages(ed)).toHaveLength(0);
    expect(said(ed)).toEqual([]);
  });

  it('a node added from a wire pulled out of the setting does the same', () => {
    const { ed, ids } = setup(['clouds']);
    const id = ed.addNodeAt('noise', { x: -300, y: 0 }, { side: 'in', node: ids[0], port: 'skyTop', type: 'color' })!;
    expect(into(ed, ids[0], 'skyTop').from.node).toBe(id);
    expect(into(ed, ids[0], 'skyTop').convert).toBe('picture-pixels');
  });

  it('a node added from a picture wire into a one-color setting gets the Average Color', () => {
    const { ed, pic } = setup();
    const before = ed.state.graph.nodes.length;
    const id = ed.addNodeAt('mix-color', { x: 300, y: 0 }, { side: 'out', node: pic.node, port: pic.port, type: 'image' })!;
    expect(into(ed, id, 'a').from.node).toBe(averages(ed)[0].id);
    ed.undo();
    expect(ed.state.graph.nodes).toHaveLength(before);
  });
});

describe('a picture wired by hand into a color that takes one color', () => {
  it('puts an Average Color between with real wires, says so, and one undo removes both', () => {
    const { ed, pic, ids } = setup(['mix-color']);
    const before = ed.state.graph;
    expect(ed.connect(pic, { node: ids[0], port: 'a' })).toBe(true);
    const [avg] = averages(ed);
    expect(edges(ed).map((e) => [e.from.node, e.from.port, e.to.node, e.to.port])).toEqual([
      [pic.node, 'image', avg.id, 'image'],
      [avg.id, 'color', ids[0], 'a'],
    ]);
    expect(said(ed)).toEqual(['Average Color added: this setting takes one color.']);
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.id)).toEqual(before.nodes.map((n) => n.id));
    expect(edges(ed)).toHaveLength(0);
  });

  it('uses the Average Color the picture already feeds, and a mask gets one too', () => {
    const { ed, pic, mask, ids } = setup(['mix-color'], ['separate-color']);
    ed.connect(pic, { node: ids[0], port: 'a' });
    ed.connect(pic, { node: ids[0], port: 'b' });
    ed.connect(pic, { node: ids[1], port: 'color' });
    expect(averages(ed)).toHaveLength(1);
    expect(edges(ed)).toHaveLength(4);
    ed.connect(mask, { node: ids[0], port: 'a' });
    expect(averages(ed)).toHaveLength(2);
    expect(into(ed, ids[0], 'a').from.node).toBe(averages(ed)[1].id);
  });

  it('a moved wire keeps what it had, and gets the node when it lands on a one-color slot', () => {
    const { ed, pic, ids } = setup(['wave-lines'], ['mix-color']);
    const [waves, mix] = ids;
    // a saved wire has no `convert` (it averages on this setting)
    ed.loadGraph(connect(ed.state.graph, registry, pic, { node: waves, port: 'lineColor' }));
    const move = (to: Edge['to']) => {
      const old = edges(ed).find((e) => e.to.node === waves || e.to.node === mix || e.to.port === 'color')!;
      ed.editLevel((g: GraphDoc) => ed.pinPort(ed.connectSlot(disconnect(g, old.id), pic, to, undefined, old), to));
    };
    move({ node: waves, port: 'background' });
    expect(into(ed, waves, 'background').convert).toBeUndefined();
    ed.editLevel((g) => ({ ...g, edges: g.edges.map((e) => ({ ...e, convert: 'average-color' })) }));
    move({ node: waves, port: 'lineColor' });
    expect(into(ed, waves, 'lineColor').convert).toBe('average-color');
    move({ node: mix, port: 'a' });
    expect(averages(ed)).toHaveLength(1);
    expect(into(ed, mix, 'a').from.node).toBe(averages(ed)[0].id);
    expect(edges(ed)).toHaveLength(2);
    ed.undo();
    expect(into(ed, waves, 'lineColor').convert).toBe('average-color');
    expect(averages(ed)).toHaveLength(0);
  });

  it('a group input counts as what it feeds inside', () => {
    const { ed, pic, ids } = setup(['wave-lines'], ['mix-color']);
    let g = connect(ed.state.graph, registry, pic, { node: ids[0], port: 'lineColor' });
    const made = makeGroup(g, registry, [ids[0]]);
    g = exposeParam(made.graph, made.group.id, ids[0], 'background', registry);
    const x = (g.nodes.find((n) => n.id === made.group.id)!.params.exposed as { id: string }[])[0].id;
    expect(slotPerPixel(g, registry, { node: made.group.id, port: x })).toBeTruthy();
    ed.loadGraph(g);
    ed.connect(pic, { node: made.group.id, port: x });
    expect(into(ed, made.group.id, x).convert).toBe('picture-pixels');
    expect(averages(ed)).toHaveLength(0);
  });
});

describe('every color setting of every node', () => {
  const slots: [string, string][] = [];
  for (const def of registry.list()) {
    for (const [k, p] of Object.entries(def.params as Record<string, { type: string }>)) if (p.type === 'color' && !(k in def.inputs)) slots.push([def.id, k]);
    for (const [k, i] of Object.entries(def.inputs as Record<string, { type: string }>)) if (i.type === 'color') slots.push([def.id, k]);
  }

  it('reads a hand-made picture wire pixel by pixel, or gets an Average Color in front', () => {
    expect(canConnect('image', 'color')).toBe(true);
    expect(slots.length).toBeGreaterThan(100);
    const wrong: string[] = [];
    let pixels = 0;
    let averaged = 0;
    for (const [type, port] of slots) {
      const { ed, pic, ids } = setup([type]);
      const to = { node: ids[0], port };
      if (!ed.connect(pic, to)) {
        wrong.push(`${type}.${port}: refused`);
        continue;
      }
      const e = into(ed, ids[0], port);
      const def = registry.get(type)!;
      const flag = (def.params[port] as { perPixel?: unknown } | undefined)?.perPixel;
      if (flag) {
        pixels++;
        if (e.from.node !== pic.node || e.convert !== 'picture-pixels') wrong.push(`${type}.${port}: not per pixel`);
      } else {
        averaged++;
        if (averages(ed).length !== 1 || e.from.node !== averages(ed)[0].id || e.convert !== undefined) wrong.push(`${type}.${port}: no Average Color`);
      }
    }
    expect(wrong).toEqual([]);
    expect(pixels).toBeGreaterThan(80);
    expect(averaged).toBeGreaterThan(20);
  });
});

describe('the wire chip', () => {
  const labels = (info: ReturnType<typeof chipFor>) => wayMenuItems(info!, 'e', { x: 0, y: 0 }, { setWay: () => {}, insertNode: () => {}, titleOf: () => undefined }).map((i) => [(i as { label: string }).label.split(':')[0], i.checked]);

  it('offers per pixel and average; the old way shows only on wires that use it', () => {
    expect(labels(chipFor('image', 'color', 'picture-pixels', 'new'))).toEqual([['per pixel', true], ['average color', false]]);
    expect(chipFor('image', 'color', undefined, 'new')!.chip).toBe('average color');
    expect(labels(chipFor('image', 'color', undefined, 'new'))).toEqual([['average color', true], ['per pixel', false], ['average color', false]]);
    expect(chipFor('mask', 'color', undefined, true)!.chip).toBe('picture → colors');
    expect(labels(chipFor('image', 'color', 'average-color', false))).toEqual([['average color', true]]);
  });

  it('writes the way it is picked, and the default as nothing', () => {
    const set = vi.fn();
    const items = wayMenuItems(chipFor('image', 'color', undefined, 'new')!, 'e', { x: 0, y: 0 }, { setWay: set, insertNode: () => {}, titleOf: () => undefined });
    items[1].onClick!();
    items[0].onClick!();
    expect(set.mock.calls).toEqual([['e', 'picture-pixels'], ['e', undefined]]);
  });

  it('says what a new wire will do while dragging', () => {
    expect(changeChip('image', 'color', true)).toBe('per pixel');
    expect(changeChip('mask', 'color', false)).toBe('average color');
  });
});
