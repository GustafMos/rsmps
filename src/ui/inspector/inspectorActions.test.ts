import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('../store/editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { connect, createGraph } = await import('../../engine/graph');
const { INSPECTOR_ACTIONS, actionsFor, sectionsOf, cropOnPicture } = await import('./inspectorActions');
const { pagesOf, shownPage } = await import('./inspectorTabs');
import { readDestinations } from '../../engine/lib/output-destinations';
import { stampIntoLandscape } from '../../engine/lib/terrain-stamp-setup';
import { steadyThisDepth } from '../../engine/lib/depth-steady-setup';
import { makeNormalMap, maskByFacing } from '../../engine/lib/facing-setup';
import { attachAsDepthLayer } from '../../engine/lib/layer-setup';
import { TURN_INTO, materialOf } from '../../engine/lib/materials-setup';
import { cropBeforeBlocked } from '../../engine/lib/crop-setup';
import type { Io } from '../../io/api';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import type { ActionCtx } from './inspectorActions';

const registry = new Registry();
registerBuiltins(registry);

function setup(nodes: NodeInstance[]) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), nodes, edges: [] } as GraphDoc);
  return ed;
}

const ctxFor = (ed: InstanceType<typeof Editor>, node: NodeInstance): ActionCtx => ({
  node, def: registry.get(node.type)!, id: node.id, fullId: node.id, wired: new Map(), ed, app: {} as ActionCtx['app'],
});

describe('inspector actions', () => {
  it('has unique ids', () => {
    const ids = INSPECTOR_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives a 3D Object helpers on Do more and a Physics page', () => {
    const node: NodeInstance = { id: 'o', type: 'object-3d', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    const acts = actionsFor(ctxFor(ed, node));
    const ids = acts.map((a) => a.id);
    for (const id of ['cut', 'along-path', 'point-camera']) expect(ids).toContain(id);
    expect(acts.filter((a) => a.page === 'add').length).toBeGreaterThan(3);
    expect(acts.some((a) => a.page === 'physics')).toBe(true);
    expect(pagesOf(acts)).toEqual(['settings', 'add', 'physics']);
    expect(sectionsOf(acts, 'add').map((s) => s.section)).toContain('Shape');
  });

  it('Mesh Warp gets Keyframe Mesh, until something else feeds its Mesh input', () => {
    const node: NodeInstance = { id: 'm', type: 'mesh-warp', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('key-mesh');
    expect(actionsFor(ctxFor(setup([{ id: 'c', type: 'corner-pin', x: 0, y: 0, params: {} }]), { id: 'c', type: 'corner-pin', x: 0, y: 0, params: {} })).map((a) => a.id)).not.toContain('key-mesh');
  });

  it('Mesh Warp 3D gets Keyframe Cage too', () => {
    const node: NodeInstance = { id: 'm3', type: 'mesh-warp-3d', x: 0, y: 0, params: {} };
    expect(actionsFor(ctxFor(setup([node]), node)).map((a) => a.id)).toContain('key-mesh');
  });

  it('Text gets Animate letters, which wires real effects into its Letter effects input and chains them', () => {
    const node: NodeInstance = { id: 't', type: 'text', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('animate-letters');
    const first = ed.addLetterEffect('t', 'write-on')!;
    const second = ed.addLetterEffect('t', 'letter-colors')!;
    const edges = ed.level.edges;
    expect(edges.filter((e) => e.to.node === 't' && e.to.port === 'letters').map((e) => e.from.node)).toEqual([second]);
    expect(edges.some((e) => e.from.node === first && e.to.node === second && e.to.port === 'letters')).toBe(true);
    ed.undo();
    expect(ed.level.edges.filter((e) => e.to.node === 't').map((e) => e.from.node)).toEqual([first]);
  });

  it('Output gets Add Corner Pin: it goes on the wire into Image in one undo step, is selected, and is not offered twice', () => {
    const pic: NodeInstance = { id: 'p', type: 'test-pattern', x: 0, y: 0, params: {} };
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
    const ed = setup([pic, out]);
    ed.loadGraph({ ...createGraph('t'), nodes: [pic, out], edges: [{ id: 'e0', from: { node: 'p', port: 'image' }, to: { node: 'out', port: 'image' } }] } as GraphDoc);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).toContain('corner-pin');
    expect(actionsFor(ctxFor(ed, pic)).map((a) => a.id)).not.toContain('corner-pin');
    const id = ed.addCornerPinBeforeOutput('out')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('corner-pin');
    const link = (a: string, b: string) => ed.level.edges.some((e) => e.from.node === a && e.to.node === b && e.to.port === 'image');
    expect(link('p', id)).toBe(true);
    expect(link(id, 'out')).toBe(true);
    expect(link('p', 'out')).toBe(false);
    expect(ed.state.selection).toEqual([id]);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).not.toContain('corner-pin');
    expect(ed.addCornerPinBeforeOutput('out')).toBeNull();
    ed.undo();
    expect(ed.level.nodes.some((n) => n.type === 'corner-pin')).toBe(false);
    expect(link('p', 'out')).toBe(true);
  });

  it('Output gets Add Projection Map (one undo step, not offered twice); picking a surface is not an undo step', () => {
    const pic: NodeInstance = { id: 'p', type: 'test-pattern', x: 0, y: 0, params: {} };
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
    const ed = setup([pic, out]);
    ed.loadGraph({ ...createGraph('t'), nodes: [pic, out], edges: [{ id: 'e0', from: { node: 'p', port: 'image' }, to: { node: 'out', port: 'image' } }] } as GraphDoc);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).toContain('projection-map');
    const id = ed.addProjectionMapBeforeOutput('out')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('projection-map');
    expect(ed.level.edges.some((e) => e.from.node === 'p' && e.to.node === id && e.to.port === 'image')).toBe(true);
    expect(ed.level.edges.some((e) => e.from.node === id && e.to.node === 'out')).toBe(true);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).not.toContain('projection-map');
    expect(ed.addProjectionMapBeforeOutput('out')).toBeNull();
    ed.selectSurface(id, 's9');
    expect(ed.level.nodes.find((n) => n.id === id)!.params.selected).toBe('s9');
    ed.undo();
    expect(ed.level.nodes.some((n) => n.type === 'projection-map')).toBe(false);
  });

  it('Add Corner Pin with nothing wired adds it wired to the Output', () => {
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
    const ed = setup([out]);
    const id = ed.addCornerPinBeforeOutput('out')!;
    expect(ed.level.edges.some((e) => e.from.node === id && e.to.node === 'out')).toBe(true);
    expect(ed.level.edges.length).toBe(1);
  });

  it('Soft model: offered with Turn into (Sculpt 3D only that), one undo step, pressed again selects the Jelly', () => {
    for (const type of ['object-3d', 'modeler-3d', 'sculpt-3d']) {
      const node: NodeInstance = { id: 'o', type, x: 0, y: 0, params: {} };
      const ed = setup([node]);
      expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('turn-into');
      const id = ed.softModel('o')!;
      expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('jelly-3d');
      expect(ed.softModel('o')).toBe(id);
      expect(ed.level.nodes.length).toBe(2);
      ed.undo();
      expect(ed.level.nodes.length).toBe(1);
    }
  });

  it('Turn into: a 3D Object becomes sand with real nodes and wires in one undo step, and the picture it fed now comes from Draw Points', () => {
    const node: NodeInstance = { id: 'o', type: 'object-3d', x: 0, y: 0, params: {} };
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 300, y: 0, params: {} };
    const ed = setup([node, out]);
    ed.loadGraph({ ...createGraph('t'), nodes: [node, out], edges: [{ id: 'e0', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } }] } as GraphDoc);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('turn-into');
    expect(sectionsOf(actionsFor(ctxFor(ed, node)), 'add').map((s) => s.section)).toContain('Turn into');
    const before = ed.level.nodes.length;
    const draw = ed.turnObjectInto('o', 'sand')!;
    expect(draw).toBeTruthy();
    const types = ed.level.nodes.map((n) => n.type);
    for (const t of ['to-points', 'set-material', 'simulate-materials', 'draw-points']) expect(types).toContain(t);
    expect(ed.level.nodes.length).toBe(before + 4);
    const pts = ed.level.nodes.find((n) => n.type === 'to-points')!;
    expect(pts.params).toMatchObject({ from: 'model', where: 'inside' });
    expect(ed.level.nodes.find((n) => n.type === 'set-material')!.params.material).toBe('sand');
    const e = ed.level.edges;
    const link = (a: string, ap: string, b: string, bp: string) => e.some((x) => x.from.node === a && x.from.port === ap && x.to.node === b && x.to.port === bp);
    const id = (t: string) => ed.level.nodes.find((n) => n.type === t)!.id;
    expect(link('o', 'model', id('to-points'), 'model')).toBe(true);
    expect(link(id('to-points'), 'points', id('set-material'), 'points')).toBe(true);
    expect(link(id('set-material'), 'points', id('simulate-materials'), 'points')).toBe(true);
    expect(link(id('simulate-materials'), 'points', draw, 'points')).toBe(true);
    // the picture the object fed now comes from Draw Points; the object feeds nothing else by its picture
    expect(link(draw, 'image', 'out', 'image')).toBe(true);
    expect(e.some((x) => x.from.node === 'o' && x.from.port === 'image')).toBe(false);
    // laid out to the right, in order, and the downstream node made room
    const x = (t: string) => ed.level.nodes.find((n) => n.type === t)!.x;
    expect(x('to-points')).toBeGreaterThan(0);
    expect(x('draw-points')).toBeGreaterThan(x('simulate-materials'));
    expect(ed.level.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(x('draw-points'));
    // pressed again with another material: only the setting changes
    ed.turnObjectInto('o', 'liquid');
    expect(ed.level.nodes.length).toBe(before + 4);
    expect(ed.level.nodes.find((n) => n.type === 'set-material')!.params.material).toBe('liquid');
    // one undo takes it back after the second press, and again for the first
    ed.undo();
    expect(ed.level.nodes.find((n) => n.type === 'set-material')!.params.material).toBe('sand');
    ed.undo();
    expect(ed.level.nodes.length).toBe(before);
    expect(ed.level.edges.some((x) => x.from.node === 'o' && x.to.node === 'out')).toBe(true);
  });

  it('Turn into Liquid ends in Liquid Surface (same wires); pressing a solid again swaps it back to Draw Points', () => {
    const node: NodeInstance = { id: 'o', type: 'object-3d', x: 0, y: 0, params: {} };
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 300, y: 0, params: {} };
    const ed = setup([node, out]);
    ed.loadGraph({ ...createGraph('t'), nodes: [node, out], edges: [{ id: 'e0', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } }] } as GraphDoc);
    const draw = ed.turnObjectInto('o', 'liquid')!;
    const type = () => ed.level.nodes.find((n) => n.id === draw)!.type;
    expect(type()).toBe('liquid-surface');
    expect(ed.level.nodes.some((n) => n.type === 'draw-points')).toBe(false);
    const sim = ed.level.nodes.find((n) => n.type === 'simulate-materials')!.id;
    const link = () => ed.level.edges.some((x) => x.from.node === sim && x.from.port === 'points' && x.to.node === draw && x.to.port === 'points') && ed.level.edges.some((x) => x.from.node === draw && x.from.port === 'image' && x.to.node === 'out');
    expect(link()).toBe(true);
    expect(materialOf(ed.level, 'o')).toBe('liquid');
    ed.turnObjectInto('o', 'snow');
    expect(type()).toBe('draw-points');
    expect(link()).toBe(true);
    ed.undo();
    expect(type()).toBe('liquid-surface');
  });

  it('Turn into: Crumbles and Melts set the Changes into settings in one undo step, and the plain ones switch them off again', () => {
    const node: NodeInstance = { id: 'o', type: 'object-3d', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    ed.loadGraph({ ...createGraph('t'), nodes: [node], edges: [] } as GraphDoc);
    expect(TURN_INTO).toEqual(['sand', 'liquid', 'snow', 'jelly', 'crumbles', 'melts']);
    const mat = () => ed.level.nodes.find((n) => n.type === 'set-material')!.params;
    ed.turnObjectInto('o', 'crumbles');
    expect(mat()).toMatchObject({ material: 'jelly', stiff: 0.8, changeTo: 'sand', changeWhen: 'hit' });
    expect(materialOf(ed.level, 'o')).toBe('crumbles');
    const count = ed.level.nodes.length;
    ed.turnObjectInto('o', 'melts');
    expect(ed.level.nodes.length).toBe(count);
    expect(mat()).toMatchObject({ material: 'snow', changeTo: 'liquid', changeWhen: 'age', changeAt: 1.5 });
    expect(materialOf(ed.level, 'o')).toBe('melts');
    ed.turnObjectInto('o', 'sand');
    expect(mat()).toMatchObject({ material: 'sand', changeTo: 'none' });
    expect(materialOf(ed.level, 'o')).toBe('sand');
    ed.undo();
    expect(materialOf(ed.level, 'o')).toBe('melts');
    ed.undo();
    expect(materialOf(ed.level, 'o')).toBe('crumbles');
    ed.undo();
    expect(ed.level.nodes.length).toBe(1);
  });

  it('Turn into is not offered for a picture node', () => {
    const node: NodeInstance = { id: 't', type: 'text', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).not.toContain('turn-into');
  });

  it('gives a plain picture node no 3D helpers', () => {
    for (const type of ['blur', 'levels']) {
      if (!registry.get(type)) continue;
      const node: NodeInstance = { id: 'n', type, x: 0, y: 0, params: {} };
      const acts = actionsFor(ctxFor(setup([node]), node));
      // a picture node only gets the "own loop" and "Add grade" helpers: no 3D, camera or physics helpers
      expect(acts.map((a) => a.id).filter((id) => id !== 'own-loop' && id !== 'grade-this')).toEqual([]);
      expect(pagesOf(acts)).not.toContain('physics');
    }
  });

  it('offers "Freeze into 3D" on Person Mask, Camera Tracker and World AR Camera, one undo step, wires visible', () => {
    for (const type of ['person-mask', 'track-camera', 'world-ar']) {
      const node: NodeInstance = { id: 'n', type, x: 0, y: 0, params: {} };
      expect(actionsFor(ctxFor(setup([node]), node)).map((a) => a.id), type).toContain('freeze-into-3d');
    }
    const nodes: NodeInstance[] = [
      { id: 'v', type: 'solid', x: 0, y: 0, params: {} },
      { id: 'p', type: 'person-mask', x: 300, y: 0, params: {} },
    ];
    const ed = setup(nodes);
    ed.connect({ node: 'v', port: 'image' }, { node: 'p', port: 'image' });
    const before = ed.level.nodes.length;
    const id = ed.freezeIntoSpace('p')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('freeze-to-points');
    expect(ed.level.edges.filter((e) => e.to.node === id).map((e) => e.to.port).sort()).toEqual(['image', 'mask']);
    ed.undo();
    expect(ed.level.nodes.length).toBe(before);
  });

  it('offers the Object Detection setups: each one undo step, wires visible, twice adds nothing', () => {
    const nodes: NodeInstance[] = [
      { id: 'v', type: 'solid', x: 0, y: 0, params: {} },
      { id: 'f', type: 'find-objects', x: 300, y: 0, params: {} },
    ];
    const ed = setup(nodes);
    expect(actionsFor(ctxFor(ed, nodes[1])).map((a) => a.id)).toContain('find-objects-looks');
    expect(actionsFor(ctxFor(ed, nodes[0])).map((a) => a.id)).not.toContain('find-objects-looks');
    expect(ed.setUpFindObjects('f', 'looks')).toBeNull(); // no picture yet: a toast, nothing added
    expect(ed.level.nodes).toHaveLength(2);
    ed.connect({ node: 'v', port: 'image' }, { node: 'f', port: 'image' });
    for (const [what, types] of [['looks', ['track', 'region-fx', 'region-overlay']], ['names', ['region-overlay']], ['freeze', ['region-filter', 'regions-to-mask', 'freeze-to-points']]] as const) {
      const before = ed.level.nodes.length;
      const id = ed.setUpFindObjects('f', what, 'bowl')!;
      expect(id, what).toBeTruthy();
      expect(ed.level.nodes.length - before, what).toBe(types.length);
      const again = ed.level.nodes.length;
      ed.setUpFindObjects('f', what, 'bowl');
      expect(ed.level.nodes.length, `${what} twice`).toBe(again);
      ed.undo();
      expect(ed.level.nodes.length, `${what} undo`).toBe(before);
    }
  });

  it('applies never throws for any node type with default params', () => {
    for (const def of registry.list()) {
      const node: NodeInstance = { id: 'n', type: def.id, x: 0, y: 0, params: {} };
      const ed = setup([node]);
      const ctx = ctxFor(ed, node);
      for (const a of INSPECTOR_ACTIONS) expect(() => a.applies(ctx), `${a.id} on ${def.id}`).not.toThrow();
    }
  });

  it('shows no tab bar for a node without helpers', () => {
    const node: NodeInstance = { id: 'n', type: 'output', x: 0, y: 0, params: {} };
    expect(pagesOf(actionsFor(ctxFor(setup([node]), node)))).toEqual(['settings']);
  });

  it('falls back to Settings when the remembered page is missing', () => {
    expect(shownPage('physics', ['settings', 'add'])).toBe('settings');
    expect(shownPage('add', ['settings', 'add'])).toBe('add');
  });

  it('Mask by facing direction adds Depth from Image -> Normal Map -> Facing Mask in one undo step', () => {
    const node: NodeInstance = { id: 'g', type: 'media-in', x: 100, y: 50, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('facing-setup');
    let made = '';
    ed.editLevel((g) => {
      const r = maskByFacing(g, registry, 'g', 'left');
      made = r.maskId;
      return r.graph;
    });
    const nodes = ed.level.nodes;
    expect(nodes.map((n) => n.type)).toEqual(['media-in', 'depth-estimate', 'normal-map', 'facing-mask']);
    expect(nodes.find((n) => n.id === made)!.params.facing).toBe('left');
    expect(nodes.find((n) => n.type === 'normal-map')!.params.source).toBe('depth');
    expect(nodes.every((n) => n.x >= 100)).toBe(true);
    const wires = ed.level.edges.map((e) => `${nodes.find((n) => n.id === e.from.node)!.type}.${e.from.port}>${nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`);
    expect(wires).toEqual(['media-in.image>depth-estimate.image', 'depth-estimate.depth>normal-map.image', 'normal-map.image>facing-mask.normals']);
    ed.undo();
    expect(ed.level.nodes.map((n) => n.type)).toEqual(['media-in']);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('Mask by facing direction is not offered on the nodes it makes; depth nodes get Make a normal map', () => {
    for (const type of ['normal-map', 'facing-mask']) {
      const n: NodeInstance = { id: 'n', type, x: 0, y: 0, params: {} };
      expect(actionsFor(ctxFor(setup([n]), n)).map((a) => a.id)).not.toContain('facing-setup');
    }
    const d: NodeInstance = { id: 'd', type: 'depth-estimate', x: 0, y: 0, params: {} };
    const ed = setup([d]);
    const ids = actionsFor(ctxFor(ed, d)).map((a) => a.id);
    expect(ids).toContain('normal-map-setup');
    expect(ids).not.toContain('facing-setup');
    let nid = '';
    ed.editLevel((g) => {
      const r = makeNormalMap(g, registry, 'd');
      nid = r.normalId;
      return r.graph;
    });
    expect(ed.level.nodes.find((n) => n.id === nid)!.params.source).toBe('depth');
    expect(ed.level.edges.map((e) => `${e.from.port}>${e.to.port}`)).toEqual(['depth>image']);
    ed.editLevel((g) => { expect(makeNormalMap(g, registry, 'd').created).toBe(false); return g; });
  });
});

describe('steady this depth', () => {
  it('adds a Depth Stabilizer and moves what used the depth onto it, in one undo step', () => {
    for (const type of ['depth-live', 'depth-ai']) {
      const node: NodeInstance = { id: 'd', type, x: 0, y: 0, params: {} };
      const ed = setup([node, { id: 'n', type: 'normal-map', x: 600, y: 0, params: {} }]);
      ed.editLevel((g) => connect(g, registry, { node: 'd', port: 'depth' }, { node: 'n', port: 'image' }));
      expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('steady-depth');
      let made = '';
      ed.editLevel((g) => {
        const r = steadyThisDepth(g, registry, 'd');
        made = r.steadyId;
        return r.graph;
      });
      const wires = () => ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort();
      expect(wires()).toEqual([`${made}.depth>n.image`, `d.depth>${made}.depth`].sort());
      expect(steadyThisDepth(ed.level, registry, 'd').created).toBe(false);
      ed.undo();
      expect(wires()).toEqual(['d.depth>n.image']);
    }
    const other: NodeInstance = { id: 'e', type: 'depth-estimate', x: 0, y: 0, params: {} };
    expect(actionsFor(ctxFor(setup([other]), other)).map((a) => a.id)).not.toContain('steady-depth');
  });
});

describe('set it on fire', () => {
  it('is offered on a Depth Smoke only, adds Depth Fire & Smoke in one undo step and shows it', () => {
    const node: NodeInstance = { id: 's', type: 'smoke-from-depth', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('smoke-on-fire');
    const made = ed.setSmokeOnFire('s')!;
    expect(ed.level.nodes.find((n) => n.id === made)!.type).toBe('depth-fire-smoke');
    expect(ed.state.viewedNodeId).toBe(made);
    expect(ed.setSmokeOnFire('s')).toBe(made);
    expect(ed.level.nodes).toHaveLength(2);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    const other = ed.level.nodes[0];
    expect(actionsFor(ctxFor(setup([{ ...other, type: 'depth-fire-smoke' }]), { ...other, type: 'depth-fire-smoke' })).map((a) => a.id)).not.toContain('smoke-on-fire');
  });
});

describe('stamp into a landscape', () => {
  it('adds Hills, Terrain Stamp and Terrain 3D, wired, in one edit; offered on a 3D Object and a Rock', () => {
    for (const type of ['object-3d', 'rock']) {
      const node: NodeInstance = { id: 'o', type, x: 0, y: 0, params: {} };
      const ed = setup([node]);
      expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('stamp-land');
      const r = stampIntoLandscape(ed.level, registry, 'o');
      expect(r.created).toBe(true);
      const types = r.graph.nodes.map((n) => n.type);
      expect(types).toEqual([type, 'terrain-hills', 'terrain-stamp', 'terrain-3d']);
      const wires = r.graph.edges.map((e) => `${e.from.port}>${r.graph.nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`).sort();
      expect(wires).toEqual(['model>terrain-stamp.model', 'terrain>terrain-3d.terrain', 'terrain>terrain-stamp.terrain']);
      expect(stampIntoLandscape(r.graph, registry, 'o').created).toBe(false);
    }
    const other: NodeInstance = { id: 'g', type: 'gradient', x: 0, y: 0, params: {} };
    expect(actionsFor(ctxFor(setup([other]), other)).map((a) => a.id)).not.toContain('stamp-land');
  });
});

describe('set on fire', () => {
  it('is offered on a node with a points output and wires one Smoke & Fire in one undo step', () => {
    const node: NodeInstance = { id: 'p', type: 'to-points', x: 0, y: 0, params: {} };
    const ed = setup([node]);
    expect(actionsFor(ctxFor(ed, node)).map((a) => a.id)).toContain('set-on-fire');
    const id = ed.setOnFire('p')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('smoke-fire-3d');
    expect(ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.port}`)).toEqual(['p.points>points']);
    expect(ed.setOnFire('p')).toBe(id);
    expect(ed.level.nodes.length).toBe(2);
    ed.undo();
    expect(ed.level.nodes.length).toBe(1);
    const other: NodeInstance = { id: 'g', type: 'gradient', x: 0, y: 0, params: {} };
    expect(actionsFor(ctxFor(setup([other]), other)).map((a) => a.id)).not.toContain('set-on-fire');
  });
});

describe('attach as Depth layer and Pick layer', () => {
  it('is offered on both depth nodes, wires real wires in one undo step and never twice', () => {
    for (const type of ['depth-estimate', 'depth-ai']) {
      const src: NodeInstance = { id: 'm', type: 'media-in', x: 100, y: 100, params: {} };
      const d: NodeInstance = { id: 'd', type, x: 400, y: 100, params: {} };
      const ed = setup([src, d]);
      ed.loadGraph({ ...ed.level, edges: [{ id: 'e1', from: { node: 'm', port: 'image' }, to: { node: 'd', port: 'image' } }] } as GraphDoc);
      expect(actionsFor(ctxFor(ed, d)).map((a) => a.id)).toContain('attach-depth-layer');
      let made = '';
      ed.editLevel((g) => {
        const r = attachAsDepthLayer(g, registry, 'd');
        made = r.attachId;
        return r.graph;
      });
      const att = ed.level.nodes.find((n) => n.id === made)!;
      expect(att.type).toBe('attach-layer');
      expect(att.params.layer).toBe('depth');
      expect(att.x).toBeGreaterThan(d.x);
      const wires = ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node === made ? 'att' : e.to.node}.${e.to.port}`).sort();
      expect(wires).toEqual(['d.depth>att.layerPicture', 'm.image>att.image', 'm.image>d.image']);
      ed.editLevel((g) => { expect(attachAsDepthLayer(g, registry, 'd').created).toBe(false); return g; });
      ed.undo();
      expect(ed.level.nodes.map((n) => n.type)).toEqual(['media-in', type]);
    }
    const other: NodeInstance = { id: 'g', type: 'gradient', x: 0, y: 0, params: {} };
    expect(actionsFor(ctxFor(setup([other]), other)).map((a) => a.id)).not.toContain('attach-depth-layer');
  });

  it('Pick layer from the viewer adds a Pick Layer below the viewed node, wired, selected, one undo step', () => {
    const n: NodeInstance = { id: 'a', type: 'attach-layer', x: 100, y: 100, params: {} };
    const ed = setup([n]);
    ed.setViewed('a');
    const id = ed.addPickLayerForView('normal')!;
    const pick = ed.level.nodes.find((x) => x.id === id)!;
    expect(pick.type).toBe('pick-layer');
    expect(pick.params.layer).toBe('normal');
    expect(pick.y).toBeGreaterThan(n.y);
    expect(ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`)).toEqual([`a.image>${id}.image`]);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
  });
});

describe('Projectors side by side', () => {
  const build = () => {
    const pic: NodeInstance = { id: 'p', type: 'test-pattern', x: 0, y: 0, params: {} };
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
    const ed = setup([pic, out]);
    ed.loadGraph({ ...createGraph('t'), nodes: [pic, out], edges: [{ id: 'e0', from: { node: 'p', port: 'image' }, to: { node: 'out', port: 'image' } }] } as GraphDoc);
    return { ed, out };
  };

  it.each([2, 3])('%i projectors: real Crop -> Edge Blend -> Corner Pin -> Output chains, labels, display rows, ONE undo step', (n) => {
    const { ed, out } = build();
    const before = JSON.stringify(ed.level);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).toContain('projectors-side-by-side');
    const outs = ed.setUpProjectorsSideBySide('out', n, 15)!;
    expect(outs).toHaveLength(n);
    expect(outs[0]).toBe('out');
    const count = (t: string) => ed.level.nodes.filter((x) => x.type === t).length;
    expect(count('crop')).toBe(n);
    expect(count('edge-blend')).toBe(n);
    expect(count('corner-pin')).toBe(n);
    expect(count('image-out')).toBe(n);
    expect(ed.level.edges).toHaveLength(n * 4);
    const w = 1 / (n - (n - 1) * 0.15);
    outs.forEach((oid, i) => {
      const o = ed.level.nodes.find((x) => x.id === oid)!;
      expect(o.label).toBe(`Projector ${i + 1}`);
      expect(readDestinations(o.params).filter((d) => d.kind === 'display' && d.on)).toHaveLength(1);
      expect(o.params.frame).toBe('custom');
      expect(o.params.frameHeight).toBe(ed.level.project.height);
      const into = (id: string) => ed.level.nodes.find((x) => x.id === ed.level.edges.find((e) => e.to.node === id && e.to.port === 'image')!.from.node)!;
      const pin = into(oid);
      const blend = into(pin.id);
      const crop = into(blend.id);
      expect([pin.type, blend.type, crop.type]).toEqual(['corner-pin', 'edge-blend', 'crop']);
      expect(ed.level.edges.some((e) => e.from.node === 'p' && e.to.node === crop.id)).toBe(true);
      expect(crop.params.mode).toBe('rect');
      expect((crop.params.size as number[])[0]).toBeCloseTo(w, 6);
      expect((crop.params.position as number[])[0]).toBeCloseTo(i === n - 1 ? 1 - w : i * w * 0.85, 6);
      expect(blend.params.left).toBe(i === 0 ? 0 : 15);
      expect(blend.params.right).toBe(i === n - 1 ? 0 : 15);
    });
    expect(ed.level.edges.some((e) => e.from.node === 'p' && e.to.node === 'out')).toBe(false);
    expect(actionsFor(ctxFor(ed, ed.level.nodes.find((x) => x.id === 'out')!)).map((a) => a.id)).not.toContain('projectors-side-by-side');
    expect(ed.setUpProjectorsSideBySide('out', n, 15)).toBeNull();
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('is not offered without a picture wired into Image', () => {
    const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
    const ed = setup([out]);
    expect(actionsFor(ctxFor(ed, out)).map((a) => a.id)).not.toContain('projectors-side-by-side');
    expect(ed.setUpProjectorsSideBySide('out', 2, 15)).toBeNull();
  });
});

describe('Calibrate Projector', () => {
  const build = (withModel = true, withCamera = false) => {
    const nodes: NodeInstance[] = [
      { id: 'box', type: 'object-3d', x: 0, y: 0, params: {} },
      { id: 'cam', type: 'camera', x: 0, y: 300, params: {} },
      { id: 'scene', type: 'scene-3d', x: 400, y: 0, params: {} },
      { id: 'out', type: 'image-out', x: 900, y: 0, params: {} },
    ];
    const edges = [
      ...(withModel ? [{ id: 'e1', from: { node: 'box', port: 'model' }, to: { node: 'scene', port: 'models' } }] : []),
      ...(withCamera ? [{ id: 'e2', from: { node: 'cam', port: 'camera' }, to: { node: 'scene', port: 'camera' } }] : []),
      { id: 'e3', from: { node: 'scene', port: 'image' }, to: { node: 'out', port: 'image' } },
    ];
    const ed = setup(nodes);
    ed.loadGraph({ ...createGraph('t'), nodes, edges } as GraphDoc);
    return ed;
  };
  const wires = (ed: ReturnType<typeof build>) => ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);

  it('adds a Projector Camera, wires model and camera, lays Guides over the picture, ONE undo step', () => {
    const ed = build(true, true);
    const before = JSON.stringify(ed.level);
    expect(actionsFor(ctxFor(ed, ed.level.nodes.find((n) => n.id === 'scene')!)).map((a) => a.id)).toContain('calibrate-projector');
    const id = ed.calibrateProjector('scene')!;
    expect(id).toBeTruthy();
    const stack = ed.level.nodes.find((n) => n.type === 'stack')!;
    const w = wires(ed);
    expect(w).toContain(`box.model>${id}.model`);
    expect(w).toContain(`${id}.camera>scene.camera`);
    expect(w).not.toContain('cam.camera>scene.camera');
    expect(w).toContain(`scene.image>${stack.id}.images`);
    expect(w).toContain(`${id}.image>${stack.id}.images`);
    expect(w).toContain(`${stack.id}.image>out.image`);
    expect(w).not.toContain('scene.image>out.image');
    // scene is the ground (first wire), Guides on top
    const into = ed.level.edges.filter((e) => e.to.node === stack.id).map((e) => e.from.node);
    expect(into).toEqual(['scene', id]);
    expect(ed.level.nodes.find((n) => n.id === id)!.x).toBeLessThan(ed.level.nodes.find((n) => n.id === 'scene')!.x);
    expect(ed.state.selection).toEqual([id]);
    expect(ed.state.viewedNodeId).toBe(stack.id);
    // not twice
    expect(ed.calibrateProjector('scene')).toBeNull();
    expect(actionsFor(ctxFor(ed, ed.level.nodes.find((n) => n.id === 'scene')!)).map((a) => a.id)).not.toContain('calibrate-projector');
    expect(ed.level.nodes.filter((n) => n.type === 'projector-camera')).toHaveLength(1);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('still builds the set when no model is wired (the node then asks for one), and when the picture goes nowhere', () => {
    const ed = build(false);
    ed.loadGraph({ ...ed.level, edges: [] });
    const id = ed.calibrateProjector('scene')!;
    const w = wires(ed);
    expect(w.some((x) => x.endsWith(`>${id}.model`))).toBe(false);
    expect(w).toContain(`${id}.camera>scene.camera`);
    const stack = ed.level.nodes.find((n) => n.type === 'stack')!;
    expect(w).toContain(`scene.image>${stack.id}.images`);
    expect(w).toContain(`${id}.image>${stack.id}.images`);
  });

  it('is only for a 3D Scene', () => {
    const ed = build();
    expect(ed.calibrateProjector('box')).toBeNull();
  });

  it('Pick / Aim and the selected point are written without an undo step', () => {
    const ed = build();
    const id = ed.calibrateProjector('scene')!;
    ed.undo();
    ed.redo();
    ed.setProjectorView(id, 'aim');
    ed.selectProjectorPoint(id, 'p2');
    expect(ed.level.nodes.find((n) => n.id === id)!.params).toMatchObject({ view: 'aim', selected: 'p2' });
    ed.undo();
    expect(ed.level.nodes.some((n) => n.type === 'projector-camera')).toBe(false);
  });
});

describe('Add touch input (Screen Wall)', () => {
  const build = () => {
    const noise: NodeInstance = { id: 'src', type: 'noise', x: 0, y: 0, params: {} };
    const wall: NodeInstance = { id: 'wall', type: 'screen-wall', x: 800, y: 0, params: { session: 'abcdefghjk' } };
    const ed = setup([noise, wall]);
    ed.loadGraph({ ...ed.state.graph, edges: [{ id: 'e0', from: { node: 'src', port: 'image' }, to: { node: 'wall', port: 'image' } }] } as GraphDoc);
    return { ed, wall };
  };

  it('is offered on a Screen Wall, in its own Touch section on Do more, and nowhere else', () => {
    const { ed, wall } = build();
    const acts = actionsFor(ctxFor(ed, wall));
    expect(acts.map((a) => a.id)).toContain('touch-input');
    expect(sectionsOf(acts, 'add').map((s) => s.section)).toContain('Touch');
    const noise = ed.level.nodes.find((n) => n.id === 'src')!;
    expect(actionsFor(ctxFor(ed, noise)).map((a) => a.id)).not.toContain('touch-input');
  });

  it('builds the whole chain in ONE undo step and selects the Screen Touch', () => {
    const { ed } = build();
    const before = ed.level.nodes.length;
    const id = ed.addTouchInput('wall')!;
    expect(ed.level.nodes.length).toBe(before + 3);
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('screen-touch');
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.level.nodes.length).toBe(before);
    expect(ed.level.edges.map((e) => `${e.from.node}>${e.to.node}`)).toEqual(['src>wall']); // the picture goes straight into the wall again
  });

  it('a second press adds nothing', () => {
    const { ed } = build();
    const id = ed.addTouchInput('wall')!;
    const n = ed.level.nodes.length;
    expect(ed.addTouchInput('wall')).toBe(id);
    expect(ed.level.nodes.length).toBe(n);
  });
});

describe('Screen Touch and the Screen Wall wire (editor)', () => {
  const walls = (n: number): NodeInstance[] => Array.from({ length: n }, (_, i) => ({ id: `wall${i}`, type: 'screen-wall', x: 800, y: i * 600, params: { session: `room${i}` } }));
  const wires = (ed: InstanceType<typeof Editor>) => ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
  const node = (ed: InstanceType<typeof Editor>, id: string) => ed.level.nodes.find((n) => n.id === id)!;

  it('added by hand beside exactly one wall it is wired, visibly, in the same undo step', () => {
    const ed = setup(walls(1));
    const id = ed.addNodeAt('screen-touch', { x: 0, y: 0 })!;
    expect(wires(ed)).toEqual([`wall0.touches>${id}.touches`]);
    expect(node(ed, id).params.room).toBe('');
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    expect(ed.level.edges).toEqual([]);
  });

  it('with the wall selected, its picture is not chained into the Screen Touch', () => {
    const ed = setup(walls(1));
    ed.select(['wall0']);
    const id = ed.addNodeAt('screen-touch', { x: 0, y: 0 })!;
    expect(wires(ed)).toEqual([`wall0.touches>${id}.touches`]);
  });

  it('with no wall or two walls nothing is wired', () => {
    for (const n of [0, 2]) {
      const ed = setup(walls(n));
      ed.addNodeAt('screen-touch', { x: 0, y: 0 });
      expect(ed.level.edges).toEqual([]);
    }
  });

  it('picking a wall in the panel wires it (and picking another moves the wire), one undo step each', () => {
    const ed = setup([...walls(2), { id: 't', type: 'screen-touch', x: 0, y: 0, params: {} }]);
    ed.wireScreenTouch('t', 'wall0');
    ed.wireScreenTouch('t', 'wall1');
    expect(wires(ed)).toEqual(['wall1.touches>t.touches']);
    ed.undo();
    expect(wires(ed)).toEqual(['wall0.touches>t.touches']);
    ed.undo();
    expect(wires(ed)).toEqual([]);
  });

  it('Use a wire on an older node makes the wire and clears the room in ONE undo step', () => {
    const ed = setup([...walls(1), { id: 't', type: 'screen-touch', x: 0, y: 0, params: { room: 'room0' } }]);
    ed.wireScreenTouch('t', 'wall0');
    expect(wires(ed)).toEqual(['wall0.touches>t.touches']);
    expect(node(ed, 't').params.room).toBe('');
    ed.undo();
    expect(ed.level.edges).toEqual([]);
    expect(node(ed, 't').params.room).toBe('room0');
  });
});

describe('Crop on a Transform (one-step setup)', () => {
  const nodes = (): NodeInstance[] => [
    { id: 's', type: 'solid', x: 0, y: 0, params: {} },
    { id: 'xf', type: 'transform', x: 400, y: 0, params: {} },
    { id: 'out', type: 'image-out', x: 800, y: 0, params: {} },
  ];
  const wired = () => {
    const ed = setup(nodes());
    ed.loadGraph({
      ...ed.level,
      edges: [
        { id: 'e1', from: { node: 's', port: 'image' }, to: { node: 'xf', port: 'image' } },
        { id: 'e2', from: { node: 'xf', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    });
    return ed;
  };
  const w = (ed: InstanceType<typeof Editor>) => ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort();

  it('is offered on a Transform, and not on other nodes', () => {
    const ed = wired();
    const xf = ed.level.nodes.find((n) => n.id === 'xf')!;
    expect(actionsFor(ctxFor(ed, xf)).map((a) => a.id)).toContain('crop-before');
    const s = ed.level.nodes.find((n) => n.id === 's')!;
    expect(actionsFor(ctxFor(ed, s)).map((a) => a.id)).not.toContain('crop-before');
  });

  it('puts a real Crop on the wire into Image, selects and views it, in ONE undo step', () => {
    const ed = wired();
    const before = w(ed);
    const id = cropOnPicture(ed, 'xf')!;
    expect(ed.level.nodes.find((n) => n.id === id)?.type).toBe('crop');
    expect(w(ed)).toEqual([`${id}.image>xf.image`, 's.image>' + id + '.image', 'xf.image>out.image'].sort());
    expect(ed.state.selection).toEqual([id]);
    expect(ed.state.viewedNodeId).toBe(id);
    ed.undo();
    expect(w(ed)).toEqual(before);
    expect(ed.level.nodes.some((n) => n.type === 'crop')).toBe(false);
  });

  it('is blocked, with a plain reason, when Image is not wired, and does nothing twice', () => {
    const ed = setup(nodes());
    const xf = ed.level.nodes.find((n) => n.id === 'xf')!;
    expect(cropBeforeBlocked(ed.level, 'xf')).toMatch(/Wire a picture into Image/);
    expect(cropOnPicture(ed, 'xf')).toBeNull();
    expect(ed.level.nodes.some((n) => n.type === 'crop')).toBe(false);
    void xf;
    const ed2 = wired();
    const first = cropOnPicture(ed2, 'xf');
    expect(cropOnPicture(ed2, 'xf')).toBe(first);
    expect(ed2.level.nodes.filter((n) => n.type === 'crop')).toHaveLength(1);
  });
});
