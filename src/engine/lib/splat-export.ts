/**
 * Save splats to a file: the pure half (no DOM, no GPU). Three jobs:
 *
 *  1. `splatExportTransform` + `bakeSplats`: what a splat node does to its file (fit, up axis, move, rotate, scale, opacity limit, crop, size,
 *     opacity / colour looks) written INTO the splats, so another app shows the same picture ("Apply my changes").
 *  2. `pictureToSplats`: Picture to Splats makes its splats on the GPU; this is the same maths on the CPU (a port of the PICTURE vertex
 *     shader in splat-wgsl.ts, one cell at a time), so the picture + depth can be saved as a real splat file.
 *  3. `encodeSplatFile`: the .ply (standard 3D Gaussian Splatting, binary little endian) and the compact .splat (32 bytes per splat) writers,
 *     in chunks that yield to the page, so a million splats do not freeze it.
 *
 * FRAME OF A BAKED FILE. The tool draws y up. Almost every splat app expects the trainer's frame (COLMAP: y DOWN) and shows such a file
 * upright, so a baked file is written y down and carries `comment up -y` (the .ply) - this app's own loader then turns it back, and other apps
 * show it the right way up. (A .splat has no header: this app guesses its up direction, see "Up axis" in Gaussian Splat.)
 */
import type { V3 } from './gen-camera';
import { halfToFloat } from './depth-ai-math';
import { jacobi3, SH_C0, type SplatCloud, type UpHint } from './splat-cloud';
import { sceneXform, type SplatSceneParams } from './splat-scene';
import { quatToMat3, type ViewSetup } from './splat-math';

export type SplatFileType = 'ply' | 'splat';

/** The arrays of a cloud (a `SplatCloud` is one; so is the result of a bake). Same layout as SplatCloud. */
export interface SplatArrays {
  count: number;
  positions: Float32Array;
  scales: Float32Array;
  rotations: Float32Array;
  colors: Float32Array;
  opacity: Float32Array;
  sh1: Float32Array | null;
}

export interface ExportHooks {
  /** 0..1 */
  onProgress?: (fraction: number, note: string) => void;
  signal?: AbortSignal;
  /** Let the page breathe between chunks (default: a macrotask). Tests pass an instant one. */
  yieldNow?: () => Promise<void>;
}

const defaultYield = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const aborted = (): DOMException => new DOMException('Aborted', 'AbortError');
const CHUNK = 32768;

async function tick(h: ExportHooks, fraction: number, note: string): Promise<void> {
  if (h.signal?.aborted) throw aborted();
  h.onProgress?.(fraction, note);
  await (h.yieldNow ?? defaultYield)();
  if (h.signal?.aborted) throw aborted();
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The transform of a splat node                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface ExportXform {
  /** world = A (p - centre) + t, A row-major 3x3 (orientation, rotation, fit and scale). */
  A: number[];
  t: V3;
  centre: V3;
  /** The fit factor the crop box is measured in (1 when Fit to view is off). */
  fitK: number;
}

const isV3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => typeof x === 'number' && Number.isFinite(x));

/**
 * The ONE place that reads a splat node's transform for export. Today the nodes carry posX/posY/posZ, rotX/rotY/rotZ and objectScale
 * (lib/splat-scene.ts `sceneXform`). The splat nodes are getting the same transform as the 3D objects, with vector params named `pos`,
 * `rot` (degrees) and `scale` (a vector: the existing number called `scale` is the built-in camera's frame size and is left alone) and a
 * `pivot`; when those are present they win over the old names. `pivot` is not read yet: add it here when its meaning is final.
 */
export function splatExportTransform(cloud: SplatCloud, params: Record<string, unknown>): ExportXform {
  const p = { ...params } as Record<string, unknown>;
  if (isV3(p.pos)) [p.posX, p.posY, p.posZ] = p.pos;
  if (isV3(p.rot)) [p.rotX, p.rotY, p.rotZ] = p.rot;
  let axisScale: V3 | null = null;
  if (isV3(p.scale)) {
    const s = p.scale;
    if (s[0] === s[1] && s[1] === s[2]) p.objectScale = s[0];
    else axisScale = [s[0], s[1], s[2]];
  }
  const xf = sceneXform(cloud, p as unknown as SplatSceneParams, 0);
  let A = xf.A.slice();
  // an uneven scale acts on the splats' own axes, before the rotation: A diag(s)
  if (axisScale) A = [A[0] * axisScale[0], A[1] * axisScale[1], A[2] * axisScale[2], A[3] * axisScale[0], A[4] * axisScale[1], A[5] * axisScale[2], A[6] * axisScale[0], A[7] * axisScale[1], A[8] * axisScale[2]];
  return { A, t: [xf.t[0], xf.t[1], xf.t[2]], centre: [xf.centre[0], xf.centre[1], xf.centre[2]], fitK: xf.fitK };
}

/** What the look of the node does to the splats that can be written into them. */
export interface ExportLook {
  splatSize: number;
  opacityMul: number;
  minOpacity: number;
  exposure: number;
  saturation: number;
  tint: readonly number[];
  crop: { mode: 'none' | 'box' | 'sphere'; invert: boolean; centre: V3; half: V3; radius: number };
}

export function exportLookOf(p: Record<string, unknown>): ExportLook {
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const mode = p.cropMode === 'box' || p.cropMode === 'sphere' ? p.cropMode : 'none';
  return {
    splatSize: n(p.splatSize, 1),
    opacityMul: n(p.opacityMul, 1),
    minOpacity: n(p.minOpacity, 0),
    exposure: n(p.exposure, 0),
    saturation: n(p.saturation, 1),
    tint: Array.isArray(p.tint) ? (p.tint as number[]) : [1, 1, 1, 1],
    crop: { mode, invert: p.cropInvert === true, centre: [n(p.cropX, 0), n(p.cropY, 0), n(p.cropZ, 0)], half: [n(p.cropSizeX, 1), n(p.cropSizeY, 1), n(p.cropSizeZ, 1)], radius: n(p.cropRadius, 1) },
  };
}

/** Matrix (row-major, proper rotation) to quaternion (w, x, y, z). */
export function quatOfMat3(m: ArrayLike<number>): [number, number, number, number] {
  const tr = m[0] + m[4] + m[8];
  let w: number, x: number, y: number, z: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s;
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s;
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s;
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s;
  }
  const l = Math.hypot(w, x, y, z) || 1;
  return [w / l, x / l, y / l, z / l];
}

const det3 = (m: ArrayLike<number>) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

export interface BakeResult {
  cloud: SplatArrays;
  /** Splats left out because of the opacity limit / the crop. */
  droppedByOpacity: number;
  droppedByCrop: number;
  /** The colour shine (spherical harmonics) was left out because the splats were rotated or recoloured. */
  shDropped: boolean;
}

export interface BakeSpec {
  xf: ExportXform;
  look?: ExportLook | null;
  /** Extra mirror applied after the transform: the y-down frame most splat apps expect. */
  yDown?: boolean;
}

const LUMA = [0.2126, 0.7152, 0.0722];

/**
 * Write the transform (and the look that removes or changes splats) into the splats: positions move, rotations turn with the object,
 * scales grow with it. Pure function of the inputs; chunked with `hooks`.
 */
export async function bakeSplats(cloud: SplatArrays, spec: BakeSpec, hooks: ExportHooks = {}): Promise<BakeResult> {
  const n = cloud.count;
  const F = spec.yDown ? [1, 0, 0, 0, -1, 0, 0, 0, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const A0 = spec.xf.A;
  // A = F A0, t = F t0
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i * 3 + j] = F[i * 3 + i] * A0[i * 3 + j];
  const t: V3 = [F[0] * spec.xf.t[0], F[4] * spec.xf.t[1], F[8] * spec.xf.t[2]];
  const c = spec.xf.centre;
  const look = spec.look ?? null;
  // A = s Q, Q orthonormal (possibly mirroring)? then rotations compose by matrix product and scales just multiply
  const col0 = Math.hypot(A[0], A[3], A[6]);
  const col1 = Math.hypot(A[1], A[4], A[7]);
  const col2 = Math.hypot(A[2], A[5], A[8]);
  const s0 = (col0 + col1 + col2) / 3;
  const dots = Math.abs(A[0] * A[1] + A[3] * A[4] + A[6] * A[7]) + Math.abs(A[0] * A[2] + A[3] * A[5] + A[6] * A[8]) + Math.abs(A[1] * A[2] + A[4] * A[5] + A[7] * A[8]);
  const similarity = s0 > 0 && Math.abs(col0 - s0) < 1e-6 * s0 && Math.abs(col1 - s0) < 1e-6 * s0 && Math.abs(col2 - s0) < 1e-6 * s0 && dots < 1e-6 * s0 * s0;
  const Q = similarity ? A.map((v) => v / s0) : null;
  // identity rotation (no turn, no mirror): the colour shine stays valid
  const keepsAxes = !!Q && Q.every((v, i) => Math.abs(v - (i % 4 === 0 ? 1 : 0)) < 1e-6);
  const sizeMul = look?.splatSize ?? 1;
  const opMul = look?.opacityMul ?? 1;
  const minOp = look?.minOpacity ?? 0;
  const gain = Math.pow(2, look?.exposure ?? 0);
  const sat = look?.saturation ?? 1;
  const tint = [look?.tint?.[0] ?? 1, look?.tint?.[1] ?? 1, look?.tint?.[2] ?? 1];
  const recolour = gain !== 1 || sat !== 1 || tint.some((v) => v !== 1);
  const crop = look?.crop ?? { mode: 'none' as const, invert: false, centre: [0, 0, 0] as V3, half: [1, 1, 1] as V3, radius: 1 };
  const fitK = spec.xf.fitK;
  const keepSh = !!cloud.sh1 && keepsAxes && !recolour;
  const shDropped = !!cloud.sh1 && !keepSh;

  const positions = new Float32Array(n * 3);
  const scales = new Float32Array(n * 3);
  const rotations = new Float32Array(n * 4);
  const colors = new Float32Array(n * 3);
  const opacity = new Float32Array(n);
  const sh1 = keepSh ? new Float32Array(n * 9) : null;
  let j = 0;
  let droppedByOpacity = 0;
  let droppedByCrop = 0;
  const R = new Array<number>(9);
  const M = new Array<number>(9);
  for (let start = 0; start < n; start += CHUNK) {
    const end = Math.min(n, start + CHUNK);
    for (let i = start; i < end; i++) {
      const px = cloud.positions[i * 3] - c[0], py = cloud.positions[i * 3 + 1] - c[1], pz = cloud.positions[i * 3 + 2] - c[2];
      const op = cloud.opacity[i] * opMul;
      if (op < minOp || op < 0.0039) {
        droppedByOpacity++;
        continue;
      }
      if (crop.mode !== 'none') {
        const qx = fitK * px - crop.centre[0], qy = fitK * py - crop.centre[1], qz = fitK * pz - crop.centre[2];
        const inside = crop.mode === 'box' ? Math.abs(qx) <= crop.half[0] && Math.abs(qy) <= crop.half[1] && Math.abs(qz) <= crop.half[2] : Math.hypot(qx, qy, qz) <= crop.radius;
        if (inside === crop.invert) {
          droppedByCrop++;
          continue;
        }
      }
      positions[j * 3] = A[0] * px + A[1] * py + A[2] * pz + t[0];
      positions[j * 3 + 1] = A[3] * px + A[4] * py + A[5] * pz + t[1];
      positions[j * 3 + 2] = A[6] * px + A[7] * py + A[8] * pz + t[2];
      const sx = cloud.scales[i * 3] * sizeMul, sy = cloud.scales[i * 3 + 1] * sizeMul, sz = cloud.scales[i * 3 + 2] * sizeMul;
      const qw = cloud.rotations[i * 4], qx = cloud.rotations[i * 4 + 1], qy = cloud.rotations[i * 4 + 2], qz = cloud.rotations[i * 4 + 3];
      if (Q) {
        scales[j * 3] = sx * s0;
        scales[j * 3 + 1] = sy * s0;
        scales[j * 3 + 2] = sz * s0;
        if (keepsAxes) {
          rotations[j * 4] = qw; rotations[j * 4 + 1] = qx; rotations[j * 4 + 2] = qy; rotations[j * 4 + 3] = qz;
        } else {
          const r = quatToMat3(qw, qx, qy, qz);
          for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) M[a * 3 + b] = Q[a * 3] * r[b] + Q[a * 3 + 1] * r[3 + b] + Q[a * 3 + 2] * r[6 + b];
          // a mirror turns the ellipsoid's third axis around: negating that column describes the same ellipsoid with a proper rotation
          if (det3(M) < 0) { M[2] = -M[2]; M[5] = -M[5]; M[8] = -M[8]; }
          const q = quatOfMat3(M);
          rotations[j * 4] = q[0]; rotations[j * 4 + 1] = q[1]; rotations[j * 4 + 2] = q[2]; rotations[j * 4 + 3] = q[3];
        }
      } else {
        // an uneven scale: new covariance A R S S R^T A^T, back to axes and sizes by an eigen-decomposition
        const r = quatToMat3(qw, qx, qy, qz);
        const S = [sx, sy, sz];
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) R[a * 3 + b] = (A[a * 3] * r[b] + A[a * 3 + 1] * r[3 + b] + A[a * 3 + 2] * r[6 + b]) * S[b];
        const cov = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a * 3 + b] = R[a * 3] * R[b * 3] + R[a * 3 + 1] * R[b * 3 + 1] + R[a * 3 + 2] * R[b * 3 + 2];
        const e = jacobi3(cov);
        for (let a = 0; a < 3; a++) scales[j * 3 + a] = Math.sqrt(Math.max(e.values[a], 1e-24));
        // columns of the rotation = the eigenvectors
        for (let k = 0; k < 3; k++) {
          M[0 * 3 + k] = e.vectors[k][0];
          M[1 * 3 + k] = e.vectors[k][1];
          M[2 * 3 + k] = e.vectors[k][2];
        }
        if (det3(M) < 0) { M[2] = -M[2]; M[5] = -M[5]; M[8] = -M[8]; }
        const q = quatOfMat3(M);
        rotations[j * 4] = q[0]; rotations[j * 4 + 1] = q[1]; rotations[j * 4 + 2] = q[2]; rotations[j * 4 + 3] = q[3];
      }
      let r = cloud.colors[i * 3], g = cloud.colors[i * 3 + 1], b = cloud.colors[i * 3 + 2];
      if (recolour) {
        // the same order as the shader: exposure, then saturation around the brightness, then the tint, then 0..1
        r = Math.max(r, 0) * gain; g = Math.max(g, 0) * gain; b = Math.max(b, 0) * gain;
        const l = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
        r = Math.min(1, Math.max(0, (l + (r - l) * sat) * tint[0]));
        g = Math.min(1, Math.max(0, (l + (g - l) * sat) * tint[1]));
        b = Math.min(1, Math.max(0, (l + (b - l) * sat) * tint[2]));
      }
      colors[j * 3] = r; colors[j * 3 + 1] = g; colors[j * 3 + 2] = b;
      opacity[j] = Math.min(op, 1);
      if (sh1 && cloud.sh1) for (let k = 0; k < 9; k++) sh1[j * 9 + k] = cloud.sh1[i * 9 + k];
      j++;
    }
    await tick(hooks, end / Math.max(1, n), 'Preparing the splats');
  }
  if (j === 0) throw new Error(droppedByCrop && !droppedByOpacity ? 'The crop removes every splat, so there is nothing to save. Change or switch off the crop, or untick "Apply my changes".' : 'The opacity limit and the crop remove every splat, so there is nothing to save. Lower Min opacity, or untick "Apply my changes".');
  return {
    cloud: { count: j, positions: positions.subarray(0, j * 3), scales: scales.subarray(0, j * 3), rotations: rotations.subarray(0, j * 4), colors: colors.subarray(0, j * 3), opacity: opacity.subarray(0, j), sh1: sh1 ? sh1.subarray(0, j * 9) : null },
    droppedByOpacity,
    droppedByCrop,
    shDropped,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Writers                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface EncodeOptions extends ExportHooks {
  type: SplatFileType;
  /** Written as `comment up ...` in a .ply (this app's loader reads it). */
  up: UpHint;
}

const logit = (p: number) => {
  const c = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  return Math.log(c / (1 - c));
};
const logScale = (s: number) => Math.log(Math.max(s, 1e-12));

/** The header of a binary little endian 3DGS .ply (identical to lib/splat-ply.ts `writeSplatPly`). */
export function plyHeader(count: number, nRest: number, up: UpHint): Uint8Array {
  const props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: nRest }, (_, i) => `f_rest_${i}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  return new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\n${up ? `comment up ${up}\n` : ''}element vertex ${count}\n${props.map((p) => `property float ${p}\n`).join('')}end_header\n`);
}

export function plyStride(nRest: number): number {
  return (3 + 3 + 3 + nRest + 1 + 3 + 4) * 4;
}

export function splatFileBytes(count: number, type: SplatFileType, nRest: number, up: UpHint): number {
  return type === 'splat' ? count * 32 : plyHeader(count, nRest, up).length + count * plyStride(nRest);
}

/** The file as Blob parts, built chunk by chunk (never one giant buffer in JS). */
export async function encodeSplatFile(cloud: SplatArrays, o: EncodeOptions): Promise<{ blob: Blob; bytes: number }> {
  const n = cloud.count;
  const parts: BlobPart[] = [];
  const nRest = o.type === 'ply' && cloud.sh1 ? 9 : 0;
  const stride = o.type === 'ply' ? plyStride(nRest) : 32;
  if (o.type === 'ply') parts.push(plyHeader(n, nRest, o.up) as BlobPart);
  for (let start = 0; start < n; start += CHUNK) {
    const end = Math.min(n, start + CHUNK);
    const buf = new ArrayBuffer((end - start) * stride);
    const dv = new DataView(buf);
    if (o.type === 'ply') {
      for (let i = start; i < end; i++) {
        let at = (i - start) * stride;
        const put = (v: number) => {
          dv.setFloat32(at, v, true);
          at += 4;
        };
        put(cloud.positions[i * 3]); put(cloud.positions[i * 3 + 1]); put(cloud.positions[i * 3 + 2]);
        put(0); put(0); put(0);
        put((cloud.colors[i * 3] - 0.5) / SH_C0); put((cloud.colors[i * 3 + 1] - 0.5) / SH_C0); put((cloud.colors[i * 3 + 2] - 0.5) / SH_C0);
        if (cloud.sh1) for (let k = 0; k < 9; k++) put(cloud.sh1[i * 9 + k]);
        put(logit(cloud.opacity[i]));
        put(logScale(cloud.scales[i * 3])); put(logScale(cloud.scales[i * 3 + 1])); put(logScale(cloud.scales[i * 3 + 2]));
        put(cloud.rotations[i * 4]); put(cloud.rotations[i * 4 + 1]); put(cloud.rotations[i * 4 + 2]); put(cloud.rotations[i * 4 + 3]);
      }
    } else {
      const u8 = new Uint8Array(buf);
      const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
      for (let i = start; i < end; i++) {
        const b = (i - start) * 32;
        dv.setFloat32(b, cloud.positions[i * 3], true); dv.setFloat32(b + 4, cloud.positions[i * 3 + 1], true); dv.setFloat32(b + 8, cloud.positions[i * 3 + 2], true);
        dv.setFloat32(b + 12, cloud.scales[i * 3], true); dv.setFloat32(b + 16, cloud.scales[i * 3 + 1], true); dv.setFloat32(b + 20, cloud.scales[i * 3 + 2], true);
        u8[b + 24] = byte(cloud.colors[i * 3] * 255); u8[b + 25] = byte(cloud.colors[i * 3 + 1] * 255); u8[b + 26] = byte(cloud.colors[i * 3 + 2] * 255);
        u8[b + 27] = byte(cloud.opacity[i] * 255);
        for (let k = 0; k < 4; k++) u8[b + 28 + k] = byte(cloud.rotations[i * 4 + k] * 128 + 128);
      }
    }
    parts.push(buf);
    await tick(o, end / Math.max(1, n), 'Writing the file');
  }
  const bytes = splatFileBytes(n, o.type, nRest, o.up);
  return { blob: new Blob(parts, { type: o.type === 'ply' ? 'application/x-ply' : 'application/octet-stream' }), bytes };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Picture to Splats on the CPU                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Premultiplied RGBA half floats of a picture, as `Gpu.readFloat` returns them. */
export interface HalfPicture {
  width: number;
  height: number;
  data: Uint16Array;
}

let HALF_TABLE: Float32Array | null = null;
const halfTable = (): Float32Array => {
  if (!HALF_TABLE) {
    HALF_TABLE = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) HALF_TABLE[i] = halfToFloat(i);
  }
  return HALF_TABLE;
};

/** `textureSampleLevel` with a linear filter and clamp-to-edge: uv is 0..1 over the picture. */
function sampleLinear(pic: HalfPicture, u: number, v: number, out: number[]): void {
  const H = halfTable();
  const x = u * pic.width - 0.5;
  const y = v * pic.height - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const cx = (i: number) => Math.min(pic.width - 1, Math.max(0, i));
  const cy = (i: number) => Math.min(pic.height - 1, Math.max(0, i));
  const i00 = (cy(y0) * pic.width + cx(x0)) * 4, i10 = (cy(y0) * pic.width + cx(x0 + 1)) * 4, i01 = (cy(y0 + 1) * pic.width + cx(x0)) * 4, i11 = (cy(y0 + 1) * pic.width + cx(x0 + 1)) * 4;
  for (let k = 0; k < 4; k++) {
    const top = H[pic.data[i00 + k]] * (1 - fx) + H[pic.data[i10 + k]] * fx;
    const bot = H[pic.data[i01 + k]] * (1 - fx) + H[pic.data[i11 + k]] * fx;
    out[k] = top * (1 - fy) + bot * fy;
  }
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The hash of the shader (`hash2`): u32 arithmetic. */
export function hash2(a: number, b: number): [number, number] {
  let h = (Math.imul(a, 747796405) + Math.imul(b, 2891336453) + 1013904223) >>> 0;
  h = Math.imul(((h >>> ((h >>> 28) + 4)) ^ h) >>> 0, 277803737) >>> 0;
  h = ((h >>> 22) ^ h) >>> 0;
  let g = (Math.imul(h, 747796405) + 2891336453) >>> 0;
  g = Math.imul(((g >>> ((g >>> 28) + 4)) ^ g) >>> 0, 277803737) >>> 0;
  g = ((g >>> 22) ^ g) >>> 0;
  return [(h & 65535) / 65536, (g & 65535) / 65536];
}

export interface PictureSplatSettings {
  /** Grid cells across / down (as the node computes them from Splats across and the picture's shape). */
  grid: { w: number; h: number };
  encoding: 'luma-near-white' | 'luma-near-black' | 'scene';
  guess: 'flat' | 'luminance' | 'bulge' | 'luminance-bulge';
  near: number;
  far: number;
  thickness: number;
  sizeMul: number;
  /** 0 = off */
  edgeThreshold: number;
  edgeMode: 'drop' | 'shrink';
  jitter: number;
  opacity: number;
}

/** Splat settings from Picture to Splats' params, the way the node hands them to its renderer. */
export function pictureSettingsOf(p: Record<string, unknown>, image: { width: number; height: number }): PictureSplatSettings {
  const num = (k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
  const long = Math.max(image.width, image.height);
  const density = num('density', 640);
  const near = num('near', 3.5);
  const far = num('far', 5.5);
  const edgeBreak = num('edgeBreak', 0.5);
  return {
    grid: { w: Math.max(1, Math.round(density * (image.width / long))), h: Math.max(1, Math.round(density * (image.height / long))) },
    encoding: (p.depthEncoding as PictureSplatSettings['encoding']) ?? 'luma-near-white',
    guess: (p.guess as PictureSplatSettings['guess']) ?? 'bulge',
    near: Math.min(near, far),
    far: Math.max(near, far),
    thickness: num('thickness', 0.3),
    sizeMul: num('splatSize', 1),
    edgeThreshold: edgeBreak <= 0 ? 0 : 1.5 + 30 * (1 - edgeBreak) * (1 - edgeBreak),
    edgeMode: p.edgeMode === 'drop' ? 'drop' : 'shrink',
    jitter: num('jitter', 0),
    opacity: num('opacity', 1),
  };
}

/** The width of one splat in cells (the shader's PICTURE_SIGMA, lib/splat-render.ts). */
const SIGMA = 0.7;
/** A splat never gets thinner than this part of a cell: a paper-thin splat breaks viewers that divide by the size. */
const MIN_THICKNESS = 0.02;

/**
 * The splats Picture to Splats draws, as a cloud (in the tool's frame: where the picture was captured from, y up). One splat per cell of the
 * grid; cells with no picture (transparent), no depth, or a depth jump that the node drops are left out. Mirrors the PICTURE vertex shader line
 * by line (positions from the capture camera and the depth, the flat-along-the-surface covariance, edge break, jitter); the covariance is
 * written as the equivalent rotation and three sizes (an eigen-decomposition of the in-plane part).
 */
export async function pictureToSplats(image: HalfPicture, depth: HalfPicture | null, capture: ViewSetup, s: PictureSplatSettings, hooks: ExportHooks = {}): Promise<SplatArrays> {
  const gw = s.grid.w, gh = s.grid.h;
  const total = gw * gh;
  const positions = new Float32Array(total * 3);
  const scales = new Float32Array(total * 3);
  const rotations = new Float32Array(total * 4);
  const colors = new Float32Array(total * 3);
  const opacity = new Float32Array(total);
  const H = halfTable();
  const iw = image.width, ih = image.height;
  const ish = Math.min(iw, ih);
  const enc = depth ? { 'luma-near-white': 0, 'luma-near-black': 1, scene: 2 }[s.encoding] : 3;
  const sp = [1 / gw, 1 / gh];
  const cell = iw / gw;
  const tmp = [0, 0, 0, 0];

  const guessNear = (u: number, v: number): number => {
    if (s.guess === 'flat') return 0.5;
    sampleLinear(image, u, v, tmp);
    const a = Math.max(tmp[3], 0.004);
    const lum = luma(tmp[0] / a, tmp[1] / a, tmp[2] / a);
    const r = Math.hypot(((u - 0.5) * iw) / Math.min(iw, ih) * 2, ((v - 0.5) * ih) / Math.min(iw, ih) * 2);
    const bulge = Math.cos(clamp01(r / 1.5) * 1.5707963);
    if (s.guess === 'luminance') return lum;
    if (s.guess === 'bulge') return bulge;
    return 0.5 * (lum + bulge);
  };
  /** (distance along the capture ray, valid) */
  const depthAt = (u: number, v: number): [number, number] => {
    if (enc === 2 && depth) {
      const ix = Math.min(depth.width - 1, Math.max(0, Math.floor(u * depth.width)));
      const iy = Math.min(depth.height - 1, Math.max(0, Math.floor(v * depth.height)));
      const at = (iy * depth.width + ix) * 4;
      const r = H[depth.data[at]];
      const a = H[depth.data[at + 3]];
      return [r, a > 0.5 && r > 0 ? 1 : 0];
    }
    let g = 0.5;
    if (enc === 3 || !depth) g = guessNear(u, v);
    else {
      sampleLinear(depth, u, v, tmp);
      const a = Math.max(tmp[3], 0.004);
      g = luma(tmp[0] / a, tmp[1] / a, tmp[2] / a);
      if (enc === 1) g = 1 - g;
    }
    const k = clamp01(g);
    return [s.far + (s.near - s.far) * k, 1];
  };
  const posAt = (u: number, v: number, dist: number): V3 => {
    const px = (u - 0.5) * iw, py = -(v - 0.5) * ih;
    const ux = px / (ish * 0.5) - capture.shift[0], uy = py / (ish * 0.5) - capture.shift[1];
    if (!capture.persp) {
      return [
        capture.pos[0] + capture.right[0] * (ux * capture.orthoHalf) + capture.up[0] * (uy * capture.orthoHalf) + capture.fwd[0] * dist,
        capture.pos[1] + capture.right[1] * (ux * capture.orthoHalf) + capture.up[1] * (uy * capture.orthoHalf) + capture.fwd[1] * dist,
        capture.pos[2] + capture.right[2] * (ux * capture.orthoHalf) + capture.up[2] * (uy * capture.orthoHalf) + capture.fwd[2] * dist,
      ];
    }
    const d: V3 = [
      capture.fwd[0] + capture.right[0] * (ux * capture.tanH) + capture.up[0] * (uy * capture.tanH),
      capture.fwd[1] + capture.right[1] * (ux * capture.tanH) + capture.up[1] * (uy * capture.tanH),
      capture.fwd[2] + capture.right[2] * (ux * capture.tanH) + capture.up[2] * (uy * capture.tanH),
    ];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return [capture.pos[0] + (d[0] / l) * dist, capture.pos[1] + (d[1] / l) * dist, capture.pos[2] + (d[2] / l) * dist];
  };

  let j = 0;
  for (let start = 0; start < total; start += 8192) {
    const end = Math.min(total, start + 8192);
    for (let ii = start; ii < end; ii++) {
      const gx = ii % gw, gy = Math.floor(ii / gw);
      let uc = (gx + 0.5) * sp[0], vc = (gy + 0.5) * sp[1];
      if (s.jitter > 0) {
        const hh = hash2(gx, gy);
        uc += (hh[0] - 0.5) * s.jitter * sp[0];
        vc += (hh[1] - 0.5) * s.jitter * sp[1];
      }
      uc = clamp01(uc);
      vc = clamp01(vc);
      // colour: four taps over the cell
      const q4u = sp[0] * 0.25, q4v = sp[1] * 0.25;
      let tr = 0, tg = 0, tb = 0, ta = 0;
      for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        sampleLinear(image, uc + du * q4u, vc + dv * q4v, tmp);
        tr += tmp[0] * 0.25; tg += tmp[1] * 0.25; tb += tmp[2] * 0.25; ta += tmp[3] * 0.25;
      }
      const op = ta * s.opacity;
      if (op < 0.0039) continue;
      const d0 = depthAt(uc, vc);
      if (d0[1] < 0.5) continue;
      const dl = depthAt(uc - sp[0], vc), dr = depthAt(uc + sp[0], vc), du = depthAt(uc, vc - sp[1]), dd = depthAt(uc, vc + sp[1]);
      const Pl = posAt(uc - sp[0], vc, dl[1] > 0.5 ? dl[0] : d0[0]);
      const Pr = posAt(uc + sp[0], vc, dr[1] > 0.5 ? dr[0] : d0[0]);
      const Pu = posAt(uc, vc - sp[1], du[1] > 0.5 ? du[0] : d0[0]);
      const Pd = posAt(uc, vc + sp[1], dd[1] > 0.5 ? dd[0] : d0[0]);
      const Pc = posAt(uc, vc, d0[0]);
      let a: V3 = [(Pr[0] - Pl[0]) * 0.5, (Pr[1] - Pl[1]) * 0.5, (Pr[2] - Pl[2]) * 0.5];
      let b: V3 = [(Pd[0] - Pu[0]) * 0.5, (Pd[1] - Pu[1]) * 0.5, (Pd[2] - Pu[2]) * 0.5];
      let fp = capture.persp ? d0[0] * ((2 * capture.tanH) / ish) * cell : ((2 * capture.orthoHalf) / ish) * cell;
      fp = Math.max(fp, 1e-6);
      const T = s.edgeThreshold;
      if (T > 0) {
        const sa = Math.hypot(a[0], a[1], a[2]) / fp;
        const sb = Math.hypot(b[0], b[1], b[2]) / fp;
        if (Math.max(sa, sb) > T) {
          if (s.edgeMode === 'drop') continue;
          const ka = Math.min(1, T / Math.max(sa, 1e-6)), kb = Math.min(1, T / Math.max(sb, 1e-6));
          a = [a[0] * ka, a[1] * ka, a[2] * ka];
          b = [b[0] * kb, b[1] * kb, b[2] * kb];
        }
      }
      let n: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      if (Math.hypot(n[0], n[1], n[2]) < 1e-12) n = [-capture.fwd[0], -capture.fwd[1], -capture.fwd[2]];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      n = [n[0] / nl, n[1] / nl, n[2] / nl];
      const th = Math.max(s.thickness * fp, MIN_THICKNESS * fp);
      const sg = SIGMA * s.sizeMul;
      // in-plane part: sg^2 (a a^T + b b^T) = sg^2 B B^T with B = [a b]; its sizes are the roots of the eigenvalues of the 2x2 Gram matrix
      const g11 = a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
      const g22 = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];
      const g12 = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const mid = (g11 + g22) / 2;
      const rad = Math.sqrt(((g11 - g22) / 2) ** 2 + g12 * g12);
      const l1 = mid + rad, l2 = Math.max(mid - rad, 0);
      const ang = 0.5 * Math.atan2(2 * g12, g11 - g22);
      const vx = Math.cos(ang), vy = Math.sin(ang);
      let u1: V3 = [a[0] * vx + b[0] * vy, a[1] * vx + b[1] * vy, a[2] * vx + b[2] * vy];
      // make it exactly perpendicular to n and unit length (guards degenerate / parallel tangents)
      const d1 = u1[0] * n[0] + u1[1] * n[1] + u1[2] * n[2];
      u1 = [u1[0] - n[0] * d1, u1[1] - n[1] * d1, u1[2] - n[2] * d1];
      let ul = Math.hypot(u1[0], u1[1], u1[2]);
      if (ul < 1e-12) {
        u1 = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]];
        ul = Math.hypot(u1[0], u1[1], u1[2]);
      }
      u1 = [u1[0] / ul, u1[1] / ul, u1[2] / ul];
      const u2: V3 = [n[1] * u1[2] - n[2] * u1[1], n[2] * u1[0] - n[0] * u1[2], n[0] * u1[1] - n[1] * u1[0]];
      // the file frame is y down: mirror y (positions, and the axes: negate the third to keep a proper rotation)
      const mat = [u1[0], u2[0], n[0], -u1[1], -u2[1], -n[1], u1[2], u2[2], n[2]];
      mat[2] = -mat[2]; mat[5] = -mat[5]; mat[8] = -mat[8];
      const q = quatOfMat3(mat);
      positions[j * 3] = Pc[0]; positions[j * 3 + 1] = -Pc[1]; positions[j * 3 + 2] = Pc[2];
      scales[j * 3] = Math.max(sg * Math.sqrt(l1), 1e-9); scales[j * 3 + 1] = Math.max(sg * Math.sqrt(l2), 1e-9); scales[j * 3 + 2] = th;
      rotations[j * 4] = q[0]; rotations[j * 4 + 1] = q[1]; rotations[j * 4 + 2] = q[2]; rotations[j * 4 + 3] = q[3];
      const ia = 1 / Math.max(ta, 0.004);
      colors[j * 3] = clamp01(tr * ia); colors[j * 3 + 1] = clamp01(tg * ia); colors[j * 3 + 2] = clamp01(tb * ia);
      opacity[j] = Math.min(op, 1);
      j++;
    }
    await tick(hooks, end / Math.max(1, total), 'Building the splats from the picture');
  }
  if (j === 0) throw new Error('This picture makes no splats: it is empty or fully transparent, or there is no usable depth.');
  return { count: j, positions: positions.subarray(0, j * 3), scales: scales.subarray(0, j * 3), rotations: rotations.subarray(0, j * 4), colors: colors.subarray(0, j * 3), opacity: opacity.subarray(0, j), sh1: null };
}
