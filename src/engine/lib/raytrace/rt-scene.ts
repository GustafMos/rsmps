/**
 * Raytraced 3D Scene, layer 1, Brief A: pack placed mesh parts into the flat typed arrays of rt-layout.ts (CPU only), say what the
 * traced path cannot draw yet, and a plain CPU tracer over the packed bytes (the reference the GPU kernel is tested against).
 *
 * Two levels: one tree per distinct mesh (cached, local numbers) and one small tree over the placed parts (absolute numbers).
 * Moving a part rebuilds nothing but the instance records and the small tree.
 */
import type { CameraValue, ImageValue, ModelPart } from '../../types';
import type { ParsedModel } from '../gen-model';
import { DEFAULT_MATERIAL, MAX_TRIANGLES } from '../gen-model';
import { buildTriangleBvh } from '../triangle-bvh';
import { liquidSurface, liquidSurfaceCached } from './rt-liquid';
import {
  RT_ATTR_BYTES, RT_ATTR_CORNER_BYTES, RT_INST, RT_INST_BYTES, RT_INST_CUTOUT, RT_INST_DOUBLE_SIDED, RT_INST_FLAT, RT_INST_FLIP,
  RT_INST_CATCHER, RT_INST_LAMP, RT_MATF_ABSORB, RT_INST_HAS_UV, RT_INST_HIDDEN, RT_INST_HAS_VERTEX_COLOR, RT_MATF_FILE_COLOR, RT_INST_UNLIT, RT_MAT, RT_MATF_DOUBLE_SIDED, RT_MATF_PLANAR, RT_MATF_TRIPLANAR, RT_MAT_BYTES, RT_MAT_EMISSIVE,
  RT_MAT_GLASS, RT_MAT_MATTE, RT_MAT_PBR, RT_MAT_PHYSICAL, RT_MAT_SOFT, RT_MAX_TEXTURE_LAYERS, RT_NODE_BYTES, RT_NO_MAP, RT_STACK, RT_TRI_BYTES,
  rtI32, rtPackColor, rtPackNormal, rtU32,
  type RtMeshRange, type RtPacked, type RtTexture, type RtUnsupported,
} from './rt-layout';
import { RT_LAYER_SHIFT, rtLayerHeader, rtReachBlock, type RtLayerData } from './rt-layers';
import { PHYS_DEFAULTS, physVectors } from '../gen-physical';
import { wrapBounds } from '../gen-phys-maps';

// ---------------------------------------------------------------- unsupported content


/**
 * Who draws a part of a raytraced picture (step 2, brief G):
 *   traced   the tracer draws it (and it casts and takes shadows);
 *   standIn  Toon and Matcap: the tracer holds a plain matte twin the camera does not see (it casts shadows and shows in mirrors),
 *            and the normal draw puts the real look on top;
 *   over     Hologram and Wire: not in the traced scene at all (see-through, no shadow), the normal draw puts them on top;
 *   volume   smoke, fire and fog: the normal march draws them over the traced picture;
 *   liquid   a Liquid 3D: the tracer holds its surface as a mesh (rt-liquid.ts), water as glass and thick looks as a glossy surface.
 */
export type RtRole = 'traced' | 'standIn' | 'over' | 'volume' | 'liquid';
export function rtRole(q: Pick<ModelPart, 'material' | 'volume' | 'liquid' | 'light'>): RtRole {
  if (q.light) return 'over'; // a lamp has nothing to trace: it is in the lights list
  if (q.liquid) return 'liquid';
  if (q.volume) return 'volume';
  const model = q.material && !q.material.pictureOnly ? q.material.model : '';
  if (model === 'toon' || model === 'matcap') return 'standIn';
  if (model === 'hologram' || model === 'wire') return 'over';
  return 'traced';
}

const texId = new WeakMap<object, number>();
let texCounter = 0;
const idOf = (o: object): number => {
  let n = texId.get(o);
  if (n === undefined) texId.set(o, (n = ++texCounter));
  return n;
};

/**
 * Colour pictures a part would put in the texture array (a Material colour map wins over the file's own pictures): one identity per
 * picture. Counted before anything is decoded, so it keys the file picture by its `image` object or else its encoded bytes.
 */
function partPictureIds(q: ModelPart): { colour: number[]; other: number[] } {
  const m = q.material;
  const colour: number[] = [];
  const other: number[] = [];
  if (m) for (const im of [m.maps.normalMap, m.maps.roughnessMap, m.maps.emissionMap, m.maps.packA, m.maps.packB, m.maps.packC]) if (im) other.push(idOf(im));
  if (m?.maps.colorMap) colour.push(idOf(m.maps.colorMap));
  else
    for (const fm of q.mesh.materials) {
      const t = fm.texture;
      if (t) colour.push(idOf(t.image ?? t.data));
    }
  // the Height maps that shape a layer's border
  if (q.over && q.over.heightBlend > 0) for (const im of [q.over.under.maps.height, m?.maps.height]) if (im) other.push(idOf(im));
  return { colour, other };
}

/** About how big a part is in the scene (its longest side). */
function partSize(q: ModelPart): number {
  const P = q.mesh.positions;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) (lo[i % 3] = Math.min(lo[i % 3], P[i])), (hi[i % 3] = Math.max(hi[i % 3], P[i]));
  const M = q.matrix;
  return Math.max(0, ...[0, 1, 2].map((a) => (hi[a] - lo[a]) * Math.hypot(M[a * 4] ?? 0, M[a * 4 + 1] ?? 0, M[a * 4 + 2] ?? 0)));
}

/**
 * Which pictures get a layer when there are more than the array holds: colours before bumps and shine maps, big parts before small ones.
 * null = all of them fit.
 */
function picturesKept(parts: readonly ModelPart[]): { kept: Set<number>; dropped: number } | null {
  const have = parts.filter((q) => !q.volume && !q.liquid && rtRole(q) !== 'over').map((q) => ({ q, ids: partPictureIds(q) }));
  const all = new Set(have.flatMap((h) => [...h.ids.colour, ...h.ids.other]));
  if (all.size <= RT_MAX_TEXTURE_LAYERS) return null;
  const bySize = have.map((h) => ({ ...h, size: partSize(h.q) })).sort((a, b) => b.size - a.size);
  const kept = new Set<number>();
  for (const kind of ['colour', 'other'] as const) for (const h of bySize) for (const id of h.ids[kind]) if (kept.size < RT_MAX_TEXTURE_LAYERS) kept.add(id);
  return { kept, dropped: all.size - kept.size };
}

/**
 * The first thing step 1 cannot trace, as a plain sentence for the node's note; null = everything is supported.
 * `p` is the 3D Scene's params (cel is read).
 */
export function rtUnsupported(parts: readonly ModelPart[], p: Record<string, unknown>, camera: Pick<CameraValue, 'projection'> | null | undefined): RtUnsupported {
  if (camera && camera.projection !== 'perspective' && camera.projection !== 'orthographic') return 'Raytracing does not draw this kind of camera yet. Showing the normal picture.';
  if (p.cel) return 'Raytracing does not draw Cel shading yet. Showing the normal picture.';
  let tris = 0;
  const seen = new Set<object>();
  for (const q of parts) {
    const role = rtRole(q);
    if (role === 'over' || role === 'volume') continue;
    if (q.liquid) {
      // the surface is counted only when it is already built: this check must stay cheap
      const lm = liquidSurfaceCached(q.liquid.positions, q.liquid.spacing);
      if (lm && !seen.has(lm)) { seen.add(lm); tris += lm.triangleCount; }
      continue;
    }
    if (!seen.has(q.mesh)) { seen.add(q.mesh); tris += q.mesh.triangleCount; }
  }
  if (tris > MAX_TRIANGLES) return `Raytracing handles up to ${MAX_TRIANGLES.toLocaleString('en-US')} triangles and this scene has ${tris.toLocaleString('en-US')}. Showing the normal picture.`;
  return null;
}

// ---------------------------------------------------------------- small maths

const mapOrNone = (layer: number): number => (layer === RT_NO_MAP ? -1 : layer);

const srgbToLin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** FNV-1a over 32-bit words. */
function hashWords(a: Uint32Array, h = 0x811c9dc5): number {
  for (let i = 0; i < a.length; i++) {
    h ^= a[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Inverse of a column-major 4x4 that is an affine map (last row 0 0 0 1); null when singular. Returns the 3x4 rows [r0.xyz t0, ...] of the inverse. */
function invertAffine(m: readonly number[]): { inv: number[]; det: number } | null {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!isFinite(det) || Math.abs(det) < 1e-24) return null;
  const id = 1 / det;
  const r00 = (e * i - f * h) * id, r01 = (c * h - b * i) * id, r02 = (b * f - c * e) * id;
  const r10 = (f * g - d * i) * id, r11 = (a * i - c * g) * id, r12 = (c * d - a * f) * id;
  const r20 = (d * h - e * g) * id, r21 = (b * g - a * h) * id, r22 = (a * e - b * d) * id;
  const tx = m[12], ty = m[13], tz = m[14];
  return {
    inv: [
      r00, r01, r02, -(r00 * tx + r01 * ty + r02 * tz),
      r10, r11, r12, -(r10 * tx + r11 * ty + r12 * tz),
      r20, r21, r22, -(r20 * tx + r21 * ty + r22 * tz),
    ],
    det,
  };
}

/**
 * A liquid's one material from its look (colours are sRGB 0..1; the record holds linear numbers).
 *   clear looks (minOpacity <= 0.8, water): glass with index 1.33, roughness 0.02, absorbing: the tint on entering is
 *     mix(white, color, minOpacity) and second.rgb = -ln(clamp(deep, 0.02, 0.98)) x density x 0.5 per scene unit of thickness;
 *   thick looks (honey, slime, milk, lava): a glossy opaque surface, base = mix(color, deep, 0.5), roughness
 *     clamp(sqrt(2 / (gloss + 2)), 0.05, 0.6), metal 0; glow > 0 (lava) adds emission = color x glow x 2.
 */
function liquidMaterial(look: { color: number[]; deep: number[]; density: number; minOpacity: number; gloss: number; glow: number }): Float32Array {
  const rec = new Float32Array(RT_MAT_BYTES / 4);
  const ru = rtU32(rec);
  const lin = (c: number[]): number[] => [srgbToLin(Math.min(1, Math.max(0, c[0]))), srgbToLin(Math.min(1, Math.max(0, c[1]))), srgbToLin(Math.min(1, Math.max(0, c[2])))];
  const col = lin(look.color), deep = lin(look.deep);
  rec[3] = 1;
  rec[11] = 0;
  ru[13] = RT_NO_MAP; ru[15] = RT_NO_MAP; ru[28] = RT_NO_MAP; ru[29] = RT_NO_MAP;
  rec[16] = 0.5;
  if (look.minOpacity <= 0.8) {
    const k = Math.min(1, Math.max(0, look.minOpacity));
    for (let i = 0; i < 3; i++) {
      rec[i] = 1 + (col[i] - 1) * k;
      rec[20 + i] = -Math.log(Math.min(0.98, Math.max(0.02, deep[i]))) * Math.max(0, look.density) * 0.5;
    }
    rec[8] = 0.02;
    rec[23] = 1.33;
    ru[12] = RT_MAT_GLASS;
    ru[14] = RT_MATF_ABSORB;
  } else {
    for (let i = 0; i < 3; i++) rec[i] = col[i] + (deep[i] - col[i]) * 0.5;
    rec[8] = Math.min(0.6, Math.max(0.05, Math.sqrt(2 / (Math.max(0, look.gloss) + 2))));
    rec[9] = 0;
    rec[10] = 0.75;
    ru[12] = RT_MAT_PBR;
    if (look.glow > 0) { rec[4] = col[0]; rec[5] = col[1]; rec[6] = col[2]; rec[7] = look.glow * 2; }
  }
  return rec;
}

// ---------------------------------------------------------------- one mesh

/** A mesh packed on its own: local node numbers, triangles in leaf order. */
export interface RtMesh {
  key: string;
  nodes: Float32Array;
  tris: Float32Array;
  attrs: Float32Array;
  nodeCount: number;
  triCount: number;
  /** Mesh-space box [min xyz, max xyz]. */
  box: [number, number, number, number, number, number];
  /** Content hash of nodes + tris + attrs. */
  hash: number;
  /** Levels of the tree (a single leaf = 1). */
  depth: number;
  source: ParsedModel;
}

const meshCache = new WeakMap<ParsedModel, RtMesh>();
const liveCache = new Map<string, RtMesh>();
let meshCounter = 0;

/** How many live (per-frame) meshes are remembered. */
export function rtLiveCount(): number {
  return liveCache.size;
}

/** Drops every remembered live mesh whose `liveKey` is not in `keep` (a long session of changing live meshes would otherwise keep them all). Returns how many went. */
export function rtForgetLive(keep: ReadonlySet<string>): number {
  let n = 0;
  for (const k of [...liveCache.keys()]) if (!keep.has(k)) { liveCache.delete(k); n++; }
  return n;
}

/** Levels of a tree in the flat node arrays (children are always numbered after their parent in TriangleBvh and in the part tree). */
function treeDepth(ni: Int32Array, first: number, count: number): number {
  if (count <= 0) return 0;
  const depth = new Int32Array(count);
  depth[0] = 1;
  let max = 1;
  for (let k = 0; k < count; k++) {
    const b = ni[(first + k) * 8 + 7];
    const d = depth[k];
    if (d > max) max = d;
    if (b > 0) {
      const a = ni[(first + k) * 8 + 3];
      const l = a - first, r = b - first;
      if (l >= 0 && l < count) depth[l] = d + 1;
      if (r >= 0 && r < count) depth[r] = d + 1;
    }
  }
  return max;
}

/** Packs one mesh (cached by mesh object, or by `liveKey` string, which keeps ONE entry that is rebuilt when the object changes). */
export function packMesh(mesh: ParsedModel): RtMesh | null {
  const live = mesh.liveKey;
  if (live) {
    const c = liveCache.get(live);
    if (c && c.source === mesh) return c;
  } else {
    const c = meshCache.get(mesh);
    if (c) return c;
  }
  const bvh = buildTriangleBvh(mesh.positions, mesh.indices);
  const n = bvh.order.length;
  if (n === 0) return null;
  const nodes = new Float32Array(bvh.nodeCount * (RT_NODE_BYTES / 4));
  const ni = rtI32(nodes);
  for (let k = 0; k < bvh.nodeCount; k++) {
    const o = k * 8;
    for (let q = 0; q < 3; q++) { nodes[o + q] = bvh.bounds[k * 6 + q]; nodes[o + 4 + q] = bvh.bounds[k * 6 + 3 + q]; }
    ni[o + 3] = bvh.a[k];
    ni[o + 7] = bvh.b[k];
  }
  // material number per source triangle
  const nMat = Math.max(1, mesh.materials.length);
  let triMat: Uint32Array | null = null;
  if (mesh.groups.length) {
    triMat = new Uint32Array(mesh.indices.length / 3);
    for (const g of mesh.groups) {
      const m = Math.min(Math.max(0, g.material), nMat - 1);
      const a = Math.floor(g.start / 3), b = Math.min(triMat.length, Math.floor((g.start + g.count) / 3));
      for (let t = a; t < b; t++) triMat[t] = m;
    }
  }
  const tris = new Float32Array(n * (RT_TRI_BYTES / 4));
  const tu = rtU32(tris);
  const attrs = new Float32Array(n * (RT_ATTR_BYTES / 4));
  const au = rtU32(attrs);
  const P = mesh.positions, N = mesh.normals, UV = mesh.uvs, C = mesh.colors, idx = mesh.indices;
  const hasUV = mesh.hasUVs && UV.length >= mesh.vertexCount * 2;
  const hasN = N.length >= P.length;
  const hasC = mesh.hasColors && C.length >= mesh.vertexCount * 4;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = srgbToLin(i / 255);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let s = 0; s < n; s++) {
    const t = bvh.order[s];
    const to = s * 12, ao = s * 12;
    // flat normal as the fallback when the mesh has none
    let fx = 0, fy = 0, fz = 0;
    if (!hasN) {
      const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      fx = uy * vz - uz * vy; fy = uz * vx - ux * vz; fz = ux * vy - uy * vx;
    }
    for (let c = 0; c < 3; c++) {
      const v = idx[t * 3 + c];
      const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
      tris[to + c * 4] = px; tris[to + c * 4 + 1] = py; tris[to + c * 4 + 2] = pz;
      if (px < lo[0]) lo[0] = px; if (py < lo[1]) lo[1] = py; if (pz < lo[2]) lo[2] = pz;
      if (px > hi[0]) hi[0] = px; if (py > hi[1]) hi[1] = py; if (pz > hi[2]) hi[2] = pz;
      const co = ao + c * (RT_ATTR_CORNER_BYTES / 4);
      attrs[co] = hasUV ? UV[v * 2] : 0;
      attrs[co + 1] = hasUV ? UV[v * 2 + 1] : 0;
      au[co + 2] = hasN ? rtPackNormal(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) : rtPackNormal(fx, fy, fz);
      au[co + 3] = hasC ? rtPackColor(lin[C[v * 4]], lin[C[v * 4 + 1]], lin[C[v * 4 + 2]], C[v * 4 + 3] / 255) : 0xffffffff;
    }
    tu[to + 3] = triMat ? triMat[t] : 0;
    tu[to + 7] = t;
    tu[to + 11] = 0;
  }
  const key = live ? `live:${live}` : `m${++meshCounter}`;
  const hash = hashWords(rtU32(attrs), hashWords(rtU32(tris), hashWords(rtU32(nodes))));
  const out: RtMesh = { key, nodes, tris, attrs, nodeCount: bvh.nodeCount, triCount: n, box: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], hash, depth: treeDepth(ni, 0, bvh.nodeCount), source: mesh };
  if (live) liveCache.set(live, out);
  else meshCache.set(mesh, out);
  return out;
}

// ---------------------------------------------------------------- scene

/** The square of the Ground shadow: 2 x 2, flat, in the x-z plane, made once (so its tree is cached like any mesh). */
const GROUND_MESH: ParsedModel = {
  positions: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  uvs: new Float32Array(8),
  colors: new Uint8Array(16).fill(255),
  indices: new Uint32Array([0, 2, 3, 0, 1, 2]),
  groups: [],
  materials: [{ ...DEFAULT_MATERIAL }],
  bounds: { min: [-1, 0, -1], max: [1, 0, 1] },
  vertexCount: 4,
  triangleCount: 2,
  hasUVs: false,
  hasColors: false,
  notes: [],
};

export interface PackOptions {
  /**
   * Ground shadow: one more catcher, a flat square of half side 6 x radius at height y, centred under `center` (x and z), strength in tint.a.
   * It is not part of the scene's box (the middle of the scene stays where the models put it).
   */
  ground?: { y: number; center: [number, number, number]; radius: number; strength: number } | null;
  /** Colour pictures of file materials that only carry encoded bytes, already decoded by the caller (keyed by `texture.data`). */
  decoded?: ReadonlyMap<ArrayBuffer, ImageValue>;
}

interface MatSet { offset: number; count: number }
interface InstDraft {
  part: number;
  mesh: RtMesh;
  toMesh: number[];
  toScene: number[];
  flags: number;
  tint: [number, number, number, number];
  mats: MatSet;
  box: number[];
  ground?: boolean;
  /** The layers over this part's material (`ModelPart.over`), bottom to top. */
  layers?: { reach: Float32Array; underHeight: ImageValue | null | undefined; data: RtLayerData[] };
}

const KIND = { physical: RT_MAT_PHYSICAL, lambert: RT_MAT_MATTE, soft: RT_MAT_SOFT, pbr: RT_MAT_PBR, glass: RT_MAT_GLASS, emissive: RT_MAT_EMISSIVE } as const;

/** The meshes of a packed scene in order (key, content hash, triangle count): equal lists mean equal `tris` and `attrs`. */
interface MeshSig { key: string; hash: number; triCount: number }
const meshLists = new WeakMap<RtPacked, MeshSig[]>();

/**
 * Packs the traceable parts (parts without triangles and volumes are skipped: partInst = -1; a liquid is packed as its surface mesh). Catchers are packed as catchers (RT_INST_CATCHER,
 * strength 1 in tint.a); `opts.ground` adds the Ground shadow's square after the real parts (it has no part number).
 * `prev`: the scene packed last time. When it holds the same meshes in the same order, its `tris` and `attrs` arrays are reused as they
 * are (the same array objects, nothing copied), so moving a part copies only the small things.
 */
export function packScene(realParts: readonly ModelPart[], opts: PackOptions = {}, prev?: RtPacked | null): RtPacked {
  const g = opts.ground;
  const groundPart: ModelPart | null = g
    ? { mesh: GROUND_MESH, matrix: [6 * g.radius, 0, 0, 0, 0, 1, 0, 0, 0, 0, 6 * g.radius, 0, g.center[0], g.y, g.center[2], 1], catcher: true }
    : null;
  const parts = groundPart ? [...realParts, groundPart] : realParts;
  const meshOrder: RtMesh[] = [];
  const meshIndex = new Map<string, number>();
  const textures: RtTexture[] = [];
  const layerOf = new Map<number, number>();
  const matRecords: Float32Array[] = [];
  const matSets = new Map<string, MatSet>();
  const firstSet = new Map<string, MatSet>();
  let matTotal = 0;
  const drafts: InstDraft[] = [];
  const partInst = new Int32Array(realParts.length).fill(-1);

  const over = picturesKept(realParts);
  const layerFor = (im: ImageValue | null | undefined): number => {
    if (!im) return RT_NO_MAP;
    const id = idOf(im);
    let l = layerOf.get(id);
    if (l === undefined) {
      if (textures.length >= RT_MAX_TEXTURE_LAYERS || (over && !over.kept.has(id))) return RT_NO_MAP;
      l = textures.length;
      layerOf.set(id, l);
      textures.push({ key: `t${id}`, image: im, layer: l });
    }
    return l;
  };

  /** The part the layers that follow lie on. */
  let under: { draft: InstDraft; mesh: ModelPart['mesh'] } | null = null;

  for (let pi = 0; pi < parts.length; pi++) {
    const q0 = parts[pi];
    const base = q0.over && under?.mesh === q0.mesh ? under : null;
    if (!q0.over) under = null;
    else if (!base) continue;
    if (q0.volume || rtRole(q0) === 'over') continue;
    // a liquid: its surface mesh, placed by the move of its matrix only (the normal picture uses only the move), smooth, one-sided
    const q: ModelPart = q0.liquid ? { ...q0, mesh: liquidSurface(q0.liquid.positions, q0.liquid.spacing), matrix: q0.matrix.length >= 16 ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, q0.matrix[12], q0.matrix[13], q0.matrix[14], 1] : q0.matrix, shading: 'smooth', material: undefined, tint: undefined } : q0;
    if (q0.liquid && q.mesh.triangleCount === 0) continue;
    const mesh = packMesh(q.mesh);
    if (!mesh) continue;
    const inv = invertAffine(q.matrix);
    if (!inv || q.matrix.length < 16 || q.matrix.some((v) => !isFinite(v))) continue;
    if (!meshIndex.has(mesh.key)) { meshIndex.set(mesh.key, meshOrder.length); meshOrder.push(mesh); }

    // ---- materials of this part (a set per mesh + Material + tint override)
    const m = q.material ?? null;
    const override = q.tint?.mode === 'override';
    const tint = q.tint;
    const lk = q.liquid?.look;
    const setKey = lk ? `${mesh.key}|liquid:${lk.color.join(',')}:${lk.deep.join(',')}:${lk.density}:${lk.minOpacity}:${lk.gloss}:${lk.glow}` : `${mesh.key}|${m ? `${m.model}:${m.base}:${m.a}:${m.b}:${m.flags.emission}:${m.flags.triplanar}:${m.pictureOnly ? 1 : 0}:${m.maps.colorMap ? idOf(m.maps.colorMap) : 0}:${m.c.join(',')}:${m.d.join(',')}:${m.e[0]}:${m.f.join(',')}:${m.flags.rim ? 1 : 0}:${m.maps.normalMap ? idOf(m.maps.normalMap) : 0}:${m.maps.roughnessMap ? idOf(m.maps.roughnessMap) : 0}:${m.maps.emissionMap ? idOf(m.maps.emissionMap) : 0}${m.phys ? `:${physVectors(m.phys).join(',')}:${[m.maps.packA, m.maps.packB, m.maps.packC].map((im) => (im ? idOf(im) : 0))}${m.phys.mapPlace === 'wrap' ? `:${wrapBounds(q.mesh)}` : ''}` : ''}` : 'file'}|${override ? tint!.color.join(',') : ''}|${q.catcher ? 'c' : ''}`;
    let set = matSets.get(setKey);
    if (!set && lk) {
      matRecords.push(liquidMaterial(lk));
      set = { offset: matTotal, count: 1 };
      matTotal++;
      matSets.set(setKey, set);
      if (!firstSet.has(mesh.key)) firstSet.set(mesh.key, set);
    } else if (!set) {
      const fileMats = q.mesh.materials.length ? q.mesh.materials : [DEFAULT_MATERIAL];
      set = { offset: matTotal, count: fileMats.length };
      const kind = m ? (KIND[m.model as keyof typeof KIND] ?? RT_MAT_MATTE) : RT_MAT_MATTE;
      for (const fm of fileMats) {
        const rec = new Float32Array(RT_MAT_BYTES / 4);
        const ru = rtU32(rec);
        // as the normal picture does it: an override replaces the file's colour, its picture and vertex colours; a real Material then
        // multiplies on top of whichever colour is left, and keeps its pictures
        const real = m && !m.pictureOnly ? m : null;
        const file = override ? tint!.color : fm.baseColor;
        const base = real ? real.base : [1, 1, 1];
        const r = file[0] * base[0], g = file[1] * base[1], b = file[2] * base[2];
        const alpha = file[3] * (real ? real.a[3] : 1);
        rec[0] = srgbToLin(Math.min(1, Math.max(0, r))); rec[1] = srgbToLin(Math.min(1, Math.max(0, g))); rec[2] = srgbToLin(Math.min(1, Math.max(0, b))); rec[3] = alpha;
        if (m && !m.pictureOnly && (m.flags.emission || m.model === 'emissive')) {
          const w = m.b[3];
          // raster adds `b.rgb * b.w` to the finished display colour, so b.rgb is a display colour: linearised here like the base colour
          if (m.flags.emission && w > 0) { rec[4] = srgbToLin(Math.min(1, Math.max(0, m.b[0]))); rec[5] = srgbToLin(Math.min(1, Math.max(0, m.b[1]))); rec[6] = srgbToLin(Math.min(1, Math.max(0, m.b[2]))); rec[7] = w; }
          else if (m.model === 'emissive') { rec[4] = rec[0]; rec[5] = rec[1]; rec[6] = rec[2]; rec[7] = 1; }
        }
        const pbr = m && !m.pictureOnly && m.model === 'pbr';
        const phys = m && !m.pictureOnly && m.model === 'physical' ? (m.phys ?? PHYS_DEFAULTS) : null;
        rec[8] = m && !m.pictureOnly ? Math.min(1, Math.max(phys ? 0 : 0.03, m.a[0])) : 1;
        rec[9] = pbr || phys ? Math.min(1, Math.max(0, m!.a[1])) : 0;
        rec[10] = pbr ? m!.a[2] : 0;
        rec[11] = fm.alphaMode === 'opaque' ? 0 : fm.alphaCutoff;
        ru[12] = m && !m.pictureOnly ? kind : RT_MAT_MATTE;
        let img: ImageValue | null | undefined = null;
        if (!override) img = m?.maps.colorMap ?? fm.texture?.image ?? (fm.texture ? opts.decoded?.get(fm.texture.data) : null);
        else img = real?.maps.colorMap;
        ru[13] = layerFor(img);
        let fl = 0;
        if (fm.doubleSided || q.catcher) fl |= RT_MATF_DOUBLE_SIDED;
        // without UVs the picture is projected like the normal picture does: from the three axes (triplanar) or from the front
        if (!q.mesh.hasUVs) fl |= !m || m.flags.triplanar ? RT_MATF_TRIPLANAR : RT_MATF_PLANAR;
        ru[14] = fl;
        // Material extras: picture scale / offset, normal strength, soft, glass, rim, the other three pictures
        const maps = !override || real ? m : null;
        rec[16] = m ? m.d[0] : 0.5; rec[17] = m ? m.d[1] : 0; rec[18] = m ? m.d[2] : 0; rec[19] = m ? m.f[2] : 0;
        ru[15] = maps ? layerFor(maps.maps.normalMap) : RT_NO_MAP;
        ru[28] = maps ? layerFor(maps.maps.roughnessMap) : RT_NO_MAP;
        ru[29] = maps && maps.flags.emission ? layerFor(maps.maps.emissionMap) : RT_NO_MAP;
        if (real && real.model === 'soft') {
          rec[20] = srgbToLin(Math.min(1, Math.max(0, real.c[0]))); rec[21] = srgbToLin(Math.min(1, Math.max(0, real.c[1]))); rec[22] = srgbToLin(Math.min(1, Math.max(0, real.c[2])));
          rec[23] = Math.min(1, Math.max(0, real.e[0]));
        } else if (real && real.model === 'glass') {
          rec[23] = Math.min(2, 1 + 3.75 * Math.max(0, real.f[1])); // refraction 0 = 1 (no bending), the default 0.12 = 1.45, never above 2
        }
        if (real && real.flags.rim && real.model !== 'hologram' && real.model !== 'wire' && real.model !== 'matcap' && real.model !== 'toon') {
          const k = real.c[3];
          rec[24] = srgbToLin(Math.min(1, Math.max(0, real.c[0]))) * k; rec[25] = srgbToLin(Math.min(1, Math.max(0, real.c[1]))) * k; rec[26] = srgbToLin(Math.min(1, Math.max(0, real.c[2]))) * k;
          rec[27] = real.f[0];
        }
        ru[60] = ru[61] = ru[62] = RT_NO_MAP;
        if (phys) {
          if (maps) { ru[60] = layerFor(maps.maps.packA); ru[61] = layerFor(maps.maps.packB); ru[62] = layerFor(maps.maps.packC); }
          if (!real?.maps.colorMap && ru[13] !== RT_NO_MAP) ru[14] |= RT_MATF_FILE_COLOR;
          const v = physVectors(phys);
          rec.set(v.slice(0, 28), RT_MAT.phys / 4);
          rec.set([v[28], v[29], v[30], Math.max(1, v[0])], RT_MAT.second / 4);
          if ((phys.transmission > 0 || phys.wired?.includes('transmission')) && v[28] + v[29] + v[30] > 0) ru[14] |= RT_MATF_ABSORB;
          if (phys.mapPlace === 'wrap') rec.set(wrapBounds(q.mesh), RT_MAT.wrap / 4);
        }
        if (!m || m.pictureOnly) { rec[19] = 0; }
        matRecords.push(rec);
        matTotal++;
      }
      matSets.set(setKey, set);
      if (!firstSet.has(mesh.key) || !m) firstSet.set(mesh.key, set);
    }

    // a layer is no instance of its own: it lies on the triangles of the part before it
    if (q.over) {
      const o = q.over;
      const L = (base!.draft.layers ??= { reach: o.reach, underHeight: o.under.maps.height, data: [] });
      const tall = o.heightBlend > 0 && !!o.under.maps.height && !!o.under.phys;
      L.data.push({ mats: set.offset, terms: o.terms, heightBlend: tall ? o.heightBlend : 0, height: tall ? mapOrNone(layerFor(m?.maps.height)) : -1 });
      continue;
    }

    // ---- instance
    let flags = 0;
    if (q.shading === 'flat') flags |= RT_INST_FLAT;
    if (q.shading === 'unlit') flags |= RT_INST_UNLIT;
    if (q.mesh.hasUVs) flags |= RT_INST_HAS_UV;
    if (q.mesh.hasColors && !override) flags |= RT_INST_HAS_VERTEX_COLOR;
    if (inv.det < 0) flags |= RT_INST_FLIP;
    if (q.catcher) flags |= RT_INST_CATCHER;
    if (q.lampBody) flags |= RT_INST_LAMP;
    if (rtRole(q) === 'standIn') flags |= RT_INST_HIDDEN;
    // per-material decisions live in the materials (cut-off, two-sided); these two bits only say "some material of this part does"
    for (let k = 0; k < set.count; k++) {
      const rec = matRecords[set.offset + k];
      if (rtU32(rec)[14] & RT_MATF_DOUBLE_SIDED) flags |= RT_INST_DOUBLE_SIDED;
      if (rec[11] > 0) flags |= RT_INST_CUTOUT;
    }
    const tc = q.tint && q.tint.mode === 'tint' ? q.tint.color : null;
    const itint: [number, number, number, number] = q.catcher ? [1, 1, 1, q === groundPart ? Math.min(1, Math.max(0, g!.strength)) : 1] : tc ? [srgbToLin(tc[0]), srgbToLin(tc[1]), srgbToLin(tc[2]), tc[3]] : q.tint?.mode === 'override' ? [1, 1, 1, 1] : [1, 1, 1, 1];
    // a copy's own shade (`ModelPart.vary`) multiplies whatever colour the material record ends up with
    if (q.vary && !q.catcher) for (let k = 0; k < 3; k++) itint[k] *= srgbToLin(q.vary[k]);
    const M = q.matrix;
    const toScene = [M[0], M[4], M[8], M[12], M[1], M[5], M[9], M[13], M[2], M[6], M[10], M[14]];
    // scene-space box of the mesh box
    const bx = mesh.box;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let c = 0; c < 8; c++) {
      const x = c & 1 ? bx[3] : bx[0], y = c & 2 ? bx[4] : bx[1], z = c & 4 ? bx[5] : bx[2];
      for (let r = 0; r < 3; r++) {
        const v = toScene[r * 4] * x + toScene[r * 4 + 1] * y + toScene[r * 4 + 2] * z + toScene[r * 4 + 3];
        if (v < lo[r]) lo[r] = v;
        if (v > hi[r]) hi[r] = v;
      }
    }
    const draft: InstDraft = { part: pi, mesh, toMesh: inv.inv, toScene, flags, tint: itint, mats: set, box: [...lo, ...hi], ground: q === groundPart };
    drafts.push(draft);
    under = { draft, mesh: q0.mesh };
  }

  // ---- mesh ranges
  const meshes: RtMeshRange[] = [];
  let nodeTotal = 0, triTotal = 0;
  for (const mesh of meshOrder) {
    const ms = firstSet.get(mesh.key) ?? { offset: 0, count: 0 };
    meshes.push({ key: mesh.key, nodeOffset: nodeTotal, nodeCount: mesh.nodeCount, triOffset: triTotal, triCount: mesh.triCount, matOffset: ms.offset, matCount: ms.count });
    nodeTotal += mesh.nodeCount;
    triTotal += mesh.triCount;
  }

  // ---- tree over the instances (median split on the longest axis; leaves of at most 2)
  const n = drafts.length;
  const order = Array.from({ length: n }, (_, i) => i);
  const tl: { lo: number[]; hi: number[]; a: number; b: number }[] = [];
  const sceneBox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const build = (first: number, end: number): number => {
    const node = tl.length;
    tl.push({ lo: [0, 0, 0], hi: [0, 0, 0], a: 0, b: 0 });
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const clo = [Infinity, Infinity, Infinity], chi = [-Infinity, -Infinity, -Infinity];
    for (let s = first; s < end; s++) {
      const bb = drafts[order[s]].box;
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], bb[k]); hi[k] = Math.max(hi[k], bb[3 + k]);
        const c = (bb[k] + bb[3 + k]) / 2;
        clo[k] = Math.min(clo[k], c); chi[k] = Math.max(chi[k], c);
      }
    }
    tl[node].lo = lo; tl[node].hi = hi;
    if (end - first <= 2) { tl[node].a = first; tl[node].b = -(end - first); return node; }
    let axis = 0;
    for (let k = 1; k < 3; k++) if (chi[k] - clo[k] > chi[axis] - clo[axis]) axis = k;
    const sub = order.slice(first, end).sort((x, y) => (drafts[x].box[axis] + drafts[x].box[3 + axis]) - (drafts[y].box[axis] + drafts[y].box[3 + axis]) || x - y);
    for (let s = 0; s < sub.length; s++) order[first + s] = sub[s];
    const mid = first + ((end - first) >> 1);
    const l = build(first, mid);
    const r = build(mid, end);
    tl[node].a = l; tl[node].b = r; // local to the tree; shifted to absolute below
    return node;
  };
  if (n) build(0, n);
  const tlasBase = nodeTotal;
  const nodeCount = nodeTotal + tl.length;
  // the Ground shadow's square does not count: the middle of the scene (where pictures are projected from) stays where the models put it
  for (const d of drafts.some((x) => !x.ground) ? drafts.filter((x) => !x.ground) : drafts) { for (let k = 0; k < 3; k++) { sceneBox[k] = Math.min(sceneBox[k], d.box[k]); sceneBox[3 + k] = Math.max(sceneBox[3 + k], d.box[3 + k]); } }
  if (!n) sceneBox.fill(0);

  // ---- layered materials: their numbers go behind the triangles' records (rt-layers.ts)
  const tail: Float32Array[] = [];
  const headerAt = new Map<InstDraft, number>();
  let records = triTotal;
  const append = (a: Float32Array): number => {
    const at = records;
    tail.push(a);
    records += a.length / (RT_ATTR_BYTES / 4);
    return at;
  };
  const reachAt = new Map<string, number>();
  for (const d of drafts) {
    const L = d.layers;
    if (!L) continue;
    const key = `${d.mesh.key}|${idOf(L.reach)}`;
    let at = reachAt.get(key);
    if (at === undefined) {
      const tu = rtU32(d.mesh.tris);
      reachAt.set(key, (at = append(rtReachBlock(Array.from({ length: d.mesh.triCount }, (_, s) => tu[s * 12 + 7]), d.mesh.source.indices, L.reach))));
    }
    const underTex = L.data.some((l) => l.heightBlend > 0) ? mapOrNone(layerFor(L.underHeight)) : -1;
    headerAt.set(d, append(rtLayerHeader(at, underTex, L.data)));
  }

  // ---- write the buffers
  const sigs: MeshSig[] = meshOrder.map((m) => ({ key: m.key, hash: m.hash, triCount: m.triCount }));
  const prevSigs = prev ? meshLists.get(prev) : undefined;
  const sameMeshes = !!prev && !!prevSigs && prevSigs.length === sigs.length && sigs.every((x, i) => x.key === prevSigs[i].key && x.hash === prevSigs[i].hash && x.triCount === prevSigs[i].triCount);
  const nodes = new Float32Array(nodeCount * (RT_NODE_BYTES / 4));
  let tris: Float32Array, attrs: Float32Array;
  if (sameMeshes) {
    tris = prev!.tris;
    attrs = prev!.attrs.length === triTotal * (RT_ATTR_BYTES / 4) ? prev!.attrs : prev!.attrs.slice(0, triTotal * (RT_ATTR_BYTES / 4));
    // only the mesh part of the nodes is copied (the tree over the parts is written below)
    nodes.set(prev!.nodes.subarray(0, nodeTotal * 8));
  } else {
    tris = new Float32Array(triTotal * (RT_TRI_BYTES / 4));
    attrs = new Float32Array(triTotal * (RT_ATTR_BYTES / 4));
    for (let i = 0; i < meshOrder.length; i++) {
      nodes.set(meshOrder[i].nodes, meshes[i].nodeOffset * 8);
      tris.set(meshOrder[i].tris, meshes[i].triOffset * 12);
      attrs.set(meshOrder[i].attrs, meshes[i].triOffset * 12);
    }
  }
  if (tail.length) {
    const all = new Float32Array(records * (RT_ATTR_BYTES / 4));
    all.set(attrs.subarray(0, triTotal * (RT_ATTR_BYTES / 4)));
    let at = triTotal * (RT_ATTR_BYTES / 4);
    for (const a of tail) { all.set(a, at); at += a.length; }
    attrs = all;
  }
  const ni = rtI32(nodes);
  for (let k = 0; k < tl.length; k++) {
    const o = (tlasBase + k) * 8, t = tl[k];
    for (let q = 0; q < 3; q++) { nodes[o + q] = t.lo[q]; nodes[o + 4 + q] = t.hi[q]; }
    const leaf = t.b <= 0;
    ni[o + 3] = leaf ? t.a : tlasBase + t.a;
    ni[o + 7] = leaf ? t.b : tlasBase + t.b;
  }
  const insts = new Float32Array(n * (RT_INST_BYTES / 4));
  const iu = rtU32(insts);
  const mats = new Float32Array(matTotal * (RT_MAT_BYTES / 4));
  matRecords.forEach((r, i) => mats.set(r, i * (RT_MAT_BYTES / 4)));
  for (let s = 0; s < n; s++) {
    const d = drafts[order[s]];
    if (d.part < realParts.length) partInst[d.part] = s;
    const o = s * (RT_INST_BYTES / 4);
    const write = (at: number, m: number[]) => {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) insts[o + at / 4 + r * 4 + c] = m[r * 4 + c];
    };
    write(RT_INST.toMesh, d.toMesh);
    write(RT_INST.toScene, d.toScene);
    const range = meshes[meshIndex.get(d.mesh.key)!];
    iu[o + RT_INST.nodeOffset / 4] = range.nodeOffset;
    iu[o + RT_INST.triOffset / 4] = range.triOffset;
    iu[o + RT_INST.matBase / 4] = d.mats.offset;
    iu[o + RT_INST.flags / 4] = (d.flags | ((headerAt.get(d) ?? 0) << RT_LAYER_SHIFT)) >>> 0;
    for (let c = 0; c < 4; c++) insts[o + RT_INST.tint / 4 + c] = d.tint[c];
  }

  // ---- content hash (mesh contents, placements, materials, pictures)
  let h = hashWords(rtU32(insts), hashWords(rtU32(mats)));
  for (const mesh of meshOrder) h = hashWords(new Uint32Array([mesh.hash, mesh.triCount]), h);
  for (const t of textures) h = hashWords(new Uint32Array([+t.key.slice(1), t.layer]), h);
  h = hashWords(rtU32(nodes.subarray(tlasBase * 8)), h);
  for (const a of tail) h = hashWords(rtU32(a), h);
  const key = `rt${n}.${triTotal}.${h.toString(36)}`;

  let maxDepth = treeDepth(ni, tlasBase, tl.length);
  for (const m of meshOrder) maxDepth = Math.max(maxDepth, m.depth);
  const packed: RtPacked = {
    nodes, tris, attrs, insts, mats,
    nodeCount, triCount: triTotal, ...(tail.length ? { attrCount: records } : {}), instCount: n, matCount: matTotal,
    tlasRoot: tlasBase,
    meshes, partInst, textures, ...(over ? { dropped: over.dropped } : {}),
    bounds: sceneBox as RtPacked['bounds'],
    key,
    maxDepth,
  };
  meshLists.set(packed, sigs);
  return packed;
}

// ---------------------------------------------------------------- CPU reference tracer

export interface RtHit {
  /** Distance along the (unnormalised) ray: point = origin + t * dir. */
  t: number;
  /** Triangle number in the packed `tris` (leaf order). */
  tri: number;
  inst: number;
}

/** Ray against a box (slab test): the entry distance, or Infinity when missed or beyond `tMax`. */
function boxHit(n: Float32Array, o: number, ox: number, oy: number, oz: number, ix: number, iy: number, iz: number, tMax: number): number {
  let t0 = 0, t1 = tMax;
  let a = (n[o] - ox) * ix, b = (n[o + 4] - ox) * ix;
  if (a > b) { const t = a; a = b; b = t; }
  if (a > t0) t0 = a; if (b < t1) t1 = b;
  a = (n[o + 1] - oy) * iy; b = (n[o + 5] - oy) * iy;
  if (a > b) { const t = a; a = b; b = t; }
  if (a > t0) t0 = a; if (b < t1) t1 = b;
  a = (n[o + 2] - oz) * iz; b = (n[o + 6] - oz) * iz;
  if (a > b) { const t = a; a = b; b = t; }
  if (a > t0) t0 = a; if (b < t1) t1 = b;
  return t0 <= t1 ? t0 : Infinity;
}

/**
 * Closest hit of a ray with the packed scene (two-level traversal, reads only the packed arrays). Both faces count, cut-outs are ignored.
 * `dir` need not be a unit vector. Returns null when nothing is hit.
 */
export function traceCpu(pk: RtPacked, origin: readonly number[], dir: readonly number[]): RtHit | null {
  if (!pk.instCount) return null;
  const nodes = pk.nodes, ni = rtI32(nodes), tris = pk.tris, insts = pk.insts, iu = rtU32(insts);
  const inv = (v: number) => (v === 0 ? 1e30 : 1 / v);
  let best = Infinity, bestTri = -1, bestInst = -1;
  const stack = new Int32Array(RT_STACK);
  const ms = new Int32Array(RT_STACK);
  const [ox, oy, oz] = origin, [dx, dy, dz] = dir;
  let sp = 0;
  stack[sp++] = pk.tlasRoot;
  while (sp > 0) {
    const node = stack[--sp];
    const o = node * 8;
    if (boxHit(nodes, o, ox, oy, oz, inv(dx), inv(dy), inv(dz), best) === Infinity) continue;
    const a = ni[o + 3], b = ni[o + 7];
    if (b > 0) {
      if (sp + 2 > RT_STACK) throw new Error('The tree over the placed parts is deeper than the traversal stack.');
      stack[sp++] = a; stack[sp++] = b; continue;
    }
    for (let ii = a; ii < a - b; ii++) {
      const io = ii * (RT_INST_BYTES / 4);
      const m = (at: number, r: number, c: number) => insts[io + at / 4 + r * 4 + c];
      const mx = (r: number) => m(RT_INST.toMesh, r, 0) * ox + m(RT_INST.toMesh, r, 1) * oy + m(RT_INST.toMesh, r, 2) * oz + m(RT_INST.toMesh, r, 3);
      const md = (r: number) => m(RT_INST.toMesh, r, 0) * dx + m(RT_INST.toMesh, r, 1) * dy + m(RT_INST.toMesh, r, 2) * dz;
      const px = mx(0), py = mx(1), pz = mx(2), qx = md(0), qy = md(1), qz = md(2);
      const iqx = inv(qx), iqy = inv(qy), iqz = inv(qz);
      const nodeOff = iu[io + RT_INST.nodeOffset / 4], triOff = iu[io + RT_INST.triOffset / 4];
      let msp = 0;
      ms[msp++] = 0;
      while (msp > 0) {
        const ln = ms[--msp];
        const no = (nodeOff + ln) * 8;
        if (boxHit(nodes, no, px, py, pz, iqx, iqy, iqz, best) === Infinity) continue;
        const na = ni[no + 3], nb = ni[no + 7];
        if (nb > 0) {
          if (msp + 2 > RT_STACK) throw new Error('A mesh tree is deeper than the traversal stack.');
          ms[msp++] = nb; ms[msp++] = na; continue;
        }
        for (let s = na; s < na - nb; s++) {
          const to = (triOff + s) * 12;
          const ax = tris[to], ay = tris[to + 1], az = tris[to + 2];
          const e1x = tris[to + 4] - ax, e1y = tris[to + 5] - ay, e1z = tris[to + 6] - az;
          const e2x = tris[to + 8] - ax, e2y = tris[to + 9] - ay, e2z = tris[to + 10] - az;
          const hx = qy * e2z - qz * e2y, hy = qz * e2x - qx * e2z, hz = qx * e2y - qy * e2x;
          const det = e1x * hx + e1y * hy + e1z * hz;
          if (Math.abs(det) < 1e-20) continue;
          const id = 1 / det;
          const sx = px - ax, sy = py - ay, sz = pz - az;
          const u = (sx * hx + sy * hy + sz * hz) * id;
          if (u < 0 || u > 1) continue;
          const cx = sy * e1z - sz * e1y, cy = sz * e1x - sx * e1z, cz = sx * e1y - sy * e1x;
          const v = (qx * cx + qy * cy + qz * cz) * id;
          if (v < 0 || u + v > 1) continue;
          const t = (e2x * cx + e2y * cy + e2z * cz) * id;
          if (t > 0 && t < best) { best = t; bestTri = triOff + s; bestInst = ii; }
        }
      }
    }
  }
  return bestInst < 0 ? null : { t: best, tri: bestTri, inst: bestInst };
}
