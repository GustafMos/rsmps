import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../cli/nodes';
import { createGraph } from '../../engine/graph';
import { GROUP_OUT, GROUP_TYPE, groupData } from '../../engine/group';
import camera from '../../engine/nodes/generate/camera.node';
import workCamera from '../../engine/nodes/generate/work-camera.node';
import type { CameraValue, Edge, GraphDoc, NodeInstance } from '../../engine/types';
import { DEFAULT_WORK_CAMERA, cameraParams, isOrbitable, orbitBy, orbitOf, overriddenNodes, panBy, viewAsSceneCamera, withWorkCamera, zoomBy } from './orbitView';

const registry = createRegistry();
const cam: CameraValue = { ...DEFAULT_WORK_CAMERA, position: [3, 2, -4], target: [0.5, 0, 0], fov: 55, roll: 7, shift: [0.1, -0.05] };

const node = (id: string, type: string, params: Record<string, unknown> = {}, x = 0): NodeInstance => ({ id, type, x, y: 0, params });
const edge = (id: string, a: string, ap: string, b: string, bp: string): Edge => ({ id, from: { node: a, port: ap }, to: { node: b, port: bp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...createGraph('t'), nodes, edges });

describe('withWorkCamera', () => {
  it('feeds an unwired camera input and leaves 2D nodes and nodes not upstream alone', () => {
    const g = doc([node('o', 'object-3d'), node('b', 'blur'), node('other', 'object-3d')], [edge('e1', 'o', 'image', 'b', 'image')]);
    const w = withWorkCamera(g, 'b', cam, registry);
    const wc = w.nodes.filter((n) => n.type === 'work-camera');
    expect(wc).toHaveLength(1);
    expect(w.edges.find((e) => e.to.node === 'o' && e.to.port === 'camera')?.from.node).toBe(wc[0].id);
    expect(w.edges.some((e) => e.to.node === 'other')).toBe(false); // not upstream
    expect(w.edges.some((e) => e.to.node === 'b' && e.to.port === 'camera')).toBe(false); // not 3D
    expect(w.nodes.find((n) => n.id === 'b')).toBe(g.nodes.find((n) => n.id === 'b'));
    expect((wc[0].params.view as CameraValue).position).toEqual([3, 2, -4]);
  });

  it('shares one Work Camera between unwired nodes and sits between a wired camera and its node', () => {
    const g = doc(
      [node('a', 'object-3d'), node('b', 'object-3d'), node('c', 'object-3d'), node('cam', 'camera'), node('m', 'merge')],
      [edge('e1', 'cam', 'camera', 'c', 'camera'), edge('e2', 'a', 'image', 'm', 'a'), edge('e3', 'b', 'image', 'm', 'b'), edge('e4', 'c', 'image', 'm', 'c')],
    );
    const w = withWorkCamera(g, 'm', cam, registry);
    const wcs = w.nodes.filter((n) => n.type === 'work-camera');
    expect(wcs).toHaveLength(2); // one shared + one in front of the wired camera
    const into = (id: string) => w.edges.find((e) => e.to.node === id && e.to.port === 'camera')!;
    expect(into('a').from.node).toBe(into('b').from.node);
    const mid = into('c').from.node;
    expect(w.nodes.find((n) => n.id === mid)?.type).toBe('work-camera');
    const feed = w.edges.find((e) => e.to.node === mid && e.to.port === 'camera')!;
    expect(feed.from).toEqual({ node: 'cam', port: 'camera' });
    expect(overriddenNodes(g, 'm', registry).map((o) => o.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not change the original graph', () => {
    const g = doc([node('o', 'object-3d'), node('cam', 'camera')], [edge('e1', 'cam', 'camera', 'o', 'camera')]);
    const frozen = JSON.stringify(g);
    withWorkCamera(g, 'o', cam, registry);
    expect(JSON.stringify(g)).toBe(frozen);
  });

  it('returns the graph itself when nothing is 3D, or nothing is viewed', () => {
    const g = doc([node('b', 'blur')], []);
    expect(withWorkCamera(g, 'b', cam, registry)).toBe(g);
    expect(withWorkCamera(g, null, cam, registry)).toBe(g);
    expect(isOrbitable(g, 'b', registry)).toBe(false);
  });

  it('covers a 3D node inside an upstream group, and a viewed node inside a group', () => {
    const inner = [node('o', 'object-3d')];
    const innerEdges = [edge('i1', 'o', 'image', GROUP_OUT, 'out')];
    const grp = node('g', GROUP_TYPE, { kind: 'group', nodes: inner, edges: innerEdges, inputs: [], outputs: [{ id: 'out', name: 'Out', type: 'image' }], exposed: [] });
    const g = doc([grp, node('b', 'blur')], [edge('e1', 'g', 'out', 'b', 'image')]);
    const w = withWorkCamera(g, 'b', cam, registry);
    const gd = groupData(w.nodes.find((n) => n.id === 'g')!);
    expect(gd.nodes.some((n) => n.type === 'work-camera')).toBe(true);
    expect(gd.edges.find((e) => e.to.node === 'o' && e.to.port === 'camera')).toBeTruthy();
    expect(groupData(g.nodes[0]).nodes).toHaveLength(1); // original untouched
    // viewing a node inside the group
    const inside = doc([grp], []);
    const w2 = withWorkCamera(inside, 'g/o', cam, registry);
    expect(groupData(w2.nodes[0]).nodes.some((n) => n.type === 'work-camera')).toBe(true);
    expect(overriddenNodes(g, 'b', registry)).toEqual([{ path: ['g'], id: 'o' }]);
  });
});

describe('the Work Camera node', () => {
  it('replaces the view fields and keeps what else the incoming camera carries', () => {
    const base = { ...(camera.render!({ params: { ...Object.fromEntries(Object.entries(camera.params).map(([k, p]) => [k, (p as { default: unknown }).default])), lightOn: true }, in: {}, time: { phase: 0 } } as never) as { camera: CameraValue }).camera };
    expect(base.light).toBeTruthy();
    const out = (workCamera.render!({ params: { view: cam }, in: { camera: base } } as never) as unknown as { camera: CameraValue }).camera;
    expect(out.position).toEqual(cam.position);
    expect(out.fov).toBe(55);
    expect(out.light).toEqual(base.light);
  });
});

describe('moving the view', () => {
  const start = DEFAULT_WORK_CAMERA;
  it('orbit keeps the distance and clamps the height angle', () => {
    const d0 = orbitOf(start).distance;
    const a = orbitBy(start, 40, 10);
    expect(orbitOf(a).distance).toBeCloseTo(d0, 6);
    expect(orbitOf(a).azimuth).toBeCloseTo(40, 4);
    expect(orbitOf(orbitBy(start, 0, 500)).elevation).toBeCloseTo(89, 4);
    expect(orbitOf(orbitBy(start, 0, -500)).elevation).toBeCloseTo(-89, 4);
  });
  it('pan slides camera and target together', () => {
    const p = panBy(start, 100, 0, 800);
    expect(p.position[0] - start.position[0]).toBeCloseTo(p.target[0] - start.target[0], 8);
    expect(p.target[0]).toBeLessThan(0); // dragging right: the scene follows, the camera goes left (x is right)
    expect(orbitOf(p).distance).toBeCloseTo(orbitOf(start).distance, 6);
  });
  it('zoom comes closer, never closer than 0.05, and changes orthoSize when flat', () => {
    expect(orbitOf(zoomBy(start, 2)).distance).toBeCloseTo(orbitOf(start).distance / 2, 6);
    expect(orbitOf(zoomBy(start, 20)).distance).toBeGreaterThanOrEqual(0.05 - 1e-9);
    let c = start;
    for (let i = 0; i < 50; i++) c = zoomBy(c, 20);
    expect(orbitOf(c).distance).toBeCloseTo(0.05, 6);
    expect(zoomBy({ ...start, projection: 'orthographic', orthoSize: 4 }, 2).orthoSize).toBe(2);
  });
});

describe('Use as scene camera', () => {
  const same = (a: CameraValue, b: CameraValue) => {
    for (let i = 0; i < 3; i++) {
      expect(a.position[i]).toBeCloseTo(b.position[i], 3);
      expect(a.target[i]).toBeCloseTo(b.target[i], 3);
    }
    expect(a.fov).toBeCloseTo(b.fov, 3);
    expect(a.roll).toBeCloseTo(b.roll, 3);
    expect(a.shift[0]).toBeCloseTo(b.shift[0], 3);
    expect(a.shift[1]).toBeCloseTo(b.shift[1], 3);
    expect(a.projection).toBe(b.projection);
  };
  const render = (params: Record<string, unknown>): CameraValue => {
    const all = Object.fromEntries(Object.entries(camera.params).map(([k, p]) => [k, (p as { default: unknown }).default]));
    return (camera.render!({ params: { ...all, ...params }, in: {}, time: { phase: 0 } } as never) as { camera: CameraValue }).camera;
  };

  it('a 3D Camera with the produced settings gives the same camera (perspective and orthographic)', () => {
    same(render(cameraParams(cam)), cam);
    const ortho: CameraValue = { ...cam, projection: 'orthographic', orthoSize: 3.3 };
    const o = render(cameraParams(ortho));
    same(o, ortho);
    expect(o.orthoSize).toBeCloseTo(3.3, 3);
  });

  it('adds ONE camera for unwired objects, moves a 3D Camera, and leaves other kinds alone', () => {
    const g = doc(
      [node('a', 'object-3d', {}, 400), node('b', 'object-3d', {}, 400), node('c', 'object-3d'), node('cam', 'camera', { lightOn: true, motion: 'sway' }), node('p', 'object-3d'), node('pc', 'track-camera')],
      [edge('e1', 'cam', 'camera', 'c', 'camera'), edge('e2', 'pc', 'camera', 'p', 'camera')],
    );
    const r = viewAsSceneCamera(g, registry, ['a', 'b', 'c', 'p'], cam);
    const cams = r.graph.nodes.filter((n) => n.type === 'camera');
    expect(cams).toHaveLength(2); // the old one + one new
    const added = cams.find((n) => n.id !== 'cam')!;
    expect(added.x).toBeLessThan(400);
    expect(r.graph.edges.filter((e) => e.from.node === added.id).map((e) => e.to.node).sort()).toEqual(['a', 'b']);
    const moved = r.graph.nodes.find((n) => n.id === 'cam')!;
    expect(moved.params.lightOn).toBe(true);
    expect(moved.params.motion).toBe('sway');
    same(render({ ...moved.params, motion: 'none' }), cam); // (a motion would move the camera away from this view as time passes: kept on purpose)
    expect(r.graph.edges.find((e) => e.to.node === 'p')?.from.node).toBe('pc');
    expect(r.message).toContain('Added a 3D Camera wired into 2 objects');
    expect(r.message).toContain('Moved the 3D Camera to this view');
    expect(r.message).toContain('another kind of camera');
  });
});

describe('Sculpt 3D in Orbit view', () => {
  it('gets the work camera on its (optional) camera input, shared like the other 3D nodes', () => {
    const g = doc([node('m', 'object-3d'), node('s', 'sculpt-3d')], [edge('e1', 'm', 'model', 's', 'model')]);
    expect(overriddenNodes(g, 's', registry).map((o) => o.id)).toContain('s');
    const w = withWorkCamera(g, 's', cam, registry);
    const wire = w.edges.find((e) => e.to.node === 's' && e.to.port === 'camera')!;
    expect(w.nodes.find((n) => n.id === wire.from.node)?.type).toBe('work-camera');
    expect(isOrbitable(g, 's', registry)).toBe(true);
  });
  it('goes in front of a camera already wired to it', () => {
    const g = doc([node('m', 'object-3d'), node('s', 'sculpt-3d'), node('c', 'camera')], [edge('e1', 'm', 'model', 's', 'model'), edge('e2', 'c', 'camera', 's', 'camera')]);
    const w = withWorkCamera(g, 's', cam, registry);
    const mid = w.edges.find((e) => e.to.node === 's' && e.to.port === 'camera')!.from.node;
    expect(w.nodes.find((n) => n.id === mid)?.type).toBe('work-camera');
    expect(w.edges.find((e) => e.to.node === mid)?.from.node).toBe('c');
  });
});
