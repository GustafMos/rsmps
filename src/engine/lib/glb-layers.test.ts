/**
 * Worn layers in a saved .glb: the atlas (no chart over another, one density), and the baked pictures read back from the file at places
 * on the model, against the layers' own numbers and against the unlayered save of the same material.
 */
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { createGraph } from '../graph';
import { harness } from '../testing';
import type { Edge, GraphDoc, ImageValue, MaterialValue, ModelPart, NodeInstance } from '../types';
import { unwrap, type Unwrap } from './glb-layers';
import { partsToGlb, type GlbResult } from './model-glb';
import { materialNamer, modelPartsOf } from './model-save';
import { primitiveMesh } from './primitive-mesh';
import { MASK_DEFAULTS } from './surface-mask';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = { timeout: 600_000 };
let h: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  h = await harness();
});

const at = (x: number, y: number, z: number, s = [1, 1, 1]) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, x, y, z, 1];

/** No texel inside two triangles of different charts, everything inside the atlas, and the texels as large everywhere. */
function check(a: Unwrap, size: [number, number, number]) {
  const { uvs, indices, positions } = a.mesh;
  for (const v of uvs) expect(v >= 0 && v <= 1).toBe(true);
  const side = a.side;
  const owner = new Int32Array(side * side).fill(-1);
  let clashes = 0, low = Infinity, high = 0;
  for (let t = 0; t < indices.length / 3; t++) {
    const [i, j, k] = [0, 1, 2].map((n) => indices[t * 3 + n]);
    const [ax, ay, bx, by, cx, cy] = [i, j, k].flatMap((v) => [uvs[v * 2] * side, uvs[v * 2 + 1] * side]);
    const flat = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const u = [0, 1, 2].map((n) => (positions[j * 3 + n] - positions[i * 3 + n]) * size[n]);
    const w = [0, 1, 2].map((n) => (positions[k * 3 + n] - positions[i * 3 + n]) * size[n]);
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    if (area < 1e-8) continue;
    const density = Math.sqrt(Math.abs(flat) / area);
    low = Math.min(low, density);
    high = Math.max(high, density);
    for (let y = Math.floor(Math.min(ay, by, cy)); y < Math.ceil(Math.max(ay, by, cy)); y++) {
      for (let x = Math.floor(Math.min(ax, bx, cx)); x < Math.ceil(Math.max(ax, bx, cx)); x++) {
        const v = ((x + 0.5 - ax) * (cy - ay) - (y + 0.5 - ay) * (cx - ax)) / flat;
        const q = ((bx - ax) * (y + 0.5 - ay) - (by - ay) * (x + 0.5 - ax)) / flat;
        if (!(v > 0.001 && q > 0.001 && v + q < 0.999)) continue;
        if (owner[y * side + x] >= 0 && owner[y * side + x] !== a.triChart[t]) clashes++;
        owner[y * side + x] = a.triChart[t];
      }
    }
  }
  expect(clashes).toBe(0);
  return { low, high };
}

describe('the atlas', () => {
  it('a box: six charts side by side, one density', async () => {
    const size: [number, number, number] = [2, 1, 0.5];
    const a = await unwrap(primitiveMesh('cube')!, size, { texel: 1 / 100 });
    expect(Math.max(...a.triChart) + 1).toBe(6);
    const { low, high } = check(a, size);
    expect(high / low).toBeLessThan(1.001);
    expect(a.mesh.triangleCount).toBe(primitiveMesh('cube')!.triangleCount);
    // the same input, the same atlas
    const b = await unwrap(primitiveMesh('cube')!, size, { texel: 1 / 100 });
    expect([...b.mesh.uvs]).toEqual([...a.mesh.uvs]);
  });

  it('round shapes: nothing overlaps, nothing is squeezed to less than a third', async () => {
    for (const shape of ['sphere', 'torus'] as const) {
      const a = await unwrap(primitiveMesh(shape)!, [1, 1, 1], { texel: 1 / 200 });
      const { low, high } = check(a, [1, 1, 1]);
      expect(low / high).toBeGreaterThan(0.33);
    }
  });
});

function open(r: GlbResult) {
  const g = r.glb;
  const len = new DataView(g.buffer, g.byteOffset).getUint32(12, true);
  const json: any = JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + len)));
  const bin = g.subarray(20 + len + 8);
  const view = (i: number) => bin.slice(json.bufferViews[i].byteOffset, json.bufferViews[i].byteOffset + json.bufferViews[i].byteLength);
  const read = (i: number): ArrayLike<number> => {
    const a = json.accessors[i];
    const bytes = view(a.bufferView);
    return a.componentType === 5126 ? new Float32Array(bytes.buffer) : a.componentType === 5123 ? new Uint16Array(bytes.buffer) : new Uint32Array(bytes.buffer);
  };
  const images = new Map<number, Promise<{ data: Buffer; width: number; height: number }>>();
  const image = (texture: number) => {
    let p = images.get(texture);
    if (!p) images.set(texture, (p = sharp(Buffer.from(view(json.images[json.textures[texture].source].bufferView))).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => ({ data, width: info.width, height: info.height }))));
    return p;
  };
  return { json, read, image };
}

/**
 * What the file shows at a point of mesh `mesh` (its own numbers, engine space) on the face looking along `face`: colour (texture times
 * factor), roughness and metal of the textures, and the bent normal as a program reading the file builds it for a part of this size.
 */
async function lookAt(file: ReturnType<typeof open>, mesh: number, point: number[], face: number[], size = [1, 1, 1]) {
  const { json, read, image } = file;
  const p = [point[0], point[1], -point[2]], n = [face[0], face[1], -face[2]];
  for (const prim of json.meshes[mesh].primitives) {
    const P = read(prim.attributes.POSITION), N = read(prim.attributes.NORMAL), U = read(prim.attributes.TEXCOORD_0), I = read(prim.indices);
    const G = prim.attributes.TANGENT === undefined ? null : read(prim.attributes.TANGENT);
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
      if (N[a * 3] * n[0] + N[a * 3 + 1] * n[1] + N[a * 3 + 2] * n[2] < 0.9) continue;
      const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]), d = [0, 1, 2].map((k) => p[k] - P[a * 3 + k]);
      const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
      const det = dot(e1, e1) * dot(e2, e2) - dot(e1, e2) ** 2;
      const v = (dot(e2, e2) * dot(d, e1) - dot(e1, e2) * dot(d, e2)) / det, w = (dot(e1, e1) * dot(d, e2) - dot(e1, e2) * dot(d, e1)) / det;
      if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue;
      const u = [0, 1].map((k) => U[a * 2 + k] * (1 - v - w) + U[b * 2 + k] * v + U[c * 2 + k] * w);
      const material = json.materials[prim.material];
      const texel = async (texture: number | undefined) => {
        if (texture === undefined) return null;
        const img = await image(texture);
        const x = Math.floor((((u[0] % 1) + 1) % 1) * img.width), y = Math.floor((((u[1] % 1) + 1) % 1) * img.height);
        return [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
      };
      const pbr = material.pbrMetallicRoughness;
      const linear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      const srgb = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
      const color = (await texel(pbr.baseColorTexture?.index))!.map((x, k) => (k < 3 ? Math.round(srgb(linear(x / 255) * (pbr.baseColorFactor?.[k] ?? 1)) * 255) : x));
      const mr = await texel(pbr.metallicRoughnessTexture?.index);
      const tm = await texel(material.normalTexture?.index);
      // (a program moves normals by the size's inverse and tangents by the size)
      const unit = (x: number[]) => x.map((y) => y / Math.hypot(...x));
      let normal = unit([0, 1, 2].map((k) => N[a * 3 + k] / size[k]));
      if (tm && G) {
        const tan = unit([0, 1, 2].map((k) => G[a * 4 + k] * size[k])), s = G[a * 4 + 3];
        const bit = [normal[1] * tan[2] - normal[2] * tan[1], normal[2] * tan[0] - normal[0] * tan[2], normal[0] * tan[1] - normal[1] * tan[0]].map((x) => x * s);
        const m = [0, 1, 2].map((k) => (tm[k] / 255) * 2 - 1);
        const bent = [0, 1, 2].map((k) => tan[k] * m[0] + bit[k] * m[1] + normal[k] * m[2]);
        normal = bent.map((x) => x / Math.hypot(...bent));
      }
      return { color, rough: mr ? mr[1] / 255 : pbr.roughnessFactor, metal: mr ? mr[2] / 255 : pbr.metallicFactor, normal };
    }
  }
  throw new Error(`no triangle at ${point}`);
}

async function save(parts: ModelPart[], name?: (from: string) => string | undefined) {
  h.gpu.begin('test glb layers');
  try {
    return await partsToGlb(h.gpu.facade(), parts, { materialName: name });
  } finally {
    h.gpu.end();
  }
}

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const matte = (color: number[], extra: Record<string, unknown> = {}) => ({ model: 'physical', baseColor: color, roughness: 1, metallic: 0, ...extra });

it('a box with blue worn edges over red: the file has both, their roughness and metal, mirrored or not, copies sharing them', T, async () => {
  const nodes = [
    node('o', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, bevel: 0 }),
    node('ma', 'material', matte([0.8, 0.05, 0.05, 1])),
    node('mb', 'material', matte([0.05, 0.1, 0.85, 1], { roughness: 0.2, metallic: 1 })),
    node('w', 'wear-mask', { where: 'edges', width: 0.12, strength: 0.8, breakup: 0, softness: 0.05 }),
    node('x', 'mix-material', { heightBlend: 0.5 }),
    node('s', 'scene-3d'),
  ];
  const edges = [wire(0, 'o', 'model', 's', 'models'), wire(1, 'ma', 'material', 'x', 'a'), wire(2, 'mb', 'material', 'x', 'b'), wire(3, 'w', 'mask', 'x', 'where'), wire(4, 'x', 'material', 'o', 'material')];
  const graph: GraphDoc = { ...createGraph('t'), nodes, edges };
  const [part] = await modelPartsOf((n, port) => h.engine.evaluate({ graph, node: n, port }), graph, h.registry, 's');
  const parts = [part, { ...part, matrix: at(3, 0, 0, [-1, 1, 1]) }];
  const r = await save(parts, materialNamer(graph, h.registry));
  const file = open(r);
  expect(r.notes).toEqual([]);
  expect(r.triangles).toBe(part.mesh.triangleCount * 2);
  // one bake: one mesh, one material named after the Mix
  expect(file.json.meshes.length).toBe(1);
  expect(file.json.materials.length).toBe(1);
  expect(file.json.materials[0].name).toBe(materialNamer(graph, h.registry)(part.material!.from!));
  const { min, max } = part.mesh.bounds;
  const mid = [0, 1, 2].map((k) => (min[k] + max[k]) / 2), half = [0, 1, 2].map((k) => (max[k] - min[k]) / 2);
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const face = [0, 1, 2].map((k) => (k === axis ? sign : 0));
      const centre = mid.map((v, k) => v + face[k] * half[k]);
      const edge = centre.map((v, k) => (k === (axis + 1) % 3 ? v + half[k] * 0.97 : v));
      const middle = await lookAt(file, 0, centre, face), rim = await lookAt(file, 0, edge, face);
      expect(middle.color[0]).toBeGreaterThan(180);
      expect(middle.color[2]).toBeLessThan(40);
      expect(middle.rough).toBeGreaterThan(0.95);
      expect(middle.metal).toBeLessThan(0.05);
      expect(rim.color[2]).toBeGreaterThan(190);
      expect(rim.color[0]).toBeLessThan(40);
      expect(rim.rough).toBeCloseTo(0.2, 1);
      expect(rim.metal).toBeGreaterThan(0.95);
    }
  }
  expect(Buffer.from((await save(parts, materialNamer(graph, h.registry))).glb).equals(Buffer.from(r.glb))).toBe(true);
});

it('a layer over all of it matches the same material saved without layers: colour and normals, every face', T, async () => {
  const color = h.fromFn(64, 64, (x, y) => [40 + x * 3, 40 + y * 3, 90, 255]);
  const bumps = h.solid(8, 8, [190, 150, 225, 255]);
  const made = async (params: Record<string, unknown>, pictures: Record<string, ImageValue>) => (await h.run('material', { model: 'physical', ...params }, pictures)).material as MaterialValue;
  const plain = await made({ baseColor: [0.2, 0.9, 0.2, 1] }, {});
  const mask = { kind: 'surfaceMask' as const, terms: [{ ...MASK_DEFAULTS, where: 'edges' as const, width: 3, strength: 1, breakup: 0, softness: 0 }] };
  const mesh = primitiveMesh('cube')!;
  for (const params of [{ mapPlace: 'box', textureScale: 0.4 }, { mapPlace: 'box', mapTurn: 30, mapGrain: 'y', textureScale: 0.4 }, { mapPlace: 'uv', textureScale: 0.4 }]) {
    const textured = await made(params, { colorMap: color, normalMap: bumps });
    for (const matrix of [at(0, 0, 0), at(1, 2, 3, [-1.5, 1, 0.7])]) {
      const size = [Math.abs(matrix[0]), matrix[5], matrix[10]];
      const one = open(await save([{ mesh, matrix, material: textured }]));
      const layered = open(await save([{ mesh, matrix, material: { ...plain, layers: [{ material: textured, mask, heightBlend: 0 }] } }]));
      for (let axis = 0; axis < 3; axis++) {
        for (const sign of [-1, 1]) {
          const face = [0, 1, 2].map((k) => (k === axis ? sign : 0));
          const half = (mesh.bounds.max[axis] - mesh.bounds.min[axis]) / 2;
          const point = face.map((v, k) => v * half + (k === (axis + 1) % 3 ? 0.21 : k === (axis + 2) % 3 ? -0.13 : 0));
          const a = await lookAt(one, 0, point, face, size), b = await lookAt(layered, 0, point, face, size);
          for (let c = 0; c < 3; c++) expect(Math.abs(a.color[c] - b.color[c])).toBeLessThan(6);
          expect(a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] + a.normal[2] * b.normal[2]).toBeGreaterThan(0.999);
        }
      }
    }
  }
});

it('a painted glowing layer with a thick edge, on a part that is mostly see-through; a moving shape keeps the material underneath', T, async () => {
  const half = h.fromFn(32, 32, (x) => (x < 16 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const made = async (params: Record<string, unknown>) => (await h.run('material', { model: 'physical', ...params }, {})).material as MaterialValue;
  const bottom = await made({ baseColor: [0.5, 0.5, 0.5, 1], opacity: 0.5 });
  const glow = await made({ baseColor: [0.1, 0.1, 0.1, 1], emissionColor: [1, 0.5, 0, 1], emissionStrength: 3 });
  const mask = { kind: 'surfaceMask' as const, terms: [{ ...MASK_DEFAULTS, where: 'picture' as const, picture: half, strength: 0.5, breakup: 0, softness: 0 }] };
  const material: MaterialValue = { ...bottom, layers: [{ material: glow, mask, heightBlend: 0, raise: 0.01 }] };
  const mesh = primitiveMesh('cube')!;
  const file = open(await save([{ mesh, matrix: at(0, 0, 0), material }]));
  const m = file.json.materials[0];
  expect(m.alphaMode).toBe('BLEND');
  expect(m.extensions.KHR_materials_emissive_strength.emissiveStrength).toBeGreaterThan(1.5);
  const glowAt = async (x: number) => {
    const P = file.read(file.json.meshes[0].primitives[0].attributes.POSITION);
    const U = file.read(file.json.meshes[0].primitives[0].attributes.TEXCOORD_0);
    const img = await file.image(m.emissiveTexture.index);
    // the front face's own corners, met in between by its mesh UVs (x runs with u on it)
    const front = [...Array(P.length / 3).keys()].filter((v) => P[v * 3 + 2] > 0.999 * mesh.bounds.max[2]);
    const pick = (right: boolean, top: boolean) => front.find((v) => P[v * 3] > 0 === right && P[v * 3 + 1] > 0 === top)!;
    const [a, b, c, d] = [pick(false, false), pick(true, false), pick(false, true), pick(true, true)];
    const u = [0, 1].map((k) => (U[a * 2 + k] * (1 - x) + U[b * 2 + k] * x + U[c * 2 + k] * (1 - x) + U[d * 2 + k] * x) / 2);
    return img.data[(Math.floor(u[1] * img.height) * img.width + Math.floor(u[0] * img.width)) * 4];
  };
  const [left, right] = [await glowAt(0.2), await glowAt(0.8)];
  expect(Math.max(left, right)).toBeGreaterThan(200);
  expect(Math.min(left, right)).toBeLessThan(20);
  const moving = await save([{ mesh: { ...mesh, liveKey: 'cloth' }, matrix: at(0, 0, 0), material }]);
  expect(moving.notes.join(' ')).toContain('material underneath');
  expect(open(moving).json.images).toBeUndefined();
});
