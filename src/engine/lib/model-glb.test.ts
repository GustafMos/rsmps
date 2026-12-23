/**
 * "Save 3D as .glb": read back with the repo's own loader and by hand; the UVs are the Material's placement, the pictures its pictures.
 * What moves is read back by a small player (node placements at a time, hierarchy, skinning) and compared with what the engine gives.
 */
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, uid } from '../graph';
import { makeGroup } from '../group';
import { harness } from '../testing';
import type { GraphDoc, Host, MaterialValue, ModelPart } from '../types';
import { HUMAN_BONES, NAME_SETS, addMesh, addSkin, boxManGlb, boxMesh, morphStripGlb, moveMatrices, pack } from './character-testutil';
import { applyPose, newSkeleton, poseOf, sampleClip } from './character-skin';
import { wrapBounds } from './gen-phys-maps';
import { parseGltf } from './gen-gltf';
import { buildGltfParts, quadMesh, toGlb } from './gen-model-testutil';
import type { ParsedModel } from './gen-model';
import { toPhysical } from './mat-mix';
import { placement, settingsOf } from './mesh-displace';
import { PHYS_DEFAULTS } from './gen-physical';
import { partsToGlb, type GlbResult } from './model-glb';
import { materialNamer, modelPartsOf, modelSizeOf, movingPartsOf, namedParts, remembered } from './model-save';
import { pieceParts } from './mesh-pieces';
import { mul4 } from './path-copies';
import { scaling } from './place-parts';
import { primitiveMesh } from './primitive-mesh';

/* eslint-disable @typescript-eslint/no-explicit-any */
function open(r: GlbResult) {
  const g = r.glb;
  const len = new DataView(g.buffer, g.byteOffset).getUint32(12, true);
  const json: any = JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + len)));
  const bin = g.subarray(20 + len + 8);
  const view = (i: number) => bin.slice(json.bufferViews[i].byteOffset, json.bufferViews[i].byteOffset + json.bufferViews[i].byteLength);
  const read = (i: number): ArrayLike<number> & Iterable<number> => {
    const a = json.accessors[i];
    const bytes = view(a.bufferView);
    return a.componentType === 5126 ? new Float32Array(bytes.buffer) : a.componentType === 5123 ? new Uint16Array(bytes.buffer) : new Uint32Array(bytes.buffer);
  };
  const image = async (texture: number) => {
    const { data, info } = await sharp(Buffer.from(view(json.images[json.textures[texture].source].bufferView))).raw().toBuffer({ resolveWithObject: true });
    return { data, ...info };
  };
  return { json, read, image, load: () => parseGltf(g.slice().buffer as ArrayBuffer) };
}

const at = (x: number, y: number, z: number, s = [1, 1, 1]) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, x, y, z, 1];

/** Model files the tests put into the engine, by id. */
const files = new Map<string, ArrayBuffer>();
const host: Host = {
  assetInfo: (id) => (files.has(id) ? { id, name: id, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
  assetFrame: async () => null,
  assetBytes: async (id) => files.get(id) ?? null,
};
let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  h = await harness([], host);
});
async function save(parts: ModelPart[], scale?: number) {
  h.gpu.begin('test glb');
  try {
    return await partsToGlb(h.gpu.facade(), parts, { scale });
  } finally {
    h.gpu.end();
  }
}

it('reads back with the loader: positions, winding, normals, names and colours', async () => {
  const cube = primitiveMesh('cube')!;
  const parts: ModelPart[] = [
    { name: 'Wheel', mesh: cube, matrix: at(1, 2, 3), tint: { mode: 'override', color: [1, 0.5, 0, 1] } },
    { name: 'Wheel', mesh: cube, matrix: at(-4, 0, 0, [-1, 1, 1]), tint: { mode: 'override', color: [1, 0.5, 0, 1] } },
    { mesh: cube, matrix: at(0, 0, 5), shading: 'unlit' },
  ];
  const r = await save(parts, 0.5);
  const file = open(r);
  expect(r.parts).toBe(3);
  expect(r.triangles).toBe(cube.triangleCount * 3);
  expect(file.json.nodes.map((n: any) => n.name)).toEqual(['Wheel', 'Wheel 2', 'Part', 'RSMPS']);
  expect(file.json.nodes[3].scale).toEqual([0.5, 0.5, 0.5]);
  expect(file.json.meshes.length).toBe(2); // the two wheels are one mesh
  expect(file.json.extensionsUsed).toEqual(['KHR_materials_unlit']);
  const m = file.load();
  expect(m.split!.names).toEqual(['Wheel', 'Wheel 2', 'Part']);
  expect(m.materials[m.groups[0].material].baseColor.map((v) => Math.round(v * 255))).toEqual([255, 128, 0, 255]);
  // every triangle of every part, mirrored ones too, is wound the way its normals point
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k] * 3);
    const P = m.positions, N = m.normals;
    const u = [0, 1, 2].map((i) => P[b + i] - P[a + i]), v = [0, 1, 2].map((i) => P[c + i] - P[a + i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    // (engine space: a front face's cross product points inward)
    expect(n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]).toBeLessThan(0);
  }
  // the first part: the same points, moved and scaled as placed
  const first = new Set<string>();
  for (let i = 0; i < cube.vertexCount; i++) first.add([0, 1, 2].map((k) => ((cube.positions[i * 3 + k] + [1, 2, 3][k]) * 0.5).toFixed(4)).join());
  const got = new Set<string>();
  for (let i = 0; i < m.vertexCount; i++) got.add([0, 1, 2].map((k) => m.positions[i * 3 + k].toFixed(4)).join());
  for (const p of first) expect(got.has(p)).toBe(true);
});

/** A picture of four colours and a grey ramp as roughness, on a Physical material. */
async function material(params: Record<string, unknown>): Promise<MaterialValue> {
  const color = h.fromFn(16, 16, (x, y) => [x < 8 ? 220 : 30, y < 8 ? 200 : 40, 90, 255]);
  const rough = h.fromFn(16, 16, (x) => [x * 16, x * 16, x * 16, 255]);
  return (await h.run('material', { model: 'physical', roughness: 0.5, metallic: 1, ...params }, { colorMap: color, roughnessMap: rough })).material as MaterialValue;
}

describe('UVs are the placement of the Material', () => {
  for (const [shape, params] of [
    ['cube', { mapPlace: 'box' }],
    ['cube', { mapPlace: 'wrap' }],
    ['sphere', { mapPlace: 'box', mapGrain: 'y', mapTurn: 30, textureScale: 1.7, textureOffsetX: 0.2, textureOffsetY: -0.1 }],
    ['sphere', { mapPlace: 'wrap', mapGrain: 'y', mapTurn: 90 }],
    ['cube', { mapPlace: 'front', mapFrame: 'object' }],
    ['sphere', { mapPlace: 'uv', mapTurn: 45 }],
  ] as const) {
    it(`${shape} ${JSON.stringify(params)}`, async () => {
      const mesh = primitiveMesh(shape)!;
      const m = await material(params);
      const matrix = at(0, 0, 0, [2, 1, 1.5]);
      const file = open(await save([{ mesh, matrix, material: m }]));
      const prim = file.json.meshes[0].primitives[0];
      const pos = file.read(prim.attributes.POSITION), uv = file.read(prim.attributes.TEXCOORD_0), idx = file.read(prim.indices);
      const tan = file.json.meshes[0].primitives[0].attributes.TANGENT;
      expect(tan).toBeUndefined(); // no normal picture: none needed
      const s = settingsOf(toPhysical(m), matrix);
      const place = placement(s, mesh.hasUVs, wrapBounds(mesh));
      expect(mesh.groups.length).toBeLessThanOrEqual(1);
      expect(idx.length).toBe(mesh.indices.length);
      for (let t = 0; t < idx.length; t += 3) {
        const v = [0, 1, 2].map((k) => mesh.indices[t + k]);
        const n = [0, 1, 2].map((r) => v.reduce((sum, i) => sum + mesh.normals[i * 3 + r], 0) / s.size[r]);
        place.facing(n[0], n[1], n[2]);
        const axis = [...place.weight].indexOf(Math.max(...place.weight));
        for (let k = 0; k < 3; k++) {
          const i = v[k], o = idx[t + k];
          const p = [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
          expect(pos[o * 3]).toBeCloseTo(p[0], 5);
          expect(pos[o * 3 + 2]).toBeCloseTo(-p[2], 5);
          const mu = mesh.uvs[i * 2], mv = mesh.uvs[i * 2 + 1];
          expect(uv[o * 2]).toBeCloseTo(place.u(axis, p[0], p[1], p[2], mu, mv), 5);
          expect(uv[o * 2 + 1]).toBeCloseTo(place.v(axis, p[0], p[1], p[2], mu, mv), 5);
        }
      }
    });
  }
});

it('carries the pictures: colour, roughness in G and metal in B; one Material is shared', async () => {
  // (a painted metal number arrives in the first pack, as Mix Material makes it: R rough, G metal)
  const made = await material({});
  const pack = h.fromFn(16, 16, (_x, y) => [128, y * 16, 0, 255]);
  const m: MaterialValue = { ...made, maps: { ...made.maps, packA: pack } };
  const mesh = primitiveMesh('cube')!;
  const r = await save([{ mesh, matrix: at(0, 0, 0), material: m }, { mesh, matrix: at(3, 0, 0), material: m }]);
  const file = open(r);
  expect(file.json.materials.length).toBe(1);
  expect(file.json.meshes.length).toBe(1);
  expect(file.json.images.length).toBe(2);
  const pbr = file.json.materials[0].pbrMetallicRoughness;
  expect(file.json.materials[0].alphaMode).toBeUndefined();
  const color = await file.image(pbr.baseColorTexture.index);
  expect(color.channels).toBe(3);
  const source = await h.gpu.read(m.maps.colorMap!, true);
  for (let i = 0; i < color.width * color.height; i++) for (let c = 0; c < 3; c++) expect(color.data[i * 3 + c]).toBe(source[i * 4 + c]);
  const mr = await file.image(pbr.metallicRoughnessTexture.index);
  const packA = m.maps.packA ? await h.gpu.read(m.maps.packA, true) : null;
  const roughMap = m.maps.roughnessMap ? await h.gpu.read(m.maps.roughnessMap, true) : null;
  expect(packA ?? roughMap).toBeTruthy();
  for (const [x, y] of [[1, 2], [8, 8], [14, 13]]) {
    const i = y * mr.width + x;
    let rough = packA ? packA[i * 4] / 255 : m.a[0];
    if (roughMap) rough = Math.min(1, Math.max(0.03, rough * (roughMap[i * 4] / 255) * 2));
    expect(Math.abs(mr.data[i * 3 + 1] - rough * 255)).toBeLessThanOrEqual(1);
    expect(Math.abs(mr.data[i * 3 + 2] - (packA ? packA[i * 4 + 1] : m.a[1] * 255))).toBeLessThanOrEqual(1);
  }
});

it('writes glass, coat and see-through only where they do something', async () => {
  const mesh = primitiveMesh('cube')!;
  const make = async (p: Record<string, unknown>) => (await h.run('material', { model: 'physical', ...p })).material as MaterialValue;
  const file = open(await save([
    { mesh, matrix: at(0, 0, 0), material: await make({}) },
    { mesh, matrix: at(2, 0, 0), material: await make({ transmission: 1, ior: 1.45, coat: 0.5 }) },
    { mesh, matrix: at(4, 0, 0), material: await make({ opacity: 0.4 }) },
    { name: 'Lamp', mesh, matrix: at(6, 0, 0), light: {} as never },
  ]));
  const [plain, glass, thin] = file.json.materials;
  expect(plain.extensions).toBeUndefined();
  expect(plain.alphaMode).toBeUndefined();
  expect(Object.keys(glass.extensions).sort()).toEqual(['KHR_materials_clearcoat', 'KHR_materials_ior', 'KHR_materials_transmission', 'KHR_materials_volume']);
  expect(thin.alphaMode).toBe('BLEND');
  expect(thin.pbrMetallicRoughness.baseColorFactor[3]).toBeCloseTo(0.4);
  expect(file.json.extensionsRequired).toBeUndefined();
});

it('a loaded surface is saved again: the same picture bytes, numbers and name, unless the look is replaced', async () => {
  const picture = async (r: number) => new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: { r, g: 128, b: 255 } } }).png().toBuffer());
  const images = [await picture(128), await picture(20)];
  const { json, bin } = buildGltfParts([
    { ...quadMesh(0, 1, { name: 'Skin', pbrMetallicRoughness: { metallicFactor: 0.3, roughnessFactor: 0.6, metallicRoughnessTexture: { index: 1 } }, normalTexture: { index: 0, scale: 0.7 }, occlusionTexture: { index: 1, strength: 0.4 }, emissiveFactor: [1, 0.5, 0], extensions: { KHR_materials_emissive_strength: { emissiveStrength: 3 } } }), uvs: [0, 0, 1, 0, 1, 1, 0, 1] },
  ]);
  const chunks = [bin, ...images];
  const joined = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    if (c !== bin) json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: c.length });
    joined.set(c, offset);
    offset += c.length;
  }
  json.buffers[0].byteLength = joined.length;
  json.images = [1, 0].map((back) => ({ bufferView: json.bufferViews.length - 1 - back, mimeType: 'image/png' }));
  json.textures = [{ source: 0 }, { source: 1 }];
  const mesh = parseGltf(toGlb(json, joined));
  const file = open(await save([{ mesh, matrix: at(0, 0, 0) }]));
  const [m] = file.json.materials;
  expect(Object.keys(m)[0]).toBe('name');
  expect(m.name).toBe('Skin');
  expect(m.pbrMetallicRoughness).toMatchObject({ metallicFactor: 0.3, roughnessFactor: 0.6 });
  expect(m.normalTexture.scale).toBe(0.7);
  expect(m.occlusionTexture).toEqual({ index: m.pbrMetallicRoughness.metallicRoughnessTexture.index, strength: 0.4 });
  expect(m.emissiveFactor).toEqual([1, 0.5, 0]);
  expect(m.extensions.KHR_materials_emissive_strength.emissiveStrength).toBe(3);
  expect(file.json.extensionsUsed).toContain('KHR_materials_emissive_strength');
  const back = file.load().materials[0].file!.pictures;
  expect(Array.from(back.normal!.bytes)).toEqual(Array.from(images[0]));
  expect(Array.from(back.metallicRoughness!.bytes)).toEqual(Array.from(images[1]));

  // an override colour or a Material: nothing of the file's surface
  for (const part of [{ tint: { mode: 'override', color: [1, 0, 0, 1] } }, { material: await material({}) }] as Partial<ModelPart>[]) {
    const [other] = open(await save([{ mesh, matrix: at(0, 0, 0), ...part }])).json.materials;
    expect(other.occlusionTexture).toBeUndefined();
    expect(other.normalTexture).toBeUndefined();
    expect(other.emissiveFactor).toBeUndefined();
  }
});

it('names materials after their node or preset group; the same look under two names stays two', async () => {
  let graph = createGraph('materials');
  const add = (type: string, params: Record<string, unknown> = {}, label?: string) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    if (label) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, label } : n)) };
    return a.node.id;
  };
  const red = add('material', {}, 'Paint');
  const same = add('material', {}, 'Paint');
  const other = add('material');
  const scene = add('scene-3d');
  // equal settings everywhere: the engine shares what it keeps, the names must not be shared
  for (const from of [red, same, other]) {
    const cube = add('object-3d', { shape: 'cube' });
    graph = connect(graph, h.registry, { node: from, port: 'material' }, { node: cube, port: 'material' });
    graph = connect(graph, h.registry, { node: cube, port: 'model' }, { node: scene, port: 'models' });
  }
  const run = async (g: GraphDoc) => {
    const parts = await modelPartsOf((node, port) => h.engine.evaluate({ graph: g, node, port }), g, h.registry, scene);
    h.gpu.begin('test glb');
    try {
      return { parts, json: open(await partsToGlb(h.gpu.facade(), parts, { materialName: materialNamer(g, h.registry) })).json };
    } finally {
      h.gpu.end();
    }
  };
  const flat = await run(graph);
  expect(flat.parts.map((q) => q.material!.from)).toEqual([red, same, other]);
  // one look, one name = one material; the same look under another name is its own
  expect(flat.json.materials.map((m: any) => m.name)).toEqual(['Paint', 'Material']);

  // the engine stamps on the way out: the same object each time, and what it keeps stays unmarked
  const value = async (node: string) => (await h.engine.evaluate({ graph, node, port: 'material' })).value as MaterialValue;
  const first = await value(red);
  expect(await value(red)).toBe(first);
  expect(first.from).toBe(red);
  expect((await value(same)).from).toBe(same);

  // a group that gives a Material (as a preset does) is what the user sees
  const grouped = makeGroup(graph, h.registry, [other]);
  const oak = { ...grouped.graph, nodes: grouped.graph.nodes.map((n) => (n.id === grouped.group.id ? { ...n, label: 'Oak' } : n)) };
  expect((await run(oak)).json.materials.map((m: any) => m.name)).toEqual(['Paint', 'Oak']);
  expect(materialNamer(oak, h.registry)(`${grouped.group.id}/${other}`)).toBe('Oak');
  expect(materialNamer(oak, h.registry)('gone')).toBeUndefined();

  // two different Materials under one name are numbered
  const rough = { ...graph, nodes: graph.nodes.map((n) => (n.id === same ? { ...n, params: { ...n.params, roughness: 0.9 } } : n)) };
  expect((await run(rough)).json.materials.map((m: any) => m.name)).toEqual(['Paint', 'Paint 2', 'Material']);
});

it('says in plain words when there is nothing to save', async () => {
  await expect(save([])).rejects.toThrow(/nothing to save as 3D/);
});

it('names parts after their node, inside groups too, and keeps two identical nodes apart', async () => {
  let graph = createGraph('names');
  const add = (type: string, params: Record<string, unknown> = {}, label?: string) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    if (label) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, label } : n)) };
    return a.node.id;
  };
  const one = add('object-3d', { shape: 'cube' }, 'Left');
  const two = add('object-3d', { shape: 'cube' }, 'Right');
  const scene = add('scene-3d');
  for (const id of [one, two]) graph = connect(graph, h.registry, { node: id, port: 'model' }, { node: scene, port: 'models' });
  const evaluate = (node: string, port: string) => h.engine.evaluate({ graph, node, port });
  const parts = await modelPartsOf(evaluate, graph, h.registry, scene);
  expect(parts.map((q) => q.name)).toEqual(['Left', 'Right']);
  expect(parts.map((q) => q.from)).toEqual([one, two]);
  // the same value again between renders, so what is kept by the value or the part holds
  const a = (await evaluate(one, 'model')).value;
  expect((await evaluate(one, 'model')).value).toBe(a);
  // inside a group the id is the path
  const grouped = makeGroup(graph, h.registry, [one]);
  const inside = await modelPartsOf((node, port) => h.engine.evaluate({ graph: grouped.graph, node, port }), grouped.graph, h.registry, scene);
  expect(inside.map((q) => q.name)).toEqual(['Left', 'Right']);
  expect(inside[0].from).toBe(`${grouped.group.id}/${one}`);
  expect(namedParts(graph, h.registry, [{ mesh: primitiveMesh('cube') as ParsedModel, matrix: at(0, 0, 0) }])[0].name).toBeUndefined();
});

it('names copies after the shape they copy, and a node without a label after an id someone wrote', async () => {
  const run = async (label: string | undefined, id: string) => {
    let graph = createGraph('copies');
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
      graph = a.graph;
      return a.node.id;
    };
    const wheel = add('modeler-3d', { startShape: 'recipe', recipe: 'cyl 0.2 0.1 12' });
    const copies = add('model-array');
    graph = connect(graph, h.registry, { node: wheel, port: 'model' }, { node: copies, port: 'model' });
    // (as in a file written by hand)
    graph = JSON.parse(JSON.stringify(graph).replaceAll(wheel, id));
    graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, label } : n)) };
    const parts = await modelPartsOf((node, port) => h.engine.evaluate({ graph, node, port }), graph, h.registry, copies);
    return parts.slice(0, 2).map((q) => q.name);
  };
  expect(await run('Wheels', 'a')).toEqual(['Wheels 1', 'Wheels 2']);
  expect(await run(undefined, 'back_wheel')).toEqual(['Back wheel 1', 'Back wheel 2']);
  expect(await run(undefined, uid('n'))).toEqual(['3D Modeler 1', '3D Modeler 2']);
});

it('writes tangents that point the pictures right and up, as the normal picture is read', async () => {
  const flat = h.fromFn(4, 4, () => [128, 128, 255, 255]);
  const m = (await h.run('material', { model: 'physical', mapTurn: 30, mapGrain: 'y' }, { normalMap: flat })).material as MaterialValue;
  for (const shape of ['cube', 'sphere']) {
    const file = open(await save([{ mesh: primitiveMesh(shape)!, matrix: at(0, 0, 0, [2, 1, 1]), material: m }]));
    const prim = file.json.meshes[0].primitives[0];
    const P = file.read(prim.attributes.POSITION), N = file.read(prim.attributes.NORMAL), T = file.read(prim.attributes.TANGENT), U = file.read(prim.attributes.TEXCOORD_0), I = file.read(prim.indices);
    let right = 0, up = 0, all = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
      const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
      const x1 = U[b * 2] - U[a * 2], y1 = U[b * 2 + 1] - U[a * 2 + 1], x2 = U[c * 2] - U[a * 2], y2 = U[c * 2 + 1] - U[a * 2 + 1];
      const det = x1 * y2 - x2 * y1;
      if (Math.abs(det) < 1e-9) continue;
      const du = [0, 1, 2].map((k) => (e1[k] * y2 - e2[k] * y1) / det), dv = [0, 1, 2].map((k) => (e2[k] * x1 - e1[k] * x2) / det);
      for (const v of [a, b, c]) {
        const n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], tg = [T[v * 4], T[v * 4 + 1], T[v * 4 + 2]], w = T[v * 4 + 3];
        const bi = [n[1] * tg[2] - n[2] * tg[1], n[2] * tg[0] - n[0] * tg[2], n[0] * tg[1] - n[1] * tg[0]].map((x) => x * w);
        all++;
        if (tg[0] * du[0] + tg[1] * du[1] + tg[2] * du[2] > 0) right++;
        if (-(bi[0] * dv[0] + bi[1] * dv[1] + bi[2] * dv[2]) > 0) up++;
      }
    }
    // (on a sphere a few triangles are seen nearly edge-on by their projection)
    expect(right / all).toBeGreaterThan(shape === 'cube' ? 0.999 : 0.98);
    expect(up / all).toBeGreaterThan(shape === 'cube' ? 0.999 : 0.98);
  }
});

it('real size: parts that pass through a Group 3D with a unit are taken back out of its transform', async () => {
  let graph = createGraph('sizes');
  const add = (type: string, params: Record<string, unknown> = {}, label?: string) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    if (label) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, label } : n)) };
    return a.node.id;
  };
  const wire = (from: string, to: string) => (graph = connect(graph, h.registry, { node: from, port: 'model' }, { node: to, port: 'models' }));
  const house = add('object-3d', { shape: 'cube' }, 'House');
  const place = add('group-3d', { moveX: 300 }, 'House place');
  // moved, turned, sized and spinning, as a user may leave the World group
  const world = add('group-3d', { objectScale: 0.004, moveX: -1.2, moveY: 0.3, rotY: 30, spinY: 1, unitMetres: 0.01 }, 'World');
  const other = add('object-3d', { shape: 'sphere' }, 'Ball');
  const scene = add('scene-3d');
  for (const [a, b] of [[house, place], [place, world], [world, scene], [other, scene]]) wire(a, b);
  const evaluate = (node: string, port: string) => h.engine.evaluate({ graph, node, port, seconds: 0.7 });

  const size = await modelSizeOf(evaluate, graph, h.registry, scene);
  expect(size.metres).toBe(true);
  expect(size.notes).toEqual([]);
  const [part] = await modelPartsOf(evaluate, graph, h.registry, scene);
  // in the file: what went INTO the group (at 300 units of 1 cm), not where the group put it
  const [before] = await modelPartsOf(evaluate, graph, h.registry, place);
  const m = mul4(size.root, part.matrix);
  mul4(scaling(0.01), before.matrix).forEach((v, i) => expect(m[i]).toBeCloseTo(v, 7));
  expect([m[12], m[13], m[14]].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([3, 0, 0]);

  // upstream of the group: the numbers are only scaled
  for (const id of [house, place]) expect((await modelSizeOf(evaluate, graph, h.registry, id)).root).toEqual(scaling(0.01));
  // not on the way through it
  expect(await modelSizeOf(evaluate, graph, h.registry, other)).toMatchObject({ metres: false, root: scaling(1) });
  // inside a group node too
  const grouped = makeGroup(graph, h.registry, [world]);
  const inside = await modelSizeOf((node, port) => h.engine.evaluate({ graph: grouped.graph, node, port, seconds: 0.7 }), grouped.graph, h.registry, scene);
  inside.root.forEach((v, i) => expect(v).toBeCloseTo(size.root[i], 9));
  // two of them: the nearest wins, and it says so
  graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === place ? { ...n, params: { ...n.params, unitMetres: 1 } } : n)) };
  expect((await modelSizeOf(evaluate, graph, h.registry, scene)).notes[0]).toContain('"World"');

  // a spinning group's file has the matrix on the root; a still one plain move and size
  const turned = open(await save([part]));
  expect(turned.json.nodes.at(-1).matrix).toBeUndefined();
  h.gpu.begin('test glb');
  try {
    const made = open(await partsToGlb(h.gpu.facade(), [part], { root: size.root }));
    expect(made.json.nodes.at(-1).matrix).toHaveLength(16);
    const still = open(await partsToGlb(h.gpu.facade(), [part], { root: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1] }));
    expect(still.json.nodes.at(-1)).toMatchObject({ translation: [1, 2, -3], scale: [2, 2, 2] });
  } finally {
    h.gpu.end();
  }
});

it('an older kind of material reads its pictures by the mesh UVs, as it is drawn', async () => {
  const color = h.fromFn(16, 16, (x) => [x * 16, 80, 80, 255]);
  const m = (await h.run('material', { model: 'pbr', textureScale: 2 }, { colorMap: color })).material as MaterialValue;
  expect(m.model).toBe('pbr');
  const sphere = primitiveMesh('sphere')!;
  const uvs = Float32Array.from({ length: sphere.vertexCount * 2 }, (_, i) => sphere.positions[Math.floor(i / 2) * 3 + (i % 2)] + 0.5);
  const mesh: ParsedModel = { ...sphere, uvs, hasUVs: true };
  const file = open(await save([{ mesh, matrix: at(0, 0, 0, [2, 1, 1]), material: m }]));
  const prim = file.json.meshes[0].primitives[0];
  const uv = file.read(prim.attributes.TEXCOORD_0), idx = file.read(prim.indices);
  // as the shader has it: (2 uv - 1) x repeats + 0.5 + offset
  const [k, ox, oy] = [m.d[0], 0.5 + m.d[1], 0.5 + m.d[2]];
  for (let t = 0; t < idx.length; t++) {
    const i = mesh.indices[t];
    expect(uv[idx[t] * 2]).toBeCloseTo((uvs[i * 2] * 2 - 1) * k + ox, 5);
    expect(uv[idx[t] * 2 + 1]).toBeCloseTo((uvs[i * 2 + 1] * 2 - 1) * k + oy, 5);
  }
});

it('grain along each piece: the file has the UVs the picture is drawn with, and equal boards share their pictures', async () => {
  const made = await material({});
  const m: MaterialValue = { ...made, phys: { ...PHYS_DEFAULTS, ...made.phys, mapGrain: 'piece' } };
  const mesh = primitiveMesh('cube')!;
  const parts: ModelPart[] = [0, 1, 2].map((i) => ({ name: 'Board', mesh, matrix: at(i * 3, 0, 0, [1, 4, 1]), material: m }));
  const drawn = pieceParts(parts);
  expect(drawn[0].material!.phys!.mapPlace).toBe('uv');
  const file = open(await save(parts));
  expect(file.json.nodes.slice(0, 3).map((n: any) => n.name)).toEqual(['Board', 'Board 2', 'Board 3']);
  expect(file.json.materials.length).toBe(1);
  expect(file.json.meshes.length).toBe(3); // each board has its own stretch of wood
  drawn.forEach((_, i) => {
    const prim = file.json.meshes[file.json.nodes[i].mesh].primitives[0];
    const P = file.read(prim.attributes.POSITION), uv = file.read(prim.attributes.TEXCOORD_0), I = file.read(prim.indices);
    // the pictures' right runs along the long side (y) on the four long faces: u changes with y, v does not
    let along = 0, across = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
      if (Math.abs(P[a * 3 + 1] - P[b * 3 + 1]) + Math.abs(P[a * 3 + 1] - P[c * 3 + 1]) < 1e-6) continue; // an end
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const level = Math.abs(P[p * 3] - P[q * 3]) + Math.abs(P[p * 3 + 2] - P[q * 3 + 2]) < 1e-6;
        if (!level) continue;
        along = Math.max(along, Math.abs(uv[p * 2] - uv[q * 2]));
        across = Math.max(across, Math.abs(uv[p * 2 + 1] - uv[q * 2 + 1]));
      }
    }
    expect(along).toBeGreaterThan(0.1);
    expect(across).toBeLessThan(1e-4);
  });
});

it('Fit to pieces: the file has the fitted UVs', async () => {
  const made = await material({});
  const m: MaterialValue = { ...made, phys: { ...PHYS_DEFAULTS, ...made.phys, mapPlace: 'fit', mapTiles: [4, 12] }, d: [1, 0, 0, 0] };
  const parts: ModelPart[] = [{ name: 'Wall', mesh: primitiveMesh('cube')!, matrix: at(0, 0, 0, [1.6, 0.8, 0.2]), material: m }];
  const drawn = pieceParts(parts)[0].mesh;
  const file = open(await save(parts));
  const prim = file.json.meshes[0].primitives[0];
  const uv = file.read(prim.attributes.TEXCOORD_0), I = file.read(prim.indices);
  for (let t = 0; t < I.length; t++) {
    const v = drawn.indices[t];
    expect(uv[I[t] * 2]).toBeCloseTo(drawn.uvs[v * 2], 4);
    expect(uv[I[t] * 2 + 1]).toBeCloseTo(drawn.uvs[v * 2 + 1], 4);
  }
});

// ---------------------------------------------------------------- what moves

const mirrorZ = (v: number[]) => [v[0], v[1], -v[2]];
const apply = (m: ArrayLike<number>, v: ArrayLike<number>, w = 1) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * w);

function localMatrix(n: any): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], s = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + w * z) * s[0], 2 * (x * z - w * y) * s[0], 0,
    2 * (x * y - w * z) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + w * x) * s[1], 0,
    2 * (x * z + w * y) * s[2], 2 * (y * z - w * x) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

/** The file at `t` seconds, as any glTF player shows it: the world points (and normals) of every node with a mesh, by node name. */
function play(file: ReturnType<typeof open>, t: number): Map<string, number[][]> {
  const { json, read } = file;
  const nodes: any[] = json.nodes.map((n: any) => ({ ...n }));
  for (const c of json.animations?.[0].channels ?? []) {
    const s = json.animations[0].samplers[c.sampler];
    const times = read(s.input), values = read(s.output);
    const size = values.length / times.length;
    let a = 0;
    while (a < times.length - 2 && times[a + 1] <= t) a++;
    const f = times.length < 2 ? 0 : Math.min(1, Math.max(0, (t - times[a]) / (times[a + 1] - times[a])));
    const va = Array.from({ length: size }, (_, i) => values[a * size + i]), vb = Array.from({ length: size }, (_, i) => values[(a + 1) * size + i]);
    let v = va.map((x, i) => x + (vb[i] - x) * f);
    if (c.target.path === 'rotation') {
      const dot = va.reduce((sum, x, i) => sum + x * vb[i], 0);
      v = va.map((x, i) => x + (vb[i] * Math.sign(dot || 1) - x) * f);
      const l = Math.hypot(...v);
      v = v.map((x) => x / l);
    }
    expect(nodes[c.target.node].matrix).toBeUndefined(); // (an animated node may not have one)
    nodes[c.target.node][c.target.path] = v;
  }
  const world: number[][] = [];
  const walk = (i: number, parent: number[]) => {
    world[i] = mul4(parent, localMatrix(nodes[i]));
    for (const c of nodes[i].children ?? []) walk(c, world[i]);
  };
  for (const r of json.scenes[0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const out = new Map<string, number[][]>();
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const mesh = json.meshes[n.mesh];
    const weights: number[] = n.weights ?? mesh.weights ?? [];
    const skin = n.skin === undefined ? null : json.skins[n.skin];
    const ibm = skin ? read(skin.inverseBindMatrices) : null;
    const joints = skin?.joints.map((j: number, k: number) => mul4(world[j], Array.from({ length: 16 }, (_, c) => ibm![k * 16 + c])));
    const points: number[][] = [];
    for (const p of mesh.primitives) {
      const pos = read(p.attributes.POSITION), nrm = read(p.attributes.NORMAL), idx = read(p.indices);
      const J = skin ? read(p.attributes.JOINTS_0) : null, W = skin ? read(p.attributes.WEIGHTS_0) : null;
      const targets = (p.targets ?? []).map((m: any) => ({ pos: read(m.POSITION), nrm: m.NORMAL === undefined ? null : read(m.NORMAL) }));
      expect(targets.length).toBe(weights.length);
      for (const v of new Set(Array.from(idx))) {
        const at = [0, 1, 2].map((c) => pos[v * 3 + c] + targets.reduce((s: number, m: any, k: number) => s + weights[k] * m.pos[v * 3 + c], 0));
        const nat = [0, 1, 2].map((c) => nrm[v * 3 + c] + targets.reduce((s: number, m: any, k: number) => s + weights[k] * (m.nrm?.[v * 3 + c] ?? 0), 0));
        let P: number[], N: number[];
        if (!skin) (P = apply(world[i], at)), (N = apply(world[i], nat, 0));
        else {
          let sum = 0;
          P = [0, 0, 0];
          N = [0, 0, 0];
          for (let k = 0; k < 4; k++) {
            const w = W![v * 4 + k];
            sum += w;
            if (!w) continue;
            const a = apply(joints![J![v * 4 + k]], at), b = apply(joints![J![v * 4 + k]], nat, 0);
            for (let c = 0; c < 3; c++) (P[c] += w * a[c]), (N[c] += w * b[c]);
          }
          expect(sum).toBeCloseTo(1, 5);
        }
        const l = Math.hypot(...N) || 1;
        points.push([...P, ...N.map((x) => x / l)]);
      }
    }
    out.set(n.name.replace(/ mesh$/, ''), points);
  });
  return out;
}

/** What the engine draws, in the file's space: every part's points and normals after its placement and `root`. */
function drawn(parts: readonly ModelPart[], root: number[]): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  for (const q of parts) {
    const m = mul4(root, q.matrix);
    let name = q.name!;
    for (let n = 2; out.has(name); n++) name = `${q.name} ${n}`;
    out.set(name, [...new Set(Array.from(q.mesh.indices))].map((i) => {
      const n = apply(m, q.mesh.normals.subarray(i * 3, i * 3 + 3), 0);
      const l = Math.hypot(...n) || 1;
      return [...mirrorZ(apply(m, q.mesh.positions.subarray(i * 3, i * 3 + 3))), ...mirrorZ(n.map((x) => x / l))];
    }));
  }
  return out;
}

/** The furthest any point of one list is from the nearest of the other (both ways): [distance, difference of the normals there]. */
function far(a: number[][], b: number[][]): [number, number] {
  let d = 0, n = 0;
  for (const [from, to] of [[a, b], [b, a]]) {
    for (const p of from) {
      let best = Infinity, score = Infinity, turn = 0;
      for (const q of to) {
        const dp = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
        const dn = (p[3] - q[3]) ** 2 + (p[4] - q[4]) ** 2 + (p[5] - q[5]) ** 2;
        if (dp + dn * 1e-4 < score) (score = dp + dn * 1e-4), (best = dp), (turn = dn);
      }
      d = Math.max(d, Math.sqrt(best));
      n = Math.max(n, Math.sqrt(turn));
    }
  }
  return [d, n];
}

type Add = (type: string, params?: Record<string, unknown>, label?: string) => string;
function build(project: Partial<GraphDoc['project']>, make: (add: Add, wire: (from: string, out: string, to: string, port: string) => void) => string) {
  let graph = createGraph('Moving things');
  graph = { ...graph, project: { ...graph.project, fps: 12, duration: 2, loop: true, ...project } };
  const add: Add = (type, params = {}, label) => {
    const a = addNode(graph, h.registry, type, { x: 0, y: 0 }, params);
    graph = a.graph;
    if (label) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === a.node.id ? { ...n, label } : n)) };
    return a.node.id;
  };
  const target = make(add, (from, out, to, port) => (graph = connect(graph, h.registry, { node: from, port: out }, { node: to, port })));
  return { graph, target };
}

/** What "save as .glb" with movement does, and the engine's own parts at any time to hold the file against. */
async function moving({ graph, target }: ReturnType<typeof build>) {
  const at = (seconds: number, g = graph) => (node: string, port: string) => h.engine.evaluate({ graph: g, node, port, seconds });
  const evaluate = remembered(at(0));
  const first = await modelPartsOf(evaluate, graph, h.registry, target);
  const { root } = await modelSizeOf(evaluate, graph, h.registry, target);
  const made = await movingPartsOf(at, graph, h.registry, target, first);
  h.gpu.begin('test glb');
  let r: GlbResult;
  try {
    r = await partsToGlb(h.gpu.facade(), made.parts, { root, name: graph.name, motion: made.motion });
  } finally {
    h.gpu.end();
  }
  // (twice the frame rate, so that the moment half way between two keys can be asked for)
  const fine = { ...graph, project: { ...graph.project, fps: graph.project.fps * 2 } };
  const engine = async (seconds: number) => drawn(await modelPartsOf(at(seconds, fine), fine, h.registry, target), root);
  return { r, file: open(r), made, engine };
}

/** Every part's points at keys and half way between them, against the engine's. */
async function same(m: Awaited<ReturnType<typeof moving>>, seconds: number[], between: number, atKey = 1e-4) {
  for (const t of seconds) {
    const half = Math.round(t * 24) % 2 === 1;
    const got = play(m.file, t), want = await m.engine(t);
    expect([...got.keys()]).toEqual([...want.keys()]);
    for (const [name, points] of want) {
      const [d, n] = far(got.get(name)!, points);
      expect(d, `${name} at ${t} s`).toBeLessThan(half ? between : atKey);
      if (!half) expect(n, `${name} normals at ${t} s`).toBeLessThan(1e-3);
    }
  }
}

it('a spinning cube in a spinning Group 3D: the file moves as the picture does, between the keys too', async () => {
  const m = await moving(
    build({}, (add, wire) => {
      const cube = add('object-3d', { shape: 'cube', spinX: 1, posX: 2 }, 'Box');
      const group = add('group-3d', { spinY: 1, moveX: -1, objectScale: 0.5 });
      wire(cube, 'model', group, 'models');
      return group;
    }),
  );
  expect(m.file.json.animations.length).toBe(1);
  expect(m.file.json.animations[0].name).toBe('Moving things');
  expect(m.file.json.skins).toBeUndefined();
  expect(m.made.motion!.times.length).toBe(25);
  expect(m.file.json.animations[0].samplers.every((s: any) => s.interpolation === 'LINEAR')).toBe(true);
  await same(m, [0, 5 / 12, 13 / 24, 1.5, 47 / 24], 0.02);
  // the loop closes on the first placement
  expect(far(play(m.file, 2).get('Box')!, play(m.file, 0).get('Box')!)[0]).toBeLessThan(1e-6);
});

it('loop on: a jump back is not slid through, the last frame is held to the loop\'s end', async () => {
  // the cube's place follows the seconds: the loop's end would fly back to the start
  const m = await moving(
    build({}, (add, wire) => {
      const clock = add('time');
      const cube = add('object-3d', { shape: 'cube' }, 'Box');
      wire(clock, 'seconds', cube, 'posX');
      return cube;
    }),
  );
  const x = (t: number) => Math.max(...play(m.file, t).get('Box')!.map((p) => p[0]));
  expect(x(23 / 12) - x(0)).toBeCloseTo(23 / 12, 4);
  expect(x(2)).toBeCloseTo(x(23 / 12), 5);
  await same(m, [0, 1, 3 / 8], 1e-4);
});

it('two walking mannequins: one shape, a skeleton each, and the same pose as the engine', async () => {
  const b = build({}, (add, wire) => {
    const walk = add('animation', { move: 'walk' });
    const scene = add('scene-3d');
    for (const [label, posX, rotY] of [['Ann', -1, 0], ['Bob', 1, 40]] as const) {
      const who = add('character-3d', { posX, rotY }, label);
      wire(walk, 'body', who, 'pose');
      wire(who, 'model', scene, 'models');
    }
    return scene;
  });
  const m = await moving(b);
  const { json } = m.file;
  expect(json.skins.length).toBe(2);
  expect(json.meshes.length).toBe(1);
  expect(json.nodes.filter((n: any) => n.name === 'Hips').length).toBe(2);
  expect(new Set(json.skins[0].joints.concat(json.skins[1].joints)).size).toBe(json.skins[0].joints.length * 2);
  expect(json.animations[0].channels.every((c: any) => c.target.path === 'rotation' || c.target.path === 'translation' || c.target.path === 'scale')).toBe(true);
  expect(m.r.notes).toEqual([]);
  await same(m, [0, 7 / 12, 15 / 24, 19 / 12], 0.05);
}, 60_000);

it('a rigged file with two skins (one bone with two inverse binds) and a loose box: read back and played by 3D Character', async () => {
  const f = boxManGlb(NAME_SETS.mixamo);
  // a second skin that lists the hips as the first does and the head with another inverse bind, and a box that follows no bone
  const head = HUMAN_BONES.indexOf('head');
  const skin = addSkin(f, [0, head], moveMatrices([[0, -1, 0], [0, -1.4, 0.1]]));
  const extra = boxMesh([0, 1.6, 0.3], [0.05, 0.05, 0.05]);
  addMesh(f, { ...extra, skin, joints: [0, 0, 0, 0, 1, 1, 1, 1] });
  addMesh(f, { ...boxMesh([1.5, 0.1, 0], [0.1, 0.1, 0.1]) });
  files.set('boxman.glb', pack(f));
  const b = build({}, (add, wire) => {
    const wave = add('animation', { move: 'wave' });
    const who = add('character-3d', { character: ['boxman.glb'], posX: 0.5 }, 'Bo');
    wire(wave, 'body', who, 'pose');
    return who;
  });
  const m = await moving(b);
  const { json } = m.file;
  expect(json.skins.length).toBe(1);
  const joints: number[] = json.skins[0].joints;
  expect(new Set(joints).size).toBe(joints.length);
  // the bones once each, the head's second inverse bind, and the one that stands still
  expect(joints.length).toBe(HUMAN_BONES.length + 2);
  expect(joints.map((j) => json.nodes[j].name)).toContain('mixamorig:Head bind');
  expect(joints.map((j) => json.nodes[j].name)).toContain('boxman still');
  expect(json.nodes.filter((n: any) => n.name === 'mixamorig:Head').length).toBe(1);
  await same(m, [0, 5 / 12, 11 / 24, 13 / 12], 0.05);

  // the repo's own loader reads bones, skin and movement, and both it and 3D Character play the same pose
  const back = m.file.load();
  expect(back.rig && back.skin).toBeTruthy();
  expect(back.clips!.length).toBe(1);
  files.set('saved.glb', m.r.glb.slice().buffer as ArrayBuffer);
  for (const t of [0, 7 / 12]) {
    const want = [...(await m.engine(t)).values()].flat();
    const sk = newSkeleton(back);
    sampleClip(back.clips![0], t, true, sk.pose);
    applyPose(sk);
    const own = [...new Set(Array.from(back.indices))].map((i) => [...mirrorZ(Array.from(sk.posed.positions.subarray(i * 3, i * 3 + 3))), ...mirrorZ(Array.from(sk.posed.normals.subarray(i * 3, i * 3 + 3)))]);
    expect(far(own, want)[0]).toBeLessThan(1e-4);
    const played = (await h.run('character-3d', { character: ['saved.glb'] }, {}, { seconds: t, project: { fps: 12, duration: 2, loop: true } })).model as { parts: ModelPart[] } | null;
    const q = played?.parts[0];
    if (q) {
      // (the node stands its character on its own spot and size: compare before that)
      const got = [...new Set(Array.from(q.mesh.indices))].map((i) => [...mirrorZ(Array.from(q.mesh.positions.subarray(i * 3, i * 3 + 3))), ...mirrorZ(Array.from(q.mesh.normals.subarray(i * 3, i * 3 + 3)))]);
      expect(far(got, want)[0]).toBeLessThan(1e-4);
    }
    expect(q).toBeTruthy();
  }
}, 60_000);

it('face shapes: dense morph targets for the ones in use, their weights over time', async () => {
  files.set('face.glb', morphStripGlb());
  const m = await moving(build({ duration: 1, loop: false }, (add) => add('character-3d', { character: ['face.glb'] }, 'Face')));
  const { json, read } = m.file;
  const mesh = json.meshes[0];
  // jawOpen is never on
  expect(mesh.extras.targetNames).toEqual(['blendShape1.EyeBlink_Left']);
  expect(mesh.primitives[0].targets.length).toBe(1);
  const weights = json.animations[0].channels.filter((c: any) => c.target.path === 'weights');
  expect(weights.length).toBe(1);
  expect(json.nodes[weights[0].target.node].name).toBe('face mesh');
  expect(read(json.animations[0].samplers[weights[0].sampler].output).length).toBe(13);
  await same(m, [0, 3 / 12, 7 / 24, 1], 0.02);
  expect(m.file.load().morph!.shapes.map((s) => s.name)).toEqual(['blendShape1.EyeBlink_Left']);
});

it('a still character keeps its skeleton without an animation; a changed mesh loses it', async () => {
  const b = build({}, (add) => add('character-3d'));
  const evaluate = remembered((node, port) => h.engine.evaluate({ graph: b.graph, node, port }));
  const parts = await modelPartsOf(evaluate, b.graph, h.registry, b.target);
  expect(poseOf(parts[0].mesh)).toBeTruthy();
  const file = open(await save(parts));
  expect(file.json.skins.length).toBe(1);
  expect(file.json.animations).toBeUndefined();
  const got = play(file, 0).get('Mannequin')!;
  expect(far(got, drawn(parts, scaling(1)).get('Mannequin')!)[0]).toBeLessThan(1e-5);
  // a copy of the mesh, as a node that changes it makes: no bones, and the file says so
  const copy = await save([{ ...parts[0], mesh: { ...parts[0].mesh } }]);
  expect(open(copy).json.skins).toBeUndefined();
  expect(copy.notes).toEqual(['Posed or moving shapes are saved as they are at this moment, without bones.']);
});

it('a mirrored part turns the right way, and a part that is not there has no size', async () => {
  const cube = primitiveMesh('cube')!;
  const turn = (a: number) => [-2 * Math.cos(a), 0, -2 * -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, a, 1, 0, 1];
  const parts: ModelPart[] = [{ name: 'Mirrored', mesh: cube, matrix: turn(0) }, { name: 'Late', mesh: cube, matrix: at(0, 0, 0) }];
  const angles = [0, 1.2, 2.4, 3.6, 4.8];
  const motion = { times: [0, 1, 2, 3, 4], parts: [{ matrices: angles.map(turn), poses: null, shown: null }, { matrices: null, poses: null, shown: [false, false, true, true, false] }], notes: [] };
  h.gpu.begin('test glb');
  let file: ReturnType<typeof open>;
  try {
    file = open(await partsToGlb(h.gpu.facade(), parts, { motion }));
  } finally {
    h.gpu.end();
  }
  angles.forEach((a, k) => expect(far(play(file, k).get('Mirrored')!, drawn([{ ...parts[0], matrix: turn(a) }], scaling(1)).get('Mirrored')!)[0]).toBeLessThan(1e-5));
  // (the minus stays on one axis the whole way)
  expect(file.json.nodes[0].scale[0]).toBeCloseTo(-2, 6);
  const size = (k: number) => Math.max(...play(file, k).get('Late')!.map((p) => Math.hypot(p[0], p[1], p[2])));
  expect([0, 1, 2, 3, 4].map((k) => size(k) > 0.1)).toEqual([false, false, true, true, false]);
  expect(file.json.nodes[1].scale).toEqual([0, 0, 0]);
});

it('a walking animal keeps its skeleton too', async () => {
  const m = await moving(build({}, (add) => add('animal-3d')));
  expect(m.file.json.skins.length).toBe(1);
  expect(m.file.json.animations.length).toBe(1);
  await same(m, [0, 5 / 12, 11 / 24, 1.5], 0.05);
});
