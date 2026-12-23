/**
 * A 3D picture's parts as one .glb file (binary glTF 2.0) with their look. One glTF node per part under one root; the part's placement is
 * the node's matrix and the mesh stays in its own space. Engine space has z into the screen, glTF has it toward the viewer, so z is
 * mirrored (positions, normals, matrices as S M S); the winding stays (as lib/gen-gltf.ts reads it back).
 *
 * A posed character (lib/character-skin.ts `poseOf`) gets its skeleton back: the node <Name> holds the placement and has the bones and
 * the skinned mesh under it, with the UNPOSED vertices, so the bones make the pose. With `motion` (lib/model-motion.ts) what moves over
 * the project's time goes into one animation (LINEAR).
 *
 * Layered materials (Mix Material with a surface mask) are baked into pictures of the part's own, on an atlas (lib/glb-layers.ts).
 *
 * A Material's pictures are placed by three projections in RSMPS; the file gets one per triangle, baked into its UVs
 * (lib/mesh-displace.ts `placement`, the processor's version of the shaders). What a map means follows `phSurf` (lib/gen-material.ts).
 *
 * Same input, same bytes. Pure but for reading the pictures from the graphics card: call it inside a GPU scope (`Gpu.begin` / `end`),
 * with the parts' textures kept alive.
 */
import type { ImageValue, MaterialValue, ModelPart, NodeGpu } from '../types';
import { poseOf, type Pose, type PoseOrigin } from './character-skin';
import type { ModelMotion, PartMotion } from './model-motion';
import { wrapBounds } from './gen-phys-maps';
import { ATLAS_BUDGET, ATLAS_MIN, bakeLayers, pacer, texelFor, unwrap, type Baked, type Paint, type Pixels, type Unwrap } from './glb-layers';
import { PHYS_DEFAULTS, physLinear } from './gen-physical';
import { DEFAULT_MATERIAL, type FilePicture, type ModelMaterial, type ModelTexture, type ParsedModel } from './gen-model';
import { writeGlb } from './glb-write';
import { toPhysical } from './mat-mix';
import { displaceParts, placement, settingsOf, type DisplaceSettings } from './mesh-displace';
import { pieceParts } from './mesh-pieces';
import { layerTerms, upOf, type V3 } from './surface-mask';
import { pictureData, surfaceMaskParts } from './surface-mask-parts';
import { surfaceReach } from './surface-reach';
import { scaling } from './place-parts';
import { encodePngRgb, encodePngRgba } from './terrain-export';

export interface GlbOptions {
  /** Metres per scene unit (the root node's scale). */
  scale?: number;
  /** Instead of `scale`: from the scene's numbers to the file's (engine space, column-major, uniform scale): lib/model-save.ts `modelSizeOf`. */
  root?: number[];
  /** Called between parts: throw here to give up. */
  check?: () => void;
  /** Name of the root node (and of the animation). */
  name?: string;
  /** The name of the Material made by the node `from` (lib/model-save.ts `materialNamer`). Absent: Materials have no name in the file. */
  materialName?: (from: string) => string | undefined;
  /** The parts over time, for parts in this order. null = sampled and nothing moves; absent = one moment on purpose. */
  motion?: ModelMotion | null;
  /** Turns a mesh texture that is neither PNG nor JPEG (a loaded file's WebP) into a picture. Without it such a texture is left out. */
  decode?: (data: ArrayBuffer, mime: string) => Promise<ImageValue | null>;
}

export interface GlbResult {
  glb: Uint8Array;
  /** What the file does not hold as the picture shows it, in plain words. */
  notes: string[];
  parts: number;
  triangles: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

/** 32-bit FNV-1a, only to find candidates that are then compared byte by byte. */
function hashBytes(b: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return h >>> 0;
}
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The one binary buffer and everything that points into it. Equal content is stored once. */
class Store {
  chunks: Uint8Array[] = [];
  length = 0;
  bufferViews: Json[] = [];
  accessors: Json[] = [];
  images: Json[] = [];
  textures: Json[] = [];
  private views = new Map<string, { bytes: Uint8Array; index: number }[]>();
  private accessorIds = new Map<string, number>();
  private imageIds = new Map<number, number>();

  view(bytes: Uint8Array, target?: number, stride = 0): number {
    const key = `${target ?? 0}:${stride}:${bytes.length}:${hashBytes(bytes)}`;
    let list = this.views.get(key);
    if (!list) this.views.set(key, (list = []));
    const had = list.find((e) => sameBytes(e.bytes, bytes));
    if (had) return had.index;
    const index = this.bufferViews.length;
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length, ...(target ? { target } : {}) });
    this.chunks.push(bytes);
    this.length += bytes.length;
    const pad = (4 - (bytes.length % 4)) % 4;
    if (pad) {
      this.chunks.push(new Uint8Array(pad));
      this.length += pad;
    }
    list.push({ bytes, index });
    return index;
  }

  /** `target` 0 = not vertex data (animation keys, inverse binds). */
  accessor(data: Float32Array | Uint16Array | Uint32Array, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', target: number, extra: Json = {}): number {
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125;
    const stride = target === 34962 ? size * data.BYTES_PER_ELEMENT : 0;
    const a = { bufferView: this.view(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target, stride), componentType, count: data.length / size, type, ...extra };
    const key = JSON.stringify(a);
    let id = this.accessorIds.get(key);
    if (id === undefined) {
      // (glTF: vertex data that two accessors share says its stride)
      if (stride && this.accessors.some((b) => b.bufferView === a.bufferView)) this.bufferViews[a.bufferView].byteStride = stride;
      this.accessorIds.set(key, (id = this.accessors.length));
      this.accessors.push(a);
    }
    return id;
  }

  /** A texture for an encoded picture (every texture here uses the one repeating sampler). */
  texture(bytes: Uint8Array, mimeType: string): number {
    const view = this.view(bytes);
    let id = this.imageIds.get(view);
    if (id === undefined) {
      this.imageIds.set(view, (id = this.textures.length));
      this.textures.push({ sampler: 0, source: this.images.length });
      this.images.push({ bufferView: view, mimeType });
    }
    return id;
  }

  bin(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const c of this.chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

/** Bilinear, wrapping, at picture coordinates (0, 0 = top left). */
function sample(p: Pixels, u: number, v: number, c: number): number {
  const x = u * p.width - 0.5, y = v * p.height - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const at = (i: number, j: number) => p.data[(((j % p.height) + p.height) % p.height * p.width + (((i % p.width) + p.width) % p.width)) * 4 + c];
  const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
  const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
  return (a + (b - a) * fy) / 255;
}

function channelStats(p: Pixels, c: number): { mean: number; varies: boolean } {
  let sum = 0, lo = 255, hi = 0;
  for (let i = c; i < p.data.length; i += 4) {
    const v = p.data[i];
    sum += v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return { mean: sum / (p.data.length / 4) / 255, varies: hi - lo > 2 };
}

/** S M S with S = mirror z: an entry changes sign when exactly one of its row and column is z. */
const mirrorMatrix = (m: readonly number[]): number[] => m.map((v, i) => (((i >> 2) === 2) !== ((i & 3) === 2) ? -v : v) || 0);

const isIdentity = (m: readonly number[]): boolean => m.every((v, i) => v === (i % 5 === 0 ? 1 : 0));

/** The root node's placement: plain move and size where there is no turn (kinder to other programs), else the matrix. */
function placed(m: number[]): Json {
  if (isIdentity(m)) return {};
  if (![1, 2, 4, 6, 8, 9].every((i) => m[i] === 0) || m[0] <= 0 || m[5] !== m[0] || m[10] !== m[0]) return { matrix: m };
  const move = [m[12], m[13], m[14]];
  return { ...(move.some((v) => v) ? { translation: move } : {}), ...(m[0] !== 1 ? { scale: [m[0], m[0], m[0]] } : {}) };
}

function sheared(m: readonly number[]): boolean {
  const col = (c: number) => [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
  return [[0, 1], [0, 2], [1, 2]].some(([a, b]) => {
    const u = col(a), v = col(b);
    const l = Math.hypot(...u) * Math.hypot(...v);
    return l > 0 && Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / l > 1e-3;
  });
}

/** A mirrored placement as move, turn (quaternion) and size. A mirrored one has its minus on x; `was` = the turn to stay near. */
function decompose(m: readonly number[], was: number[] | null): { t: number[]; r: number[]; s: number[] } {
  const c = [0, 1, 2].map((i) => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]]);
  const size = c.map((v) => Math.hypot(v[0], v[1], v[2]));
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (dot(c[0], cross(c[1], c[2])) < 0) size[0] = -size[0];
  const t = [m[12], m[13], m[14]];
  // no size, no turn: the one before stays
  if (size.some((v) => Math.abs(v) < 1e-12)) return { t, r: was ?? [0, 0, 0, 1], s: size };
  const x = c[0].map((v) => v / size[0]);
  const d = dot(c[1], x);
  const y = unit3(c[1][0] - d * x[0], c[1][1] - d * x[1], c[1][2] - d * x[2], [0, 1, 0]);
  const z = cross(x, y);
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z;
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
  return { t, r: nearTurn(q, was), s: size };
}

/** A unit quaternion, with the sign nearest `was`. */
function nearTurn(q: ArrayLike<number>, was: number[] | null): number[] {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const sign = was && q[0] * was[0] + q[1] * was[1] + q[2] * was[2] + q[3] * was[3] < 0 ? -l : l;
  return [q[0] / sign, q[1] / sign, q[2] / sign, q[3] / sign].map((v) => v || 0);
}

const varies = (values: number[][]): boolean => values.some((v) => v.some((x, i) => Math.abs(x - values[0][i]) > 1e-6 * Math.max(1e-3, Math.abs(values[0][i]))));

/**
 * The unposed mesh of a model with bones, in the engine's space (so the writer's mirror gives the file's own vertices back), without
 * its bones. `liveKey` is the posed mesh's: Material pictures are placed with the bounds the drawing uses.
 */
function bindMesh(source: ParsedModel, liveKey: string | undefined): ParsedModel {
  const skin = source.skin!;
  const positions = source.positions.slice(), normals = source.normals.slice();
  for (let v = 0; v < source.vertexCount; v++) {
    if (!skin.skinned[v]) continue;
    for (let k = 0; k < 3; k++) {
      positions[v * 3 + k] = k === 2 ? -skin.rawPositions[v * 3 + k] : skin.rawPositions[v * 3 + k];
      normals[v * 3 + k] = k === 2 ? -skin.rawNormals[v * 3 + k] : skin.rawNormals[v * 3 + k];
    }
  }
  const { rig: _r, skin: _s, clips: _c, morph: _m, restPositions: _p, liveKey: _l, ...rest } = source;
  return { ...rest, positions, normals, ...(liveKey !== undefined ? { liveKey } : {}) };
}

/** A skeleton's joints with every bone once per inverse bind: `remap[j]` = where the model's joint j went. */
function jointsOf(source: ParsedModel) {
  const skin = source.skin!;
  const list: { node: number; inverseBind: number[] }[] = [];
  const known = new Map<string, number>();
  const remap = skin.joints.map((node, j) => {
    const inverseBind = Array.from(skin.inverseBind.subarray(j * 16, j * 16 + 16));
    const key = `${node}|${inverseBind.join()}`;
    let id = known.get(key);
    if (id === undefined) known.set(key, (id = list.push({ node, inverseBind }) - 1));
    return id;
  });
  return { list, remap };
}

/** JOINTS_0 and WEIGHTS_0 of the written vertices; `still` = the joint of those that follow no bone. */
function weightsOf(source: ParsedModel, from: readonly number[], remap: readonly number[], still: number) {
  const skin = source.skin!;
  const joints = new Uint16Array(from.length * 4), weights = new Float32Array(from.length * 4);
  from.forEach((i, v) => {
    const by = new Map<number, number>();
    if (skin.skinned[i])
      for (let k = 0; k < 4; k++) {
        const w = skin.weights[i * 4 + k];
        if (w <= 0) continue;
        const j = remap[skin.jointIndices[i * 4 + k]];
        by.set(j, (by.get(j) ?? 0) + w);
      }
    else by.set(still, 1);
    const sum = [...by.values()].reduce((a, b) => a + b, 0) || 1;
    [...by].forEach(([j, w], k) => ((joints[v * 4 + k] = j), (weights[v * 4 + k] = w / sum)));
  });
  return { joints, weights };
}

/** Face shapes of the written vertices, only those that are on at some time: their numbers, names and dense offsets. */
function shapesOf(source: ParsedModel, from: readonly number[], poses: readonly Pose[]) {
  const shapes = source.morph?.shapes ?? [];
  const used = shapes.map((_, i) => i).filter((i) => poses.some((p) => !!p.w?.[i]));
  const normals = used.some((i) => shapes[i].dNrm);
  const targets = used.map((i) => {
    const sh = shapes[i];
    const slot = new Map<number, number>();
    sh.verts.forEach((v, k) => slot.set(v, k));
    const pos = new Float32Array(from.length * 3), nrm = normals ? new Float32Array(from.length * 3) : null;
    from.forEach((v, at) => {
      const k = slot.get(v);
      if (k === undefined) return;
      for (let c = 0; c < 3; c++) {
        pos[at * 3 + c] = sh.dPos[k * 3 + c];
        if (nrm && sh.dNrm) nrm[at * 3 + c] = sh.dNrm[k * 3 + c];
      }
    });
    return { pos, nrm };
  });
  return { used, names: used.map((i) => shapes[i].name), targets };
}

/** How a part's colour is put together, as the 3D Scene does (lib/model-render.ts `fs` / `fsMat`): colours in sRGB, multiplied. */
function partColour(q: ModelPart) {
  const tint = q.tint ?? { mode: 'model' as const, color: [1, 1, 1, 1] };
  const v = q.vary ?? [1, 1, 1];
  const override = tint.mode === 'override';
  const tinted = tint.mode !== 'model';
  const mul = [0, 1, 2].map((i) => (tinted ? tint.color[i] : 1) * v[i]);
  return {
    override,
    alpha: tinted ? clamp01(tint.color[3]) : 1,
    rgb: (mat: ModelMaterial): number[] => mul.map((m, i) => (override ? 1 : mat.baseColor[i]) * m),
  };
}

interface Geometry {
  /** Where each vertex array is in the file. */
  attributes: Record<string, number>;
  /** One primitive per material group: the mesh material's index and its triangles. */
  prims: { material: number; indices: number }[];
  /** The mesh vertex every written vertex is a copy of (the projection splits them). */
  from: number[];
}

interface Look {
  /** Set where the UVs are made from the Material's placement; null = the mesh's own. */
  place: DisplaceSettings | null;
  tangents: boolean;
  /** Vertex colours go in. */
  colors: boolean;
  /** Vertex alpha goes in too (cut-outs). */
  colorAlpha: boolean;
  /** The mesh's own UVs go in as TEXCOORD_1 (its own texture under projected Material pictures). */
  meshUv: boolean;
}

const unit3 = (x: number, y: number, z: number, or: [number, number, number]): [number, number, number] => {
  const l = Math.sqrt(x * x + y * y + z * z);
  return l > 1e-12 ? [x / l, y / l, z / l] : or;
};

/** `t` laid into the surface with normal `n` (both unit or not); some direction of the surface when `t` has none. */
function inPlane(n: readonly number[], t: readonly number[]): [number, number, number] {
  const d = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
  const l = Math.hypot(t[0], t[1], t[2]);
  const x = t[0] - n[0] * d, y = t[1] - n[1] * d, z = t[2] - n[2] * d;
  if (Math.hypot(x, y, z) > 1e-6 * l) return unit3(x, y, z, [1, 0, 0]);
  return Math.abs(n[0]) < 0.9 ? unit3(1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2], [1, 0, 0]) : unit3(-n[1] * n[0], 1 - n[1] * n[1], -n[1] * n[2], [0, 1, 0]);
}

const sign3 = (n: readonly number[], t: readonly number[], b: readonly number[]): number =>
  (n[1] * t[2] - n[2] * t[1]) * b[0] + (n[2] * t[0] - n[0] * t[2]) * b[1] + (n[0] * t[1] - n[1] * t[0]) * b[2];

const groupsOf = (mesh: ParsedModel) => (mesh.groups.length ? mesh.groups : [{ start: 0, count: mesh.indices.length, material: 0 }]);

/** The vertex arrays of one mesh for one look. A vertex is split where the projection (or a flat face's normal) changes. */
function buildGeometry(store: Store, mesh: ParsedModel, flat: boolean, look: Look, onBlend: () => void): Geometry {
  const P = mesh.positions, N = mesh.normals, T = mesh.uvs, C = mesh.colors, I = mesh.indices;
  const s = look.place;
  const at = s ? placement(s, mesh.hasUVs, wrapBounds(mesh)) : null;
  const sc = s ? s.size.map((v) => Math.max(v, 1e-9)) : [1, 1, 1];
  // the size the rows were made with (lib/mesh-displace.ts `placement`)
  const placed = s && s.frame === 'object' ? [1, 1, 1] : sc;
  const byUv = !!at?.byUv;
  const ids = new Map<string, number>();
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [];
  /** Per vertex: tangent sum, bitangent sum, normal (engine space). */
  const tan: number[] = [];
  const from: number[] = [];
  const colorSize = look.colorAlpha ? 4 : 3;
  const lists: { material: number; indices: number[] }[] = [];

  for (const g of groupsOf(mesh)) {
    const indices: number[] = [];
    for (let t = g.start; t + 2 < g.start + g.count; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      let face: [number, number, number] | null = null;
      if (flat) {
        const [a, b, c] = v.map((i) => i * 3);
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
        const wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
        // (engine space: the outward side of a front face is minus the cross product)
        face = unit3(uz * wy - uy * wz, ux * wz - uz * wx, uy * wx - ux * wy, [0, 1, 0]);
      }
      let axis = 0, code = '';
      if (at) {
        const n = face ?? [0, 1, 2].map((r) => N[v[0] * 3 + r] + N[v[1] * 3 + r] + N[v[2] * 3 + r]);
        const nx = n[0] / sc[0], ny = n[1] / sc[1], nz = n[2] / sc[2];
        at.facing(nx, ny, nz);
        const w = at.weight;
        axis = w[1] > w[0] ? (w[2] > w[1] ? 2 : 1) : w[2] > w[0] ? 2 : 0;
        if (w[axis] < 0.9) onBlend();
        if (!byUv) code = `|${axis}${(axis === 0 ? nx >= 0 : axis === 1 ? ny >= 0 : nz <= 0) ? '+' : '-'}`;
      }
      const uvs = v.map((i): [number, number] => {
        if (!at) return [T[i * 2], T[i * 2 + 1]];
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        return [at.u(axis, x, y, z, T[i * 2], T[i * 2 + 1]), at.v(axis, x, y, z, T[i * 2], T[i * 2 + 1])];
      });
      // by UVs the picture's way follows the triangle's own UVs
      let du: number[] = [1, 0, 0], dv: number[] = [0, 1, 0];
      if (look.tangents) {
        if (byUv) {
          const [a, b, c] = v.map((i) => i * 3);
          const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
          const x1 = uvs[1][0] - uvs[0][0], y1 = uvs[1][1] - uvs[0][1], x2 = uvs[2][0] - uvs[0][0], y2 = uvs[2][1] - uvs[0][1];
          const det = x1 * y2 - x2 * y1;
          const r = Math.abs(det) > 1e-12 ? 1 / det : 0;
          du = [0, 1, 2].map((k) => (e1[k] * y2 - e2[k] * y1) * r);
          dv = [0, 1, 2].map((k) => (e2[k] * x1 - e1[k] * x2) * r);
        } else {
          // the rows are the gradients of u and v over the mesh's own positions
          du = [0, 1, 2].map((k) => at!.rows[axis * 6 + k] / (sc[k] * placed[k]));
          dv = [0, 1, 2].map((k) => at!.rows[axis * 6 + 3 + k] / (sc[k] * placed[k]));
        }
      }
      for (let k = 0; k < 3; k++) {
        const i = v[k];
        const n: readonly number[] = face ?? [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
        let key = `${i}${code}`;
        if (face) key += `|${face.map((x) => Math.round(x * 1e5)).join()}`;
        // (mirrored UVs meet in one vertex: two tangent signs need two vertices)
        const up = dv.map((x) => -x);
        if (byUv && look.tangents) key += sign3(n, du, up) < 0 ? '|m' : '';
        let id = ids.get(key);
        if (id === undefined) {
          ids.set(key, (id = pos.length / 3));
          from.push(i);
          pos.push(P[i * 3], P[i * 3 + 1], -P[i * 3 + 2]);
          const m = unit3(n[0], n[1], n[2], [0, 1, 0]);
          nrm.push(m[0], m[1], -m[2]);
          uv.push(uvs[k][0], uvs[k][1]);
          if (look.meshUv) uv1.push(T[i * 2], T[i * 2 + 1]);
          if (look.colors) {
            for (let c = 0; c < 3; c++) col.push(physLinear(C[i * 4 + c] / 255));
            if (look.colorAlpha) col.push(C[i * 4 + 3] / 255);
          }
          if (look.tangents) tan.push(0, 0, 0, 0, 0, 0, ...m);
        }
        if (look.tangents) for (let c = 0; c < 3; c++) (tan[id * 9 + c] += du[c]), (tan[id * 9 + 3 + c] -= dv[c]);
        indices.push(id);
      }
    }
    if (indices.length) lists.push({ material: g.material, indices });
  }

  const count = pos.length / 3;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const position = Float32Array.from(pos);
  for (let i = 0; i < position.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], position[i]);
    hi[i % 3] = Math.max(hi[i % 3], position[i]);
  }
  const attributes: Record<string, number> = {
    POSITION: store.accessor(position, 'VEC3', 34962, { min: lo, max: hi }),
    NORMAL: store.accessor(Float32Array.from(nrm), 'VEC3', 34962),
    TEXCOORD_0: store.accessor(Float32Array.from(uv), 'VEC2', 34962),
  };
  if (look.meshUv) attributes.TEXCOORD_1 = store.accessor(Float32Array.from(uv1), 'VEC2', 34962);
  if (look.colors) attributes.COLOR_0 = store.accessor(Float32Array.from(col), colorSize === 4 ? 'VEC4' : 'VEC3', 34962);
  if (look.tangents) {
    const out = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const n = tan.slice(i * 9 + 6, i * 9 + 9), t = inPlane(n, tan.slice(i * 9, i * 9 + 3)), b = tan.slice(i * 9 + 3, i * 9 + 6);
      // mirroring z turns the handedness round
      out.set([t[0], t[1], -t[2] || 0, sign3(n, t, b) < 0 ? 1 : -1], i * 4);
    }
    attributes.TANGENT = store.accessor(out, 'VEC4', 34962);
  }
  const prims = lists.map((l) => ({ material: l.material, indices: store.accessor(count <= 65535 ? Uint16Array.from(l.indices) : Uint32Array.from(l.indices), 'SCALAR', 34963) }));
  return { attributes, prims, from };
}

/** The vertex arrays of a baked part: its atlas UVs, and as tangent each chart's u direction (what lib/glb-layers.ts baked for). */
function atlasGeometry(store: Store, atlas: Unwrap, size: V3, tangents: boolean): Geometry {
  const { mesh, chart, axisU, axisV } = atlas;
  const P = mesh.positions, N = mesh.normals, I = mesh.indices;
  const n = mesh.vertexCount;
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), tangent = new Float32Array(n * 4);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) {
    for (let k = 0; k < 3; k++) {
      const x = k === 2 ? -P[v * 3 + k] : P[v * 3 + k];
      position[v * 3 + k] = x;
      lo[k] = Math.min(lo[k], position[v * 3 + k]);
      hi[k] = Math.max(hi[k], position[v * 3 + k]);
    }
    const m = unit3(N[v * 3], N[v * 3 + 1], N[v * 3 + 2], [0, 1, 0]);
    normal.set([m[0], m[1], -m[2]], v * 3);
    if (!tangents) continue;
    const c = chart[v] * 3;
    // (the u direction is in scene units along the part's axes: back into the mesh's own numbers)
    const t = inPlane(m, [axisU[c] / size[0], axisU[c + 1] / size[1], axisU[c + 2] / size[2]]);
    const up = [-axisV[c] / size[0], -axisV[c + 1] / size[1], -axisV[c + 2] / size[2]];
    tangent.set([t[0], t[1], -t[2] || 0, sign3(m, t, up) < 0 ? 1 : -1], v * 4);
  }
  const attributes: Record<string, number> = {
    POSITION: store.accessor(position, 'VEC3', 34962, { min: lo, max: hi }),
    NORMAL: store.accessor(normal, 'VEC3', 34962),
    TEXCOORD_0: store.accessor(mesh.uvs.slice(), 'VEC2', 34962),
  };
  if (tangents) attributes.TANGENT = store.accessor(tangent, 'VEC4', 34962);
  const prims = groupsOf(mesh).map((g) => {
    const list = I.subarray(g.start, g.start + g.count);
    return { material: g.material, indices: store.accessor(n <= 65535 ? Uint16Array.from(list) : Uint32Array.from(list), 'SCALAR', 34963) };
  }).filter((_, k) => groupsOf(mesh)[k].count > 0);
  return { attributes, prims, from: Array.from(atlas.from) };
}

/** A layered part's baked pictures and the atlas they lie on. Copies that look alike share one. */
interface Worn {
  atlas: Unwrap;
  baked: Baked;
  /** The textures, once written. */
  maps: { color: number; metalRough?: number; normal?: number; emissive?: number };
  /** What the material's factor still multiplies the colour by (tint and variety). */
  factor: number[];
}

/** Layered materials that can be baked: still, solid models (lib/surface-mask-parts.ts leaves the others with their bottom material). */
const bakes = (q: ModelPart): boolean =>
  !!q.material?.layers?.length && !q.material.pictureOnly && !q.catcher && !q.liquid && !q.volume && !q.light && q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.mesh.liveKey && !q.mesh.skin;

const sizeOfMatrix = (m: readonly number[]): V3 => [Math.hypot(m[0], m[1], m[2]) || 1e-6, Math.hypot(m[4], m[5], m[6]) || 1e-6, Math.hypot(m[8], m[9], m[10]) || 1e-6];

const FLAT_LOOKS: Partial<Record<MaterialValue['model'], string>> = { toon: 'Toon', hologram: 'Hologram', matcap: 'Matcap', wire: 'Wire grid' };

export async function partsToGlb(gpu: NodeGpu, parts: readonly ModelPart[], opts: GlbOptions = {}): Promise<GlbResult> {
  const root = opts.root ?? scaling(opts.scale ?? 1);
  const fileScale = Math.hypot(root[0], root[1], root[2]);
  const notes = new Set<string>();
  const note = (text: string) => void notes.add(text);
  // (a grain that follows each piece becomes the mesh's own UVs first, as before drawing)
  const pieced = pieceParts(parts);
  const shown = await displaceParts({ gpu, quality: 'preview', note }, pieced);

  const store = new Store();
  const materials: Json[] = [];
  const materialIds = new Map<string, number>();
  const meshes: Json[] = [];
  const meshIds = new Map<string, number>();
  const nodes: Json[] = [];
  const used = new Set<string>();
  const names = new Set<string>();
  const geometries = new Map<string, Geometry>();
  const binds = new Map<ParsedModel, ParsedModel>();
  const skins: Json[] = [];
  const top: number[] = [];
  const motion = opts.motion ?? null;
  const samplers: Json[] = [];
  const channels: Json[] = [];
  let timeKeys: number | undefined;
  /** One channel of the animation: `values` holds a key per time. */
  const animate = (node: number, path: 'translation' | 'rotation' | 'scale' | 'weights', values: number[][]) => {
    if (timeKeys === undefined) {
      const times = Float32Array.from(motion!.times);
      timeKeys = store.accessor(times, 'SCALAR', 0, { min: [times[0]], max: [times[times.length - 1]] });
    }
    const type = path === 'weights' ? 'SCALAR' : path === 'rotation' ? 'VEC4' : 'VEC3';
    channels.push({ sampler: samplers.length, target: { node, path } });
    samplers.push({ input: timeKeys, output: store.accessor(Float32Array.from(values.flat()), type, 0), interpolation: 'LINEAR' });
  };

  /** A part's placement on its node; what of it moves goes into the animation. */
  const stand = (node: number, q: ModelPart, m: PartMotion | undefined) => {
    if (!m?.matrices && !m?.shown) {
      const matrix = mirrorMatrix(q.matrix);
      if (!isIdentity(matrix)) nodes[node].matrix = matrix;
      return;
    }
    let turn: number[] | null = null;
    const keys = motion!.times.map((_, k) => {
      const matrix = m.matrices?.[k] ?? q.matrix;
      if (sheared(matrix)) note('A part is skewed (stretched across a turn); some programs show its placement differently.');
      const d = decompose(mirrorMatrix(matrix), turn);
      turn = d.r;
      // not there = no size
      return m.shown && !m.shown[k] ? { ...d, s: [0, 0, 0] } : d;
    });
    for (const [path, key] of [['translation', 't'], ['rotation', 'r'], ['scale', 's']] as const) {
      const values = keys.map((d) => d[key]);
      nodes[node][path] = values[0];
      if (varies(values)) animate(node, path, values);
    }
  };

  /** The bones and the skinned mesh of a part, as children of its node. */
  const skeleton = (node: number, name: string, origin: PoseOrigin, geometry: Geometry, primitives: Json[], m: PartMotion | undefined) => {
    const source = origin.source;
    const rig = source.rig!;
    const rest = origin.pose;
    const poses = (m?.poses as Pose[] | null | undefined) ?? null;
    const { list, remap } = jointsOf(source);
    const needed = new Set<number>();
    for (const j of list) for (let i = j.node; i >= 0 && !needed.has(i); i = rig.nodes[i].parent) needed.add(i);
    const at = new Map<number, number>();
    const child = (parent: number, n: Json): number => {
      const id = nodes.push(n) - 1;
      (nodes[parent].children ??= []).push(id);
      return id;
    };
    const part = (p: Pose, i: number, key: 't' | 'r' | 's'): number[] => Array.from(key === 'r' ? p.r.subarray(i * 4, i * 4 + 4) : p[key].subarray(i * 3, i * 3 + 3));
    for (const i of rig.order) {
      if (!needed.has(i)) continue;
      const parent = rig.nodes[i].parent;
      const id = child(parent < 0 ? node : at.get(parent)!, {
        ...(rig.nodes[i].name ? { name: rig.nodes[i].name } : {}),
        translation: part(rest, i, 't'),
        rotation: nearTurn(part(rest, i, 'r'), null),
        scale: part(rest, i, 's'),
      });
      at.set(i, id);
      if (!poses) continue;
      for (const [path, key] of [['translation', 't'], ['rotation', 'r'], ['scale', 's']] as const) {
        let turn: number[] | null = null;
        const values = poses.map((p) => (key === 'r' ? (turn = nearTurn(part(p, i, key), turn)) : part(p, i, key)));
        if (varies(values)) animate(id, path, values);
      }
    }
    // a bone's second inverse bind (another skin of the file) is a child that stands on it
    const taken = new Set<number>();
    const joints = list.map((j) => {
      const id = at.get(j.node)!;
      if (!taken.has(j.node)) return taken.add(j.node), id;
      return child(id, rig.nodes[j.node].name ? { name: `${rig.nodes[j.node].name} bind` } : {});
    });
    const inverseBind = list.map((j) => j.inverseBind);
    const stillNeeded = geometry.from.some((i) => !source.skin!.skinned[i]);
    if (stillNeeded) {
      joints.push(child(node, { name: `${name} still` }));
      inverseBind.push([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    const w = weightsOf(source, geometry.from, remap, list.length);
    const skinAttributes = { JOINTS_0: store.accessor(w.joints, 'VEC4', 34962), WEIGHTS_0: store.accessor(w.weights, 'VEC4', 34962) };
    const shapes = shapesOf(source, geometry.from, poses ?? [rest]);
    const targets = shapes.targets.map((t) => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < t.pos.length; i++) (lo[i % 3] = Math.min(lo[i % 3], t.pos[i])), (hi[i % 3] = Math.max(hi[i % 3], t.pos[i]));
      return { POSITION: store.accessor(t.pos, 'VEC3', 34962, { min: lo, max: hi }), ...(t.nrm ? { NORMAL: store.accessor(t.nrm, 'VEC3', 34962) } : {}) };
    });
    const weightsAt = (p: Pose) => shapes.used.map((i) => p.w![i]);
    const weightKeys = shapes.used.length && poses ? poses.map(weightsAt) : null;
    const moving = !!weightKeys && varies(weightKeys);
    const mesh = {
      name,
      primitives: primitives.map((p) => ({ ...p, attributes: { ...p.attributes, ...skinAttributes }, ...(targets.length ? { targets } : {}) })),
      ...(targets.length ? { weights: weightsAt(rest), extras: { targetNames: shapes.names } } : {}),
    };
    // (parts whose faces move get a mesh each: a program may keep the weights with the mesh)
    const meshKey = JSON.stringify([mesh.primitives, mesh.weights, mesh.extras, moving ? node : 0]);
    let meshId = meshIds.get(meshKey);
    if (meshId === undefined) {
      meshIds.set(meshKey, (meshId = meshes.length));
      meshes.push(mesh);
    }
    const skinned = child(node, { name: uniqueName(`${name} mesh`), mesh: meshId, skin: skins.length });
    skins.push({ inverseBindMatrices: store.accessor(Float32Array.from(inverseBind.flat()), 'MAT4', 0), joints });
    if (moving) animate(skinned, 'weights', weightKeys!);
  };
  const objectIds = new WeakMap<object, number>();
  let nextObject = 0;
  const idOf = (o: object): number => {
    let id = objectIds.get(o);
    if (id === undefined) objectIds.set(o, (id = ++nextObject));
    return id;
  };

  // ---- pictures
  const pixels = new Map<ImageValue, Promise<Pixels>>();
  const read = (image: ImageValue): Promise<Pixels> => {
    let p = pixels.get(image);
    if (!p) pixels.set(image, (p = gpu.read(image, true).then((data) => ({ data, width: image.width, height: image.height }))));
    return p;
  };
  const encoded = new WeakMap<ImageValue, Map<boolean, number>>();
  /** The picture itself as a texture, with or without its alpha. */
  const pictureTexture = async (image: ImageValue, alpha: boolean): Promise<number> => {
    let by = encoded.get(image);
    if (!by) encoded.set(image, (by = new Map()));
    let id = by.get(alpha);
    if (id === undefined) {
      const p = await read(image);
      by.set(alpha, (id = store.texture(await (alpha ? encodePngRgba : encodePngRgb)(p.data, p.width, p.height), 'image/png')));
    }
    return id;
  };
  /** A mesh material's own texture: PNG and JPEG go in as they are. */
  const meshTexture = async (t: ModelTexture, alpha: boolean): Promise<number | null> => {
    if (t.image) return pictureTexture(t.image, alpha);
    if (t.mime === 'image/png' || t.mime === 'image/jpeg') return store.texture(new Uint8Array(t.data), t.mime);
    const image = await opts.decode?.(t.data, t.mime);
    if (image) return pictureTexture(image, alpha);
    note(`A texture of the kind ${t.mime} could not be saved.`);
    return null;
  };
  const materialNames = new Set<string>();
  /** One material per look and name: the same look under two names stays two. */
  const material = (m: Json, name: string | undefined): number => {
    const key = JSON.stringify([name ?? null, m]);
    let id = materialIds.get(key);
    if (id === undefined) {
      materialIds.set(key, (id = materials.length));
      let own = name;
      for (let n = 2; own && materialNames.has(own); n++) own = `${name} ${n}`;
      if (own) materialNames.add(own);
      materials.push(own ? { name: own, ...m } : m);
    }
    return id;
  };
  /** A loaded file's own picture (normal, roughness...), kept though it is not drawn. */
  const kept = new Map<FilePicture, Promise<number | null>>();
  const fileTexture = (p: FilePicture): Promise<number | null> => {
    let made = kept.get(p);
    if (!made) {
      // (only what is decoded needs a buffer of its own)
      const plain = p.mime === 'image/png' || p.mime === 'image/jpeg';
      kept.set(p, (made = plain ? Promise.resolve(store.texture(p.bytes, p.mime)) : meshTexture({ data: p.bytes.slice().buffer as ArrayBuffer, mime: p.mime }, false)));
    }
    return made;
  };
  /** The surface the file came with, on top of its colour. */
  const fileSurface = async (out: Json, mat: ModelMaterial, hasUVs: boolean): Promise<void> => {
    const f = mat.file!;
    const add = async (into: Json, key: string, p: FilePicture | undefined, extra: Json = {}): Promise<boolean> => {
      const id = p && hasUVs ? await fileTexture(p) : null;
      if (id !== null) into[key] = { index: id, ...extra };
      return id !== null;
    };
    const pbr = out.pbrMetallicRoughness;
    const { pictures } = f;
    // (numbers that only scaled a picture that is not written would say something else)
    if ((await add(pbr, 'metallicRoughnessTexture', pictures.metallicRoughness)) || !pictures.metallicRoughness) {
      pbr.metallicFactor = f.metallic;
      pbr.roughnessFactor = f.roughness;
    }
    await add(out, 'normalTexture', pictures.normal, f.normalScale !== undefined ? { scale: f.normalScale } : {});
    await add(out, 'occlusionTexture', pictures.occlusion, f.occlusionStrength !== undefined ? { strength: f.occlusionStrength } : {});
    if (!f.emissive) return;
    if (!(await add(out, 'emissiveTexture', pictures.emissive)) && pictures.emissive) return;
    const strength = f.emissiveStrength ?? 1;
    out.emissiveFactor = f.emissive.map((v) => v * Math.min(1, strength));
    if (strength > 1) {
      used.add('KHR_materials_emissive_strength');
      out.extensions = { KHR_materials_emissive_strength: { emissiveStrength: strength } };
    }
  };
  const alphaFields = (out: Json, blend: boolean, mesh: ModelMaterial | null) => {
    if (blend) out.alphaMode = 'BLEND';
    else if (mesh && mesh.alphaMode !== 'opaque') {
      out.alphaMode = 'MASK';
      out.alphaCutoff = mesh.alphaCutoff;
    }
    if (mesh?.doubleSided) out.doubleSided = true;
  };

  /** A mesh material of a part that has no Material (or only a picture). */
  const plainMaterial = async (q: ModelPart, mat: ModelMaterial, hasUVs: boolean): Promise<Json> => {
    const colour = partColour(q);
    const picture = q.material?.pictureOnly ? q.material.maps.colorMap : null;
    const source: ModelTexture | null = colour.override ? null : picture ? { data: new ArrayBuffer(0), mime: 'image/png', image: picture } : mat.texture;
    const cut = mat.alphaMode !== 'opaque' && !colour.override;
    const blend = colour.alpha < 0.999;
    const alpha = (mat.alphaMode !== 'opaque' ? mat.baseColor[3] : 1) * colour.alpha;
    const pbr: Json = { baseColorFactor: [...colour.rgb(mat).map(physLinear), blend || cut ? clamp01(alpha) : 1], metallicFactor: 0, roughnessFactor: 0.8 };
    if (source) {
      const id = await meshTexture(source, blend || cut);
      if (id !== null) pbr.baseColorTexture = { index: id };
    }
    const out: Json = { pbrMetallicRoughness: pbr };
    alphaFields(out, blend, colour.override ? { ...mat, alphaMode: 'opaque' } : mat);
    if (q.shading === 'unlit') {
      used.add('KHR_materials_unlit');
      out.extensions = { KHR_materials_unlit: {} };
    } else if (mat.file && !colour.override) await fileSurface(out, mat, hasUVs);
    return out;
  };

  /** A part drawn with a Material: what does not depend on the mesh material. `m` = as Physical numbers. */
  const surfaces = new Map<MaterialValue, Promise<{ out: Json; pbr: Json; ext: Record<string, Json>; colorAlpha: boolean }>>();
  const surface = (source: MaterialValue) => {
    let made = surfaces.get(source);
    if (!made) surfaces.set(source, (made = makeSurface(source)));
    return made;
  };
  const roughMetal = new Map<string, number>();
  /** `bare`: no textures, only the notes and what is not a per-texel value (the textures of a layered part are baked). */
  const makeSurface = async (source: MaterialValue, bare = false) => {
    const flatLook = FLAT_LOOKS[source.model];
    if (flatLook) note(`${flatLook} looks are saved with their plain colour.`);
    if (source.solidGlass) note('Glass that hides what is behind it is saved see-through.');
    const m = toPhysical(source);
    const p = m.phys ?? PHYS_DEFAULTS;
    const out: Json = {};
    const pbr: Json = {};
    const ext: Record<string, Json> = {};
    if (m.maps.environment || m.maps.background) note("A Material's own surroundings and Background picture are not saved.");
    if (source.flags.rim) note('Rim light is not saved.');

    // ---- the packs: a picture's channels replace the numbers
    const packA = m.maps.packA ? await read(m.maps.packA) : null;
    const number = async (pack: ImageValue | null | undefined, channel: number, value: number, what: string): Promise<number> => {
      if (!pack) return value;
      const s = channelStats(await read(pack), channel);
      if (s.varies) note(`${what} changes over the surface; the file holds its average.`);
      return s.mean;
    };
    const transmission = clamp01(await number(m.maps.packA, 2, p.transmission, 'Transmission'));
    const coat = clamp01(await number(m.maps.packB, 0, p.coat, 'Coat'));
    const coatRough = clamp01(await number(m.maps.packB, 1, p.coatRoughness, 'Coat roughness'));
    const sss = clamp01(await number(m.maps.packB, 2, p.subsurface, 'Subsurface'));
    const sheen = clamp01(await number(m.maps.packC, 0, p.sheen, 'Sheen'));
    const aniso = clamp01(await number(m.maps.packC, 1, p.anisotropy, 'Anisotropy'));
    const spec = clamp01(await number(m.maps.packC, 2, p.specularLevel, 'Specular'));

    // ---- roughness and metal (G and B of one picture)
    const roughMap = m.maps.roughnessMap ? await read(m.maps.roughnessMap) : null;
    if (bare) {
      // (nothing: the baked pictures hold roughness and metal)
    } else if (packA || roughMap) {
      // (Materials that differ only in where the pictures lie share it)
      const key = [m.maps.packA ? idOf(m.maps.packA) : 0, m.maps.roughnessMap ? idOf(m.maps.roughnessMap) : 0, m.a[0], m.a[1]].join();
      let id = roughMetal.get(key);
      if (id === undefined) {
        const width = Math.max(packA?.width ?? 1, roughMap?.width ?? 1), height = Math.max(packA?.height ?? 1, roughMap?.height ?? 1);
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const u = (x + 0.5) / width, v = (y + 0.5) / height;
            let rough = packA ? sample(packA, u, v, 0) : clamp01(m.a[0]);
            if (roughMap) {
              const luma = 0.2126 * sample(roughMap, u, v, 0) + 0.7152 * sample(roughMap, u, v, 1) + 0.0722 * sample(roughMap, u, v, 2);
              rough = Math.min(1, Math.max(0.03, rough * luma * 2));
            }
            data.set([255, rough * 255, (packA ? sample(packA, u, v, 1) : clamp01(m.a[1])) * 255, 255], (y * width + x) * 4);
          }
        }
        roughMetal.set(key, (id = store.texture(await encodePngRgb(data, width, height), 'image/png')));
      }
      pbr.metallicRoughnessTexture = { index: id };
      pbr.metallicFactor = 1;
      pbr.roughnessFactor = 1;
    } else {
      pbr.metallicFactor = clamp01(m.a[1]);
      pbr.roughnessFactor = clamp01(m.a[0]);
    }

    let colorAlpha = false;
    if (!bare && m.maps.colorMap) {
      const img = await read(m.maps.colorMap);
      for (let i = 3; i < img.data.length; i += 4) {
        if (img.data[i] < 255) {
          colorAlpha = true;
          break;
        }
      }
      pbr.baseColorTexture = { index: await pictureTexture(m.maps.colorMap, colorAlpha) };
    }
    if (!bare && m.maps.normalMap) out.normalTexture = { index: await pictureTexture(m.maps.normalMap, false), ...(m.f[2] !== 1 ? { scale: m.f[2] } : {}) };

    if (!bare && m.flags.emission) {
      const e = [0, 1, 2].map((i) => physLinear(m.b[i]) * Math.max(0, m.b[3]));
      const top = Math.max(...e);
      if (top > 0) {
        const strength = Math.max(1, top);
        out.emissiveFactor = e.map((v) => v / strength);
        if (m.maps.emissionMap) out.emissiveTexture = { index: await pictureTexture(m.maps.emissionMap, false) };
        if (strength > 1) ext.KHR_materials_emissive_strength = { emissiveStrength: strength };
      }
    }

    if (transmission > 0.001) ext.KHR_materials_transmission = { transmissionFactor: transmission };
    if (Math.abs(p.ior - 1.5) > 0.001) ext.KHR_materials_ior = { ior: Math.max(1, p.ior) };
    const tinted = p.specularTint.some((c) => c < 0.999);
    if (Math.abs(spec - 0.5) > 0.002 || tinted) {
      // 0.5 is glTF's factor 1; above it the colour factor carries the rest (the edge brightness stays at 1)
      ext.KHR_materials_specular = { specularFactor: Math.min(1, spec * 2), ...(tinted || spec > 0.5 ? { specularColorFactor: p.specularTint.map((c) => physLinear(c) * Math.max(1, spec * 2)) } : {}) };
    }
    if (coat > 0.001) {
      ext.KHR_materials_clearcoat = { clearcoatFactor: coat, clearcoatRoughnessFactor: coatRough };
      if (p.coatTint.some((c) => c < 0.999)) note('The coat tint is not saved.');
      if (Math.abs(p.coatIor - 1.5) > 0.001) note('The coat IOR is not saved (glTF has 1.5).');
    }
    if (sheen > 0.001) ext.KHR_materials_sheen = { sheenColorFactor: p.sheenTint.map((c) => physLinear(c) * sheen), sheenRoughnessFactor: clamp01(p.sheenRoughness) };
    if (p.filmThickness > 0) ext.KHR_materials_iridescence = { iridescenceFactor: 1, iridescenceIor: p.filmIor, iridescenceThicknessMinimum: p.filmThickness, iridescenceThicknessMaximum: p.filmThickness };
    if (aniso > 0.001) {
      // the tangent is the picture's right, turned by the pictures' turn; the brush is on the grain's axis, turned by the angle
      const rotation = -(((p.anisotropyAngle + (p.mapTurn ?? 0)) * Math.PI) / 180);
      ext.KHR_materials_anisotropy = { anisotropyStrength: aniso, ...(Math.abs(rotation) > 1e-6 ? { anisotropyRotation: rotation } : {}) };
      note('Brushed metal: the brush can run another way on some faces than in RSMPS.');
    }
    if (sss > 0.001) note('Subsurface (light inside skin, wax, food) is not saved.');
    return { out, pbr, ext, colorAlpha };
  };

  const materialOf = async (q: ModelPart, mat: ModelMaterial, meshUvSet: number, size: number): Promise<Json> => {
    const colour = partColour(q);
    const m = q.material!;
    const s = await surface(m);
    const phys = toPhysical(m);
    const p = phys.phys ?? PHYS_DEFAULTS;
    const own = colour.override ? null : mat.texture;
    const useOwn = !!own && !s.pbr.baseColorTexture;
    if (own && s.pbr.baseColorTexture) note("A part's own texture under a Material with a colour picture is not saved.");
    const cut = useOwn && mat.alphaMode !== 'opaque';
    const alpha = clamp01(phys.a[3]) * colour.alpha;
    const blend = alpha < 0.999 || s.colorAlpha;
    const factor = colour.rgb(mat).map((c, i) => physLinear(c * phys.base[i]));
    const pbr: Json = { baseColorFactor: [...factor, blend ? alpha : 1], ...s.pbr };
    if (useOwn) {
      const id = await meshTexture(own!, blend || cut);
      if (id !== null) pbr.baseColorTexture = { index: id, ...(meshUvSet ? { texCoord: meshUvSet } : {}) };
    }
    const out: Json = { pbrMetallicRoughness: pbr, ...s.out };
    alphaFields(out, blend, cut ? mat : { ...mat, alphaMode: 'opaque' });
    const ext = { ...s.ext };
    if (ext.KHR_materials_transmission && size > 0) {
      const absorbs = p.absorbColor.some((c) => c < 0.999);
      // glTF: the thickness is in the mesh's units, the distance in the world's
      ext.KHR_materials_volume = { thicknessFactor: size, ...(absorbs ? { attenuationColor: p.absorbColor.map((c) => Math.max(0.001, physLinear(c))), attenuationDistance: Math.max(0.001, p.absorbDepth) * fileScale } : {}) };
    }
    if (Object.keys(ext).length) {
      for (const k of Object.keys(ext)) used.add(k);
      out.extensions = ext;
    }
    return out;
  };

  // ---- layered parts: one set of pictures each, baked
  const paintOf = async (m: MaterialValue, matrix: number[]): Promise<Paint> => {
    const map = async (image: ImageValue | null | undefined): Promise<Pixels | undefined> => (image ? read(image) : undefined);
    const paint: Paint = {
      m,
      color: await map(m.maps.colorMap),
      normal: await map(m.maps.normalMap),
      rough: await map(m.maps.roughnessMap),
      packA: await map(m.maps.packA),
      emission: await map(m.maps.emissionMap),
      height: await map(m.maps.height),
      place: null,
    };
    if (paint.color || paint.normal || paint.rough || paint.packA || paint.emission || paint.height) paint.place = settingsOf(m, matrix);
    return paint;
  };
  const worn = new Map<number, Worn>();
  const bakeWorn = async (): Promise<void> => {
    const layered = shown.map((q, i) => (bakes(q) ? i : -1)).filter((i) => i >= 0);
    const moving = shown.some((q) => q.material?.layers?.length && (q.mesh.liveKey || q.mesh.skin));
    if (!layered.length && !moving) return;
    const pace = pacer(opts.check);
    const atlases = new Map<string, Unwrap>();
    const atlasOf = new Map<number, Unwrap>();
    for (const i of layered) {
      const q = shown[i];
      const size = sizeOfMatrix(q.matrix);
      const materials = [q.material!, ...q.material!.layers!.map((l) => l.material)].map(toPhysical);
      const texel = texelFor(layerTerms(q.material!.layers!).reaches, materials, size);
      const flat = q.shading === 'flat';
      const key = `${idOf(q.mesh)}|${size.map((v) => v.toFixed(5))}|${texel.toFixed(5)}|${flat}`;
      let atlas = atlases.get(key);
      if (!atlas) atlases.set(key, (atlas = await unwrap(q.mesh, size, { texel, flat, pace })));
      atlasOf.set(i, atlas);
      opts.check?.();
    }
    // every part at once, so that "Other objects too" sees its neighbours; the shape is read on the meshes as they came
    const input = shown.map((q, i) => (atlasOf.has(i) ? { ...q, mesh: atlasOf.get(i)!.mesh } : q));
    const spread = await surfaceMaskParts({ gpu, quality: 'final', note }, input, pieced);
    opts.check?.();

    // what differs between two parts' pictures (copies share the finer mesh's reaches)
    interface Job { atlas: Unwrap; q: ModelPart; bottom: MaterialValue; overs: ModelPart[]; refined: ModelPart['mesh']; factor: number[]; mul: number[]; override: boolean; parts: number[]; side: number }
    const jobs = new Map<string, Job>();
    let at = 0;
    for (let i = 0; i < shown.length; i++) {
      const under = spread[at++];
      const overs: ModelPart[] = [];
      while (spread[at]?.over) overs.push(spread[at++]);
      const atlas = atlasOf.get(i);
      if (!atlas) continue;
      const q = shown[i];
      const colour = partColour(q);
      const mul = colour.rgb({ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] });
      // tint and variety go into the material's factor, so copies that only differ by them share the pictures
      const inFactor = mul.every((v) => v <= 1);
      const key = [idOf(atlas), idOf(overs[0]?.over!.reach ?? under.mesh), idOf(q.material!), colour.override, inFactor ? '' : mul.join()].join();
      let job = jobs.get(key);
      if (!job) jobs.set(key, (job = { atlas, q, bottom: under.material!, overs, refined: under.mesh, factor: inFactor ? mul : [1, 1, 1], mul: inFactor ? [1, 1, 1] : mul, override: colour.override, parts: [], side: atlas.side }));
      job.parts.push(i);
    }

    // one budget of texels for the file
    const list = [...jobs.values()];
    for (let total = list.reduce((a, j) => a + j.side * j.side, 0); total > ATLAS_BUDGET; ) {
      const big = list.reduce((a, j) => (j.side > a.side ? j : a));
      if (big.side <= ATLAS_MIN) break;
      total -= (big.side * big.side * 3) / 4;
      big.side /= 2;
    }

    for (const job of list) {
      const { atlas, q, bottom, overs } = job;
      const source = shown[job.parts[0]].mesh;
      const size = sizeOfMatrix(q.matrix);
      // (the layers that survived, in order: one whose rules were all left out has no part)
      const terms = layerTerms(q.material!.layers!);
      const kept = terms.layers.filter((l) => l.terms.length || !l.layer.mask.terms.length);
      const layers = [];
      for (let k = 0; k < overs.length; k++) {
        const over = overs[k].over!;
        const own = [];
        for (let n = 0; n < over.terms.length; n++) {
          const t = kept[k].terms[n].term;
          const picture = t.where === 'picture' && t.picture ? await pictureData(gpu, t.picture) : null;
          // a painted mask is read by the model's own UVs, not the atlas's
          own.push({ ...over.terms[n], ...(picture ? { picture: surfaceReach(source, size, t, upOf(t, q.matrix, size), picture).at } : {}) });
        }
        layers.push({ ...(await paintOf(overs[k].material!, q.matrix)), terms: own, heightBlend: over.heightBlend, ...(over.raise ? { raise: over.raise } : {}) });
        const mine = overs[k].material!.phys ?? PHYS_DEFAULTS, theirs = bottom.phys ?? PHYS_DEFAULTS;
        if ((['transmission', 'coat', 'sheen'] as const).some((n) => mine[n] > 0.001 && Math.abs(mine[n] - theirs[n]) > 0.001)) note('Glass, clear coat or sheen of a layer is not saved: the file has those of the material underneath.');
      }
      const slots = [];
      for (const g of groupsOf(source)) {
        const mat = source.materials[g.material] ?? DEFAULT_MATERIAL;
        let texture: Pixels | undefined;
        if (mat.texture && !job.override) {
          const image = mat.texture.image ?? (await opts.decode?.(mat.texture.data, mat.texture.mime));
          if (image) texture = await read(image);
          else note(`A texture of the kind ${mat.texture.mime} could not be saved.`);
        }
        slots.push({ material: mat, ...(texture ? { texture } : {}) });
      }
      const baked = await bakeLayers({ atlas, refined: job.refined, reach: overs[0]?.over!.reach ?? new Float32Array(job.refined.vertexCount * 4), source, size, bottom: await paintOf(bottom, q.matrix), layers, slots, override: job.override, mul: job.mul, side: job.side, pace });
      opts.check?.();
      const texture = async (data: Uint8ClampedArray, alpha: boolean) => store.texture(await (alpha ? encodePngRgba : encodePngRgb)(data, baked.side, baked.side), 'image/png');
      const maps: Worn['maps'] = { color: await texture(baked.color, baked.cut || baked.blend) };
      if (baked.metalRough) maps.metalRough = await texture(baked.metalRough, false);
      if (baked.normal && q.shading !== 'unlit') maps.normal = await texture(baked.normal, false);
      if (baked.emissive) maps.emissive = await texture(baked.emissive, false);
      for (const i of job.parts) worn.set(i, { atlas, baked, maps, factor: job.factor });
    }
  };

  /** A layered part's material: the baked pictures, and from the bottom material what is not a per-texel value. */
  const wornMaterial = async (q: ModelPart, w: Worn, mat: ModelMaterial, size: number): Promise<Json> => {
    const colour = partColour(q);
    const { baked, maps } = w;
    const unlit = q.shading === 'unlit';
    const bottom = toPhysical(q.material!);
    const s = await makeSurface(bottom, true);
    const p = bottom.phys ?? PHYS_DEFAULTS;
    const blend = baked.blend || colour.alpha < 0.999;
    const pbr: Json = { baseColorFactor: [...w.factor.map(physLinear), blend || baked.cut ? clamp01(colour.alpha) : 1], baseColorTexture: { index: maps.color } };
    if (maps.metalRough !== undefined) Object.assign(pbr, { metallicRoughnessTexture: { index: maps.metalRough }, metallicFactor: 1, roughnessFactor: 1 });
    else Object.assign(pbr, { metallicFactor: baked.metal, roughnessFactor: baked.rough });
    const out: Json = { pbrMetallicRoughness: pbr };
    if (maps.normal !== undefined) out.normalTexture = { index: maps.normal };
    const ext: Record<string, Json> = unlit ? { KHR_materials_unlit: {} } : { ...s.ext };
    if (maps.emissive !== undefined && !unlit) {
      out.emissiveTexture = { index: maps.emissive };
      out.emissiveFactor = [1, 1, 1];
      if (baked.strength > 1) ext.KHR_materials_emissive_strength = { emissiveStrength: baked.strength };
    }
    if (blend) out.alphaMode = 'BLEND';
    else if (baked.cut) Object.assign(out, { alphaMode: 'MASK', alphaCutoff: 0.5 });
    if (mat.doubleSided) out.doubleSided = true;
    if (ext.KHR_materials_transmission && size > 0) {
      const absorbs = p.absorbColor.some((c) => c < 0.999);
      ext.KHR_materials_volume = { thicknessFactor: size, ...(absorbs ? { attenuationColor: p.absorbColor.map((c) => Math.max(0.001, physLinear(c))), attenuationDistance: Math.max(0.001, p.absorbDepth) * fileScale } : {}) };
    }
    if (Object.keys(ext).length) {
      for (const k of Object.keys(ext)) used.add(k);
      out.extensions = ext;
    }
    return out;
  };

  const uniqueName = (base: string): string => {
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    return name;
  };

  await bakeWorn();

  let count = 0;
  let triangles = 0;
  for (const [index, q] of shown.entries()) {
    if (q.liquid) note('Liquids are not saved.');
    else if (q.volume) note('Smoke, fire and fog are not saved.');
    else if (q.light) note('Lights are not saved.');
    else if (q.catcher) note('Shadow catchers are not saved.');
    if (q.liquid || q.volume || q.light || q.catcher || !q.mesh.triangleCount) continue;
    await yieldNow();
    opts.check?.();
    const origin = poseOf(q.mesh);
    const baked = worn.get(index);
    let mesh = baked ? baked.atlas.mesh : q.mesh;
    if (origin) {
      let bind = binds.get(origin.source);
      if (!bind) binds.set(origin.source, (bind = bindMesh(origin.source, q.mesh.liveKey)));
      mesh = bind;
    } else if (mesh.liveKey) {
      // (with the movement sampled, what changes is said by name)
      if (opts.motion === undefined) note('Posed or moving shapes are saved as they are at this moment, without bones.');
    } else if (mesh.skin) note('Bones are not saved: a rigged model stays in its rest pose.');
    if (q.speckle) note('Speckle is not saved.');
    if (q.sea) note("Water's fine ripples and reflections are not saved.");
    if (sheared(q.matrix)) note('A part is skewed (stretched across a turn); some programs show its placement differently.');

    const source = q.material && !q.material.pictureOnly ? q.material : null;
    const colour = partColour(q);
    const physical = source ? toPhysical(source) : null;
    const flat = q.shading === 'flat';
    const hasPictures = !!physical && (['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'packA', 'packB', 'packC'] as const).some((k) => !!physical.maps[k]);
    const brushed = !!physical && ((physical.phys?.anisotropy ?? 0) > 0 || !!physical.maps.packC);
    const place = physical && (hasPictures || brushed) ? settingsOf(physical, q.matrix) : null;
    // the older material kinds read their pictures by the mesh's own UVs wherever it has them (lib/gen-material.ts `tri_*`)
    if (place && source!.model !== 'physical' && mesh.hasUVs) place.place = 'uv';
    const slot = (m: number) => mesh.materials[m] ?? DEFAULT_MATERIAL;
    const usedSlots = groupsOf(mesh).map((g) => slot(g.material));
    const textured = !colour.override && usedSlots.some((m) => m.texture);
    const look: Look = {
      place,
      tangents: !!physical && (!!physical.maps.normalMap || brushed),
      colors: mesh.hasColors && !colour.override,
      colorAlpha: mesh.hasColors && !colour.override && usedSlots.some((m) => m.alphaMode !== 'opaque'),
      meshUv: !!place && textured && !physical!.maps.colorMap,
    };
    const { mode: _mode, slope: _slope, ...where } = place ?? ({} as Partial<DisplaceSettings>);
    const key = baked
      ? `worn|${idOf(mesh)}|${q.shading !== 'unlit' && baked.maps.normal !== undefined}`
      : `${idOf(mesh)}|${flat}|${JSON.stringify([where, look.tangents, look.colors, look.colorAlpha, look.meshUv])}`;
    let geometry = geometries.get(key);
    if (!geometry && baked) geometries.set(key, (geometry = atlasGeometry(store, baked.atlas, sizeOfMatrix(q.matrix), baked.maps.normal !== undefined && q.shading !== 'unlit')));
    if (!geometry) geometries.set(key, (geometry = buildGeometry(store, mesh, flat, look, () => place && hasPictures && note('Curved or slanted surfaces: RSMPS blends a picture from three sides, the file uses one per face, so a seam can show.'))));
    if (!geometry.prims.length) continue;

    const { min, max } = mesh.bounds;
    const size = Math.min(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const primitives: Json[] = [];
    for (const prim of geometry.prims) {
      const mat = slot(prim.material);
      const made = baked ? await wornMaterial(q, baked, mat, size) : source ? await materialOf(q, mat, look.meshUv ? 1 : 0, size) : await plainMaterial(q, mat, mesh.hasUVs);
      const called = source ? (source.from !== undefined ? opts.materialName?.(source.from) : undefined) : mat.name;
      primitives.push({ attributes: geometry.attributes, indices: prim.indices, material: material(made, called?.trim() || undefined), mode: 4 });
    }
    const name = uniqueName(q.name?.trim() || 'Part');
    const m = motion?.parts[index];
    const node = nodes.push({ name }) - 1;
    top.push(node);
    if (origin) {
      stand(node, q, m);
      skeleton(node, name, origin, geometry, primitives, m);
    } else {
      const meshKey = JSON.stringify(primitives);
      let meshId = meshIds.get(meshKey);
      if (meshId === undefined) {
        meshIds.set(meshKey, (meshId = meshes.length));
        meshes.push({ name, primitives });
      }
      nodes[node].mesh = meshId;
      stand(node, q, m);
    }
    count++;
    triangles += mesh.triangleCount;
  }
  if (!count) throw new Error(`There is nothing to save as 3D: no solid shape is here.${notes.size ? ` ${[...notes].join(' ')}` : ''}`);

  const title = opts.name?.trim() || 'RSMPS';
  nodes.push({ name: title, children: top, ...placed(mirrorMatrix(root)) });
  const extensions = [...used].sort();
  const bin = store.bin();
  const json = {
    asset: { version: '2.0', generator: 'RSMPS' },
    ...(extensions.length ? { extensionsUsed: extensions } : {}),
    scene: 0,
    scenes: [{ nodes: [nodes.length - 1] }],
    nodes,
    meshes,
    materials,
    ...(skins.length ? { skins } : {}),
    ...(channels.length ? { animations: [{ name: title, samplers, channels }] } : {}),
    ...(store.textures.length ? { samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], textures: store.textures, images: store.images } : {}),
    accessors: store.accessors,
    bufferViews: store.bufferViews,
    buffers: [{ byteLength: bin.length }],
  };
  return { glb: writeGlb(json, bin), notes: [...notes], parts: count, triangles };
}
