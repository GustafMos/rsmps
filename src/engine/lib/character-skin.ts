/**
 * Posing and skinning for rigged models: a pose is the local translation / rotation / scale of every node, bones' world
 * matrices come from it, and every skinned vertex is moved by a weighted mix of up to four bone matrices (linear blend
 * skinning, on the CPU). All the per-frame functions write into arrays the caller owns, so a 30k-vertex character costs no
 * garbage per frame.
 */
import type { ModelClip, ModelMorph, ModelRig } from './character-rig';
import { computeBounds, type ParsedModel } from './gen-model';

export type Quat = [number, number, number, number]; // x y z w

/** Local transform of every node. `t` and `s` have 3 numbers per node, `r` has 4. */
export interface Pose {
  t: Float32Array;
  r: Float32Array;
  s: Float32Array;
  /** Weight of every face shape (`ModelMorph.shapes`), 0..1. Present on poses made for a model that has shapes. */
  w?: Float32Array;
}

export function newPose(rig: ModelRig, morph?: ModelMorph): Pose {
  const n = rig.nodes.length;
  const pose: Pose = { t: new Float32Array(n * 3), r: new Float32Array(n * 4), s: new Float32Array(n * 3) };
  if (morph) pose.w = new Float32Array(morph.shapes.length);
  resetPose(rig, pose, morph);
  return pose;
}

/** Put every node back to the file's rest pose. Given the model's `morph`, the face shapes go back to the file's default weights too. */
export function resetPose(rig: ModelRig, pose: Pose, morph?: ModelMorph): void {
  if (morph && pose.w) morph.shapes.forEach((sh, i) => (pose.w![i] = sh.defaultWeight));
  rig.nodes.forEach((n, i) => {
    pose.t.set(n.t, i * 3);
    pose.r.set(n.r, i * 4);
    pose.s.set(n.s, i * 3);
  });
}

/** Column-major 4x4 of translation * rotation * scale written at `o` in `out`. */
function composeAt(out: Float32Array, o: number, t: Float32Array, r: Float32Array, s: Float32Array, i: number): void {
  const x = r[i * 4], y = r[i * 4 + 1], z = r[i * 4 + 2], w = r[i * 4 + 3];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  const sx = s[i * 3], sy = s[i * 3 + 1], sz = s[i * 3 + 2];
  out[o] = (1 - 2 * (yy + zz)) * sx;
  out[o + 1] = 2 * (xy + wz) * sx;
  out[o + 2] = 2 * (xz - wy) * sx;
  out[o + 3] = 0;
  out[o + 4] = 2 * (xy - wz) * sy;
  out[o + 5] = (1 - 2 * (xx + zz)) * sy;
  out[o + 6] = 2 * (yz + wx) * sy;
  out[o + 7] = 0;
  out[o + 8] = 2 * (xz + wy) * sz;
  out[o + 9] = 2 * (yz - wx) * sz;
  out[o + 10] = (1 - 2 * (xx + yy)) * sz;
  out[o + 11] = 0;
  out[o + 12] = t[i * 3];
  out[o + 13] = t[i * 3 + 1];
  out[o + 14] = t[i * 3 + 2];
  out[o + 15] = 1;
}

/** World matrices (16 floats per node, column-major) of a pose. `out` must hold 16 * nodes. */
export function worldMatrices(rig: ModelRig, pose: Pose, out: Float32Array): void {
  for (const i of rig.order) {
    const p = rig.nodes[i].parent;
    if (p < 0) {
      composeAt(out, i * 16, pose.t, pose.r, pose.s, i);
      continue;
    }
    // local matrix in the slot of the node, then out = parent * local (in place through a small temporary)
    composeAt(out, i * 16, pose.t, pose.r, pose.s, i);
    const a = p * 16, b = i * 16;
    const l0 = out[b], l1 = out[b + 1], l2 = out[b + 2], l4 = out[b + 4], l5 = out[b + 5], l6 = out[b + 6], l8 = out[b + 8], l9 = out[b + 9], l10 = out[b + 10];
    const tx = out[b + 12], ty = out[b + 13], tz = out[b + 14];
    out[b] = out[a] * l0 + out[a + 4] * l1 + out[a + 8] * l2;
    out[b + 1] = out[a + 1] * l0 + out[a + 5] * l1 + out[a + 9] * l2;
    out[b + 2] = out[a + 2] * l0 + out[a + 6] * l1 + out[a + 10] * l2;
    out[b + 4] = out[a] * l4 + out[a + 4] * l5 + out[a + 8] * l6;
    out[b + 5] = out[a + 1] * l4 + out[a + 5] * l5 + out[a + 9] * l6;
    out[b + 6] = out[a + 2] * l4 + out[a + 6] * l5 + out[a + 10] * l6;
    out[b + 8] = out[a] * l8 + out[a + 4] * l9 + out[a + 8] * l10;
    out[b + 9] = out[a + 1] * l8 + out[a + 5] * l9 + out[a + 9] * l10;
    out[b + 10] = out[a + 2] * l8 + out[a + 6] * l9 + out[a + 10] * l10;
    out[b + 12] = out[a] * tx + out[a + 4] * ty + out[a + 8] * tz + out[a + 12];
    out[b + 13] = out[a + 1] * tx + out[a + 5] * ty + out[a + 9] * tz + out[a + 13];
    out[b + 14] = out[a + 2] * tx + out[a + 6] * ty + out[a + 10] * tz + out[a + 14];
    out[b + 3] = out[b + 7] = out[b + 11] = 0;
    out[b + 15] = 1;
  }
}

/** Joint matrices (world * inverse bind, 16 floats per joint) for the model's skin. `out` must hold 16 * joints. */
export function jointMatrices(model: ParsedModel, world: Float32Array, out: Float32Array): void {
  const skin = model.skin!;
  const ibm = skin.inverseBind;
  for (let j = 0; j < skin.joints.length; j++) {
    const a = skin.joints[j] * 16, b = j * 16;
    for (let c = 0; c < 4; c++) {
      const i0 = ibm[b + c * 4], i1 = ibm[b + c * 4 + 1], i2 = ibm[b + c * 4 + 2], i3 = ibm[b + c * 4 + 3];
      for (let r = 0; r < 4; r++) out[b + c * 4 + r] = world[a + r] * i0 + world[a + 4 + r] * i1 + world[a + 8 + r] * i2 + world[a + 12 + r] * i3;
    }
  }
}

/**
 * Move every skinned vertex by its bones. Writes engine space (z mirrored) into `outPos` / `outNrm`; vertices that are not
 * skinned are left as they are, so seed the arrays with the model's own `positions` / `normals` once.
 */
export function skinVertices(model: ParsedModel, joints: Float32Array, outPos: Float32Array, outNrm: Float32Array, rawPos?: Float32Array, rawNrm?: Float32Array): void {
  const skin = model.skin!;
  const { jointIndices: ji, weights: wt, skinned } = skin;
  const rp = rawPos ?? skin.rawPositions;
  const rn = rawNrm ?? skin.rawNormals;
  const n = model.vertexCount;
  for (let v = 0; v < n; v++) {
    if (!skinned[v]) continue;
    const x = rp[v * 3], y = rp[v * 3 + 1], z = rp[v * 3 + 2];
    const nx = rn[v * 3], ny = rn[v * 3 + 1], nz = rn[v * 3 + 2];
    let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0;
    for (let k = 0; k < 4; k++) {
      const w = wt[v * 4 + k];
      if (w === 0) continue;
      const m = ji[v * 4 + k] * 16;
      px += w * (joints[m] * x + joints[m + 4] * y + joints[m + 8] * z + joints[m + 12]);
      py += w * (joints[m + 1] * x + joints[m + 5] * y + joints[m + 9] * z + joints[m + 13]);
      pz += w * (joints[m + 2] * x + joints[m + 6] * y + joints[m + 10] * z + joints[m + 14]);
      qx += w * (joints[m] * nx + joints[m + 4] * ny + joints[m + 8] * nz);
      qy += w * (joints[m + 1] * nx + joints[m + 5] * ny + joints[m + 9] * nz);
      qz += w * (joints[m + 2] * nx + joints[m + 6] * ny + joints[m + 10] * nz);
    }
    const l = Math.hypot(qx, qy, qz) || 1;
    outPos[v * 3] = px;
    outPos[v * 3 + 1] = py;
    outPos[v * 3 + 2] = -pz;
    outNrm[v * 3] = qx / l;
    outNrm[v * 3 + 1] = qy / l;
    outNrm[v * 3 + 2] = -qz / l;
  }
}

/** Reusable arrays for posing one model: pose, world matrices, joint matrices, deformed vertices. */
export interface Skeleton {
  model: ParsedModel;
  pose: Pose;
  world: Float32Array;
  joints: Float32Array;
  /** The model with `positions` / `normals` replaced by the deformed ones (same indices, groups, materials). */
  posed: ParsedModel;
  /** Face shapes: the unposed vertices with the shapes added (made only for models that have shapes). */
  morphed?: { pos: Float32Array; nrm: Float32Array; active: Uint8Array };
}

export function newSkeleton(model: ParsedModel): Skeleton {
  if (!model.rig || !model.skin) throw new Error('This model has no bones.');
  const posed: ParsedModel = { ...model, positions: model.positions.slice(), normals: model.normals.slice() };
  return {
    model,
    pose: newPose(model.rig, model.morph),
    world: new Float32Array(model.rig.nodes.length * 16),
    joints: new Float32Array(model.skin.joints.length * 16),
    posed,
    ...(model.morph ? { morphed: { pos: model.skin.rawPositions.slice(), nrm: model.skin.rawNormals.slice(), active: new Uint8Array(model.morph.shapes.length) } } : {}),
  };
}

/**
 * Add the face shapes to the unposed vertices (before skinning): every shape with a weight moves the vertices it knows by
 * weight x offset. Only the vertices of shapes that were on last time or are on now are touched, so a still face costs nothing.
 */
export function applyMorphs(sk: Skeleton): void {
  const m = sk.morphed, shapes = sk.model.morph?.shapes, w = sk.pose.w;
  if (!m || !shapes || !w) return;
  const { rawPositions: rp, rawNormals: rn } = sk.model.skin!;
  for (let i = 0; i < shapes.length; i++) {
    if (w[i] === 0 && !m.active[i]) continue;
    const { verts } = shapes[i];
    for (let k = 0; k < verts.length; k++) {
      const o = verts[k] * 3;
      m.pos[o] = rp[o]; m.pos[o + 1] = rp[o + 1]; m.pos[o + 2] = rp[o + 2];
      m.nrm[o] = rn[o]; m.nrm[o + 1] = rn[o + 1]; m.nrm[o + 2] = rn[o + 2];
    }
  }
  for (let i = 0; i < shapes.length; i++) {
    const sh = shapes[i];
    m.active[i] = w[i] !== 0 ? 1 : 0;
    if (w[i] === 0) continue;
    const { verts, dPos, dNrm } = sh;
    const f = w[i];
    // shapes sharing vertices must all be added after every restore above, so this is a second pass
    for (let k = 0; k < verts.length; k++) {
      const o = verts[k] * 3;
      m.pos[o] += f * dPos[k * 3]; m.pos[o + 1] += f * dPos[k * 3 + 1]; m.pos[o + 2] += f * dPos[k * 3 + 2];
      if (dNrm) { m.nrm[o] += f * dNrm[k * 3]; m.nrm[o + 1] += f * dNrm[k * 3 + 1]; m.nrm[o + 2] += f * dNrm[k * 3 + 2]; }
    }
  }
}

/** Deform `sk.posed` to match `sk.pose`. */
export function applyPose(sk: Skeleton): void {
  worldMatrices(sk.model.rig!, sk.pose, sk.world);
  jointMatrices(sk.model, sk.world, sk.joints);
  applyMorphs(sk);
  skinVertices(sk.model, sk.joints, sk.posed.positions, sk.posed.normals, sk.morphed?.pos, sk.morphed?.nrm);
}

const fitted = new WeakMap<ParsedModel, ParsedModel>();

/**
 * Some files keep vertices and bones in different units (cm and m, with the 0.01 in the inverse bind matrices): the unposed box
 * then says nothing about the body that is drawn. When the rest pose's box differs more than 3x in size, the model comes back with
 * that box (and its vertex positions). Otherwise it comes back UNCHANGED, the same object, so existing projects keep their size and
 * place. Cached, so the result has a stable identity.
 */
export function fitToRestPose(model: ParsedModel): ParsedModel {
  let out = fitted.get(model);
  if (out) return out;
  out = model;
  if (model.rig && model.skin) {
    const sk = newSkeleton(model);
    applyPose(sk);
    const rest = computeBounds(sk.posed.positions);
    const half = (b: ParsedModel['bounds']) => 0.5 * Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    const now = half(rest), was = half(model.bounds);
    if (Number.isFinite(now) && now > 0 && (now > 3 * was || was > 3 * now)) out = { ...model, bounds: rest, restPositions: sk.posed.positions };
  }
  fitted.set(model, out);
  return out;
}

// --- where a posed mesh came from -----------------------------------------

export interface PoseOrigin {
  /** The model with its rig, skin and face shapes. */
  source: ParsedModel;
  pose: Pose;
}

const origins = new WeakMap<ParsedModel, PoseOrigin>();

/**
 * Remember that the mesh `posed` is `source` in `pose` (copied), so that a saved file can keep the skeleton (lib/model-glb.ts).
 * Kept on the mesh object on purpose: a node that changes the mesh makes a new object, and so honestly loses its skeleton.
 */
export function rememberPose(posed: ParsedModel, source: ParsedModel, pose: Pose): void {
  origins.set(posed, { source, pose: { t: pose.t.slice(), r: pose.r.slice(), s: pose.s.slice(), ...(pose.w ? { w: pose.w.slice() } : {}) } });
}

export const poseOf = (mesh: ParsedModel): PoseOrigin | null => origins.get(mesh) ?? null;

// --- animation ------------------------------------------------------------

/** Pose the clip at `time` seconds (looped when `loop`). Nodes the clip does not touch keep what is in `pose`. */
export function sampleClip(clip: ModelClip, time: number, loop: boolean, pose: Pose): void {
  const d = clip.duration;
  const t = d > 0 ? (loop ? ((time % d) + d) % d : Math.min(Math.max(time, 0), d)) : 0;
  for (const ch of clip.channels) {
    const keys = ch.times.length;
    const size = ch.path === 'rotation' ? 4 : ch.path === 'weights' ? (ch.shapes?.length ?? 0) : 3;
    // last key at or before t
    let lo = 0;
    let hi = keys - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ch.times[mid] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = lo;
    const b = Math.min(keys - 1, lo + 1);
    const span = ch.times[b] - ch.times[a];
    const f = ch.interpolation === 'STEP' || span <= 1e-9 || t <= ch.times[a] ? 0 : Math.min(1, (t - ch.times[a]) / span);
    if (ch.path === 'weights') {
      if (!pose.w || !ch.shapes) continue;
      for (let c = 0; c < size; c++) {
        const sh = ch.shapes[c];
        if (sh >= 0) pose.w[sh] = ch.values[a * size + c] + (ch.values[b * size + c] - ch.values[a * size + c]) * f;
      }
      continue;
    }
    const dst = ch.path === 'rotation' ? pose.r : ch.path === 'translation' ? pose.t : pose.s;
    const o = ch.node * size;
    if (size === 3) {
      for (let c = 0; c < 3; c++) dst[o + c] = ch.values[a * 3 + c] + (ch.values[b * 3 + c] - ch.values[a * 3 + c]) * f;
    } else {
      slerpInto(ch.values, a * 4, ch.values, b * 4, f, dst, o);
    }
  }
}

function slerpInto(A: ArrayLike<number>, ai: number, B: ArrayLike<number>, bi: number, f: number, out: Float32Array, oi: number): void {
  const ax = A[ai], ay = A[ai + 1], az = A[ai + 2], aw = A[ai + 3];
  let bx = B[bi], by = B[bi + 1], bz = B[bi + 2], bw = B[bi + 3];
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) {
    d = -d;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let ka: number, kb: number;
  if (d > 0.9995) {
    ka = 1 - f;
    kb = f;
  } else {
    const th = Math.acos(d);
    const s = Math.sin(th);
    ka = Math.sin((1 - f) * th) / s;
    kb = Math.sin(f * th) / s;
  }
  const x = ax * ka + bx * kb, y = ay * ka + by * kb, z = az * ka + bz * kb, w = aw * ka + bw * kb;
  const l = Math.hypot(x, y, z, w) || 1;
  out[oi] = x / l; out[oi + 1] = y / l; out[oi + 2] = z / l; out[oi + 3] = w / l;
}
