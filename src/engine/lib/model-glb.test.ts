/** "Save 3D as .glb": read back with the repo's own loader and by hand; the UVs are the Material's placement, the pictures its pictures. */
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { makeGroup } from '../group';
import { harness } from '../testing';
import type { MaterialValue, ModelPart } from '../types';
import { wrapBounds } from './gen-phys-maps';
import { parseGltf } from './gen-gltf';
import type { ParsedModel } from './gen-model';
import { toPhysical } from './mat-mix';
import { placement, settingsOf } from './mesh-displace';
import { PHYS_DEFAULTS } from './gen-physical';
import { partsToGlb, type GlbResult } from './model-glb';
import { modelPartsOf, modelSizeOf, namedParts } from './model-save';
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

let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  h = await harness();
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
