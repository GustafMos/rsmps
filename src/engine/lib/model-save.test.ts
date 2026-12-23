/** "Save as .glb": the built-in figure note, the file's own size, and which nodes load a model file. */
import { beforeAll, describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { makeGroup } from '../group';
import { harness } from '../testing';
import type { GraphDoc, Host, ModelPart } from '../types';
import { NAME_SETS, boxManGlb, pack } from './character-testutil';
import { parseGltf } from './gen-gltf';
import { cubeMesh, meshGlb } from './gen-model-testutil';
import { partsToGlb } from './model-glb';
import { builtInFigureNotes, loadedFileNodes, modelPartsOf, ownSizeOf } from './model-save';
import { mul4 } from './path-copies';
import { IDENTITY4 } from './place-parts';
import { restBox } from './warp3d';

const files = new Map<string, ArrayBuffer>();
const host: Host = {
  assetInfo: (id) => (files.has(id) ? { id, name: id, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
  assetFrame: async () => null,
  assetBytes: async (id) => files.get(id) ?? null,
};
let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  h = await harness([], host);
  // a box well away from the file's origin
  const cube = cubeMesh(0.5);
  files.set('crate.glb', meshGlb({ ...cube, positions: Array.from(cube.positions).map((v, i) => v + [3, 4, 5][i % 3]) }));
  files.set('boxman.glb', pack(boxManGlb(NAME_SETS.mixamo)));
});

function build() {
  let graph: GraphDoc = createGraph('own size');
  const add = (type: string, params: Record<string, unknown> = {}, label?: string) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    if (label) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, label } : n)) };
    return a.node.id;
  };
  const wire = (from: string, to: string, port = 'models') => (graph = connect(graph, h.registry, { node: from, port: 'model' }, { node: to, port }));
  return { add, wire, graph: () => graph };
}

const evaluateOn = (graph: GraphDoc) => (node: string, port: string) => h.engine.evaluate({ graph, node, port, seconds: 0 });
const partsOf = (graph: GraphDoc, id: string) => modelPartsOf(evaluateOn(graph), graph, h.registry, id);
const own = (graph: GraphDoc, id: string, parts: ModelPart[]) => ownSizeOf(evaluateOn(graph), graph, h.registry, id, parts);
const isIdentity = (m: number[]) => m.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY4[i], 5));
const crate = { shape: 'custom', model: ['crate.glb'], posX: 2, rotY: 40, objectScale: 3 };

it('says when a 3D Character without a file was saved as the built-in figure', async () => {
  const b = build();
  const empty = b.add('character-3d', {}, 'Hero');
  const filed = b.add('character-3d', { character: ['boxman.glb'] });
  const dressed = b.add('character-3d');
  const hat = b.add('object-3d', { shape: 'sphere' }, 'head');
  b.wire(hat, dressed, 'parts');
  const graph = b.graph();
  expect(builtInFigureNotes(graph, await partsOf(graph, empty))).toEqual(['"Hero" has no character file: the built-in figure was saved.']);
  expect(builtInFigureNotes(graph, await partsOf(graph, filed))).toEqual([]);
  const parts = await partsOf(graph, dressed);
  expect(parts.length).toBeGreaterThan(0);
  expect(builtInFigureNotes(graph, parts)).toEqual([]);
});

describe("the file's own size", () => {
  it('undoes Move, Turn, Size and the groups on the way', async () => {
    const b = build();
    const who = b.add('character-3d', { character: ['boxman.glb'], posX: 1.5, rotY: 70, objectScale: 2.5 });
    const group = b.add('group-3d', { moveX: -3, rotY: 20, objectScale: 0.5 });
    b.wire(who, group);
    const graph = b.graph();
    const parts = await partsOf(graph, group);
    const size = await own(graph, group, parts);
    expect(size).toMatchObject({ metres: true, notes: [] });
    isIdentity(mul4(size.root, parts[0].matrix));
  });

  it('writes the numbers of the loaded file, and keeps the rest beside it', async () => {
    const b = build();
    const box = b.add('object-3d', crate);
    const group = b.add('group-3d', { moveY: 2, rotY: 15 });
    const ball = b.add('object-3d', { shape: 'sphere' });
    const scene = b.add('scene-3d');
    b.wire(box, group);
    b.wire(group, scene);
    b.wire(ball, scene);
    const graph = b.graph();
    const parts = await partsOf(graph, scene);
    const { root } = await own(graph, scene, parts);
    h.gpu.begin('test glb');
    let glb: Uint8Array;
    try {
      glb = (await partsToGlb(h.gpu.facade(), [parts[0]], { root })).glb;
    } finally {
      h.gpu.end();
    }
    const points = (data: ArrayBuffer) => {
      const m = parseGltf(data);
      return [...new Set(Array.from({ length: m.vertexCount }, (_, i) => [0, 1, 2].map((k) => m.positions[i * 3 + k].toFixed(4)).join()))].sort();
    };
    expect(points(glb.slice().buffer as ArrayBuffer)).toEqual(points(files.get('crate.glb')!));
  });

  it('asks the loading node when a node on the way put the placement into the mesh', async () => {
    const b = build();
    const box = b.add('object-3d', crate);
    const cage = restBox([-6, -6, -6], [6, 6, 6], 4, 4, 3);
    cage.p[0] -= 2;
    const warp = b.add('mesh-warp-3d', { cage });
    b.wire(box, warp, 'model');
    const graph = b.graph();
    const parts = await partsOf(graph, warp);
    expect(parts[0].matrix).toEqual(IDENTITY4);
    const [before] = await partsOf(graph, box);
    isIdentity(mul4((await own(graph, warp, parts)).root, before.matrix));
  });

  it('refuses a model that is stretched and turned, but not one that is only stretched', async () => {
    const b = build();
    const turned = b.add('object-3d', { ...crate, stretchX: 2 }, 'Crate');
    const straight = b.add('object-3d', { ...crate, stretchX: 2, rotX: 0, rotY: 0, rotZ: 0 });
    const graph = b.graph();
    await expect(own(graph, turned, await partsOf(graph, turned))).rejects.toThrow('"Crate" is stretched and turned');
    const parts = await partsOf(graph, straight);
    isIdentity(mul4((await own(graph, straight, parts)).root, parts[0].matrix));
  });

  it('needs exactly one loaded model', async () => {
    const b = build();
    const one = b.add('object-3d', crate, 'Crate');
    const two = b.add('character-3d', { character: ['boxman.glb'] }, 'Hero');
    const ball = b.add('object-3d', { shape: 'sphere', model: ['crate.glb'] });
    const scene = b.add('scene-3d');
    b.wire(one, scene);
    b.wire(two, scene);
    const graph = b.graph();
    await expect(own(graph, scene, await partsOf(graph, scene))).rejects.toThrow('Several loaded models are saved here ("Crate", "Hero")');
    // (a shape does not read the file it still holds)
    await expect(own(graph, ball, await partsOf(graph, ball))).rejects.toThrow('needs a loaded model, and there is none here');
  });
});

it('finds the loading nodes through a 3D Scene and inside a node group', () => {
  const b = build();
  const box = b.add('object-3d', crate);
  const ball = b.add('object-3d', { shape: 'sphere' });
  const group = b.add('group-3d');
  const scene = b.add('scene-3d');
  const lone = b.add('scene-3d');
  b.wire(box, group);
  b.wire(group, scene);
  b.wire(ball, scene);
  const graph = b.graph();
  expect(loadedFileNodes(graph, h.registry, scene)).toEqual([box]);
  expect(loadedFileNodes(graph, h.registry, group)).toEqual([box]);
  expect(loadedFileNodes(graph, h.registry, ball)).toEqual([]);
  expect(loadedFileNodes(graph, h.registry, lone)).toEqual([]);
  const grouped = makeGroup(graph, h.registry, [box, group]);
  const outer = grouped.graph.nodes.find((n) => n.type === 'group')!.id;
  expect(loadedFileNodes(grouped.graph, h.registry, scene)).toEqual([`${outer}/${box}`]);
  expect(loadedFileNodes(grouped.graph, h.registry, outer)).toEqual([`${outer}/${box}`]);
});
