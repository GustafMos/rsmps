/**
 * Ragdolls for the 3D Character node. `ragdollPose` is the one call the character makes: given the wired Ragdoll value and the
 * current time it answers null while the ragdoll has no influence (before its start time), and otherwise a frame that writes the
 * simulated pose into the character's bones.
 *
 * What it does, in order:
 *  1. Finds the frame the ragdoll starts at (Start at, in project frames) and the frame of the run the current time is.
 *  2. Finds the run for everything the result depends on (a small store, like lib/physics/sim.ts). A new run asks `sample` for the
 *     character's pose at the start frame and one frame earlier (the clip of the file, or the wired Body Pose), builds capsules and
 *     joints from the character's bones, gives every piece the speed it had, adds the hit, and steps frame by frame.
 *  3. The frame writes every piece's rotation to its bone (parents first) and the hips' position; everything else keeps the pose it
 *     had at the start.
 */
import type { HumanoidMap, ModelRig } from '../character-rig';
import { loadRapier } from '../physics/rapier';
import { qConj, qMul, qRot, type V3 } from '../character-retarget';
import { worldMatrices, type Pose, type Quat } from '../character-skin';
import type { SolidRig } from '../character-solid';
import type { RagdollValue } from '../../types';
import { buildRagdoll, type RagModel } from './build';
import type { Placement } from './frames';
import { getRagdollRun, MAX_RAGDOLL_FRAMES, RagdollSim } from './sim';

export const NO_RAGDOLL_BONES = 'Ragdolls need a character with bones (a rigged .glb or .vrm, or the mannequin).';

export interface RagdollArgs {
  ragdoll: RagdollValue;
  time: { frame: number; fps: number; duration: number; loopSeconds?: number; loop: boolean };
  /** The parsed model (its identity is part of the run's key). */
  model: object;
  rig: ModelRig | null;
  map: HumanoidMap | null;
  sr: SolidRig | null;
  place: Placement;
  /** The character's own pose (clip or Body Pose, no face) at a project frame. Called twice, only when a new run starts. */
  sample(frame: number): Promise<Pose>;
  /** Identifies what `sample` reads (the wired Body Pose, the clip number...). */
  poseSig: string;
  /** The ground of the wired camera, if it has one. */
  ground: number | null;
}

export interface RagdollFrame {
  /** Frames since the ragdoll started. */
  k: number;
  apply(pose: Pose): void;
  /** For tests and the preview: where piece `i` is now. */
  bodies: { id: string; node: number; pos: V3; q: Quat }[];
  model: RagModel;
}

const ids = new WeakMap<object, number>();
let nextId = 1;
const idOf = (o: object): number => {
  let i = ids.get(o);
  if (!i) ids.set(o, (i = nextId++));
  return i;
};
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export const startFrameOf = (startAt: number, fps: number): number => (Number.isFinite(startAt) ? Math.max(0, Math.round(startAt * fps)) : Infinity);

/** The project frame the clock is at (wrapped by the project length when it loops). */
export function clockFrame(time: RagdollArgs['time']): number {
  const total = Math.max(1, Math.round((time.loopSeconds ?? time.duration) * time.fps));
  return time.loop ? ((time.frame % total) + total) % total : time.frame;
}

export async function ragdollPose(a: RagdollArgs): Promise<RagdollFrame | null> {
  const rd = a.ragdoll;
  const startFrame = startFrameOf(rd.startAt, a.time.fps);
  const frame = clockFrame(a.time);
  if (frame < startFrame) return null; // before it starts, a ragdoll has no influence at all
  if (!a.rig || !a.map || !a.sr) throw new Error(NO_RAGDOLL_BONES);
  const { rig, map, sr } = a;
  const k = Math.min(MAX_RAGDOLL_FRAMES, frame - startFrame);
  const sig = JSON.stringify([
    idOf(a.model),
    [...a.place.pos, ...a.place.R, a.place.scale, ...a.place.centre].map(r6),
    [startFrame, rd.hit, r6(rd.floppy), rd.floor, r6(rd.floorHeight), r6(rd.gravity), r6(rd.bounce), r6(rd.friction)],
    a.time.fps,
    a.ground === null ? null : r6(a.ground),
    a.poseSig,
  ]);
  const known = getRagdollRun(sig, () => null);
  let run = known;
  if (!run) {
    const R = await loadRapier();
    const start = await a.sample(startFrame);
    const prev = startFrame > 0 ? await a.sample(startFrame - 1) : null;
    run = getRagdollRun(sig, () => {
      const model = buildRagdoll({ rig, map, sr, place: a.place, start, prev, fps: a.time.fps, floor: rd.floor, floorHeight: rd.floorHeight, ground: a.ground });
      if (!model) return null;
      const sim = new RagdollSim(R, model, { gravity: rd.gravity, bounce: rd.bounce, friction: rd.friction, floppy: rd.floppy, fps: a.time.fps, hit: rd.hit });
      return { sim, model };
    });
  }
  if (!run) throw new Error(NO_RAGDOLL_BONES);
  const { sim, model } = run;
  const at = sim.ensure(k);
  const states = model.bodies.map((b, i) => ({ id: b.id as string, node: b.node, ...sim.state(at, i) }));
  return {
    k: at,
    model,
    bodies: states,
    apply: (pose) => applyRagdoll(model, states, rig, map, pose),
  };
}

const IDENT: Quat = [0, 0, 0, 1];

/** Inverse of the affine part of a column-major 4x4 applied to a point (the matrix may carry a uniform scale). */
function toLocal(m: Float32Array, p: V3): V3 {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const v: V3 = [p[0] - m[12], p[1] - m[13], p[2] - m[14]];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) || 1;
  const inv = [
    (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ];
  return [inv[0] * v[0] + inv[1] * v[1] + inv[2] * v[2], inv[3] * v[0] + inv[4] * v[1] + inv[5] * v[2], inv[6] * v[0] + inv[7] * v[1] + inv[8] * v[2]];
}

/** Write one simulated frame into `pose` (see the top of this file). */
export function applyRagdoll(model: RagModel, states: { node: number; pos: V3; q: Quat }[], rig: ModelRig, map: HumanoidMap, pose: Pose): void {
  const fr = model.frames;
  // everything the ragdoll does not move keeps the pose it had when it started (the eyes stay with the face)
  const keep = new Set<number>([map.leftEye, map.rightEye].filter((n): n is number => n !== undefined));
  for (let i = 0; i < rig.nodes.length; i++) {
    if (model.driven.has(i) || keep.has(i)) continue;
    pose.t.set(model.start.t.subarray(i * 3, i * 3 + 3), i * 3);
    pose.r.set(model.start.r.subarray(i * 4, i * 4 + 4), i * 4);
    pose.s.set(model.start.s.subarray(i * 3, i * 3 + 3), i * 3);
  }
  const want = new Map<number, Quat>();
  model.bodies.forEach((b, i) => want.set(b.node, fr.unquat(qMul(states[i].q, b.K))));
  const world: Quat[] = new Array(rig.nodes.length);
  for (const n of rig.order) {
    const p = rig.nodes[n].parent;
    const pw = p < 0 ? IDENT : world[p];
    const w = want.get(n);
    if (w) {
      const l = qMul(qConj(pw), w);
      pose.r.set(l, n * 4);
      world[n] = w;
    } else {
      world[n] = qMul(pw, [pose.r[n * 4], pose.r[n * 4 + 1], pose.r[n * 4 + 2], pose.r[n * 4 + 3]]);
    }
  }
  // the hips also move: from where the piece is back to the bone, then into the parent's space
  const hb = model.bodies[model.hipsBody];
  const st = states[model.hipsBody];
  const scenePos: V3 = qRot(st.q, hb.off);
  const gl = fr.unpoint([st.pos[0] + scenePos[0], st.pos[1] + scenePos[1], st.pos[2] + scenePos[2]]);
  const parent = rig.nodes[hb.node].parent;
  let local = gl;
  if (parent >= 0) {
    const w = new Float32Array(rig.nodes.length * 16);
    worldMatrices(rig, pose, w);
    local = toLocal(w.subarray(parent * 16, parent * 16 + 16) as Float32Array, gl);
  }
  pose.t.set(local, hb.node * 3);
}
