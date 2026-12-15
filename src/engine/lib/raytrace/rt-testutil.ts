/**
 * Tests only: tiny hand-made scenes written straight into the rt-layout bytes (Brief B does not wait for rt-scene.ts), a brute-force CPU
 * ray test, and read-back helpers for the sum buffer and the guide pictures.
 *
 * `packTestScene` makes one mesh per part with ONE leaf (so a part holds at most 64 triangles) and one tree over the parts that is a
 * single leaf too. `packBvhScene` makes one big mesh with a real tree (from triangle-bvh.ts) for speed measurements.
 */
import type { ImageValue, NodeGpu } from '../../types';
import { buildTriangleBvh } from '../triangle-bvh';
import { toHalf } from '../sky';
import {
  RT_ACCUM_BYTES, RT_ATTR_BYTES, RT_COVER_BYTES, RT_INST_BYTES, RT_INST_CUTOUT, RT_INST_HAS_UV, RT_MATF_ABSORB, RT_MATF_DOUBLE_SIDED, RT_MATF_PLANAR, RT_MATF_TRIPLANAR, RT_MAT_BYTES, RT_MAT_GLASS, RT_MAT_MATTE, RT_NODE_BYTES, RT_NO_MAP, RT_TRI_BYTES,
  rtI32, rtPackNormal, rtU32, type RtFrame, type RtMatKind, type RtPacked, type RtVolume,
} from './rt-layout';
import type { RtAccum } from './rt-trace';

export type V3 = [number, number, number];
/** A triangle: three corners. */
export type Tri = [V3, V3, V3];

export interface TestPart {
  tris: Tri[];
  /** Position and uniform scale of the part in the scene (the mesh is stored around its own origin). */
  pos?: V3;
  scale?: number;
  color?: V3;
  emission?: V3;
  emissionStrength?: number;
  kind?: RtMatKind;
  roughness?: number;
  metal?: number;
  /** Extra instance flag bits (RT_INST_*). */
  flags?: number;
  /** A colour picture on the part's material. With `uvAt` the mesh has UVs; without, the picture is projected from the three axes. */
  map?: ImageValue;
  uvAt?: (p: V3) => [number, number];
  /** Alpha cut-off of the material (0 = none; needs a picture with alpha and RT_INST_CUTOUT, which this sets). */
  cutoff?: number;
  doubleSided?: boolean;
  /** Smooth normals: a function of the corner position (mesh space) -> unit normal; default = the face normal. */
  normalAt?: (p: V3) => V3;
  /** Glass: index of refraction (second.w); soft: softness 0..1 (second.w) and shine-through colour (second.rgb, linear). */
  ior?: number;
  /** Glass whose colour deepens with thickness (RT_MATF_ABSORB): absorption per scene unit, linear rgb (second.rgb). Zero is allowed. */
  absorb?: V3;
  softness?: number;
  shine?: V3;
  /** Picture scale (default 0.5, which reads a mesh's UVs as they are), offset x / y, normal strength. */
  uvScale?: number;
  uvOffset?: [number, number];
  normalStrength?: number;
  /** Extra pictures (the normal and roughness maps are read raw, the emission map as colour). */
  normalMap?: ImageValue;
  roughMap?: ImageValue;
  emissionMap?: ImageValue;
  /** Rim: colour x strength (linear) and power. */
  rim?: { color: V3; power: number };
  /** No UVs: project the colour picture from the front (default: from the three axes). */
  planar?: boolean;
  /** Instance tint alpha (default 1); for a catcher it is the strength. */
  tintA?: number;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/*
 * Winding: the engine's space is left-handed and its meshes wind counter-clockwise as seen from outside (gen-model.ts), so the algebraic
 * face normal (b - a) x (c - a) points INTO the model. The helpers below wind like real meshes so one-sided culling is tested as it is used.
 */

/** Triangles of an axis-aligned box, facing outwards. */
export function boxTris(lo: V3, hi: V3): Tri[] {
  const c = (x: number, y: number, z: number): V3 => [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]];
  const quad = (a: V3, b: V3, cc: V3, d: V3): Tri[] => [[a, cc, b], [a, d, cc]];
  return [
    ...quad(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)), // +x
    ...quad(c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), c(0, 0, 0)), // -x
    ...quad(c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)), // +y
    ...quad(c(0, 0, 1), c(0, 0, 0), c(1, 0, 0), c(1, 0, 1)), // -y
    ...quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)), // +z
    ...quad(c(1, 0, 0), c(0, 0, 0), c(0, 1, 0), c(1, 1, 0)), // -z
  ];
}

/** A flat square on y = `y`, facing up, from -half to +half in x and z. */
export function floorTris(half: number, y = 0): Tri[] {
  const a: V3 = [-half, y, -half], b: V3 = [half, y, -half], c: V3 = [half, y, half], d: V3 = [-half, y, half];
  return [[a, c, d], [a, b, c]];
}

/** A UV sphere (at most 64 triangles with the default 8 x 5), facing outwards. */
export function sphereTris(radius: number, seg = 8, rings = 5): Tri[] {
  const P = (i: number, j: number): V3 => {
    const th = (j / rings) * Math.PI, ph = (i / seg) * Math.PI * 2;
    return [radius * Math.sin(th) * Math.cos(ph), radius * Math.cos(th), radius * Math.sin(th) * Math.sin(ph)];
  };
  const out: Tri[] = [];
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      // winding chosen like a real mesh: the face normal (b - a) x (c - a) points inwards (see the note above)
      if (j > 0) out.push(orient([a, b, c]));
      if (j < rings - 1) out.push(orient([a, c, d]));
    }
  }
  return out;
}

function orient(t: Tri): Tri {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0]));
  const c: V3 = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
  return n[0] * c[0] + n[1] * c[1] + n[2] * c[2] > 0 ? [t[0], t[2], t[1]] : t;
}

/** Packs parts into the layout: one mesh (one leaf), one instance and one material per part. */
export function packTestScene(parts: TestPart[]): RtPacked {
  const nTri = parts.reduce((s, p) => s + p.tris.length, 0);
  const nNode = parts.length + 1;
  const nodes = new Float32Array((nNode * RT_NODE_BYTES) / 4);
  const tris = new Float32Array((nTri * RT_TRI_BYTES) / 4);
  const attrs = new Float32Array((nTri * RT_ATTR_BYTES) / 4);
  const insts = new Float32Array((parts.length * RT_INST_BYTES) / 4);
  const mats = new Float32Array((parts.length * RT_MAT_BYTES) / 4);
  const ni = rtI32(nodes), tu = rtU32(tris), au = rtU32(attrs), iu = rtU32(insts), mu = rtU32(mats);
  const meshes: RtPacked['meshes'] = [];
  const textures: RtPacked['textures'] = [];
  const bounds: RtPacked['bounds'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const sceneBox: number[][] = [];
  let triAt = 0;
  parts.forEach((part, pi) => {
    const s = part.scale ?? 1, pos = part.pos ?? [0, 0, 0];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    part.tris.forEach((t, ti) => {
      const g = triAt + ti;
      const fn = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
      for (let c = 0; c < 3; c++) {
        tris.set(t[c], (g * RT_TRI_BYTES) / 4 + c * 4);
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], t[c][k]); hi[k] = Math.max(hi[k], t[c][k]); }
        const n = part.normalAt ? norm(part.normalAt(t[c])) : fn;
        const o = (g * RT_ATTR_BYTES) / 4 + c * 4;
        if (part.uvAt) { const uv = part.uvAt(t[c]); attrs[o] = uv[0]; attrs[o + 1] = uv[1]; }
        au[o + 2] = rtPackNormal(n[0], n[1], n[2]);
        au[o + 3] = 0xffffffff;
      }
      tu[(g * RT_TRI_BYTES) / 4 + 3] = 0; // material number, local to the mesh (the instance adds its base)
      tu[(g * RT_TRI_BYTES) / 4 + 7] = ti;
    });
    // mesh tree: one leaf
    const n0 = (pi * RT_NODE_BYTES) / 4;
    nodes.set(lo, n0);
    ni[n0 + 3] = 0; // first slot, local to the mesh
    nodes.set(hi, n0 + 4);
    ni[n0 + 7] = -part.tris.length;
    // instance
    const i0 = (pi * RT_INST_BYTES) / 4;
    const toScene = [s, 0, 0, pos[0], 0, s, 0, pos[1], 0, 0, s, pos[2]];
    const toMesh = [1 / s, 0, 0, -pos[0] / s, 0, 1 / s, 0, -pos[1] / s, 0, 0, 1 / s, -pos[2] / s];
    insts.set(toMesh.slice(0, 4), i0);
    insts.set(toMesh.slice(4, 8), i0 + 4);
    insts.set(toMesh.slice(8, 12), i0 + 8);
    insts.set(toScene.slice(0, 4), i0 + 12);
    insts.set(toScene.slice(4, 8), i0 + 16);
    insts.set(toScene.slice(8, 12), i0 + 20);
    iu[i0 + 24] = pi; // node offset: mesh pi's tree starts at node pi
    iu[i0 + 25] = triAt;
    iu[i0 + 26] = pi; // material base
    iu[i0 + 27] = (part.flags ?? 0) | (part.uvAt ? RT_INST_HAS_UV : 0) | (part.cutoff ? RT_INST_CUTOUT : 0);
    insts.set([1, 1, 1, part.tintA ?? 1], i0 + 28);
    // material
    const m0 = (pi * RT_MAT_BYTES) / 4;
    mats.set([...(part.color ?? [0.8, 0.8, 0.8]), 1], m0);
    mats.set([...(part.emission ?? [0, 0, 0]), part.emissionStrength ?? 0], m0 + 4);
    mats.set([part.roughness ?? 1, part.metal ?? 0, 0.75, part.cutoff ?? 0], m0 + 8);
    mu[m0 + 12] = part.kind ?? RT_MAT_MATTE;
    let layer = RT_NO_MAP;
    if (part.map) {
      let at = textures.findIndex((x) => x.image === part.map);
      if (at < 0) { at = textures.length; textures.push({ key: `t${at + 1}`, image: part.map, layer: at }); }
      layer = at;
    }
    mu[m0 + 13] = layer;
    mu[m0 + 14] = (part.doubleSided ? RT_MATF_DOUBLE_SIDED : 0) | (!part.uvAt ? (part.planar ? RT_MATF_PLANAR : RT_MATF_TRIPLANAR) : 0) | (part.absorb ? RT_MATF_ABSORB : 0);
    const layerOf = (im: ImageValue | undefined): number => {
      if (!im) return RT_NO_MAP;
      let at = textures.findIndex((x) => x.image === im);
      if (at < 0) { at = textures.length; textures.push({ key: `t${at + 1}`, image: im, layer: at }); }
      return at;
    };
    mats.set([part.uvScale ?? 0.5, part.uvOffset?.[0] ?? 0, part.uvOffset?.[1] ?? 0, part.normalStrength ?? 1], m0 + 16);
    mats.set([...(part.absorb ?? part.shine ?? [0, 0, 0]), part.kind === RT_MAT_GLASS ? part.ior ?? 1.5 : part.softness ?? 0], m0 + 20);
    mats.set([...(part.rim?.color ?? [0, 0, 0]), part.rim?.power ?? 0], m0 + 24);
    mu[m0 + 15] = layerOf(part.normalMap);
    mu[m0 + 28] = layerOf(part.roughMap);
    mu[m0 + 29] = layerOf(part.emissionMap);
    meshes.push({ key: `test-${pi}`, nodeOffset: pi, nodeCount: 1, triOffset: triAt, triCount: part.tris.length, matOffset: pi, matCount: 1 });
    const sb = [lo[0] * s + pos[0], lo[1] * s + pos[1], lo[2] * s + pos[2], hi[0] * s + pos[0], hi[1] * s + pos[1], hi[2] * s + pos[2]];
    sceneBox.push(sb);
    for (let k = 0; k < 3; k++) { bounds[k] = Math.min(bounds[k], sb[k]); bounds[3 + k] = Math.max(bounds[3 + k], sb[3 + k]); }
    triAt += part.tris.length;
  });
  // the tree over the parts: one leaf holding all instances
  const t0 = (parts.length * RT_NODE_BYTES) / 4;
  nodes.set(bounds.slice(0, 3), t0);
  ni[t0 + 3] = 0;
  nodes.set(bounds.slice(3, 6), t0 + 4);
  ni[t0 + 7] = -parts.length;
  return {
    nodes, tris, attrs, insts, mats,
    nodeCount: nNode, triCount: nTri, instCount: parts.length, matCount: parts.length,
    tlasRoot: parts.length, meshes, partInst: Int32Array.from(parts.map((_, i) => i)), textures, bounds,
    key: `test-${nTri}-${parts.length}`, maxDepth: 1,
  };
}

/** One big mesh with a real tree, for speed measurements: `n` small triangles scattered over a unit-ish volume plus a floor. */
export function packBvhScene(n: number, seed = 1): RtPacked {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const P = new Float32Array(n * 9);
  const T = new Uint32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c: V3 = [(rnd() - 0.5) * 3, rnd() * 1.5, (rnd() - 0.5) * 3];
    for (let k = 0; k < 3; k++) {
      P.set([c[0] + (rnd() - 0.5) * 0.06, c[1] + (rnd() - 0.5) * 0.06, c[2] + (rnd() - 0.5) * 0.06], i * 9 + k * 3);
      T[i * 3 + k] = i * 3 + k;
    }
  }
  const bv = buildTriangleBvh(P, T);
  const nodeCount = bv.nodeCount + 1;
  const nodes = new Float32Array((nodeCount * RT_NODE_BYTES) / 4);
  const ni = rtI32(nodes);
  for (let k = 0; k < bv.nodeCount; k++) {
    nodes.set(bv.bounds.subarray(k * 6, k * 6 + 3), (k * RT_NODE_BYTES) / 4);
    nodes.set(bv.bounds.subarray(k * 6 + 3, k * 6 + 6), (k * RT_NODE_BYTES) / 4 + 4);
    ni[(k * RT_NODE_BYTES) / 4 + 3] = bv.a[k];
    ni[(k * RT_NODE_BYTES) / 4 + 7] = bv.b[k];
  }
  const tris = new Float32Array((n * RT_TRI_BYTES) / 4);
  const attrs = new Float32Array((n * RT_ATTR_BYTES) / 4);
  const tu = rtU32(tris), au = rtU32(attrs);
  for (let slot = 0; slot < n; slot++) {
    const src = bv.order[slot];
    const t: Tri = [0, 1, 2].map((c) => [P[src * 9 + c * 3], P[src * 9 + c * 3 + 1], P[src * 9 + c * 3 + 2]]) as Tri;
    const fn = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
    for (let c = 0; c < 3; c++) {
      tris.set(t[c], (slot * RT_TRI_BYTES) / 4 + c * 4);
      au[(slot * RT_ATTR_BYTES) / 4 + c * 4 + 2] = rtPackNormal(fn[0], fn[1], fn[2]);
      au[(slot * RT_ATTR_BYTES) / 4 + c * 4 + 3] = 0xffffffff;
    }
    tu[(slot * RT_TRI_BYTES) / 4 + 3] = 0;
    tu[(slot * RT_TRI_BYTES) / 4 + 7] = src;
  }
  const b = [bv.bounds[0], bv.bounds[1], bv.bounds[2], bv.bounds[3], bv.bounds[4], bv.bounds[5]] as RtPacked['bounds'];
  const t0 = (bv.nodeCount * RT_NODE_BYTES) / 4;
  nodes.set(b.slice(0, 3), t0);
  ni[t0 + 3] = 0;
  nodes.set(b.slice(3, 6), t0 + 4);
  ni[t0 + 7] = -1;
  const insts = new Float32Array(RT_INST_BYTES / 4);
  insts.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
  rtU32(insts).set([0, 0, 0, 0], 24);
  const mats = new Float32Array(RT_MAT_BYTES / 4);
  mats.set([0.7, 0.7, 0.7, 1, 0, 0, 0, 0, 1, 0, 0.75, 0]);
  rtU32(mats)[12] = RT_MAT_MATTE;
  rtU32(mats)[13] = RT_NO_MAP;
  rtU32(mats)[15] = RT_NO_MAP; rtU32(mats)[28] = RT_NO_MAP; rtU32(mats)[29] = RT_NO_MAP;
  mats[16] = 0.5; mats[19] = 1;
  return {
    nodes, tris, attrs, insts, mats, nodeCount, triCount: n, instCount: 1, matCount: 1, tlasRoot: bv.nodeCount,
    meshes: [{ key: 'bvh', nodeOffset: 0, nodeCount: bv.nodeCount, triOffset: 0, triCount: n, matOffset: 0, matCount: 1 }],
    partInst: Int32Array.from([0]), textures: [], bounds: b, key: `bvh-${n}-${seed}`, maxDepth: 32,
  };
}

// ---------------------------------------------------------------- brute force
export interface BruteHit { t: number; part: number; tri: number; n: V3 }

/** Closest hit by testing every triangle of every part, in doubles, in scene space. Two-sided. */
export function bruteForce(parts: TestPart[], o: V3, d: V3): BruteHit | null {
  let best: BruteHit | null = null;
  parts.forEach((part, pi) => {
    const s = part.scale ?? 1, pos = part.pos ?? [0, 0, 0];
    part.tris.forEach((t, ti) => {
      const p = t.map((c) => [c[0] * s + pos[0], c[1] * s + pos[1], c[2] * s + pos[2]] as V3);
      const e1 = sub(p[1], p[0]), e2 = sub(p[2], p[0]);
      const pv = cross(d, e2);
      const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2];
      if (Math.abs(det) < 1e-14) return;
      const tv = sub(o, p[0]);
      const u = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det;
      if (u < 0 || u > 1) return;
      const qv = cross(tv, e1);
      const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det;
      if (v < 0 || u + v > 1) return;
      const tt = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det;
      if (tt <= 1e-4 || (best && tt >= best.t)) return;
      let n = norm(cross(e1, e2));
      if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0) n = [-n[0], -n[1], -n[2]];
      best = { t: tt, part: pi, tri: ti, n };
    });
  });
  return best;
}

// ---------------------------------------------------------------- frames
export function testFrame(width: number, height: number, over: Partial<RtFrame> = {}): RtFrame {
  return {
    width, height,
    camera: { projection: 'perspective', fov: 50, orthoSize: 4, position: [0, 1.5, 4], target: [0, 0.4, 0], roll: 0, shift: [0, 0] },
    sun: { dir: [0, 1, 0], color: [0, 0, 0], radius: 0 },
    sky: { texture: null, strength: 1, turn: 0, even: [0, 0, 0], showBehind: true },
    seed: 12345, pass: 0,
    ...over,
  };
}

/** The ray of the centre of pixel (x, y) the way the kernel builds it, in doubles. */
export function pixelRay(f: RtFrame, x: number, y: number): { o: V3; d: V3 } {
  const cam = f.camera;
  let fw = sub(cam.target, cam.position);
  if (Math.hypot(...fw) < 1e-6) fw = [0, 0, 1];
  fw = norm(fw);
  const upRef: V3 = Math.abs(fw[1]) > 0.999 ? [0, 0, fw[1] > 0 ? -1 : 1] : [0, 1, 0];
  const r0 = norm(cross(upRef, fw));
  const u0 = cross(fw, r0);
  const rr = (cam.roll * Math.PI) / 180, c = Math.cos(rr), s = Math.sin(rr);
  const right: V3 = [r0[0] * c + u0[0] * s, r0[1] * c + u0[1] * s, r0[2] * c + u0[2] * s];
  const up: V3 = [-r0[0] * s + u0[0] * c, -r0[1] * s + u0[1] * c, -r0[2] * s + u0[2] * c];
  const short = Math.min(f.width, f.height);
  const nx = ((x + 0.5) / f.width) * 2 - 1, ny = 1 - ((y + 0.5) / f.height) * 2;
  const sx = (nx * f.width) / short - cam.shift[0] * 2, sy = (ny * f.height) / short - cam.shift[1] * 2;
  if (cam.projection === 'orthographic') {
    const h = Math.max(0.001, cam.orthoSize) / 2;
    return { o: [0, 1, 2].map((k) => cam.position[k] + right[k] * sx * h + up[k] * sy * h) as V3, d: fw };
  }
  const tanH = Math.tan((Math.min(179, Math.max(1, cam.fov)) * Math.PI) / 360);
  return { o: cam.position, d: norm([0, 1, 2].map((k) => fw[k] + right[k] * sx * tanH + up[k] * sy * tanH) as V3) };
}

// ---------------------------------------------------------------- read-back
async function readBuffer(gpu: NodeGpu, src: GPUBuffer, bytes: number): Promise<ArrayBuffer> {
  const rb = gpu.createBuffer({ label: 'rt-test-read', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const enc = gpu.device.createCommandEncoder();
  enc.copyBufferToBuffer(src, 0, rb, 0, bytes);
  gpu.device.queue.submit([enc.finish()]);
  await rb.mapAsync(GPUMapMode.READ);
  const out = rb.getMappedRange().slice(0);
  rb.unmap();
  gpu.destroyBuffer(rb);
  return out;
}

/** The sum buffer: 4 floats per pixel (rgb sum, brightness squared sum). */
export async function readAccum(gpu: NodeGpu, a: RtAccum): Promise<Float32Array> {
  return new Float32Array(await readBuffer(gpu, a.buffer, a.width * a.height * RT_ACCUM_BYTES));
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

/** The cover buffer: one float per pixel. */
export async function readCover(gpu: NodeGpu, a: RtAccum): Promise<Float32Array> {
  return new Float32Array(await readBuffer(gpu, a.cover, a.width * a.height * RT_COVER_BYTES));
}

/** A guide picture (rgba16float) as floats, 4 per pixel, row 0 = top. */
export async function readGuide(gpu: NodeGpu, tex: GPUTexture, width: number, height: number): Promise<Float32Array> {
  const bpr = Math.ceil((width * 8) / 256) * 256;
  const rb = gpu.createBuffer({ label: 'rt-test-guide', size: bpr * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const enc = gpu.device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex }, { buffer: rb, bytesPerRow: bpr }, { width, height });
  gpu.device.queue.submit([enc.finish()]);
  await rb.mapAsync(GPUMapMode.READ);
  const raw = new Uint16Array(rb.getMappedRange().slice(0));
  rb.unmap();
  gpu.destroyBuffer(rb);
  const out = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width * 4; x++) out[y * width * 4 + x] = halfToFloat(raw[(y * bpr) / 2 + x]);
  return out;
}

// ---------------------------------------------------------------- gas boxes
/**
 * A small gas box for the tracer: an n x n x n field as a picture of tiles (rgba16float, r = density, g = temperature), `fill(x, y, z)` giving
 * [density, temperature] per cell. Plain defaults (white smoke, sigma 4, no flame light, detail 0); `over` changes any of them. The picture is kept
 * for the whole test run. `atlas` is the same picture the way renderGas takes it.
 */
export function testAtlas(
  gpu: NodeGpu, n: number, fill: (x: number, y: number, z: number) => [number, number], over: Partial<RtVolume> = {},
): RtVolume & { atlas: GPUTexture; gasAtlas: { image: ImageValue; cols: number } } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const image = gpu.alloc(cols * n, rows * n, 1, 'rgba16float');
  (gpu as unknown as { retain?: (t: GPUTexture) => void }).retain?.(image.texture); // a test image is never recycled
  const data = new Uint16Array(cols * n * rows * n * 4);
  for (let z = 0; z < n; z++) {
    const tx = (z % cols) * n, ty = Math.floor(z / cols) * n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const [d, t] = fill(x, y, z);
      data.set([toHalf(d), toHalf(t), 0, 0], ((ty + y) * cols * n + tx + x) * 4);
    }
  }
  gpu.device.queue.writeTexture({ texture: image.texture }, data, { bytesPerRow: cols * n * 8 }, [cols * n, rows * n]);
  return {
    atlas: image.texture, gasAtlas: { image, cols }, cols, nx: n, ny: n, nz: n,
    lo: [-1, 1, -1], hi: [1, 2, 1], smoke: [1, 1, 1], sigma: 4,
    flame: [[0.6, 0.05, 0], [1, 0.3, 0.02], [1, 0.65, 0.15], [1, 0.9, 0.7]], flameGain: 0, fireSigma: 0, detail: 0, time: 0, steps: 16, lightGain: 1,
    ...over,
  };
}
