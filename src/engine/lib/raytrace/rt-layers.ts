/**
 * Layered materials (`ModelPart.over`, lib/surface-mask-parts.ts) in the raytraced picture.
 *
 * A layer is not traced as a surface of its own: it lies on the SAME triangles as its base. At a hit, the layers are gone through from the
 * top one down, each taken with a chance of its mask's amount there, else the base's material; over many samples that is the blend.
 * The numbers this needs sit behind the triangles' records in `attrs`, so no buffer is added:
 *   reach block   one record per triangle of the mesh, in `tris` order: per corner the 4 reaches of its vertex
 *   header        row 0 = [number of layers, first record of the reach block, Height layer of the base (-1 = none), 0]
 *   per layer     record 0: row 0 = [first material, number of terms, height blend, own Height layer (-1 = none)], row 1 = slots, row 2 = high (1 / -1);
 *                 records 1 to 3: the terms' numbers, 2 rows each
 * The instance's flags hold the header's record number from bit RT_LAYER_SHIFT up (0 = no layers).
 *
 * The kernel without layers is the same text as ever: only a scene that has them builds and runs this variant.
 */
import { patchWgsl } from '../scene-aa';
import { SURFACE_MASK_WGSL } from '../surface-mask';
import { RT_ATTR_BYTES } from './rt-layout';
import { RT_KERNEL } from './rt-wgsl';

/** Bits of the instance flags below the layer header's record number (the RT_INST_* bits end at 9). */
export const RT_LAYER_SHIFT = 10;
export const RT_LAYER_RECORDS = 4;
const REC = RT_ATTR_BYTES / 4;

export interface RtLayerData {
  /** First material record of the layer's set (a mesh's material number is added). */
  mats: number;
  /** `numbers` = the 8 of lib/surface-mask.ts `termNumbers`. */
  terms: { slot: number; high: boolean; numbers: number[] }[];
  heightBlend: number;
  /** Picture layer of the layer's own Height map, -1 = none. */
  height: number;
}

/** The reach block of one mesh. `src` = the source triangle of each record, `reach` = 4 numbers per vertex. */
export function rtReachBlock(src: ArrayLike<number>, indices: ArrayLike<number>, reach: Float32Array): Float32Array {
  const out = new Float32Array(src.length * REC);
  for (let s = 0; s < src.length; s++) {
    for (let c = 0; c < 3; c++) {
      const v = indices[src[s] * 3 + c];
      for (let k = 0; k < 4; k++) out[s * REC + c * 4 + k] = reach[v * 4 + k] ?? 0;
    }
  }
  return out;
}

export function rtLayerHeader(reachAt: number, underHeight: number, layers: readonly RtLayerData[]): Float32Array {
  const out = new Float32Array((1 + layers.length * RT_LAYER_RECORDS) * REC);
  out.set([layers.length, reachAt, underHeight, 0]);
  layers.forEach((l, k) => {
    const at = (1 + k * RT_LAYER_RECORDS) * REC;
    const terms = l.terms.slice(0, 4);
    out.set([l.mats, terms.length, Math.min(1, Math.max(0, l.heightBlend)), l.height], at);
    terms.forEach((t, j) => {
      out[at + 4 + j] = t.slot;
      out[at + 8 + j] = t.high ? 1 : -1;
      out.set(t.numbers, at + REC + j * 8);
    });
  });
  return out;
}

const LAYER_WGSL = /* wgsl */ `
// ------------------------------------------------------------------ layered materials (rt-layers.ts)
${SURFACE_MASK_WGSL}
/** -2 = pick at random (the paths), -1 = the base, 0.. = that layer (the guides). */
var<private> layPick: i32 = -2;
var<private> layPicked: bool;

fn layRow(r: u32, c: u32) -> vec4<f32> {
  let a = attrs[r];
  var q = a.c0;
  if (c == 1u) { q = a.c1; }
  if (c == 2u) { q = a.c2; }
  return vec4<f32>(q.uv, bitcast<f32>(q.n), bitcast<f32>(q.c));
}
/** The mask of the layer at record b: place = the part's own frame in scene units, as the normal picture measures it (surface-mask-over.ts). */
fn layMask(I: RtInst, b: u32, tri: u32, bu: f32, bv: f32, p: vec3<f32>, push: f32) -> f32 {
  let head = layRow(I.flags >> ${RT_LAYER_SHIFT}u, 0u);
  let at = u32(head.y) + (tri - I.triOffset);
  var reach = layRow(at, 0u) * (1.0 - bu - bv) + layRow(at, 1u) * bu + layRow(at, 2u) * bv;
  let pl = toLocal(I, p - vec3<f32>(I.w0.w, I.w1.w, I.w2.w));
  var slot = layRow(b, 1u);
  var high = layRow(b, 2u);
  let n = u32(layRow(b, 0u).y);
  var m = 1.0;
  for (var j = 0u; j < n; j++) {
    let x = 2u * j;
    m *= maskAmount(reach[u32(slot[j])], layRow(b + 1u + x / 3u, x % 3u), layRow(b + 1u + (x + 1u) / 3u, (x + 1u) % 3u), pl, push * high[j]);
  }
  return m;
}
/** What the Height maps under (and of) the layer add to its reach at the hit. */
fn layPush(I: RtInst, b: u32, h: Hit, p: vec3<f32>, d: vec3<f32>) -> f32 {
  let under = layRow(I.flags >> ${RT_LAYER_SHIFT}u, 0u).z;
  let info = layRow(b, 0u);
  if (!(info.z > 0.0) || under < 0.0) { return 0.0; }
  let tr = tris[u32(h.tri)];
  let at = attrs[u32(h.tri)];
  let w = 1.0 - h.bu - h.bv;
  let uv = at.c0.uv * w + at.c1.uv * h.bu + at.c2.uv * h.bv;
  let ngm = cross(tr.p1 - tr.p0, tr.p2 - tr.p0);
  var nm = ngm;
  if ((I.flags & RT_INST_FLAT) == 0u) { nm = rtUnpackNormal(at.c0.n) * w + rtUnpackNormal(at.c1.n) * h.bu + rtUnpackNormal(at.c2.n) * h.bv; }
  var n = safeUnit(I.m0.xyz * nm.x + I.m1.xyz * nm.y + I.m2.xyz * nm.z, -d);
  if (dot(n, d) > 0.0) { n = -n; }
  let nl = toLocal(I, n);
  var height = 0.0;
  let base = mats[I.matBase + tr.mat];
  if (base.kind != RT_MAT_PHYSICAL) { return 0.0; }
  for (var k = 0u; k < 2u; k++) {
    var tex = under;
    var m = base;
    var weight = 1.0;
    if (k == 1u) {
      tex = info.w;
      m = mats[u32(info.x) + tr.mat];
      weight = -0.5;
    }
    if (tex < 0.0) { continue; }
    height += weight * (lum(physAt(u32(tex), true, physFaces(I, m, uv, mapPos(I, m, p), nl)).rgb) - 0.5);
  }
  return info.z * 1.2 * height;
}
/** The material record this hit is shaded with. */
fn layMat(I: RtInst, h: Hit, p: vec3<f32>, d: vec3<f32>) -> u32 {
  let mat = tris[u32(h.tri)].mat;
  layPicked = false;
  let at = I.flags >> ${RT_LAYER_SHIFT}u;
  if (at == 0u || layPick == -1) { return I.matBase + mat; }
  let n = i32(layRow(at, 0u).x);
  for (var k = n - 1; k >= 0; k--) {
    if (layPick >= 0 && k != layPick) { continue; }
    let b = at + 1u + u32(k) * ${RT_LAYER_RECORDS}u;
    let mi = u32(layRow(b, 0u).x) + mat;
    if (layPick < 0) {
      let m = layMask(I, b, u32(h.tri), h.bu, h.bv, p, layPush(I, b, h, p, d)) * mats[mi].color.a * I.tint.a;
      if (!(m > 0.0) || rand() >= m) { continue; }
    }
    layPicked = true;
    return mi;
  }
  return I.matBase + mat;
}
/** How much a shadow ray gets through a see-through base under its layers (the Height maps are left out here). */
fn layClear(I: RtInst, tri: u32, bu: f32, bv: f32, p: vec3<f32>, base: f32) -> f32 {
  let at = I.flags >> ${RT_LAYER_SHIFT}u;
  if (at == 0u) { return base; }
  var clear = base;
  let n = u32(layRow(at, 0u).x);
  for (var k = 0u; k < n; k++) {
    let b = at + 1u + k * ${RT_LAYER_RECORDS}u;
    let m = mats[u32(layRow(b, 0u).x) + tris[tri].mat];
    var own = select(0.0, 1.0, m.kind == RT_MAT_GLASS);
    if (m.kind == RT_MAT_PHYSICAL) { own = m.ph1.w * (1.0 - clamp(m.params.y, 0.0, 1.0)); }
    clear = mix(clear, own, layMask(I, b, tri, bu, bv, p, 0.0) * m.color.a);
  }
  return clear;
}
/** The denoiser's guides must be quiet, so nothing is picked at random there: colour and normal are the blend, the rest the main material's. */
fn layGuide(h: Hit, o: vec3<f32>, d: vec3<f32>) -> Surf {
  let I = insts[u32(h.inst)];
  let at = I.flags >> ${RT_LAYER_SHIFT}u;
  var n = 0;
  if (at != 0u) { n = i32(layRow(at, 0u).x); }
  let p = o + d * h.t;
  var S: Surf;
  for (var k = -1; k < n; k++) {
    var m = 1.0;
    if (k >= 0) {
      let b = at + 1u + u32(k) * ${RT_LAYER_RECORDS}u;
      m = layMask(I, b, u32(h.tri), h.bu, h.bv, p, layPush(I, b, h, p, d)) * mats[u32(layRow(b, 0u).x) + tris[u32(h.tri)].mat].color.a * I.tint.a;
      if (!(m > 0.0)) { continue; }
    }
    layPick = k;
    let L = rtSurface(h, o, d);
    if (k < 0) { S = L; continue; }
    let base = mix(S.base, L.base, m);
    let nor = safeUnit(mix(S.n, L.n, m), S.n);
    if (m >= 0.5) { S = L; }
    S.base = base;
    S.n = nor;
  }
  layPick = -2;
  return S;
}
`;

let kernel = '';
/** The tracer's kernel for a scene with layers. */
export function rtLayerKernel(): string {
  if (kernel) return kernel;
  let out = RT_KERNEL;
  out = patchWgsl(out, 'let m = mats[I.matBase + tr.mat];\n  let w = 1.0 - h.bu - h.bv;', 'let m = mats[layMat(I, h, o + d * h.t, d)];\n  let w = 1.0 - h.bu - h.bv;');
  out = patchWgsl(out, 'S.alpha = alpha;', 'S.alpha = select(alpha, 1.0, layPicked);');
  out = patchWgsl(out, 'if (anyHit && clear > 0.0) {', 'if (anyHit && clear > 0.0) { clear = layClear(I, gt, bu, bv, o + d * t, clear); }\n          if (anyHit && clear > 0.0) {');
  out = patchWgsl(out, 'var S0 = rtSurface(h0, r0.o, r0.d);', 'var S0 = layGuide(h0, r0.o, r0.d);');
  out = patchWgsl(out, 'S0 = rtSurface(next, on, r0.d);', 'S0 = layGuide(next, on, r0.d);');
  return (kernel = `${out}${LAYER_WGSL}`);
}
