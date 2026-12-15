import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry, paramSocketType } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { basicPins, layoutFor } = await import('../lib/layout');
const { setShowAll, setPin } = await import('./nodeView');
const { hiddenCompatible, rectDistance, wireHints } = await import('../lib/wireNear');
const { parseShared, prepareShare } = await import('../../io/share');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

const setup = (type: string) => {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const d = addNode(createGraph('t'), registry, type, { x: 0, y: 0 });
  ed.loadGraph(d.graph);
  return { ed, id: d.node.id };
};
const node = (ed: InstanceType<typeof Editor>, id: string) => ed.state.graph.nodes.find((n) => n.id === id)!;
const faceKeys = (ed: InstanceType<typeof Editor>, id: string) => {
  const n = node(ed, id);
  return layoutFor(ed.state.graph, n, registry.get(n.type)).rows.flatMap((r) => (r.kind === 'param' ? [r.key] : r.kind === 'bundle' ? [r.bundle.port] : []));
};

describe('basic set of wire dots', () => {
  it('a node with no hand-tuning shows at most 4 wireable settings and 3 plain ones, main settings only', () => {
    // blur-like: pick any registered node without defaultPins that has many numbers
    let checked = 0;
    for (const def of registry.list()) {
      if (def.defaultPins) continue;
      const params = Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, (p as { default: unknown }).default]));
      const pins = basicPins(def as never, params);
      const wired = pins.filter((k) => paramSocketType(def as never, k) !== null);
      const flagged = pins.filter((k) => (def.params[k] as { wire?: string }).wire === 'basic');
      expect(wired.length - flagged.length, def.id).toBeLessThanOrEqual(4);
      expect(pins.length - flagged.length, def.id).toBeLessThanOrEqual(6);
      for (const k of pins) expect(!!(def.params[k] as { advanced?: boolean }).advanced, `${def.id}.${k}`).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('the biggest nodes open with a small hand-tuned set', () => {
    const want: Record<string, string[]> = {
      text: ['text', 'font', 'fontSize', 'color'],
      shape: ['kind', 'x', 'y', 'width', 'fill'],
      transform: ['translate', 'rotate', 'scale'],
      gradient: ['kind', 'colors', 'angle', 'center'],
      particles: ['preset', 'count', 'particleSize', 'direction'],
    };
    for (const [type, keys] of Object.entries(want)) {
      const { ed, id } = setup(type);
      expect(faceKeys(ed, id), type).toEqual(keys.filter((k) => faceKeys(ed, id).includes(k)));
      expect(faceKeys(ed, id).length, type).toBeGreaterThanOrEqual(3);
      expect(faceKeys(ed, id).length, type).toBeLessThanOrEqual(6);
    }
  });

  it('a new Output shows only its Image socket; settings get dots on request', () => {
    const { ed, id } = setup('image-out');
    expect(faceKeys(ed, id)).toEqual([]);
  });

  it('a 3D Object shows ONE dot each for Position, Rotation and Size (and not Water, Light, Spin Y ...)', () => {
    const { ed, id } = setup('object-3d');
    const keys = faceKeys(ed, id);
    expect(keys).toEqual(['shape', 'baseColor', 'pos@xyz', 'rot@xyz', 'objectScale']);
    const l = layoutFor(ed.state.graph, node(ed, id), registry.get('object-3d'));
    expect(l.sockets['in:pos@xyz']).toBeTruthy();
    expect(Object.keys(l.sockets).filter((k) => /^in:(posX|posY|posZ|rotX|rotY|rotZ)$/.test(k)).length).toBe(6); // still there as drop spots (at the "more" row)
  });
});

describe('Show all inputs', () => {
  it('opens every dot, is saved in the project, and undoes', () => {
    const { ed, id } = setup('object-3d');
    expect(faceKeys(ed, id)).not.toContain('bevel');
    setShowAll(ed, id, true);
    expect(node(ed, id).showAll).toBe(true);
    expect(faceKeys(ed, id)).toEqual(expect.arrayContaining(['posX', 'rotY', 'bevel', 'objectScale', 'baseColor']));
    const saved = JSON.parse(JSON.stringify(ed.state.graph));
    expect(saved.nodes[0].showAll).toBe(true);
    const re = parseShared(JSON.parse(JSON.stringify(prepareShare(ed.state.graph, registry).doc)), registry).graph;
    expect(re.nodes[0].showAll).toBe(true);
    ed.undo();
    expect(node(ed, id).showAll).toBeUndefined();
    expect(faceKeys(ed, id)).not.toContain('bevel');
  });

  it('a dot turned on from its setting stays on and is saved', () => {
    const { ed, id } = setup('object-3d');
    setPin(ed, id, 'bevel', true, [...(node(ed, id).pins ?? ['shape', 'baseColor', 'pos@xyz', 'rot@xyz', 'objectScale'])]);
    expect(faceKeys(ed, id)).toContain('bevel');
    const re = parseShared(JSON.parse(JSON.stringify(prepareShare(ed.state.graph, registry).doc)), registry).graph;
    expect(re.nodes[0].pins).toContain('bevel');
    setPin(ed, id, 'bevel', false, re.nodes[0].pins!);
    expect(faceKeys(ed, id)).not.toContain('bevel');
  });

  it('a wired setting keeps its dot in a project saved before the basic set existed', () => {
    const base = addNode(createGraph('old'), registry, 'object-3d', { x: 0, y: 0 });
    const val = addNode(base.graph, registry, 'value', { x: -300, y: 0 });
    const g = connect(val.graph, registry, { node: val.node.id, port: 'value' }, { node: base.node.id, port: 'lightAzimuth' });
    const raw = JSON.parse(JSON.stringify(g)); // no pins / showAll fields: how an old file looks
    expect(raw.nodes.every((n: { pins?: unknown; showAll?: unknown }) => n.pins === undefined && n.showAll === undefined)).toBe(true);
    const { ed } = setup('object-3d');
    ed.loadGraph(raw);
    const n = ed.state.graph.nodes.find((x: { type: string }) => x.type === 'object-3d')!;
    const keys = layoutFor(ed.state.graph, n, registry.get('object-3d')).rows.flatMap((r) => (r.kind === 'param' ? [r.key] : []));
    expect(keys).toContain('lightAzimuth'); // an advanced, hidden-by-default setting, but wired
  });
});

describe('3D Object old projects', () => {
  it('keeps every old setting name and value (Spin Y moved to Advanced, nothing renamed)', () => {
    const def = registry.get('object-3d')!;
    for (const k of ['posX', 'posY', 'posZ', 'rotX', 'rotY', 'rotZ', 'objectScale', 'spinX', 'spinY', 'spinZ']) expect(def.params[k], k).toBeTruthy();
    expect((def.params.spinY as { advanced?: boolean }).advanced).toBe(true);
    expect((def.params.spinY as { default: number }).default).toBe(0);
    expect(def.compactBundles).toBe(true);
    const old = addNode(createGraph('o'), registry, 'object-3d', { x: 0, y: 0 }, { posX: 1.5, rotY: 70, spinY: 2, objectScale: 1.4 });
    const re = parseShared(JSON.parse(JSON.stringify(prepareShare(old.graph, registry).doc)), registry).graph;
    expect(re.nodes[0].params).toMatchObject({ posX: 1.5, rotY: 70, spinY: 2, objectScale: 1.4 });
  });
});

describe('pull a wire out of a setting', () => {
  it('a color setting makes a Color node holding its value, wired in, in one undo step', () => {
    const { ed, id } = setup('object-3d');
    ed.setParam(id, 'baseColor', [0.2, 0.4, 0.6, 1]);
    const before = ed.state.graph.nodes.length;
    const nid = ed.pullOutNode(id, 'baseColor', { x: -100, y: 40 });
    expect(nid).toBeTruthy();
    const made = ed.state.graph.nodes.find((n) => n.id === nid)!;
    expect(made.type).toBe('color');
    expect(made.params.color).toEqual([0.2, 0.4, 0.6, 1]);
    expect(ed.state.graph.edges).toHaveLength(1);
    expect(ed.state.graph.edges[0]).toMatchObject({ from: { node: nid, port: 'color' }, to: { node: id, port: 'baseColor' } });
    ed.undo();
    expect(ed.state.graph.nodes).toHaveLength(before);
    expect(ed.state.graph.edges).toHaveLength(0);
    expect(node(ed, id).params.baseColor).toEqual([0.2, 0.4, 0.6, 1]);
  });

  it('a number makes a Number node, and a position bundle makes a Vector node with the three values', () => {
    const { ed, id } = setup('object-3d');
    ed.setParam(id, 'objectScale', 2.5);
    const n1 = ed.pullOutNode(id, 'objectScale', { x: 0, y: 0 });
    expect(ed.state.graph.nodes.find((n) => n.id === n1)).toMatchObject({ type: 'value', params: { value: 2.5 } });
    ed.setParams(id, { posX: 1, posY: 2, posZ: 3 });
    const n2 = ed.pullOutNode(id, 'pos@xyz', { x: 0, y: 100 });
    expect(ed.state.graph.nodes.find((n) => n.id === n2)).toMatchObject({ type: 'vector', params: { x: 1, y: 2, z: 3 } });
    expect(ed.state.graph.edges.some((e) => e.from.node === n2 && e.to.port === 'pos@xyz')).toBe(true);
  });

  it('a picture input is not a setting: nothing is made (the add menu opens instead)', () => {
    const { ed, id } = setup('object-3d');
    expect(ed.pullOutNode(id, 'displaceMap', { x: 0, y: 0 })).toBeNull();
    expect(ed.state.graph.nodes).toHaveLength(1);
  });

  it('wiring into a hidden setting turns its dot on for good, in the same undo step', () => {
    const { ed, id } = setup('object-3d');
    expect(faceKeys(ed, id)).not.toContain('bevel');
    const nid = ed.pullOutNode(id, 'bevel', { x: 0, y: 0 })!;
    expect(node(ed, id).pins).toContain('bevel');
    ed.disconnect(ed.state.graph.edges[0].id);
    expect(faceKeys(ed, id)).toContain('bevel'); // the wire is gone, the dot stays
    ed.undo();
    ed.undo();
    expect(node(ed, id).pins).toBeUndefined();
    expect(ed.state.graph.nodes.some((n) => n.id === nid)).toBe(false);
  });
});

describe('dragging a wire: outlines and opening inputs', () => {
  it('outlines the nodes that can take the wire and opens hidden matching inputs on the close one only', () => {
    const a = addNode(createGraph('w'), registry, 'value', { x: 0, y: 0 });
    const b = addNode(a.graph, registry, 'object-3d', { x: 400, y: 0 });
    const c = addNode(b.graph, registry, 'object-3d', { x: 400, y: 900 });
    const from = { node: a.node.id, port: 'value' };
    const r = (n: { id: string; x: number; y: number }) => ({ id: n.id, x: n.x, y: n.y, w: 216, h: 300 });
    const rects = [r(a.node), r(b.node), r(c.node)];
    const far = wireHints(c.graph, registry, from, rects, { x: 200, y: 600 }, 60, new Map());
    expect(far.accepts.sort()).toEqual([b.node.id, c.node.id].sort());
    expect(far.near).toEqual({});
    const close = wireHints(c.graph, registry, from, rects, { x: 380, y: 150 }, 60, new Map());
    expect(Object.keys(close.near)).toEqual([b.node.id]);
    expect(close.near[b.node.id].length).toBeGreaterThan(0);
    expect(close.near[b.node.id].length).toBeLessThanOrEqual(8);
    expect(close.near[b.node.id]).not.toContain('objectScale'); // already on the face
    expect(hiddenCompatible(c.graph, registry, b.node, from)).toContain('bevel');
    expect(rectDistance({ id: 'x', x: 0, y: 0, w: 10, h: 10 }, { x: 13, y: 14 })).toBe(5);
  });
});
