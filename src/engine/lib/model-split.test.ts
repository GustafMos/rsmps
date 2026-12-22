import { expect, it } from 'vitest';
import { addNode, createGraph } from '../graph';
import { buildGltfParts, quadMesh, textBytes, toGlb } from './gen-model-testutil';
import { parseModelBytes } from './gen-model-load';
import { splitParts } from './model-split';
import { splitModel } from './model-value';
import { harness } from '../testing';
import type { Host, ModelValue } from '../types';

const red = { pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } };
const blue = { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] } };

/** Two named nodes side by side, each with its own material; the second node name comes from its mesh. */
function twoNodes(): ArrayBuffer {
  const { json, bin } = buildGltfParts([quadMesh(0, 0.5, blue), quadMesh(0, 0.5, red)], {
    nodes: [{ name: 'Left', mesh: 0, translation: [-1, 0, 0] }, { mesh: 1, translation: [1, 0, 0] }],
    sceneNodes: [0, 1],
  });
  json.meshes[1].name = 'Right mesh';
  return toGlb(json, bin);
}

const OBJ = `o Body
v -2 0 0
v -1 0 0
v -1 1 0
f 1 2 3
o Wheel
v 1 0 0
v 2 0 0
v 2 1 0
f 4 5 6
`;

it('glTF: one part per mesh node, named, in file order, with its own place and material', () => {
  const parts = splitParts(parseModelBytes(twoNodes()), 'car');
  expect(parts.map((p) => p.name)).toEqual(['Left', 'Right mesh']);
  expect(parts.map((p) => p.mesh.triangleCount)).toEqual([2, 2]);
  expect(parts[0].mesh.bounds.max[0]).toBeLessThan(0);
  expect(parts[1].mesh.bounds.min[0]).toBeGreaterThan(0);
  expect(parts.map((p) => p.mesh.materials.length)).toEqual([1, 1]);
  expect(parts[0].mesh.materials[0].baseColor[2]).toBeCloseTo(1);
  expect(parts[1].mesh.materials[0].baseColor[0]).toBeCloseTo(1);
  // the same mesh objects every time (their GPU buffers are made once)
  const model = parseModelBytes(twoNodes());
  expect(splitParts(model)[0].mesh).toBe(splitParts(model)[0].mesh);
});

it('OBJ: o objects, else g groups; an unnamed file is one part named after the file', () => {
  expect(splitParts(parseModelBytes(textBytes(OBJ))).map((p) => p.name)).toEqual(['Body', 'Wheel']);
  expect(splitParts(parseModelBytes(textBytes(OBJ.replace(/^o /gm, 'g ')))).map((p) => p.name)).toEqual(['Body', 'Wheel']);
  expect(splitParts(parseModelBytes(textBytes(OBJ.replace(/^o .*\n/gm, ''))), 'rock').map((p) => p.name)).toEqual(['rock']);
});

it('3D Object: split on gives named parts, off (and an old project) gives one; Pop out takes one of them', async () => {
  const files = new Map<string, ArrayBuffer>([['two.glb', twoNodes()]]);
  const host: Host = {
    assetInfo: (id) => (files.has(id) ? { id, name: id, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
    assetFrame: async () => null,
    assetBytes: async (id) => files.get(id) ?? null,
    decodeImageBytes: async () => null,
  };
  const t = await harness([], host);
  const project = { width: 32, height: 32, fps: 10, duration: 1, loop: true };
  const out = async (split: boolean) => (await t.run('object-3d', { shape: 'custom', model: ['two.glb'], splitParts: split }, {}, { project })).model as ModelValue;
  const on = await out(true);
  expect(on.parts.map((p) => p.name)).toEqual(['Left', 'Right mesh']);
  expect(on.parts[0].matrix).toEqual(on.parts[1].matrix); // placed by the whole file's box, so nothing moves
  expect((await out(false)).parts.map((p) => p.name)).toEqual(['two']);
  const popped = splitModel(on, 2, { posY: 1 });
  expect(popped.part.parts[0].name).toBe('Right mesh');
  expect(popped.rest.parts.map((p) => p.name)).toEqual(['Left']);

  // new nodes are on; a node saved without the setting is off
  const registry = t.registry;
  expect(addNode(createGraph(), registry, 'object-3d').node.params.splitParts).toBe(true);
  expect((registry.get('object-3d')!.params.splitParts as { absent?: unknown }).absent).toBe(false);
});
