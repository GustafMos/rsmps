/**
 * The ragdoll's physics (Rapier, the same deterministic build the Physics node uses): capsules joined by ball joints and hinges,
 * falling under gravity onto a floor, with soft springs toward the start pose (more of them the less floppy it is) and soft limits
 * on how far a ball joint may turn. Rapier 0.21 has no limits on ball joints (only on hinges), so those are springs applied here.
 *
 * A run is a pure function of (what the model is, the settings): frame k is frame k - 1 stepped once, every frame is kept, so
 * scrubbing back only looks a frame up and gives the very same numbers (same idea as lib/physics/sim.ts).
 */
import type * as RapierNS from '@dimforge/rapier3d-deterministic-compat';
import { add, cross, dot, length, mul, norm, qConj, qMul, qRot, sub, type V3 } from '../character-retarget';
import type { Quat } from '../character-skin';
import type { RagdollValue } from '../../types';
import type { RagModel } from './build';

type Rapier = typeof RapierNS;

export const MAX_RAGDOLL_FRAMES = 6000;
const SUBSTEPS = 2;
const SPRING_FADE = 0.5;
const MIN_MASS_SHARE = 0.04;
const SLOT = 7; // px py pz qx qy qz qw

export interface SimSettings {
  gravity: number;
  bounce: number;
  friction: number;
  floppy: number;
  fps: number;
  hit: RagdollValue['hit'];
}

const FLOOR_HALF = 400;
const FLOOR_THICK = 5;

/** Turn of `q` as an angle (0..pi) and the unit axis it turns about. */
function angleAxis(q: Quat): { angle: number; axis: V3 } {
  const s = q[3] < 0 ? -1 : 1;
  const v: V3 = [s * q[0], s * q[1], s * q[2]];
  const l = length(v);
  return { angle: 2 * Math.atan2(l, s * q[3]), axis: l > 1e-9 ? mul(v, 1 / l) : [0, 0, 0] };
}

export class RagdollSim {
  readonly frames: Float64Array[] = [];
  private world: RapierNS.World;
  private rb: RapierNS.RigidBody[] = [];
  private inertia: number[] = [];
  private k: number;
  private dt: number;
  /** Seconds simulated so far. */
  private t = 0;

  constructor(private R: Rapier, private m: RagModel, private s: SimSettings) {
    const floppy = Math.min(1, Math.max(0, s.floppy));
    this.k = 1 - floppy;
    // Gravity is for a person about 1.7 tall; a character drawn 12 units tall (or 0.2) falls like a person that size would.
    const ys = m.bodies.flatMap((b) => [b.a[1] + b.r, b.a[1] - b.r, b.b[1] + b.r, b.b[1] - b.r]);
    const height = Math.max(...ys) - Math.min(...ys);
    const sizeScale = Math.min(50, Math.max(0.05, height / 1.7));
    this.world = new R.World({ x: 0, y: -s.gravity * sizeScale, z: 0 });
    this.dt = 1 / Math.max(1, s.fps) / SUBSTEPS;
    this.world.timestep = this.dt;
    this.world.integrationParameters.numSolverIterations = 10;
    this.world.integrationParameters.numInternalPgsIterations = 2;
    const FLOOR_BIT = 1 << 15;
    const allBits = m.bodies.reduce((a, b) => a | b.bit, 0);
    // Hands and feet weigh almost nothing next to the arm or leg they hang from; a joint solver with such a mass ratio lets them
    // snap and whip, so every piece weighs at least a small share of the whole.
    const vol = (b: RagModel['bodies'][number]) => Math.PI * b.r * b.r * (2 * b.half + (4 / 3) * b.r);
    const totalVol = m.bodies.reduce((a, b) => a + vol(b), 0);
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      const density = Math.max(1, (MIN_MASS_SHARE * totalVol) / vol(b));
      const desc = R.RigidBodyDesc.dynamic()
        .setTranslation(b.centre[0], b.centre[1], b.centre[2])
        .setRotation({ x: b.q[0], y: b.q[1], z: b.q[2], w: b.q[3] })
        .setLinvel(b.vel[0], b.vel[1], b.vel[2])
        .setAngvel({ x: b.angvel[0], y: b.angvel[1], z: b.angvel[2] })
        .setCcdEnabled(true)
        .setLinearDamping(0.05)
        .setAngularDamping(1.5 + 1.6 * this.k);
      const body = this.world.createRigidBody(desc);
      const filter = (m.floorY === null ? 0 : FLOOR_BIT) | m.collide[i];
      const cd = R.ColliderDesc.capsule(Math.max(1e-4, b.half), b.r)
        .setDensity(density)
        .setRestitution(s.bounce)
        .setFriction(s.friction)
        .setCollisionGroups((((b.bit << 16) | filter) >>> 0) as never);
      this.world.createCollider(cd, body);
      this.rb.push(body);
    }
    if (m.floorY !== null) {
      const cd = R.ColliderDesc.cuboid(FLOOR_HALF, FLOOR_THICK, FLOOR_HALF)
        .setTranslation(m.bodies[m.hipsBody].centre[0], m.floorY - FLOOR_THICK, m.bodies[m.hipsBody].centre[2])
        .setRestitution(s.bounce)
        .setFriction(s.friction)
        .setCollisionGroups((((FLOOR_BIT << 16) | allBits) >>> 0) as never);
      this.world.createCollider(cd);
    }
    for (const j of m.joints) this.addJoint(j);
    this.inertia = this.rb.map((b) => {
      const p = b.principalInertia();
      return Math.max(1e-9, (p.x + p.y + p.z) / 3);
    });
    if (s.hit) this.knock(s.hit);
    this.record();
  }

  private addJoint(j: RagModel['joints'][number]): void {
    const R = this.R;
    const pb = this.m.bodies[j.parent], cb = this.m.bodies[j.child];
    const local = (b: typeof pb, p: V3): { x: number; y: number; z: number } => {
      const v = qRot(qConj(b.q), sub(p, b.centre));
      return { x: v[0], y: v[1], z: v[2] };
    };
    const a1 = local(pb, j.anchor), a2 = local(cb, j.anchor);
    if (!j.hinge) {
      this.world.createImpulseJoint(R.JointData.spherical(a1, a2), this.rb[j.parent], this.rb[j.child], true);
      return;
    }
    // A hinge: both pieces get the same frame (x = the hinge axis) at the start, so the joint's angle starts at 0 and the limits are
    // the bend range around the start bend.
    const ax = j.hinge.axis;
    const h: V3 = Math.abs(ax[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const y = norm(sub(h, mul(ax, dot(h, ax))));
    const z = cross(ax, y);
    const f = frameQuat(ax, y, z);
    const jd = R.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 });
    const joint = this.world.createImpulseJoint(jd, this.rb[j.parent], this.rb[j.child], true) as RapierNS.RevoluteImpulseJoint;
    const l1 = qMul(qConj(pb.q), f), l2 = qMul(qConj(cb.q), f);
    joint.setLocalFrame1(a1, { x: l1[0], y: l1[1], z: l1[2], w: l1[3] });
    joint.setLocalFrame2(a2, { x: l2[0], y: l2[1], z: l2[2], w: l2[3] });
    joint.setLimits(j.hinge.min - j.hinge.start, j.hinge.max - j.hinge.start);
  }

  /** The hit: a push of `strength` units per second on the piece, at the hit point, along the direction in the character's own frame. */
  private knock(hit: NonNullable<RagdollValue['hit']>): void {
    const p = this.m.pointOf(hit.part);
    if (!p) return;
    const front = this.m.facing;
    const up: V3 = [0, 1, 0];
    const left = cross(front, up);
    const d = norm(add(add(mul(left, hit.dir[0]), mul(up, hit.dir[1])), mul(front, hit.dir[2])));
    if (length(d) < 0.5) return;
    let total = 0;
    for (const b of this.rb) total += b.mass();
    const share = Math.max(this.rb[p.body].mass(), 0.2 * total);
    const J = mul(d, hit.strength * share);
    this.rb[p.body].applyImpulseAtPoint({ x: J[0], y: J[1], z: J[2] }, { x: p.at[0], y: p.at[1], z: p.at[2] }, true);
  }

  /** The turn of the BONE the piece drives (not of the capsule, whose axes differ by the piece's K): rel0 and relRest are bone turns. */
  private quat(i: number): Quat {
    const r = this.rb[i].rotation();
    return qMul([r.x, r.y, r.z, r.w], this.m.bodies[i].K);
  }

  /** Springs toward the start pose and soft limits, as torques between the two pieces of every joint. */
  private applyJointTorques(): void {
    const dt = this.dt;
    for (const j of this.m.joints) {
      const qp = this.quat(j.parent), qc = this.quat(j.child);
      const rel = qMul(qConj(qp), qc);
      const wp = this.rb[j.parent].angvel(), wc = this.rb[j.child].angvel();
      const wrel: V3 = [wc.x - wp.x, wc.y - wp.y, wc.z - wp.z];
      const Ieff = 1 / (1 / this.inertia[j.parent] + 1 / this.inertia[j.child]);
      let alpha: V3 = [0, 0, 0];
      // a spring toward the pose it started in
      // (it lets go over the first half second, so the body sags instead of holding its standing pose)
      const fade = Math.max(0, 1 - this.t / SPRING_FADE);
      const w0 = 22 * this.k * Math.sqrt(fade);
      if (this.k > 0.001 && fade > 0.001) {
        const e = angleAxis(qMul(rel, qConj(j.rel0)));
        const axis = qRot(qp, e.axis);
        const spring = mul(axis, -w0 * w0 * e.angle);
        alpha = add(alpha, add(spring, mul(wrel, -2 * w0)));
      }
      // a bit of friction in every joint, however limp
      alpha = add(alpha, mul(wrel, -4));
      // a ball joint stops at its cone
      if (!j.hinge) {
        const e = angleAxis(qMul(rel, qConj(j.relRest)));
        const lim = Math.max(j.cone, angleAxis(qMul(j.rel0, qConj(j.relRest))).angle + 0.2);
        if (e.angle > lim) {
          const axis = qRot(qp, e.axis);
          const wl = 18;
          const out = Math.max(0, dot(wrel, axis));
          alpha = add(alpha, add(mul(axis, -wl * wl * (e.angle - lim)), mul(axis, -2 * wl * out)));
        }
      }
      const J = mul(alpha, Ieff * dt);
      this.rb[j.child].applyTorqueImpulse({ x: J[0], y: J[1], z: J[2] }, true);
      this.rb[j.parent].applyTorqueImpulse({ x: -J[0], y: -J[1], z: -J[2] }, true);
    }
  }

  private record(): void {
    const f = new Float64Array(this.rb.length * SLOT);
    this.rb.forEach((b, i) => {
      const t = b.translation(), r = b.rotation();
      f.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], i * SLOT);
    });
    this.frames.push(f);
  }

  get frontier(): number {
    return this.frames.length - 1;
  }

  /** Make frame `k` available (stepping forward as needed). */
  ensure(k: number): number {
    const want = Math.max(0, Math.min(MAX_RAGDOLL_FRAMES, Math.floor(k)));
    while (this.frontier < want) {
      for (let s = 0; s < SUBSTEPS; s++) {
        this.applyJointTorques();
        this.world.step();
        this.t += this.dt;
      }
      this.record();
    }
    return Math.min(want, this.frontier);
  }

  /** Position and rotation of piece `i` at frame `k`. */
  state(k: number, i: number): { pos: V3; q: Quat } {
    const f = this.frames[Math.max(0, Math.min(this.frontier, k))];
    const o = i * SLOT;
    return { pos: [f[o], f[o + 1], f[o + 2]], q: [f[o + 3], f[o + 4], f[o + 5], f[o + 6]] };
  }

  free(): void {
    this.world.free();
  }
}

function frameQuat(x: V3, y: V3, z: V3): Quat {
  // rotation whose columns are x, y, z
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return q;
}

/* ------------------------------------------------------------------ the store of runs */

interface StoredRun {
  sim: RagdollSim;
  model: RagModel;
  lastUse: number;
}
const runs = new Map<string, StoredRun>();
const MAX_RUNS = 4;
let useClock = 0;
let started = 0;

export const runsStarted = (): number => started;
export const runCount = (): number => runs.size;

export function clearRagdollRuns(): void {
  for (const r of runs.values()) r.sim.free();
  runs.clear();
}

/** The run of a signature, made with `make` when new; the least recently used old ones are freed. */
export function getRagdollRun(signature: string, make: () => { sim: RagdollSim; model: RagModel } | null): StoredRun | null {
  let r = runs.get(signature);
  if (!r) {
    const made = make();
    if (!made) return null;
    r = { ...made, lastUse: 0 };
    started++;
    runs.set(signature, r);
    while (runs.size > MAX_RUNS) {
      let oldest: [string, StoredRun] | null = null;
      for (const e of runs) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
      if (!oldest) break;
      oldest[1].sim.free();
      runs.delete(oldest[0]);
    }
  }
  r.lastUse = ++useClock;
  return r;
}
