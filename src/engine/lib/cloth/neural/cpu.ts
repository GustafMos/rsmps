/**
 * The Detailed (neural) cloth on the CPU: the reference implementation and what the look gate runs. `NeuralClothCpu` implements the same
 * `ClothStepper` as the Fast cloth, so a run can use either. Ported from the step loop of NeDO's `nedo/solver/solver.py` (Apache-2.0):
 * per small step `prepare` (collider planes, inertial position, adaptive start), then a fixed number of iterations of
 * `gradient -> network -> step`, then `finish` (velocity from the move). Self contact and DAT (part 2) are not here.
 *
 * Ours, not upstream's: wind. The same per-triangle air force the Fast cloth uses is turned into a velocity change before `prepare`, so it
 * reaches the optimizer through the inertial position. The network was never trained with wind.
 * Pins and colliders are interpolated across the small steps of a frame, as the Fast cloth does.
 */
import { noise3 } from '../noise';
import type { ClothStepper } from '../stepper';
import { MAX_COLLIDERS, type ClothCollider, type ClothFrame, type ClothSettings, type ClothWind } from '../types';
import { colliderPlanes, evaluateEnergy, type ColliderPlanes } from './energy';
import { buildNeuralModel, type NeuralMaterial, type NeuralModel } from './model';
import { NeuralNetwork, initialHistory, type NeuralGraph, type NeuralHistory } from './network';
import { f32, f64, packSnapshot, unpackSnapshot } from './snapshot';

const AIR_DENSITY = 1.2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** A collider between two frames' states (same kind: blended; otherwise the later one). A box turn is blended on the short way and renormalised. */
export function lerpCollider(a: ClothCollider, b: ClothCollider, t: number): ClothCollider {
  if (a.kind === 'sphere' && b.kind === 'sphere') return { kind: 'sphere', center: lerp3(a.center, b.center, t), radius: lerp(a.radius, b.radius, t) };
  if (a.kind === 'capsule' && b.kind === 'capsule') return { kind: 'capsule', a: lerp3(a.a, b.a, t), b: lerp3(a.b, b.b, t), radius: lerp(a.radius, b.radius, t) };
  if (a.kind === 'plane' && b.kind === 'plane') return { kind: 'plane', normal: lerp3(a.normal, b.normal, t), offset: lerp(a.offset, b.offset, t) };
  if (a.kind === 'box' && b.kind === 'box') {
    const qa = a.rot ?? [0, 0, 0, 1], qb0 = b.rot ?? [0, 0, 0, 1];
    const s = qa[0] * qb0[0] + qa[1] * qb0[1] + qa[2] * qb0[2] + qa[3] * qb0[3] < 0 ? -1 : 1;
    const q = [0, 1, 2, 3].map((k) => lerp(qa[k], s * qb0[k], t));
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return { kind: 'box', center: lerp3(a.center, b.center, t), half: lerp3(a.half, b.half, t), rot: [q[0] / l, q[1] / l, q[2] / l, q[3] / l] };
  }
  return b;
}

/**
 * The wind velocity at every particle for this frame (steady part, seeded gusts of time and seeded turbulence of place), into `out`
 * (3 per particle). Shared by the CPU and GPU steppers so both see the same air.
 */
export function sampleWind(out: Float64Array, wd: ClothWind | null, t: number, pos: ArrayLike<number>, seed: number): void {
  if (!wd) {
    out.fill(0);
    return;
  }
  const count = out.length / 3;
  const [vx, vy, vz] = wd.velocity;
  const sp = Math.hypot(vx, vy, vz);
  const gustK = 1 + wd.gust * (0.75 * noise3(t * 0.45, 0.5, 0.5, seed) + 0.25 * noise3(t * 1.7, 3.1, 0.5, seed + 1));
  const g = Math.max(0, gustK);
  const tb = wd.turbulence * sp * 0.9;
  for (let p = 0; p < count; p++) {
    const x = pos[p * 3], y = pos[p * 3 + 1], z = pos[p * 3 + 2];
    let ox = vx * g, oy = vy * g, oz = vz * g;
    if (tb > 0) {
      const f = 0.9, ft = 1.6;
      ox += tb * noise3(x * f, y * f, z * f + t * ft, seed + 11);
      oy += tb * noise3(x * f + 7.3, y * f, z * f + t * ft, seed + 12);
      oz += tb * noise3(x * f, y * f + 3.7, z * f + t * ft + 5.1, seed + 13);
    }
    out[p * 3] = ox; out[p * 3 + 1] = oy; out[p * 3 + 2] = oz;
  }
}

export interface NeuralOptions {
  /** Network iterations per small step (shipped: 3 / 5 / 8 for Phone / Normal / High, see `NEURAL_ITERATIONS`; small steps: `neuralSubsteps`). Default 10. */
  iterations?: number;
  /** Override the fabric-derived material (look-gate tuning). */
  material?: NeuralMaterial;
}

export class NeuralClothCpu implements ClothStepper {
  readonly count: number;
  readonly pos: Float64Array;
  readonly vel: Float64Array;
  readonly model: NeuralModel;
  readonly settings: ClothSettings;
  readonly iterations: number;
  frames = 0;
  /** Set when a position stopped being a number: the cloth then holds its last good frame. */
  unstable = false;
  /** Network iterations run so far (timing and tests). */
  networkRuns = 0;

  private readonly net: NeuralNetwork;
  private readonly graph: NeuralGraph;
  private history: NeuralHistory;
  private prevVel: Float64Array;
  private readonly invMass: Float64Array;
  private readonly wind: Float64Array;
  private readonly pins: Int32Array;
  private pinPrev: Float64Array;
  private pinCur: Float64Array;
  private colPrev: ClothCollider[] = [];
  private colCur: ClothCollider[] = [];
  private good: { pos: Float64Array; vel: Float64Array; prevVel: Float64Array; history: NeuralHistory } | null = null;

  constructor(settings: ClothSettings, weights: Float32Array, options: NeuralOptions = {}) {
    this.settings = settings;
    this.model = buildNeuralModel(settings, options.material);
    this.net = new NeuralNetwork(weights);
    const n = (this.count = this.model.count);
    this.iterations = Math.max(1, Math.round(options.iterations ?? 10));
    this.pos = new Float64Array(n * 3);
    this.vel = new Float64Array(n * 3);
    this.prevVel = new Float64Array(n * 3);
    this.wind = new Float64Array(n * 3);
    this.invMass = Float64Array.from(this.model.mass, (m) => 1 / Math.max(1e-9, m));
    this.pins = Int32Array.from(settings.pins.filter((p) => p >= 0 && p < n));
    this.pinPrev = new Float64Array(this.pins.length * 3);
    this.pinCur = new Float64Array(this.pins.length * 3);
    this.graph = { count: n, nbrStart: this.model.nbrStart, nbrIdx: this.model.nbrIdx, pinned: this.model.pinned };
    this.history = initialHistory(n);
  }

  reset(positions: ArrayLike<number>, pins?: ArrayLike<number> | null, velocities?: ArrayLike<number> | null): void {
    for (let k = 0; k < this.count * 3; k++) {
      const v = Number(positions[k]);
      this.pos[k] = Number.isFinite(v) ? v : 0;
    }
    this.vel.fill(0);
    if (velocities) for (let k = 0; k < this.count * 3; k++) this.vel[k] = Number.isFinite(Number(velocities[k])) ? Number(velocities[k]) : 0;
    this.prevVel.set(this.vel);
    this.history = initialHistory(this.count);
    this.frames = 0;
    this.unstable = false;
    this.colPrev = [];
    this.colCur = [];
    for (let p = 0; p < this.pins.length; p++) {
      for (let c = 0; c < 3; c++) {
        const v = pins ? Number(pins[p * 3 + c]) : this.pos[this.pins[p] * 3 + c];
        const x = Number.isFinite(v) ? v : this.pos[this.pins[p] * 3 + c];
        this.pinPrev[p * 3 + c] = this.pinCur[p * 3 + c] = x;
        this.pos[this.pins[p] * 3 + c] = x;
      }
    }
    this.good = null;
  }

  /** Everything carried from one frame to the next (see `ClothStepper.snapshot`). */
  snapshot(): Uint8Array {
    const h = this.history;
    return packSnapshot({ frames: this.frames, unstable: this.unstable, colPrev: this.colPrev, colCur: this.colCur }, [this.pos, this.vel, this.prevVel, this.pinPrev, this.pinCur, h.lastGradient, h.lastUpdate, h.logScale]);
  }

  restore(data: Uint8Array): void {
    const { header, bytes } = unpackSnapshot(data);
    const [pos, vel, prevVel, pinPrev, pinCur] = bytes.slice(0, 5).map(f64);
    if (pos.length !== this.pos.length || pinPrev.length !== this.pinPrev.length) throw new Error('This saved cloth does not fit this cloth.');
    this.pos.set(pos);
    this.vel.set(vel);
    this.prevVel.set(prevVel);
    this.pinPrev.set(pinPrev);
    this.pinCur.set(pinCur);
    this.history = { lastGradient: f32(bytes[5]).slice(), lastUpdate: f32(bytes[6]).slice(), logScale: f32(bytes[7]).slice() };
    this.frames = Number(header.frames) || 0;
    this.unstable = header.unstable === true;
    this.colPrev = header.colPrev as ClothCollider[];
    this.colCur = header.colCur as ClothCollider[];
    this.good = null;
  }

  /** Advance one project frame. */
  step(frame: ClothFrame = {}): void {
    if (this.unstable) return;
    const s = this.settings;
    if (!this.good) this.good = { pos: this.pos.slice(), vel: this.vel.slice(), prevVel: this.prevVel.slice(), history: cloneHistory(this.history) };
    this.pinPrev.set(this.pinCur);
    if (frame.pins) {
      for (let k = 0; k < this.pinCur.length; k++) {
        const v = Number(frame.pins[k]);
        if (Number.isFinite(v)) this.pinCur[k] = v;
      }
    }
    const list = (frame.colliders ?? []).slice(0, MAX_COLLIDERS);
    const same = this.frames > 0 && this.colCur.length === list.length && list.every((c, i) => c.kind === this.colCur[i].kind);
    this.colPrev = same ? this.colCur : list;
    this.colCur = list;

    const { substeps } = this.model;
    this.sampleWind(frame.wind ?? null, (this.frames + 0.5) / s.fps);
    for (let k = 0; k < substeps; k++) this.substep((k + 1) / substeps, k / substeps);
    this.frames++;

    let ok = true;
    for (let k = 0; k < this.pos.length; k++) if (!Number.isFinite(this.pos[k]) || !Number.isFinite(this.vel[k])) { ok = false; break; }
    if (ok) {
      this.good.pos.set(this.pos);
      this.good.vel.set(this.vel);
      this.good.prevVel.set(this.prevVel);
      this.good.history = cloneHistory(this.history);
    } else {
      this.pos.set(this.good.pos);
      this.vel.set(this.good.vel);
      this.prevVel.set(this.good.prevVel);
      this.history = cloneHistory(this.good.history);
      this.unstable = true;
    }
  }

  private sampleWind(wd: ClothWind | null, t: number): void {
    sampleWind(this.wind, wd, t, this.pos, this.settings.seed);
  }

  /** Air force of every triangle as a velocity change (same law as `Cloth.aero`, including the cap that stops a light cloth turning round). */
  private aero(dt: number): void {
    const { pos, vel, wind, invMass } = this;
    const tris = this.model.faces;
    const cd = 0.5 * AIR_DENSITY * this.settings.airDrag;
    const cl = 0.5 * AIR_DENSITY * this.settings.airLift;
    for (let t = 0; t < tris.length; t += 3) {
      const ia = tris[t], ib = tris[t + 1], ic = tris[t + 2];
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const l2 = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l2 < 1e-14) continue;
      nx /= l2; ny /= l2; nz /= l2;
      const area = l2 * 0.5;
      const rx = (vel[a] + vel[b] + vel[c] - wind[a] - wind[b] - wind[c]) / 3;
      const ry = (vel[a + 1] + vel[b + 1] + vel[c + 1] - wind[a + 1] - wind[b + 1] - wind[c + 1]) / 3;
      const rz = (vel[a + 2] + vel[b + 2] + vel[c + 2] - wind[a + 2] - wind[b + 2] - wind[c + 2]) / 3;
      const vn = rx * nx + ry * ny + rz * nz;
      const vt = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - vn * vn));
      let f = (-area * (cd * Math.abs(vn) + cl * vt) * vn) / 3;
      const wa = invMass[ia], wb = invMass[ib], wc = invMass[ic];
      const dvn = (Math.abs(f) * dt * (wa + wb + wc)) / 3;
      if (dvn > 0.5 * Math.abs(vn)) f *= (0.5 * Math.abs(vn)) / dvn;
      const fx = f * nx * dt, fy = f * ny * dt, fz = f * nz * dt;
      vel[a] += fx * wa; vel[a + 1] += fy * wa; vel[a + 2] += fz * wa;
      vel[b] += fx * wb; vel[b + 1] += fy * wb; vel[b + 2] += fz * wb;
      vel[c] += fx * wc; vel[c + 1] += fy * wc; vel[c + 2] += fz * wc;
    }
  }

  private substep(alpha: number, a0: number): void {
    const { model, pos, vel, count } = this;
    const dt = model.dt;
    const s = this.settings;
    // colliders at the start and end of this small step
    const prevList = this.colPrev.map((c, i) => lerpCollider(c, this.colCur[i], a0));
    const nextList = this.colPrev.map((c, i) => lerpCollider(c, this.colCur[i], alpha));
    if (s.airDrag > 0 || s.airLift > 0) this.aero(dt);

    const target = new Float64Array(this.pins.length * 3);
    for (let q = 0; q < target.length; q++) target[q] = lerp(this.pinPrev[q], this.pinCur[q], alpha);

    // prepare: planes at the current positions, inertial position y, adaptive start `cand`
    const planes: ColliderPlanes | null = nextList.length ? colliderPlanes(pos, prevList, nextList, 4) : null;
    const damp = Math.exp(-model.damping * dt);
    const y = new Float64Array(count * 3);
    const cand = new Float64Array(count * 3);
    const gStep = Math.max(0, -model.gravity[1]) * dt * dt;
    for (let v = 0; v < count; v++) {
      for (let c = 0; c < 3; c++) y[v * 3 + c] = pos[v * 3 + c] + dt * damp * vel[v * 3 + c];
      const dy = gStep > 0 ? Math.min(gStep, Math.max(0, (this.prevVel[v * 3 + 1] - vel[v * 3 + 1]) * dt)) : 0;
      cand[v * 3] = y[v * 3];
      cand[v * 3 + 1] = y[v * 3 + 1] - dy;
      cand[v * 3 + 2] = y[v * 3 + 2];
    }
    for (let q = 0; q < this.pins.length; q++) {
      for (let c = 0; c < 3; c++) {
        y[this.pins[q] * 3 + c] = target[q * 3 + c];
        cand[this.pins[q] * 3 + c] = target[q * 3 + c];
      }
    }

    // iterations
    for (let it = 0; it < this.iterations; it++) {
      const grad = evaluateEnergy(model, cand, { inertial: y, current: pos, planes }).gradient;
      const r = this.net.step(grad, this.history, this.graph);
      this.networkRuns++;
      const prop = new Float64Array(count * 3);
      for (let k = 0; k < prop.length; k++) prop[k] = cand[k] + r.update[k];
      for (let q = 0; q < this.pins.length; q++) for (let c = 0; c < 3; c++) prop[this.pins[q] * 3 + c] = target[q * 3 + c];
      for (let k = 0; k < prop.length; k++) r.history.lastUpdate[k] = prop[k] - cand[k];
      this.history = r.history;
      cand.set(prop);
    }

    // finish
    this.prevVel.set(vel);
    for (let k = 0; k < count * 3; k++) {
      vel[k] = (cand[k] - pos[k]) / dt;
      pos[k] = cand[k];
    }
  }
}

function cloneHistory(h: NeuralHistory): NeuralHistory {
  return { lastGradient: h.lastGradient.slice(), lastUpdate: h.lastUpdate.slice(), logScale: h.logScale.slice() };
}
