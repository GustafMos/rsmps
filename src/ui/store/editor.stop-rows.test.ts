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
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { layoutFor, STOP_ROW_H, STOPS_HEAD_H, stopsHeight } = await import('../lib/layout');
const { inputsAccepting } = await import('../lib/sockets');
const { stopWires } = await import('../lib/stopWires');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

const COLORS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1]];

/** A Gradient with 5 stops and three picture sources (a Noise node each), the first two wired into stops 1 and 3 and the third kept for later. */
function setup(wire: number[] = []) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  let g = createGraph('t');
  const grad = addNode(g, registry, 'gradient', { x: 300, y: 0 });
  g = grad.graph;
  const srcs: string[] = [];
  for (let i = 0; i < 3; i++) {
    const s = addNode(g, registry, 'noise', { x: 0, y: i * 100 });
    g = s.graph;
    srcs.push(s.node.id);
  }
  g = { ...g, nodes: g.nodes.map((n) => (n.id === grad.node.id ? { ...n, params: { ...n.params, colors: COLORS } } : n)) };
  wire.forEach((stop, i) => { g = connect(g, registry, { node: srcs[i], port: 'image' }, { node: grad.node.id, port: `stop${stop}` }); });
  ed.loadGraph(g);
  return { ed, id: grad.node.id, srcs };
}
const node = (ed: InstanceType<typeof Editor>, id: string) => ed.state.graph.nodes.find((n) => n.id === id)!;
const layout = (ed: InstanceType<typeof Editor>, id: string) => layoutFor(ed.state.graph, node(ed, id), registry.get('gradient'));
const stopPorts = (ed: InstanceType<typeof Editor>, id: string) => ed.state.graph.edges.filter((e) => e.to.node === id && /^stop\d+$/.test(e.to.port)).map((e) => `${e.from.node}>${e.to.port}`).sort();

describe('color rows with a dot on every stop', () => {
  it('the node face has one socket per stop row, 36 apart, on the left edge, and no separate picture sockets', () => {
    const { ed, id } = setup();
    const l = layout(ed, id);
    const row = l.rows.find((r) => r.kind === 'param' && r.key === 'colors');
    expect(row && row.kind === 'param' && row.stops).toEqual({ count: 5, prefix: 'stop' });
    expect(STOP_ROW_H).toBeGreaterThanOrEqual(36);
    for (let k = 1; k <= 5; k++) expect(l.sockets[`in:stop${k}`]?.x).toBe(0);
    for (let k = 1; k < 5; k++) expect(l.sockets[`in:stop${k + 1}`].y - l.sockets[`in:stop${k}`].y).toBe(STOP_ROW_H);
    expect(l.sockets['in:stop6']).toBeUndefined();
    // no io row for a stop picture
    expect(l.rows.some((r) => r.kind === 'io' && r.input && /^stop\d/.test(r.input.port))).toBe(false);
    // the block is as tall as its rows: a caption, 5 stops and the "+ add color" row
    const y0 = (row as { y: number }).y;
    expect(l.sockets['in:stop1'].y).toBe(y0 + STOPS_HEAD_H + STOP_ROW_H / 2);
    expect(stopsHeight(5)).toBe(STOPS_HEAD_H + 6 * STOP_ROW_H);
  });

  it('there is no practical limit: 20 colors give 20 dots, and a wire on a late row works', () => {
    const { ed, id, srcs } = setup();
    ed.setStopList(id, 'colors', Array.from({ length: 20 }, () => [0.5, 0.5, 0.5]));
    expect(Object.keys(layout(ed, id).sockets).filter((k) => /^in:stop\d+$/.test(k))).toHaveLength(20);
    expect(ed.connect({ node: srcs[0], port: 'image' }, { node: id, port: 'stop17' })).toBe(true);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop17`]);
  });

  it('a picture or a color can be wired to a row', () => {
    expect(canConnect('image', 'image')).toBe(true);
    expect(canConnect('color', 'image')).toBe(true);
    const { ed, id, srcs } = setup();
    expect(ed.connect({ node: srcs[0], port: 'image' }, { node: id, port: 'stop2' })).toBe(true);
    const w = stopWires(ed.state.graph.nodes, ed.state.graph.edges, id, 'stop', registry);
    expect(w.get(1)?.fromNode).toBe(srcs[0]);
    expect(w.get(1)?.name).toMatch(/noise/i);
  });

  it('dropping a wire on the node never lands on a stop row by itself', () => {
    const def = registry.get('gradient')!;
    expect(inputsAccepting(def, 'image')).toEqual(['size']);
  });

  it('moving a stop moves its wire with it, in one undo step', () => {
    const { ed, id, srcs } = setup([1, 3]);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop1`, `${srcs[1]}>stop3`].sort());
    const colors = node(ed, id).params.colors as number[][];
    // stop 3 goes to the top: order [2,0,1,3,4]
    const order = [2, 0, 1, 3, 4];
    ed.setStopList(id, 'colors', order.map((i) => colors[i]), order);
    expect((node(ed, id).params.colors as number[][])[0]).toEqual([0, 0, 1]);
    expect(stopPorts(ed, id)).toEqual([`${srcs[1]}>stop1`, `${srcs[0]}>stop2`].sort());
    ed.undo();
    expect((node(ed, id).params.colors as number[][])[0]).toEqual([1, 0, 0]);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop1`, `${srcs[1]}>stop3`].sort());
  });

  it('reverse keeps every wire on its own color; removing a stop drops its wire and shifts the later ones up', () => {
    const { ed, id, srcs } = setup([1, 5]);
    const colors = node(ed, id).params.colors as number[][];
    const rev = [4, 3, 2, 1, 0];
    ed.setStopList(id, 'colors', rev.map((i) => colors[i]), rev);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop5`, `${srcs[1]}>stop1`].sort());
    // remove the (new) first stop, which carries srcs[1]'s wire
    const now = node(ed, id).params.colors as number[][];
    ed.setStopList(id, 'colors', now.slice(1), [1, 2, 3, 4]);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop4`]);
  });

  it('a color change keeps the wires where they are; shrinking the list drops wires past the end', () => {
    const { ed, id, srcs } = setup([2, 5]);
    ed.setParam(id, 'colors', COLORS.map((c, i) => (i === 0 ? [0.2, 0.2, 0.2] : c)));
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop2`, `${srcs[1]}>stop5`].sort());
    ed.setStopList(id, 'colors', COLORS.slice(0, 3));
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop2`]);
  });

  it('old files load as they were: flagged stops and wires on stop1 / stop3 keep their wires and dots', () => {
    const { ed, id, srcs } = setup([1, 3]);
    const flagged = COLORS.map((c, i) => (i === 0 || i === 2 ? [...c, 1, 1] : c));
    ed.setParam(id, 'colors', flagged);
    expect(stopPorts(ed, id)).toEqual([`${srcs[0]}>stop1`, `${srcs[1]}>stop3`].sort());
    const l = layout(ed, id);
    expect(l.sockets['in:stop1']).toBeTruthy();
    expect(l.sockets['in:stop3']).toBeTruthy();
  });

  it('a color list on the node shows even when it is not pinned, once a stop is wired', () => {
    const { ed, id } = setup([4]);
    ed.setNode(id, { pins: ['kind'] });
    const l = layout(ed, id);
    expect(l.sockets['in:stop4']).toBeTruthy();
  });

  it('Color Cycle has the rows too (My colors)', () => {
    const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    const d = addNode(createGraph('t'), registry, 'color-cycle', { x: 0, y: 0 });
    ed.loadGraph({ ...d.graph, nodes: d.graph.nodes.map((n) => ({ ...n, params: { ...n.params, look: 'custom', pins: undefined }, pins: ['look', 'palette'] })) });
    const l = layoutFor(ed.state.graph, ed.state.graph.nodes[0], registry.get('color-cycle'));
    expect(Object.keys(l.sockets).filter((k) => /^in:stop\d+$/.test(k)).length).toBe(6);
  });
});
