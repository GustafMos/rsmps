/**
 * glTF 2.0 loader (.glb and self-contained .gltf). Pure TypeScript, no dependencies, no GPU.
 *
 * Supported: scenes / node hierarchy (TRS and matrix), meshes with triangle, triangle-strip and triangle-fan
 * primitives, every accessor component type (normalised or not, byteStride, sparse), POSITION, NORMAL (computed when
 * missing), TEXCOORD_0, COLOR_0, indices, materials (baseColorFactor, baseColorTexture, KHR_materials_pbrSpecularGlossiness
 * diffuse, doubleSided, alphaMode; names, metal / roughness numbers and the normal, metal-roughness, occlusion and glow pictures are kept
 * for saving only). Skins (joints, inverse bind matrices, JOINTS_0 / WEIGHTS_0), the node hierarchy and
 * animation clips (translation / rotation / scale, LINEAR and STEP; CUBICSPLINE uses its value points) are read into the
 * optional `rig`, `skin` and `clips` of the result; `positions` stay the unposed mesh, so static rendering is unchanged.
 * Morph targets (shape keys) of skinned meshes, their names, default weights and "weights" animation channels, and VRM expressions
 * (1.0 and 0.x) made of them, are read into the optional `morph`; the 3D Character node drives them. Cameras and lights are ignored and listed in `notes`.
 * Rejected with a clear message: Draco / meshopt compression, external .bin / image files, non-2.0 versions.
 */
import type { HumanoidMap, HumanoidSlot, ModelClip, ModelExpression, ModelMorph, ModelMorphShape, ModelRig, ModelSkin, RigNode } from './character-rig';
import { HUMANOID_SLOTS } from './character-rig';
import { newPose, worldMatrices } from './character-skin';
import {
  DEFAULT_MATERIAL,
  ModelError,
  checkLimits,
  computeBounds,
  computeNormals,
  packGroups,
  srgbFromLinear,
  type FilePicture,
  type FileSurface,
  type ModelMaterial,
  type ParsedModel,
} from './gen-model';

export const MSG_EXTERNAL = 'This .gltf needs its external files (.bin or image files). Export it as a single .glb instead.';
export const MSG_COMPRESSED = 'This model uses Draco or meshopt compression, which is not supported. Re-export it without Draco/meshopt compression.';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
type Mat4 = number[]; // column-major, like glTF

const nameOf = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x.trim() : undefined);

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function trs(t: number[], q: number[], s: number[]): Mat4 {
  const [x, y, z, w] = q;
  const [xx, yy, zz, xy, xz, yz, wx, wy, wz] = [x * x, y * y, z * z, x * y, x * z, y * z, w * x, w * y, w * z];
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

function nodeMatrix(node: Json): Mat4 {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.map(Number);
  return trs(node.translation ?? [0, 0, 0], node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1]);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeDataUri(uri: string): { bytes: Uint8Array; mime: string } {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(uri);
  if (!m) throw new ModelError(MSG_EXTERNAL);
  const isB64 = m[2].split(';').includes('base64');
  const bytes = isB64 ? base64ToBytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return { bytes, mime: m[1] || 'application/octet-stream' };
}

/** Split a .glb into its JSON and BIN chunks. */
function readGlb(buf: ArrayBuffer): { json: Json; bin: Uint8Array | null } {
  const dv = new DataView(buf);
  if (buf.byteLength < 20) throw new ModelError('This .glb file is truncated.');
  const version = dv.getUint32(4, true);
  if (version !== 2) throw new ModelError(`Unsupported glTF version ${version}: only glTF 2.0 is supported.`);
  let json: Json = null;
  let bin: Uint8Array | null = null;
  let at = 12;
  const total = Math.min(dv.getUint32(8, true), buf.byteLength);
  while (at + 8 <= total) {
    const len = dv.getUint32(at, true);
    const type = dv.getUint32(at + 4, true);
    const start = at + 8;
    if (start + len > buf.byteLength) throw new ModelError('This .glb file is truncated.');
    if (type === 0x4e4f534a && json === null) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
    else if (type === 0x004e4942 && bin === null) bin = new Uint8Array(buf, start, len);
    at = start + ((len + 3) & ~3);
  }
  if (!json) throw new ModelError('This .glb file has no JSON chunk.');
  return { json, bin };
}

const COMPONENT: Record<number, { size: number; read: (dv: DataView, o: number) => number; max: number }> = {
  5120: { size: 1, read: (dv, o) => dv.getInt8(o), max: 127 },
  5121: { size: 1, read: (dv, o) => dv.getUint8(o), max: 255 },
  5122: { size: 2, read: (dv, o) => dv.getInt16(o, true), max: 32767 },
  5123: { size: 2, read: (dv, o) => dv.getUint16(o, true), max: 65535 },
  5125: { size: 4, read: (dv, o) => dv.getUint32(o, true), max: 4294967295 },
  5126: { size: 4, read: (dv, o) => dv.getFloat32(o, true), max: 1 },
};
const TYPE_SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

class Reader {
  constructor(
    private json: Json,
    private buffers: Uint8Array[],
  ) {}

  private view(index: number): { dv: DataView; offset: number; length: number; stride: number } {
    const bv = this.json.bufferViews?.[index];
    if (!bv) throw new ModelError(`Broken glTF: missing bufferView ${index}.`);
    const buf = this.buffers[bv.buffer];
    if (!buf) throw new ModelError(`Broken glTF: missing buffer ${bv.buffer}.`);
    const offset = bv.byteOffset ?? 0;
    if (offset + bv.byteLength > buf.byteLength) throw new ModelError('Broken glTF: a bufferView reaches past the end of its buffer.');
    return { dv: new DataView(buf.buffer, buf.byteOffset, buf.byteLength), offset, length: bv.byteLength, stride: bv.byteStride ?? 0 };
  }

  /** Raw bytes of a bufferView (copied, so the result is a stable ArrayBuffer). */
  viewBytes(index: number): ArrayBuffer {
    const bv = this.json.bufferViews?.[index];
    if (!bv) throw new ModelError(`Broken glTF: missing bufferView ${index}.`);
    const buf = this.buffers[bv.buffer];
    if (!buf) throw new ModelError(`Broken glTF: missing buffer ${bv.buffer}.`);
    const start = buf.byteOffset + (bv.byteOffset ?? 0);
    return buf.buffer.slice(start, start + bv.byteLength) as ArrayBuffer;
  }

  /** The same bytes without a copy. */
  viewOf(index: number): Uint8Array {
    const v = this.view(index);
    return new Uint8Array(v.dv.buffer, v.dv.byteOffset + v.offset, v.length);
  }

  /** A MAT4 float accessor (inverse bind matrices): 16 numbers per entry. */
  readMat4(index: number): Float32Array {
    const acc = this.json.accessors?.[index];
    if (!acc || acc.type !== 'MAT4' || acc.componentType !== 5126) throw new ModelError('Broken glTF: inverseBindMatrices must be a MAT4 float accessor.');
    const out = new Float32Array(acc.count * 16);
    if (acc.bufferView === undefined) return out;
    const v = this.view(acc.bufferView);
    const stride = v.stride || 64;
    const base = v.offset + (acc.byteOffset ?? 0);
    if (acc.count > 0 && base + stride * (acc.count - 1) + 64 > v.offset + v.length) throw new ModelError('Broken glTF: an accessor reaches past the end of its bufferView.');
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < 16; k++) out[i * 16 + k] = v.dv.getFloat32(base + i * stride + k * 4, true);
    return out;
  }

  /** Accessor as numbers. `normalise` is honoured only when the accessor says `normalized`. */
  read(index: number): { data: Float32Array | Uint32Array; count: number; size: number } {
    const acc = this.json.accessors?.[index];
    if (!acc) throw new ModelError(`Broken glTF: missing accessor ${index}.`);
    if (acc.type === 'MAT2' || acc.type === 'MAT3' || acc.type === 'MAT4') throw new ModelError('Unsupported glTF: matrix accessors used as mesh data.');
    const comp = COMPONENT[acc.componentType];
    const size = TYPE_SIZE[acc.type];
    if (!comp || !size) throw new ModelError(`Unsupported glTF accessor (componentType ${acc.componentType}, type ${acc.type}).`);
    const count: number = acc.count;
    const integer = acc.componentType !== 5126;
    const out = integer && !acc.normalized ? new Uint32Array(count * size) : new Float32Array(count * size);
    if (acc.bufferView !== undefined) {
      const v = this.view(acc.bufferView);
      const stride = v.stride || comp.size * size;
      const base = v.offset + (acc.byteOffset ?? 0);
      if (count > 0 && base + stride * (count - 1) + comp.size * size > v.offset + v.length) {
        throw new ModelError('Broken glTF: an accessor reaches past the end of its bufferView.');
      }
      const norm = acc.normalized && integer;
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < size; k++) {
          let x = comp.read(v.dv, base + i * stride + k * comp.size);
          if (norm) x = Math.max(x / comp.max, -1);
          out[i * size + k] = x;
        }
      }
    }
    const sp = acc.sparse;
    if (sp) {
      const iv = this.view(sp.indices.bufferView);
      const vv = this.view(sp.values.bufferView);
      const ic = COMPONENT[sp.indices.componentType];
      const norm = acc.normalized && integer;
      for (let i = 0; i < sp.count; i++) {
        const target = ic.read(iv.dv, iv.offset + (sp.indices.byteOffset ?? 0) + i * ic.size);
        for (let k = 0; k < size; k++) {
          let x = comp.read(vv.dv, vv.offset + (sp.values.byteOffset ?? 0) + (i * size + k) * comp.size);
          if (norm) x = Math.max(x / comp.max, -1);
          out[target * size + k] = x;
        }
      }
    }
    return { data: out, count, size };
  }
}

interface RawPrim {
  positions: Float32Array; // local
  normals: Float32Array | null;
  uvs: Float32Array | null;
  colors: Float32Array | null; // rgba, linear
  indices: Uint32Array; // triangles
  material: number;
  world: Mat4;
  /** Which piece (mesh node) this primitive belongs to, for "Split into parts". */
  part: number;
  /** >= 0 when this primitive follows bones (a usable skin's index, or a rigid part of attachLoose), else -1. */
  skin: number;
  /** Where its joint numbers start in the combined joint list, and how many it may use. */
  jointOffset: number;
  jointCount: number;
  /** Its mesh node. */
  node: number;
  /** It has no usable bone data of its own. */
  loose: boolean;
  joints: Uint32Array | null;
  weights: Float32Array | null;
  /** Morph targets of a skinned primitive: POSITION / NORMAL offsets per target, and the mesh they belong to. */
  mesh: number;
  targets: { pos: Float32Array | null; nrm: Float32Array | null }[];
  targetNames: string[];
}

function triangulate(mode: number, idx: Uint32Array): Uint32Array {
  if (mode === 4) return idx.length % 3 === 0 ? idx : idx.slice(0, idx.length - (idx.length % 3));
  const n = idx.length;
  if (n < 3) return new Uint32Array(0);
  const out = new Uint32Array((n - 2) * 3);
  if (mode === 5) {
    for (let i = 0; i < n - 2; i++) {
      // alternate winding so every triangle faces the same way
      if (i % 2 === 0) out.set([idx[i], idx[i + 1], idx[i + 2]], i * 3);
      else out.set([idx[i + 1], idx[i], idx[i + 2]], i * 3);
    }
  } else {
    for (let i = 0; i < n - 2; i++) out.set([idx[0], idx[i + 1], idx[i + 2]], i * 3);
  }
  return out;
}

function det3(m: Mat4): number {
  return m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
}

/** Inverse transpose of the upper 3x3 (row-major 3x3 result applied as n' = N * n). */
function normalMatrix(m: Mat4): number[] {
  const a = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; // row-major 3x3
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = a;
  const c0 = a4 * a8 - a5 * a7, c1 = a5 * a6 - a3 * a8, c2 = a3 * a7 - a4 * a6;
  const det = a0 * c0 + a1 * c1 + a2 * c2 || 1;
  const inv = [c0, a2 * a7 - a1 * a8, a1 * a5 - a2 * a4, c1, a0 * a8 - a2 * a6, a2 * a3 - a0 * a5, c2, a1 * a6 - a0 * a7, a0 * a4 - a1 * a3].map((x) => x / det);
  // inverse transpose = transpose(inv)
  return [inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]];
}

export function parseGltf(buf: ArrayBuffer): ParsedModel {
  const head = buf.byteLength >= 4 ? new DataView(buf).getUint32(0, true) : 0;
  let json: Json;
  let bin: Uint8Array | null = null;
  if (head === 0x46546c67) {
    ({ json, bin } = readGlb(buf));
  } else {
    try {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf)));
    } catch {
      throw new ModelError('This file is not a valid glTF (.glb or .gltf).');
    }
  }
  if (!json || typeof json !== 'object' || !json.asset) throw new ModelError('This file is not a valid glTF (.glb or .gltf).');
  if (String(json.asset.version ?? '2.0').split('.')[0] !== '2') throw new ModelError(`Unsupported glTF version ${json.asset.version}: only glTF 2.0 is supported.`);

  const used: string[] = [...(json.extensionsRequired ?? []), ...(json.extensionsUsed ?? [])];
  if (used.includes('KHR_draco_mesh_compression') || used.includes('EXT_meshopt_compression') || used.includes('KHR_meshopt_compression')) {
    throw new ModelError(MSG_COMPRESSED);
  }
  const notes: string[] = [];

  const buffers: Uint8Array[] = (json.buffers ?? []).map((b: Json, i: number) => {
    if (b.uri === undefined) {
      if (i === 0 && bin) return bin;
      throw new ModelError('Broken glTF: a buffer has no data.');
    }
    if (typeof b.uri === 'string' && b.uri.startsWith('data:')) return decodeDataUri(b.uri).bytes;
    throw new ModelError(MSG_EXTERNAL);
  });
  const reader = new Reader(json, buffers);

  // --- materials ---------------------------------------------------------
  const images: Json[] = json.images ?? [];
  const textureCache = new Map<number, ModelMaterial['texture']>();
  const loadTexture = (texIndex: number | undefined): ModelMaterial['texture'] => {
    if (texIndex === undefined) return null;
    if (textureCache.has(texIndex)) return textureCache.get(texIndex)!;
    const tex = json.textures?.[texIndex];
    const img = tex ? images[tex.source ?? tex.extensions?.EXT_texture_webp?.source ?? -1] : undefined;
    let out: ModelMaterial['texture'] = null;
    if (img) {
      if (img.bufferView !== undefined) out = { data: reader.viewBytes(img.bufferView), mime: img.mimeType ?? 'image/png' };
      else if (typeof img.uri === 'string' && img.uri.startsWith('data:')) {
        const d = decodeDataUri(img.uri);
        out = { data: d.bytes.buffer.slice(d.bytes.byteOffset, d.bytes.byteOffset + d.bytes.byteLength) as ArrayBuffer, mime: img.mimeType ?? d.mime };
      } else throw new ModelError(MSG_EXTERNAL);
    }
    textureCache.set(texIndex, out);
    return out;
  };
  // the pictures kept for saving: one that cannot be had is left out, never an error
  const pictureCache = new Map<number, FilePicture | undefined>();
  const keptPicture = (info: Json): FilePicture | undefined => {
    if (!info || (info.texCoord ?? 0) !== 0 || info.extensions?.KHR_texture_transform) return undefined;
    const tex = json.textures?.[info.index];
    const source: number = tex?.source ?? tex?.extensions?.EXT_texture_webp?.source ?? -1;
    if (pictureCache.has(source)) return pictureCache.get(source);
    const img = images[source];
    let out: FilePicture | undefined;
    try {
      if (img?.bufferView !== undefined) out = { bytes: reader.viewOf(img.bufferView), mime: img.mimeType ?? 'image/png' };
      else if (typeof img?.uri === 'string' && img.uri.startsWith('data:')) {
        const d = decodeDataUri(img.uri);
        out = { bytes: d.bytes, mime: img.mimeType ?? d.mime };
      }
    } catch {
      out = undefined; // broken
    }
    pictureCache.set(source, out);
    return out;
  };
  const surfaceOf = (m: Json, sg: boolean): FileSurface => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const pictures: FileSurface['pictures'] = {};
    const keep = (name: keyof FileSurface['pictures'], info: Json) => {
      const p = keptPicture(info);
      if (p) pictures[name] = p;
    };
    keep('normal', m.normalTexture);
    keep('occlusion', m.occlusionTexture);
    keep('emissive', m.emissiveTexture);
    if (!sg) keep('metallicRoughness', pbr.metallicRoughnessTexture);
    // without its picture, a number that only scaled it says something else: the plain surface, and no glow
    const plain = sg || (!!pbr.metallicRoughnessTexture && !pictures.metallicRoughness);
    const out: FileSurface = { metallic: plain ? 0 : Number(pbr.metallicFactor ?? 1), roughness: plain ? 0.8 : Number(pbr.roughnessFactor ?? 1), pictures };
    const e: number[] | undefined = m.emissiveFactor;
    if (e?.some((v) => v > 0) && (!m.emissiveTexture || pictures.emissive)) {
      out.emissive = [e[0], e[1], e[2]];
      const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength;
      if (strength !== undefined) out.emissiveStrength = strength;
    }
    if (pictures.normal && m.normalTexture.scale !== undefined) out.normalScale = m.normalTexture.scale;
    if (pictures.occlusion && m.occlusionTexture.strength !== undefined) out.occlusionStrength = m.occlusionTexture.strength;
    return out;
  };
  const materials: ModelMaterial[] = [];
  const matOf = (m: Json): ModelMaterial => {
    const sg = m.extensions?.KHR_materials_pbrSpecularGlossiness;
    const pbr = m.pbrMetallicRoughness ?? {};
    const f: number[] = sg ? (sg.diffuseFactor ?? [1, 1, 1, 1]) : (pbr.baseColorFactor ?? [1, 1, 1, 1]);
    const texInfo = sg ? sg.diffuseTexture : pbr.baseColorTexture;
    const mode: string = m.alphaMode ?? 'OPAQUE';
    const name = nameOf(m.name);
    return {
      ...(name ? { name } : {}),
      // (an unlit material has no surface to keep, and its missing numbers would read as bare metal)
      ...(m.extensions?.KHR_materials_unlit ? {} : { file: surfaceOf(m, !!sg) }),
      baseColor: [srgbFromLinear(f[0]), srgbFromLinear(f[1]), srgbFromLinear(f[2]), f[3] ?? 1],
      doubleSided: !!m.doubleSided,
      alphaMode: mode === 'MASK' ? 'mask' : mode === 'BLEND' ? 'blend' : 'opaque',
      alphaCutoff: m.alphaCutoff ?? 0.5,
      texture: texInfo && (texInfo.texCoord ?? 0) === 0 ? loadTexture(texInfo.index) : null,
    };
  };
  const defaultMaterialIndex = () => {
    materials.push({ ...DEFAULT_MATERIAL, baseColor: [...DEFAULT_MATERIAL.baseColor] });
    return materials.length - 1;
  };
  const jsonMaterials: Json[] = json.materials ?? [];
  jsonMaterials.forEach((m) => materials.push(matOf(m)));
  let fallbackMaterial = -1;

  // --- geometry ----------------------------------------------------------
  const prims: RawPrim[] = [];
  // Bones: every skin a mesh uses is added to ONE joint list, in order of first use (the first skin keeps its joint numbers).
  const jointNodes: number[] = [];
  const inverseBinds: Float32Array[] = [];
  /** Where a skin's joints start in the list, or null when it cannot be used. */
  const skins = new Map<number, { offset: number; count: number } | null>();
  let primary: boolean | undefined; // whether the first skin is usable: without it the file has no bones
  const useSkin = (index: number): { offset: number; count: number } | null => {
    let s = skins.get(index);
    if (s !== undefined) return s;
    s = null;
    const first = primary === undefined;
    if (first || primary) {
      try {
        const def = json.skins[index];
        const joints: number[] = (def.joints ?? []).map(Number);
        if (joints.length > 0 && jointNodes.length + joints.length <= 65535) {
          let ibm: Float32Array;
          if (def.inverseBindMatrices !== undefined) ibm = reader.readMat4(def.inverseBindMatrices);
          else {
            ibm = new Float32Array(joints.length * 16);
            for (let j = 0; j < joints.length; j++) ibm.set(IDENTITY, j * 16);
          }
          if (ibm.length < joints.length * 16) throw new ModelError('Broken glTF: a skin has fewer inverse bind matrices than joints.');
          s = { offset: jointNodes.length, count: joints.length };
          for (const j of joints) jointNodes.push(j);
          inverseBinds.push(ibm.slice(0, joints.length * 16));
        }
      } catch (e) {
        if (first) throw e; // a broken extra skin only leaves its parts unposed
      }
    }
    if (first) primary = s !== null;
    skins.set(index, s);
    return s;
  };
  const partLabels: (string | undefined)[] = [];
  const walk = (nodeIndex: number, parent: Mat4, depth: number) => {
    if (depth > 64) throw new ModelError('Broken glTF: the node hierarchy is too deep (or loops).');
    const node = json.nodes?.[nodeIndex];
    if (!node) return;
    const world = mul(parent, nodeMatrix(node));
    if (node.mesh !== undefined) {
      const mesh = json.meshes?.[node.mesh];
      const primsBefore = prims.length;
      for (const p of mesh?.primitives ?? []) {
        if (p.extensions?.KHR_draco_mesh_compression) throw new ModelError(MSG_COMPRESSED);
        const mode = p.mode ?? 4;
        if (mode < 4 || p.attributes?.POSITION === undefined) continue; // points / lines are not rendered
        if (p.targets?.length && !notes.includes('Morph targets are ignored (the base mesh is shown).')) notes.push('Morph targets are ignored (the base mesh is shown).');
        const pos = reader.read(p.attributes.POSITION);
        if (pos.size !== 3) throw new ModelError('Broken glTF: POSITION must be a VEC3.');
        const nrm = p.attributes.NORMAL !== undefined ? reader.read(p.attributes.NORMAL) : null;
        const uv = p.attributes.TEXCOORD_0 !== undefined ? reader.read(p.attributes.TEXCOORD_0) : null;
        const col = p.attributes.COLOR_0 !== undefined ? reader.read(p.attributes.COLOR_0) : null;
        let idx: Uint32Array;
        if (p.indices !== undefined) idx = Uint32Array.from(reader.read(p.indices).data as ArrayLike<number>);
        else idx = Uint32Array.from({ length: pos.count }, (_, i) => i);
        for (let i = 0; i < idx.length; i++) if (idx[i] >= pos.count) throw new ModelError('Broken glTF: an index points past the end of the vertex data.');
        const tris = triangulate(mode, idx);
        let skinOf = -1;
        let jointOffset = 0;
        let jointCount = 0;
        let jn: ReturnType<Reader['read']> | null = null;
        let wt: ReturnType<Reader['read']> | null = null;
        let boneData = false;
        if (node.skin !== undefined && json.skins?.[node.skin] && p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined) {
          jn = reader.read(p.attributes.JOINTS_0);
          wt = reader.read(p.attributes.WEIGHTS_0);
          if (jn.size === 4 && wt.size === 4 && jn.count === pos.count && wt.count === pos.count) {
            boneData = true;
            const s = useSkin(node.skin);
            if (s) {
              skinOf = node.skin;
              jointOffset = s.offset;
              jointCount = s.count;
            }
          }
        }
        const targets: RawPrim['targets'] = [];
        if (skinOf >= 0 && Array.isArray(p.targets)) {
          for (const t of p.targets) {
            const tp = t?.POSITION !== undefined ? reader.read(t.POSITION) : null;
            const tn = t?.NORMAL !== undefined ? reader.read(t.NORMAL) : null;
            targets.push({
              pos: tp && tp.size === 3 && tp.count === pos.count ? (tp.data as Float32Array) : null,
              nrm: tn && tn.size === 3 && tn.count === pos.count ? (tn.data as Float32Array) : null,
            });
          }
        }
        const nameList = (x: Json): string[] | null => (Array.isArray(x) && x.every((n) => typeof n === 'string') ? x : null);
        const targetNames = nameList(p.extras?.targetNames) ?? nameList(mesh?.extras?.targetNames) ?? [];
        let colors: Float32Array | null = null;
        if (col) {
          colors = new Float32Array(pos.count * 4);
          for (let i = 0; i < pos.count; i++) {
            for (let k = 0; k < 3; k++) colors[i * 4 + k] = col.data[i * col.size + k] as number;
            colors[i * 4 + 3] = col.size === 4 ? (col.data[i * 4 + 3] as number) : 1;
          }
        }
        let material = p.material ?? -1;
        if (material < 0 || material >= jsonMaterials.length) {
          if (fallbackMaterial < 0) fallbackMaterial = defaultMaterialIndex();
          material = fallbackMaterial;
        }
        prims.push({
          positions: pos.data as Float32Array,
          normals: nrm && nrm.size === 3 ? (nrm.data as Float32Array) : null,
          uvs: uv && uv.size === 2 ? (uv.data as Float32Array) : null,
          colors,
          indices: tris,
          material,
          world,
          part: partLabels.length,
          skin: skinOf,
          jointOffset,
          jointCount,
          node: nodeIndex,
          // a mesh without bone data may still hang on a bone (see below); one of an unusable skin stays put
          loose: !boneData,
          joints: skinOf >= 0 ? (jn!.data as Uint32Array) : null,
          weights: skinOf >= 0 ? (wt!.data as Float32Array) : null,
          mesh: node.mesh,
          targets,
          targetNames,
        });
      }
      // one piece per mesh node that has triangles, in the order the file lists them
      if (prims.length > primsBefore) partLabels.push(nameOf(node.name) ?? nameOf(mesh?.name));
      const skinNote = 'Skinned meshes are shown in their rest pose (the 3D Character node poses them).';
      if (node.skin !== undefined && !notes.includes(skinNote)) notes.push(skinNote);
    }
    for (const c of node.children ?? []) walk(c, world, depth + 1);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  if (scene?.nodes?.length) for (const n of scene.nodes) walk(n, IDENTITY, 0);
  else {
    const isChild = new Set<number>();
    (json.nodes ?? []).forEach((n: Json) => (n.children ?? []).forEach((c: number) => isChild.add(c)));
    (json.nodes ?? []).forEach((_: Json, i: number) => !isChild.has(i) && walk(i, IDENTITY, 0));
  }
  if (json.animations?.length) notes.push('Animations are ignored (the model is shown still; the 3D Character node plays them).');
  if (!prims.length) throw new ModelError('This file contains no triangle meshes to draw.');

  // --- merge into one vertex / index set (engine space) -------------------
  let vertexCount = 0;
  let triangleCount = 0;
  for (const p of prims) {
    vertexCount += p.positions.length / 3;
    triangleCount += p.indices.length / 3;
  }
  checkLimits(vertexCount, triangleCount);

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Uint8Array(vertexCount * 4).fill(255);
  let hasUVs = false;
  let hasColors = false;
  const lists: { material: number; indices: Uint32Array; part: number }[] = [];
  let vo = 0;
  const withBones = jointNodes.length > 0;
  const rig: ModelRig | undefined = withBones ? buildRig(json) : undefined;
  if (rig) attachLoose(json, rig, prims, jointNodes, inverseBinds);
  const skinned = withBones ? new Uint8Array(vertexCount) : null;
  const jointIndices = withBones ? new Uint16Array(vertexCount * 4) : null;
  const weights = withBones ? new Float32Array(vertexCount * 4) : null;
  const rawPositions = withBones ? new Float32Array(vertexCount * 3) : null;
  const rawNormals = withBones ? new Float32Array(vertexCount * 3) : null;
  const shapeAcc = new Map<string, { name: string; mesh: number; index: number; verts: number[]; dPos: number[]; dNrm: number[]; hasNrm: boolean }>();
  for (const p of prims) {
    const n = p.positions.length / 3;
    const nm = normalMatrix(p.world);
    const nrm = p.normals ?? computeNormals(p.positions, p.indices);
    if (withBones && p.skin >= 0 && p.joints && p.weights) {
      for (let i = 0; i < n; i++) {
        const v = vo + i;
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const j = p.joints[i * 4 + k];
          const w = j < p.jointCount && p.weights[i * 4 + k] > 0 ? p.weights[i * 4 + k] : 0;
          jointIndices![v * 4 + k] = j < p.jointCount ? p.jointOffset + j : 0;
          weights![v * 4 + k] = w;
          sum += w;
        }
        if (sum > 1e-6) {
          for (let k = 0; k < 4; k++) weights![v * 4 + k] /= sum;
          skinned![v] = 1;
          for (let k = 0; k < 3; k++) {
            rawPositions![v * 3 + k] = p.positions[i * 3 + k];
            rawNormals![v * 3 + k] = nrm[i * 3 + k];
          }
        }
      }
    }
    if (withBones && p.skin >= 0) {
      p.targets.forEach((t, ti) => {
        if (!t.pos && !t.nrm) return;
        const key = `${p.mesh}:${ti}`;
        let a = shapeAcc.get(key);
        if (!a) {
          a = { name: p.targetNames[ti] ?? `Target ${ti + 1}`, mesh: p.mesh, index: ti, verts: [], dPos: [], dNrm: [], hasNrm: false };
          shapeAcc.set(key, a);
        }
        if (t.nrm) a.hasNrm = true;
        for (let i = 0; i < n; i++) {
          const v = vo + i;
          if (!skinned![v]) continue;
          const dx = t.pos ? t.pos[i * 3] : 0, dy = t.pos ? t.pos[i * 3 + 1] : 0, dz = t.pos ? t.pos[i * 3 + 2] : 0;
          const nx = t.nrm ? t.nrm[i * 3] : 0, ny = t.nrm ? t.nrm[i * 3 + 1] : 0, nz = t.nrm ? t.nrm[i * 3 + 2] : 0;
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) + Math.abs(nx) + Math.abs(ny) + Math.abs(nz) < 1e-9) continue;
          a.verts.push(v);
          a.dPos.push(dx, dy, dz);
          a.dNrm.push(nx, ny, nz);
        }
      });
    }
    const flip = det3(p.world) < 0;
    const m = p.world;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]];
      const o = (vo + i) * 3;
      positions[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
      positions[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      positions[o + 2] = -(m[2] * x + m[6] * y + m[10] * z + m[14]); // engine space: mirror z
      const [nx, ny, nz] = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
      let tx = nm[0] * nx + nm[1] * ny + nm[2] * nz;
      let ty = nm[3] * nx + nm[4] * ny + nm[5] * nz;
      let tz = nm[6] * nx + nm[7] * ny + nm[8] * nz;
      const l = Math.hypot(tx, ty, tz) || 1;
      tx /= l; ty /= l; tz /= l;
      normals[o] = tx;
      normals[o + 1] = ty;
      normals[o + 2] = -tz;
    }
    if (p.uvs) {
      hasUVs = true;
      uvs.set(p.uvs, vo * 2);
    }
    if (p.colors) {
      hasColors = true;
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) colors[(vo + i) * 4 + k] = Math.round(srgbFromLinear(p.colors[i * 4 + k]) * 255);
        colors[(vo + i) * 4 + 3] = Math.round(Math.min(1, Math.max(0, p.colors[i * 4 + 3])) * 255);
      }
    }
    const idx = new Uint32Array(p.indices.length);
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [p.indices[t] + vo, p.indices[t + 1] + vo, p.indices[t + 2] + vo];
      // a transform that mirrors the mesh reverses its winding (glTF spec): swap to keep it counter-clockwise
      idx[t] = a;
      idx[t + 1] = flip ? c : b;
      idx[t + 2] = flip ? b : c;
    }
    lists.push({ material: p.material, indices: idx, part: p.part });
    vo += n;
  }
  const packed = packGroups(lists);
  // the piece of each triangle, in the order packGroups lays the triangles out (by material, stable)
  const triPart = new Uint32Array(packed.indices.length / 3);
  let at = 0;
  for (const l of [...lists].sort((a, b) => a.material - b.material)) triPart.fill(l.part, at, (at += l.indices.length / 3));
  let skin: ModelSkin | undefined;
  let clips: ModelClip[] | undefined;
  let morph: ModelMorph | undefined;
  if (rig) {
    const ibm = new Float32Array(jointNodes.length * 16);
    let at = 0;
    for (const m of inverseBinds) {
      ibm.set(m, at);
      at += m.length;
    }
    skin = { joints: jointNodes, inverseBind: ibm, jointIndices: jointIndices!, weights: weights!, skinned: skinned!, rawPositions: rawPositions!, rawNormals: rawNormals! };
    if (shapeAcc.size) {
      const shapes: ModelMorphShape[] = [...shapeAcc.values()].map((a) => ({
        name: a.name,
        mesh: a.mesh,
        index: a.index,
        verts: Uint32Array.from(a.verts),
        dPos: Float32Array.from(a.dPos),
        dNrm: a.hasNrm ? Float32Array.from(a.dNrm) : null,
        defaultWeight: Number(json.meshes?.[a.mesh]?.weights?.[a.index]) || 0,
      }));
      const shapeOf = new Map<string, number>(shapes.map((sh, i) => [`${sh.mesh}:${sh.index}`, i]));
      morph = { shapes, expressions: readVrmExpressions(json, shapeOf) };
    }
    clips = readClips(json, reader, rig.nodes.length, morph);
    if (skinned!.some((v) => v === 0) && prims.some((p) => p.skin < 0)) notes.push('Parts of this model are not attached to bones and stay still.');
  } else if (json.skins?.length) {
    notes.push('The bones of this model could not be used (the mesh has no joint weights).');
  }
  if (jsonMaterials.some((m) => m.alphaMode === 'BLEND')) notes.push('Alpha-blended materials are drawn as cut-outs (no sorted transparency).');
  return {
    positions,
    normals,
    uvs,
    colors,
    indices: packed.indices,
    groups: packed.groups,
    materials,
    bounds: computeBounds(positions),
    vertexCount,
    triangleCount,
    hasUVs,
    hasColors,
    notes,
    split: { names: partLabels, triPart },
    ...(rig ? { rig, skin, clips } : {}),
    ...(morph ? { morph } : {}),
  };
}

/**
 * A mesh without bone weights that hangs on a bone or an animated node (a helmet, a sword) follows it rigidly: its node becomes
 * one more joint with an identity inverse bind matrix and every vertex gets weight 1, so at rest it is where it was.
 */
function attachLoose(json: Json, rig: ModelRig, prims: RawPrim[], jointNodes: number[], inverseBinds: Float32Array[]): void {
  const moving = new Set<number>(jointNodes);
  for (const a of json.animations ?? [])
    for (const ch of a.channels ?? []) if (ch.target?.path === 'translation' || ch.target?.path === 'rotation' || ch.target?.path === 'scale') moving.add(ch.target.node);
  const onBone = (i: number) => {
    for (let n = i, depth = 0; n >= 0 && depth <= 64; n = rig.nodes[n].parent, depth++) if (moving.has(n)) return true;
    return false;
  };
  const world = new Float32Array(rig.nodes.length * 16);
  worldMatrices(rig, newPose(rig), world);
  const jointOf = new Map<number, number>();
  for (const p of prims) {
    if (p.skin >= 0 || !p.loose || !onBone(p.node)) continue;
    // a matrix the bones cannot rebuild (mirrored, sheared) would move the part at rest: leave it where it is
    if (p.world.some((v, k) => Math.abs(v - world[p.node * 16 + k]) > 1e-4 * (1 + Math.abs(v)))) continue;
    let j = jointOf.get(p.node);
    if (j === undefined) {
      if (jointNodes.length >= 65535) continue;
      j = jointNodes.push(p.node) - 1;
      inverseBinds.push(Float32Array.from(IDENTITY));
      jointOf.set(p.node, j);
    }
    const n = p.positions.length / 3;
    p.skin = 0; // any value >= 0: it follows bones now
    p.jointOffset = j;
    p.jointCount = 1;
    p.joints = new Uint32Array(n * 4);
    p.weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) p.weights[i * 4] = 1;
    p.targets = [];
  }
}

/** The node tree of the whole file (every node, glTF indices), parents before children, plus a VRM humanoid list when there is one. */
function buildRig(json: Json): ModelRig {
  const jn: Json[] = json.nodes ?? [];
  const nodes: RigNode[] = jn.map((n) => {
    let t = n.translation ?? [0, 0, 0];
    let r = n.rotation ?? [0, 0, 0, 1];
    let sc = n.scale ?? [1, 1, 1];
    if (Array.isArray(n.matrix) && n.matrix.length === 16) ({ t, r, s: sc } = decomposeMatrix(n.matrix.map(Number)));
    const q = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
    return { name: String(n.name ?? ''), parent: -1, t: [t[0], t[1], t[2]], r: [r[0] / q, r[1] / q, r[2] / q, r[3] / q], s: [sc[0], sc[1], sc[2]] };
  });
  jn.forEach((n, i) => {
    for (const c of n.children ?? []) if (nodes[c] && nodes[c].parent < 0 && c !== i) nodes[c].parent = i;
  });
  const order: number[] = [];
  const seen = new Uint8Array(nodes.length);
  const visit = (i: number, depth: number) => {
    if (seen[i] || depth > 256) return;
    seen[i] = 1;
    order.push(i);
    for (const c of jn[i].children ?? []) if (nodes[c]?.parent === i) visit(c, depth + 1);
  };
  nodes.forEach((n, i) => n.parent < 0 && visit(i, 0));
  const rig: ModelRig = { nodes, order };
  const vrm = readVrmHumanoid(json, nodes.length);
  if (vrm) rig.vrm = vrm;
  return rig;
}

function decomposeMatrix(m: number[]): { t: number[]; r: number[]; s: number[] } {
  const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[4], m[5], m[6]) || 1, sz = Math.hypot(m[8], m[9], m[10]) || 1;
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz]; // columns
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = r;
  const tr = m00 + m11 + m22;
  let q: number[];
  if (tr > 0) {
    const k = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / k, (m02 - m20) / k, (m10 - m01) / k, k / 4];
  } else if (m00 > m11 && m00 > m22) {
    const k = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [k / 4, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k];
  } else if (m11 > m22) {
    const k = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / k, k / 4, (m12 + m21) / k, (m02 - m20) / k];
  } else {
    const k = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / k, (m12 + m21) / k, k / 4, (m10 - m01) / k];
  }
  return { t: [m[12], m[13], m[14]], r: q, s: [sx, sy, sz] };
}

/** VRM 0.x (`extensions.VRM.humanoid.humanBones`: a list) and VRM 1.0 (`extensions.VRMC_vrm.humanoid.humanBones`: an object). */
function readVrmHumanoid(json: Json, nodeCount: number): HumanoidMap | null {
  const out: HumanoidMap = {};
  const known = new Set<string>(HUMANOID_SLOTS);
  const put = (bone: unknown, node: unknown) => {
    if (typeof bone === 'string' && known.has(bone) && Number.isInteger(node) && (node as number) >= 0 && (node as number) < nodeCount) out[bone as HumanoidSlot] = node as number;
  };
  const v0 = json.extensions?.VRM?.humanoid?.humanBones;
  if (Array.isArray(v0)) for (const b of v0) put(b?.bone, b?.node);
  const v1 = json.extensions?.VRMC_vrm?.humanoid?.humanBones;
  if (v1 && typeof v1 === 'object') for (const [bone, b] of Object.entries(v1)) put(bone, (b as Json)?.node);
  return Object.keys(out).length ? out : null;
}

/** Animation clips. CUBICSPLINE channels keep only their value points (the tangents are dropped), so they play as LINEAR. */
function readClips(json: Json, reader: Reader, nodeCount: number, morph?: ModelMorph): ModelClip[] {
  const out: ModelClip[] = [];
  (json.animations ?? []).forEach((a: Json, ai: number) => {
    const channels: ModelClip['channels'] = [];
    let duration = 0;
    for (const ch of a.channels ?? []) {
      const path = ch.target?.path;
      const node = ch.target?.node;
      const sampler = a.samplers?.[ch.sampler];
      if ((path !== 'translation' && path !== 'rotation' && path !== 'scale' && path !== 'weights') || !Number.isInteger(node) || node < 0 || node >= nodeCount || !sampler) continue;
      const cubic = sampler.interpolation === 'CUBICSPLINE';
      if (path === 'weights') {
        const mesh = json.nodes?.[node]?.mesh;
        if (!morph || mesh === undefined) continue;
        const inpW = reader.read(sampler.input);
        const outW = reader.read(sampler.output);
        const keysW = inpW.count;
        const per = keysW > 0 ? Math.floor(outW.count * outW.size / (keysW * (cubic ? 3 : 1))) : 0;
        if (per === 0) continue;
        const shapes = Array.from({ length: per }, (_, i) => morph.shapes.findIndex((sh) => sh.mesh === mesh && sh.index === i));
        if (shapes.every((i) => i < 0)) continue;
        const valuesW = new Float32Array(keysW * per);
        for (let k = 0; k < keysW; k++) for (let c = 0; c < per; c++) valuesW[k * per + c] = outW.data[(cubic ? k * 3 + 1 : k) * per + c] as number;
        const timesW = Float32Array.from(inpW.data as ArrayLike<number>);
        duration = Math.max(duration, timesW[keysW - 1]);
        channels.push({ node, path, interpolation: sampler.interpolation === 'STEP' ? 'STEP' : 'LINEAR', times: timesW, values: valuesW, shapes });
        continue;
      }
      const inp = reader.read(sampler.input);
      const outp = reader.read(sampler.output);
      const size = path === 'rotation' ? 4 : 3;
      const keys = inp.count;
      if (keys === 0 || outp.count < (cubic ? keys * 3 : keys)) continue;
      const values = new Float32Array(keys * size);
      for (let k = 0; k < keys; k++) for (let c = 0; c < size; c++) values[k * size + c] = outp.data[((cubic ? k * 3 + 1 : k) * size) + c] as number;
      const times = Float32Array.from(inp.data as ArrayLike<number>);
      duration = Math.max(duration, times[keys - 1]);
      channels.push({ node, path, interpolation: sampler.interpolation === 'STEP' ? 'STEP' : 'LINEAR', times, values });
    }
    if (channels.length) out.push({ name: String(a.name ?? `Animation ${ai + 1}`), duration, channels });
  });
  return out;
}

/** VRM 0.x preset names (lower case) -> the VRM 1.0 names. */
const VRM0_PRESET: Record<string, string> = {
  a: 'aa', i: 'ih', u: 'ou', e: 'ee', o: 'oh', blink: 'blink', blink_l: 'blinkLeft', blink_r: 'blinkRight',
  joy: 'happy', angry: 'angry', sorrow: 'sad', fun: 'relaxed', lookup: 'lookUp', lookdown: 'lookDown', lookleft: 'lookLeft', lookright: 'lookRight', neutral: 'neutral',
};

/**
 * VRM expressions as lists of morph binds. VRM 1.0: `VRMC_vrm.expressions.preset` and `.custom` (binds name a node, whose mesh is
 * meant). VRM 0.x: `VRM.blendShapeMaster.blendShapeGroups` (binds name a mesh; weights are 0..100). Binds to a target that was not
 * kept as a shape are dropped.
 */
function readVrmExpressions(json: Json, shapeOf: Map<string, number>): ModelExpression[] {
  const out: ModelExpression[] = [];
  const bindsOf = (list: unknown, byNode: boolean, scale: number): ModelExpression['binds'] => {
    const binds: ModelExpression['binds'] = [];
    if (!Array.isArray(list)) return binds;
    for (const b of list) {
      const mesh = byNode ? json.nodes?.[b?.node]?.mesh : b?.mesh;
      const shape = shapeOf.get(`${mesh}:${b?.index}`);
      const weight = (typeof b?.weight === 'number' ? b.weight : byNode ? 1 : 100) * scale;
      if (shape !== undefined && weight > 0) binds.push({ shape, weight });
    }
    return binds;
  };
  const v1 = json.extensions?.VRMC_vrm?.expressions;
  if (v1 && typeof v1 === 'object') {
    for (const group of [v1.preset, v1.custom]) {
      if (!group || typeof group !== 'object') continue;
      for (const [name, e] of Object.entries(group as Record<string, Json>)) {
        const binds = bindsOf(e?.morphTargetBinds, true, 1);
        if (binds.length) out.push({ name, binds });
      }
    }
  }
  const v0 = json.extensions?.VRM?.blendShapeMaster?.blendShapeGroups;
  if (Array.isArray(v0)) {
    for (const g of v0) {
      const preset = typeof g?.presetName === 'string' ? g.presetName.toLowerCase() : 'unknown';
      const name = VRM0_PRESET[preset] ?? (typeof g?.name === 'string' ? g.name : '');
      const binds = bindsOf(g?.binds, false, 0.01);
      if (name && name !== 'neutral' && binds.length) out.push({ name, binds });
    }
  }
  return out;
}
