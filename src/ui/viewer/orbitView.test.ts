import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../cli/nodes';
import { createGraph } from '../../engine/graph';
import { GROUP_IN, GROUP_OUT, GROUP_TYPE, groupData } from '../../engine/group';
import camera from '../../engine/nodes/generate/camera.node';
import workCamera from '../../engine/nodes/generate/work-camera.node';
import type { CameraValue, Edge, GraphDoc, NodeInstance } from '../../engine/types';
import { DEFAULT_WORK_CAMERA, cameraParams, cameraPortOf, isOrbitable, orbitBy, orbitLine, orbitOf, orbitScope, overriddenNodes, panBy, viewAsSceneCamera, withWorkCamera, zoomBy } from './orbitView';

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

  it('shares one Viewport Camera between unwired nodes and sits between a wired camera and its node', () => {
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

describe('withWorkCamera: only nodes whose picture is shown get the work camera', () => {
  // the owner's graph: three parts and a Camera into a 3D Scene, a Sky into the scene, the scene to an Output
  const owner = (): GraphDoc =>
    doc(
      [node('ball', 'object-3d'), node('fire', 'smoke-fire-3d'), node('floor', 'object-3d'), node('cam', 'camera'), node('sky', 'sky'), node('scene', 'scene-3d'), node('out', 'image-out')],
      [
        edge('m1', 'ball', 'model', 'scene', 'models'),
        edge('m2', 'fire', 'model', 'scene', 'models'),
        edge('m3', 'floor', 'model', 'scene', 'models'),
        edge('c1', 'cam', 'camera', 'ball', 'camera'),
        edge('c2', 'cam', 'camera', 'fire', 'camera'),
        edge('c3', 'cam', 'camera', 'floor', 'camera'),
        edge('c4', 'cam', 'camera', 'scene', 'camera'),
        edge('s1', 'sky', 'sky', 'scene', 'sky'),
        edge('o1', 'scene', 'image', 'out', 'image'),
      ],
    );

  it('gives exactly one work camera, to the 3D Scene; parts that only hand over their 3D Model keep their own camera wire', () => {
    const g = owner();
    const w = withWorkCamera(g, 'out', cam, registry);
    expect(w.nodes.filter((n) => n.type === 'work-camera')).toHaveLength(1);
    const wc = w.nodes.find((n) => n.type === 'work-camera')!;
    expect(w.edges.find((e) => e.to.node === 'scene' && e.to.port === 'camera')?.from.node).toBe(wc.id);
    for (const part of ['ball', 'fire', 'floor']) expect(w.edges.find((e) => e.to.node === part && e.to.port === 'camera')).toEqual(g.edges.find((e) => e.to.node === part && e.to.port === 'camera'));
    expect(overriddenNodes(g, 'out', registry).map((o) => o.id)).toEqual(['scene']);
    expect(isOrbitable(g, 'out', registry)).toBe(true);
  });

  it('a part that also sends its Image onward to the view still gets a work camera', () => {
    const g = owner();
    g.nodes.push(node('m', 'merge'));
    g.edges.push(edge('p1', 'ball', 'image', 'm', 'a'), edge('p2', 'm', 'image', 'out', 'mask'));
    const w = withWorkCamera(g, 'out', cam, registry);
    const into = (id: string) => w.nodes.find((n) => n.id === w.edges.find((e) => e.to.node === id && e.to.port === 'camera')?.from.node)?.type;
    expect(into('ball')).toBe('work-camera');
    expect(into('scene')).toBe('work-camera');
    expect(into('fire')).toBe('camera');
    expect(into('floor')).toBe('camera');
  });

  it('viewing a part directly still gives it the work camera', () => {
    const w = withWorkCamera(owner(), 'fire', cam, registry);
    expect(w.nodes.filter((n) => n.type === 'work-camera')).toHaveLength(1);
    expect(w.edges.find((e) => e.to.node === 'fire' && e.to.port === 'camera')?.from.node).toMatch(/^__wc/);
  });

  it('keeps the selection scope working', () => {
    const g = owner();
    const scope = orbitScope(g, [], ['scene'], registry);
    const w = withWorkCamera(g, 'out', cam, registry, [], scope);
    expect(w.nodes.filter((n) => n.type === 'work-camera')).toHaveLength(1);
  });
});

describe('withWorkCamera: content nodes keep what is wired into them', () => {
  const turned = (g: GraphDoc, view: string, selection: string[] = []) => overriddenNodes(g, view, registry, orbitScope(g, [], selection, registry)).map((o) => [...o.path, o.id].join('/')).sort();
  /** a 3D Scene's picture wired into `type`'s `port` */
  const chain = (type: string, port = 'image', params: Record<string, unknown> = {}): GraphDoc => doc([node('s', 'scene-3d'), node('c', type, params)], [edge('e1', 's', 'image', 'c', port)]);

  for (const [type, port, params] of [
    ['mandelbulb', 'image', {}],
    ['hypercube', 'image', {}],
    ['hypercube', 'image', { picture: 'faces' }],
    ['frame-array', 'image', {}],
    ['fake-360', 'front', { output: 'look' }],
    ['sweep-360', 'image', { output: 'look' }],
    ['smoke-from-depth', 'depth', {}],
    ['smoke-from-depth', 'image', {}],
    ['depth-fire-smoke', 'depth', {}],
    ['depth-fire-smoke', 'image', {}],
  ] as const)
    it(`${type} ${port} ${JSON.stringify(params)}: only it is turned`, () => expect(turned(chain(type, port, params), 'c')).toEqual(['c']));

  it('a panorama output and a Hypercube backdrop pass through', () => {
    expect(turned(chain('fake-360', 'front', { output: 'panorama' }), 'c')).toEqual(['s']);
    expect(turned(chain('hypercube', 'image', { picture: 'behind' }), 'c')).toEqual(['c', 's']);
  });

  it('the stop holds further down the chain, and a picture that also reaches the view directly is still turned', () => {
    const g = chain('frame-array');
    g.nodes.push(node('b', 'blur'), node('m', 'merge'));
    g.edges.push(edge('e2', 'c', 'image', 'b', 'image'), edge('e3', 'b', 'image', 'm', 'a'));
    expect(turned(g, 'm')).toEqual(['c']);
    g.edges.push(edge('e4', 's', 'image', 'm', 'b'));
    expect(turned(g, 'm')).toEqual(['c', 's']);
  });

  it('a selection that only names something upstream still turns it', () => {
    expect(turned(chain('frame-array'), 'c', ['s'])).toEqual(['s']);
    expect(turned(chain('frame-array'), 'c', ['c'])).toEqual(['c']);
    const g = doc([node('o', 'object-3d'), node('c', 'mandelbulb')], [edge('e1', 'o', 'image', 'c', 'image')]);
    expect(turned(g, 'c', ['o'])).toEqual(['o']);
    expect(turned(g, 'c')).toEqual(['c']);
  });

  const group = (nodes: NodeInstance[], edges: Edge[], inputs: { id: string; name: string; type: string }[] = []) =>
    node('g', GROUP_TYPE, { kind: 'group', nodes, edges, inputs, outputs: [{ id: 'out', name: 'Out', type: 'image' }], exposed: [] });

  it('inside groups: both in the group, content inside and the scene outside, the scene inside and content outside', () => {
    const both = group([node('s', 'scene-3d'), node('c', 'frame-array')], [edge('i1', 's', 'image', 'c', 'image'), edge('i2', 'c', 'image', GROUP_OUT, 'out')]);
    expect(turned(doc([both, node('b', 'blur')], [edge('e1', 'g', 'out', 'b', 'image')]), 'b')).toEqual(['g/c']);

    const inPort = [{ id: 'in', name: 'In', type: 'image' }];
    const content = group([node('c', 'frame-array')], [edge('i1', GROUP_IN, 'in', 'c', 'image'), edge('i2', 'c', 'image', GROUP_OUT, 'out')], inPort);
    const outer = doc([node('s', 'scene-3d'), content], [edge('e1', 's', 'image', 'g', 'in')]);
    expect(turned(outer, 'g')).toEqual(['g/c']);
    // nested one deeper
    const nested = node('h', GROUP_TYPE, { kind: 'group', nodes: [content], edges: [edge('n1', GROUP_IN, 'in', 'g', 'in'), edge('n2', 'g', 'out', GROUP_OUT, 'out')], inputs: inPort, outputs: [{ id: 'out', name: 'Out', type: 'image' }], exposed: [] });
    expect(turned(doc([node('s', 'scene-3d'), nested], [edge('e1', 's', 'image', 'h', 'in')]), 'h')).toEqual(['h/g/c']);

    const scene = group([node('s', 'scene-3d')], [edge('i1', 's', 'image', GROUP_OUT, 'out')]);
    expect(turned(doc([scene, node('c', 'frame-array')], [edge('e1', 'g', 'out', 'c', 'image')]), 'c')).toEqual(['c']);

    // an input that also goes straight through the group is still walked
    const through = group([node('c', 'frame-array'), node('m', 'merge')], [edge('i1', GROUP_IN, 'in', 'c', 'image'), edge('i2', 'c', 'image', 'm', 'a'), edge('i3', GROUP_IN, 'in', 'm', 'b'), edge('i4', 'm', 'image', GROUP_OUT, 'out')], inPort);
    expect(turned(doc([node('s', 'scene-3d'), through], [edge('e1', 's', 'image', 'g', 'in')]), 'g')).toEqual(['g/c', 's']);
  });

  it('3D object chains behave as before', () => {
    const g = doc([node('a', 'object-3d'), node('b', 'object-3d'), node('m', 'merge')], [edge('e1', 'a', 'image', 'm', 'a'), edge('e2', 'b', 'image', 'm', 'b')]);
    expect(turned(g, 'm')).toEqual(['a', 'b']);
  });
});

describe('withWorkCamera: Rain', () => {
  const turned = (g: GraphDoc, view: string, selection: string[] = []) => overriddenNodes(g, view, registry, orbitScope(g, [], selection, registry)).map((o) => [...o.path, o.id].join('/')).sort();
  const rain = () => node('r', 'rain-on-depth');

  it('over a flat picture, or nothing, Rain is turned', () => {
    expect(turned(doc([rain()], []), 'r')).toEqual(['r']);
    const g = doc([node('b', 'blur'), rain()], [edge('e1', 'b', 'image', 'r', 'image')]);
    expect(turned(g, 'r')).toEqual(['r']);
    expect(turned(g, 'r', ['r'])).toEqual(['r']);
  });

  it('over a 3D picture or depth, the scene is turned and Rain is not, selected or not', () => {
    for (const port of ['image', 'depth']) {
      const g = doc([node('s', 'scene-3d'), node('b', 'blur'), rain()], [edge('e1', 's', 'image', 'b', 'image'), edge('e2', 'b', 'image', 'r', port)]);
      for (const selection of [[], ['r'], ['s']]) expect(turned(g, 'r', selection)).toEqual(['s']);
    }
    // a 3D object's own picture, too
    expect(turned(doc([node('o', 'object-3d'), rain()], [edge('e1', 'o', 'image', 'r', 'image')]), 'r')).toEqual(['o']);
  });

  it('across a group border, both ways', () => {
    const inPort = [{ id: 'in', name: 'In', type: 'image' }];
    const outPort = [{ id: 'out', name: 'Out', type: 'image' }];
    const inner = node('g', GROUP_TYPE, { kind: 'group', nodes: [rain()], edges: [edge('i1', GROUP_IN, 'in', 'r', 'image'), edge('i2', 'r', 'image', GROUP_OUT, 'out')], inputs: inPort, outputs: outPort, exposed: [] });
    const fed = doc([node('s', 'scene-3d'), inner], [edge('e1', 's', 'image', 'g', 'in')]);
    expect(turned(fed, 'g')).toEqual(['s']);
    expect(turned({ ...fed, nodes: [...fed.nodes, node('b', 'blur')], edges: [...fed.edges, edge('e2', 'g', 'out', 'b', 'image')] }, 'b')).toEqual(['s']);
    expect(turned(fed, 'g/r')).toEqual([]);
    expect(turned(doc([inner], []), 'g')).toEqual(['g/r']);
    const scene = node('g', GROUP_TYPE, { kind: 'group', nodes: [node('s', 'scene-3d')], edges: [edge('i1', 's', 'image', GROUP_OUT, 'out')], inputs: [], outputs: outPort, exposed: [] });
    expect(turned(doc([scene, rain()], [edge('e1', 'g', 'out', 'r', 'image')]), 'r')).toEqual(['g/s']);
  });
});

describe('the Viewport Camera node', () => {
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

describe('Orbit view limited to the selection', () => {
  // two separate 3D worlds layered in 2D: a -> blur -> m, b -> m (b has its own 3D Camera)
  const g = doc(
    [node('a', 'object-3d'), node('blur', 'blur'), node('b', 'object-3d'), node('cam', 'camera'), node('m', 'merge'), node('plain', 'blur')],
    [edge('e1', 'a', 'image', 'blur', 'image'), edge('e2', 'blur', 'image', 'm', 'a'), edge('e3', 'b', 'image', 'm', 'b'), edge('e4', 'cam', 'camera', 'b', 'camera')],
  );

  it('with nothing 3D selected the scope is null and everything is orbited', () => {
    expect(orbitScope(g, [], [], registry)).toBeNull();
    expect(orbitScope(g, [], ['blur', 'plain'], registry)).toBeNull();
    expect(overriddenNodes(g, 'm', registry, null).map((o) => o.id).sort()).toEqual(['a', 'b']);
    expect(orbitLine(g, 'm', null, registry)).toBe('Orbiting: all 3D');
  });

  it('a selected 3D node only changes its own camera input; the other scene keeps its camera', () => {
    const scope = orbitScope(g, [], ['a'], registry);
    const w = withWorkCamera(g, 'm', cam, registry, [], scope);
    expect(w.edges.find((e) => e.to.node === 'a' && e.to.port === 'camera')).toBeTruthy();
    expect(w.edges.find((e) => e.to.node === 'b' && e.to.port === 'camera')?.from.node).toBe('cam'); // untouched
    expect(w.nodes.filter((n) => n.type === 'work-camera')).toHaveLength(1);
    expect(overriddenNodes(g, 'm', registry, scope).map((o) => o.id)).toEqual(['a']);
    expect(orbitLine(g, 'm', scope, registry)).toBe('Orbiting: 3D Object Cube (selected)');
  });

  it('selecting a camera orbits the 3D nodes it feeds, not the others', () => {
    const scope = orbitScope(g, [], ['cam'], registry);
    expect(overriddenNodes(g, 'm', registry, scope).map((o) => o.id)).toEqual(['b']);
    const w = withWorkCamera(g, 'm', cam, registry, [], scope);
    const into = w.edges.find((e) => e.to.node === 'b' && e.to.port === 'camera')!;
    expect(w.nodes.find((n) => n.id === into.from.node)?.type).toBe('work-camera'); // in front of the camera, light/floor survive
    expect(w.edges.some((e) => e.to.node === 'a' && e.to.port === 'camera')).toBe(false);
  });

  it('a 3D node selected together with a 2D one still limits; selected 3D not in the picture orbits nothing', () => {
    expect(overriddenNodes(g, 'm', registry, orbitScope(g, [], ['blur', 'b'], registry)).map((o) => o.id)).toEqual(['b']);
    const lonely = doc([node('x', 'object-3d'), node('y', 'object-3d'), node('o', 'blur')], [edge('e', 'y', 'image', 'o', 'image')]);
    const scope = orbitScope(lonely, [], ['x'], registry);
    expect(overriddenNodes(lonely, 'o', registry, scope)).toHaveLength(0);
    expect(withWorkCamera(lonely, 'o', cam, registry, [], scope)).toBe(lonely);
    expect(orbitLine(lonely, 'o', scope, registry)).toMatch(/^Not in this picture/);
  });

  it('a selected group takes all the 3D inside it, and a selection inside a group is looked up on that level', () => {
    const inner = [node('i', 'object-3d')];
    const grp = node('gr', GROUP_TYPE, { kind: 'group', nodes: inner, edges: [edge('ie', 'i', 'image', GROUP_OUT, 'out')], inputs: [], outputs: [{ id: 'out', name: 'Out', type: 'image' }], exposed: [] });
    const gg = doc([grp, node('b', 'object-3d'), node('m', 'merge')], [edge('e1', 'gr', 'out', 'm', 'a'), edge('e2', 'b', 'image', 'm', 'b')]);
    const scope = orbitScope(gg, [], ['gr'], registry);
    const found = overriddenNodes(gg, 'm', registry, scope);
    expect(found.map((o) => o.id)).toEqual(['i']);
    expect(found[0].path).toEqual(['gr']);
    expect(orbitScope(gg, ['gr'], ['i'], registry)?.keys.has('gr/i')).toBe(true);
  });

  it('"Use as scene camera" only moves the selected scene', () => {
    const scope = orbitScope(g, [], ['a'], registry);
    const targets = overriddenNodes(g, 'm', registry, scope).map((o) => o.id);
    const r = viewAsSceneCamera(g, registry, targets, cam);
    expect(r.graph.nodes.filter((n) => n.type === 'camera')).toHaveLength(2); // the old one for b, one new for a
    expect(r.graph.nodes.find((n) => n.id === 'cam')?.params).toEqual(g.nodes.find((n) => n.id === 'cam')?.params);
  });
});

describe('Freeze into Points: the work camera goes into View from, never the Shot camera', () => {
  const g = () => doc([node('cam', 'camera'), node('fz', 'freeze-to-points'), node('s', 'solid')], [edge('e1', 'cam', 'camera', 'fz', 'camera'), edge('e2', 's', 'image', 'fz', 'image')]);

  it('knows which input a node is looked at through', () => {
    expect(cameraPortOf(registry.get('freeze-to-points'))).toBe('view');
    expect(cameraPortOf(registry.get('object-3d'))).toBe('camera');
    expect(cameraPortOf(registry.get('blur'))).toBeNull();
  });

  it('orbits through `view` and leaves the shot camera wire untouched', () => {
    const before = g();
    const w = withWorkCamera(before, 'fz', cam, registry);
    const into = w.edges.find((e) => e.to.node === 'fz' && e.to.port === 'view')!;
    expect(w.nodes.find((n) => n.id === into.from.node)?.type).toBe('work-camera');
    expect(w.edges.find((e) => e.id === 'e1')).toBe(before.edges[0]);
  });

  it('"Use as scene camera" adds a 3D Camera into `view`, then moves that one', () => {
    const r = viewAsSceneCamera(g(), registry, ['fz'], cam);
    const into = r.graph.edges.find((e) => e.to.node === 'fz' && e.to.port === 'view')!;
    expect(into.from.node).not.toBe('cam');
    expect(r.graph.edges.find((e) => e.to.port === 'camera')?.from.node).toBe('cam');
    expect(r.graph.nodes.find((n) => n.id === 'cam')!.params).toEqual({});
    const again = viewAsSceneCamera(r.graph, registry, ['fz'], { ...cam, fov: 33 });
    expect(again.graph.nodes).toHaveLength(r.graph.nodes.length);
    expect(again.graph.nodes.find((n) => n.id === into.from.node)!.params.fov).toBe(33);
  });
});
