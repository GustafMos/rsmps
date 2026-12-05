/**
 * Builds the physics ragdoll of a character from its own bones: one capsule per body piece (hips, torso, head, upper and lower arms,
 * hands, upper and lower legs, feet), the joints between them, and the state they start in (where they are, how fast they move).
 * Pure maths, no physics engine: sim.ts makes the engine objects from this description. Everything is in SCENE space (see frames.ts)
 * so that gravity and the floor are real.
 */
import type { HumanoidMap, HumanoidSlot, ModelRig } from '../character-rig';
import { add, cross, dot, length, mul, norm, qArc, qConj, qMul, qRot, restFacing, restRotation, sub, type V3 } from '../character-retarget';
import { newPose, worldMatrices, type Pose, type Quat } from '../character-skin';
import type { SolidRig } from '../character-solid';
import { framesOf, type Frames, type Placement } from './frames';
import { BODY_IDS, PART_POINT, type BodyId } from './parts';
import type { RagdollPart } from '../../types';

/** World position and rotation of every node of a pose (glTF space). */
export function poseWorld(rig: ModelRig, pose: Pose): { pos: V3[]; rot: Quat[] } {
  const n = rig.nodes.length;
  const w = new Float32Array(n * 16);
  worldMatrices(rig, pose, w);
  const pos: V3[] = [];
  for (let i = 0; i < n; i++) pos.push([w[i * 16 + 12], w[i * 16 + 13], w[i * 16 + 14]]);
  return { pos, rot: worldRotations(rig, pose.r) };
}

export function worldRotations(rig: ModelRig, r: ArrayLike<number>): Quat[] {
  const rot: Quat[] = new Array(rig.nodes.length);
  for (const i of rig.order) {
    const l: Quat = [r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]];
    const p = rig.nodes[i].parent;
    rot[i] = p < 0 ? l : qMul(rot[p], l);
  }
  return rot;
}

export interface Seg {
  a: V3;
  b: V3;
  r: number;
}

const lerp = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));

/** What the capsules need from the rest pose. */
interface RestInfo {
  pos: V3[];
  rot: Quat[];
  footDir: Partial<Record<HumanoidSlot, V3>>;
}

function restInfo(rig: ModelRig, map: HumanoidMap): RestInfo {
  const { pos, rot } = poseWorld(rig, newPose(rig));
  const fwd = restFacing(rig, map);
  const footDir: Partial<Record<HumanoidSlot, V3>> = {};
  for (const side of ['left', 'right'] as const) {
    const foot = map[`${side}Foot` as HumanoidSlot], toes = map[`${side}Toes` as HumanoidSlot];
    if (foot === undefined) continue;
    const d = toes !== undefined ? norm(sub(pos[toes], pos[foot])) : norm(add(mul(fwd, 0.94), [0, -0.34, 0]));
    footDir[`${side}Foot` as HumanoidSlot] = length(d) > 0.5 ? d : [0, 0, 1];
  }
  return { pos, rot, footDir };
}

/** The capsules of a pose in glTF space, keyed by piece. Pieces the character has no bones for are missing. */
function segments(map: HumanoidMap, sr: SolidRig, pos: V3[], rot: Quat[], rest: RestInfo): Partial<Record<BodyId, Seg>> {
  const P = (s: HumanoidSlot): V3 | null => (map[s] === undefined ? null : pos[map[s]!]);
  const radius = (s: HumanoidSlot, fallbackLen: number, k: number): number => Math.max(0.004, sr.radii[s] ?? k * fallbackLen);
  const out: Partial<Record<BodyId, Seg>> = {};
  const hips = P('hips');
  if (!hips) return out;
  const lLeg = P('leftUpperLeg'), rLeg = P('rightUpperLeg');
  const spine = P('spine') ?? P('chest') ?? P('upperChest');
  const head = P('head');
  const lArm = P('leftUpperArm'), rArm = P('rightUpperArm');
  const top = P('neck') ?? head ?? (lArm && rArm ? lerp(lArm, rArm, 0.5) : null);
  if (top) {
    const start = spine ?? lerp(hips, top, 0.4);
    const len = length(sub(top, start));
    const rs = [sr.radii.spine, sr.radii.chest, sr.radii.upperChest].filter((x): x is number => x !== undefined);
    out.torso = { a: start, b: top, r: rs.length ? Math.max(...rs) : Math.max(0.01, 0.3 * len) };
    // a bare torso with no spine bone at all: the hips piece reaches up to where it starts
  }
  if (lLeg && rLeg) {
    const w = length(sub(lLeg, rLeg));
    out.hips = { a: lLeg, b: rLeg, r: Math.max(0.01, sr.radii.hips ?? 0.4 * w) };
  } else out.hips = { a: hips, b: spine ?? add(hips, [0, 0.1, 0]), r: Math.max(0.01, sr.radii.hips ?? 0.08) };
  if (head) {
    const neck = P('neck') ?? top ?? hips;
    let up = norm(sub(head, neck));
    if (length(up) < 0.5) up = [0, 1, 0];
    const r = Math.max(0.01, sr.radii.head ?? 0.1);
    const lo = (sr.head?.lo ?? 0) + r, hi = Math.max(lo, (sr.head?.hi ?? 2 * r) - r);
    out.head = { a: add(head, mul(up, lo)), b: add(head, mul(up, hi)), r };
  }
  for (const side of ['left', 'right'] as const) {
    const S = (n: string) => `${side}${n}` as HumanoidSlot;
    const u = P(S('UpperArm')), l = P(S('LowerArm')), h = P(S('Hand'));
    if (u && l) {
      const ul = length(sub(l, u));
      out[S('UpperArm') as BodyId] = { a: u, b: l, r: radius(S('UpperArm'), ul, 0.2) };
      const end = h ?? add(l, mul(norm(sub(l, u)), ul * 0.9));
      const ll = length(sub(end, l));
      out[S('LowerArm') as BodyId] = { a: l, b: end, r: radius(S('LowerArm'), ll, 0.18) };
      if (h) out[S('Hand') as BodyId] = { a: h, b: add(h, mul(norm(sub(h, l)), ll * 0.33)), r: radius(S('Hand'), ll, 0.12) };
    }
    const ul = P(S('UpperLeg')), ll2 = P(S('LowerLeg')), f = P(S('Foot'));
    if (ul && ll2) {
      const tl = length(sub(ll2, ul));
      out[S('UpperLeg') as BodyId] = { a: ul, b: ll2, r: radius(S('UpperLeg'), tl, 0.2) };
      const end = f ?? add(ll2, mul(norm(sub(ll2, ul)), tl * 0.95));
      const sl = length(sub(end, ll2));
      out[S('LowerLeg') as BodyId] = { a: ll2, b: end, r: radius(S('LowerLeg'), sl, 0.17) };
      if (f) {
        const node = map[S('Foot')]!;
        const toes = map[S('Toes')];
        const dir = toes !== undefined ? norm(sub(pos[toes], f)) : qRot(qMul(rot[node], qConj(rest.rot[node])), rest.footDir[S('Foot')] ?? [0, 0, 1]);
        out[S('Foot') as BodyId] = { a: f, b: add(f, mul(length(dir) > 0.5 ? dir : [0, 0, 1], sl * 0.5)), r: radius(S('Foot'), sl, 0.1) };
      }
    }
  }
  return out;
}

export interface RagBody {
  id: BodyId;
  /** The bone this piece drives (its rotation is written to it). */
  node: number;
  /** Capsule: the middle, orientation (the local y axis runs a to b), half of the segment length and the radius. */
  centre: V3;
  q: Quat;
  half: number;
  r: number;
  a: V3;
  b: V3;
  /** bone rotation (scene) = q * K */
  K: Quat;
  /** The bone's position seen from the piece: bone = centre + q * off. */
  off: V3;
  vel: V3;
  angvel: V3;
  /** One collision bit per piece. */
  bit: number;
}

export interface RagJoint {
  parent: number;
  child: number;
  anchor: V3;
  hinge: null | { axis: V3; min: number; max: number; start: number };
  /** Largest turn away from the rest pose (radians) of a ball joint. */
  cone: number;
  /** The start pose's turn of the child against the parent, and the rest pose's. */
  rel0: Quat;
  relRest: Quat;
}

export interface RagModel {
  bodies: RagBody[];
  joints: RagJoint[];
  /** The floor's height in the scene, or null for none. */
  floorY: number | null;
  /** Per piece: the bits of the pieces it can hit (not the ones it is joined to, nor those that overlap it at the start). */
  collide: number[];
  start: Pose;
  /** Nodes written by the ragdoll (the pieces' bones). */
  driven: Set<number>;
  hipsBody: number;
  /** The way the character faces at the start, horizontal, in the scene. */
  facing: V3;
  frames: Frames;
  /** Where on the body a hit part is (scene). */
  pointOf(part: RagdollPart): { body: number; at: V3 } | null;
}

export interface BuildArgs {
  rig: ModelRig;
  map: HumanoidMap;
  sr: SolidRig;
  place: Placement;
  start: Pose;
  /** The pose one frame before the start, for the speeds (null = at rest). */
  prev: Pose | null;
  fps: number;
  floor: 'feet' | 'custom' | 'off';
  floorHeight: number;
  /** The wired camera's ground, when it has one. */
  ground: number | null;
}

const MAX_SPEED = 25;
const wrapAngle = (a: number) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);

function segDist(p1: V3, q1: V3, p2: V3, q2: V3): number {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s: number, t: number;
  if (a <= 1e-12 && e <= 1e-12) return length(r);
  if (a <= 1e-12) {
    s = 0;
    t = clamp(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= 1e-12) {
      t = 0;
      s = clamp(-c / a);
    } else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a);
      }
    }
  }
  return length(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/** The swing-and-twist angle of `q` about a unit axis, in (-pi, pi]. */
function angleAbout(q: Quat, axis: V3): number {
  const s = q[3] < 0 ? -1 : 1;
  return wrapAngle(2 * Math.atan2(s * dot([q[0], q[1], q[2]], axis), s * q[3]));
}

/** Joints of the ragdoll: [piece, the pieces it can hang from (first present wins), anchor bone, kind, cone in degrees]. */
const JOINTS: { child: BodyId; parents: BodyId[]; anchor: HumanoidSlot | 'torsoStart'; hinge?: 1 | -1; cone: number }[] = [
  { child: 'torso', parents: ['hips'], anchor: 'torsoStart', cone: 50 },
  { child: 'head', parents: ['torso', 'hips'], anchor: 'head', cone: 85 },
  ...(['left', 'right'] as const).flatMap((s) => [
    { child: `${s}UpperArm` as BodyId, parents: ['torso', 'hips'] as BodyId[], anchor: `${s}UpperArm` as HumanoidSlot, cone: 140 },
    { child: `${s}LowerArm` as BodyId, parents: [`${s}UpperArm` as BodyId], anchor: `${s}LowerArm` as HumanoidSlot, hinge: 1 as const, cone: 0 },
    { child: `${s}Hand` as BodyId, parents: [`${s}LowerArm` as BodyId], anchor: `${s}Hand` as HumanoidSlot, cone: 85 },
    { child: `${s}UpperLeg` as BodyId, parents: ['hips'] as BodyId[], anchor: `${s}UpperLeg` as HumanoidSlot, cone: 110 },
    { child: `${s}LowerLeg` as BodyId, parents: [`${s}UpperLeg` as BodyId], anchor: `${s}LowerLeg` as HumanoidSlot, hinge: -1 as const, cone: 0 },
    { child: `${s}Foot` as BodyId, parents: [`${s}LowerLeg` as BodyId], anchor: `${s}Foot` as HumanoidSlot, cone: 55 },
  ]),
];

/** The bone a piece drives. */
function driveNode(id: BodyId, map: HumanoidMap): number | undefined {
  if (id === 'torso') return map.spine ?? map.chest ?? map.upperChest;
  return map[id as HumanoidSlot];
}

export function buildRagdoll(a: BuildArgs): RagModel | null {
  const { rig, map, sr, place } = a;
  const fr = framesOf(place);
  const rest = restInfo(rig, map);
  const startW = poseWorld(rig, a.start);
  const segs = segments(map, sr, startW.pos, startW.rot, rest);
  const segsRest = segments(map, sr, rest.pos, rest.rot, rest);
  if (!segs.hips) return null;
  const prevW = a.prev ? poseWorld(rig, a.prev) : null;
  const sc = place.scale;

  const bodies: RagBody[] = [];
  const index = new Map<BodyId, number>();
  for (const id of BODY_IDS) {
    const seg = segs[id];
    // a torso with no spine, chest or upper chest bone has nothing to drive: the hips piece carries everything
    const node = driveNode(id, map);
    if (!seg || node === undefined) continue;
    const A = fr.point(seg.a), B = fr.point(seg.b);
    const d = sub(B, A);
    const L = length(d);
    const dir: V3 = L > 1e-9 ? mul(d, 1 / L) : [0, 1, 0];
    const q = qArc([0, 1, 0], dir);
    const centre = mul(add(A, B), 0.5);
    const bone = fr.quat(startW.rot[node]);
    const K = qMul(qConj(q), bone);
    const off = qRot(qConj(q), sub(fr.point(startW.pos[node]), centre));
    let vel: V3 = [0, 0, 0], angvel: V3 = [0, 0, 0];
    if (prevW) {
      const q1 = qMul(fr.quat(prevW.rot[node]), qConj(K));
      const c1 = add(fr.point(prevW.pos[node]), mul(qRot(q1, off), -1));
      vel = mul(sub(centre, c1), a.fps);
      const dq = qMul(q, qConj(q1));
      const s = dq[3] < 0 ? -1 : 1;
      const ang = 2 * Math.atan2(Math.hypot(dq[0], dq[1], dq[2]), s * dq[3]);
      const ax = norm([s * dq[0], s * dq[1], s * dq[2]]);
      angvel = mul(ax, ang * a.fps);
      const sp = length(vel);
      if (sp > MAX_SPEED) vel = mul(vel, MAX_SPEED / sp);
      const aw = length(angvel);
      if (aw > 40) angvel = mul(angvel, 40 / aw);
    }
    index.set(id, bodies.length);
    bodies.push({ id, node, centre, q, half: L / 2, r: Math.max(0.0005, seg.r * sc), a: A, b: B, K, off, vel, angvel, bit: 1 << BODY_IDS.indexOf(id) });
  }
  const hipsBody = index.get('hips');
  if (hipsBody === undefined) return null;

  // the way the character faces now: its rest facing turned the way the hips have turned since rest
  const fRest = restFacing(rig, map);
  const hipsNode = map.hips!;
  const turned = qMul(startW.rot[hipsNode], qConj(restRotation(rig, hipsNode)));
  let facing = fr.dir(qRot(turned, fRest));
  facing = [facing[0], 0, facing[2]];
  if (length(facing) < 0.2) {
    // lying down: the way the file faces at rest
    const f0 = fr.dir(fRest);
    facing = [f0[0], 0, f0[2]];
  }
  facing = length(facing) > 1e-6 ? norm(facing) : [0, 0, -1];

  const joints: RagJoint[] = [];
  const parentOf = new Map<number, number>();
  for (const j of JOINTS) {
    const ci = index.get(j.child);
    if (ci === undefined) continue;
    const pid = j.parents.find((p) => index.has(p));
    if (pid === undefined) continue;
    const pi = index.get(pid)!;
    const anchorGl = j.anchor === 'torsoStart' ? segs.torso?.a : map[j.anchor] !== undefined ? startW.pos[map[j.anchor]!] : undefined;
    if (!anchorGl) continue;
    const cb = bodies[ci], pb = bodies[pi];
    const relStart = qMul(qConj(fr.quat(startW.rot[pb.node])), fr.quat(startW.rot[cb.node]));
    const relRest = qMul(qConj(fr.quat(rest.rot[pb.node])), fr.quat(rest.rot[cb.node]));
    let hinge: RagJoint['hinge'] = null;
    if (j.hinge) {
      // the hinge turns about the line across the body: the lower piece swings toward the front (elbow) or the back (knee)
      const lowerNode = cb.node;
      const next = map[(j.child.replace('LowerArm', 'Hand').replace('LowerLeg', 'Foot')) as HumanoidSlot];
      const dRest = norm(sub(next !== undefined ? rest.pos[next] : rest.pos[lowerNode], rest.pos[next !== undefined ? lowerNode : pb.node]));
      const axRest = norm(cross(dRest, mul(fRest, j.hinge)));
      if (length(axRest) > 0.5) {
        const axStartGl = qRot(qMul(startW.rot[pb.node], qConj(rest.rot[pb.node])), axRest);
        // an axis turns like a pseudo-vector under the z flip: (x, y, z) -> (-x, -y, z), which is minus what `dir` does
        const axScene = norm(mul(fr.dir(axStartGl), -1));
        // how far the joint is bent in the start pose (the file's rest pose is straight)
        const loc = qRot(qConj(rest.rot[pb.node]), axRest);
        const delta = qMul(qMul(qConj(startW.rot[pb.node]), startW.rot[cb.node]), qConj(qMul(qConj(rest.rot[pb.node]), rest.rot[cb.node])));
        const start = angleAbout(delta, loc);
        hinge = { axis: axScene, min: Math.min(-0.1, start - 0.03), max: Math.max(2.6, start + 0.03), start };
      }
    }
    joints.push({ parent: pi, child: ci, anchor: fr.point(anchorGl), hinge, cone: (j.cone * Math.PI) / 180, rel0: relStart, relRest });
    parentOf.set(ci, pi);
  }

  // which pieces may touch: not the ones that are joined, and not those that already overlap at the start (they would spring apart)
  const jointed = new Set(joints.map((j) => `${j.parent}-${j.child}`));
  const collide = bodies.map(() => 0);
  for (let i = 0; i < bodies.length; i++)
    for (let k = i + 1; k < bodies.length; k++) {
      if (jointed.has(`${i}-${k}`) || jointed.has(`${k}-${i}`)) continue;
      // hands are tiny and light: touching the body would only spin them, so they meet the floor and nothing else
      if (bodies[i].id.endsWith('Hand') || bodies[k].id.endsWith('Hand')) continue;
      const gap = segDist(bodies[i].a, bodies[i].b, bodies[k].a, bodies[k].b) - bodies[i].r - bodies[k].r;
      if (gap < 0) continue;
      collide[i] |= bodies[k].bit;
      collide[k] |= bodies[i].bit;
    }

  // the floor: the lowest point of the standing character, unless the camera knows the ground
  let floorY: number | null = null;
  if (a.floor === 'custom') floorY = a.floorHeight;
  else if (a.floor === 'feet') {
    const low = (s: Partial<Record<BodyId, Seg>>): number => {
      let y = Infinity;
      for (const sg of Object.values(s)) if (sg) y = Math.min(y, fr.point(sg.a)[1] - sg.r * sc, fr.point(sg.b)[1] - sg.r * sc);
      return y;
    };
    floorY = a.ground !== null ? a.ground : Math.min(low(segsRest), low(segs));
  }

  const pointOf = (part: RagdollPart): { body: number; at: V3 } | null => {
    const pp = PART_POINT[part];
    const bi = index.get(pp.body) ?? index.get('torso') ?? hipsBody;
    const b = bodies[bi];
    const t = index.has(pp.body) ? pp.t : 0.5;
    return { body: bi, at: add(b.a, mul(sub(b.b, b.a), t)) };
  };

  const start: Pose = { t: a.start.t.slice(), r: a.start.r.slice(), s: a.start.s.slice() };
  return { bodies, joints, floorY, collide, start, driven: new Set(bodies.map((b) => b.node)), hipsBody, facing, frames: fr, pointOf };
}

export { angleAbout };
