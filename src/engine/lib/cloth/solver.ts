/**
 * Real-time cloth: a grid of particles joined by links, stepped with "small steps" XPBD (Macklin, Storey, Lu, Terdiman, Chentanez,
 * Jeschke, Müller 2019, "Small Steps in Physics Simulation"): each frame is cut into `substeps` small steps and every step does ONE
 * pass over the links. Pure TypeScript, no GPU, deterministic (no Math.random: gusts come from seeded noise of time and place).
 *
 * Usage (the Flag node and, next, the Cape and Cloth drape nodes):
 *   const cloth = new Cloth(settings);          // nx x ny particles, row 0 = top, particle (i, j) = j * nx + i
 *   cloth.reset(startPositions);                 // x, y, z per particle; rest lengths come from `width` / `height`, not from this pose
 *   for each frame: cloth.step({ pins, wind, colliders });   // cloth.pos now holds this frame's positions
 *
 * Pins: `settings.pins` lists the pinned particles; `frame.pins` gives their targets for the frame (x, y, z each). Targets and
 * colliders move: they are interpolated from the previous frame's values across the small steps, so a cape that follows moving
 * shoulders is dragged smoothly and a moving collider pushes the cloth instead of jumping through it.
 * Links: stretch (rows and columns), shear (diagonals) and bend (skip-one-particle distance), each with its own stiffness.
 * Air: a pressure force per triangle from the cloth's speed relative to the air, plus a little lift (see `aero`).
 * KNOWN LIMIT: no self-collision; cloth can pass through itself (a long fold-over of one sheet is not stopped).
 */
import { getCore, scratch, view } from '../../../wasm/core';
import { noise3 } from './noise';
import { MAX_COLLIDERS, type ClothCollider, type ClothFrame, type ClothSettings, type ClothWind } from './types';

const AIR_DENSITY = 1.2;
const MAX_SPEED = 80;
const K_SPHERE = 0, K_CAPSULE = 1, K_BOX = 2, K_PLANE = 3;
const SLOT = 12; // numbers per collider: sphere c r | capsule a b r | box c half q | plane n d

/** Index of particle (i, j): i across, j down (j = 0 is the top row). */
export const particleIndex = (nx: number, i: number, j: number): number => j * nx + i;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Write a collider into `out` at `o`, returning its kind code. */
function pack(c: ClothCollider, out: Float64Array, o: number): number {
  out.fill(0, o, o + SLOT);
  switch (c.kind) {
    case 'sphere':
      out[o] = c.center[0]; out[o + 1] = c.center[1]; out[o + 2] = c.center[2]; out[o + 3] = c.radius;
      return K_SPHERE;
    case 'capsule':
      out[o] = c.a[0]; out[o + 1] = c.a[1]; out[o + 2] = c.a[2];
      out[o + 3] = c.b[0]; out[o + 4] = c.b[1]; out[o + 5] = c.b[2]; out[o + 6] = c.radius;
      return K_CAPSULE;
    case 'box': {
      const q = c.rot ?? [0, 0, 0, 1];
      const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
      out[o] = c.center[0]; out[o + 1] = c.center[1]; out[o + 2] = c.center[2];
      out[o + 3] = c.half[0]; out[o + 4] = c.half[1]; out[o + 5] = c.half[2];
      out[o + 6] = q[0] / l; out[o + 7] = q[1] / l; out[o + 8] = q[2] / l; out[o + 9] = q[3] / l;
      return K_BOX;
    }
    default: {
      const n = c.normal;
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      out[o] = n[0] / l; out[o + 1] = n[1] / l; out[o + 2] = n[2] / l; out[o + 3] = c.offset / l;
      return K_PLANE;
    }
  }
}

export class Cloth {
  readonly nx: number;
  readonly ny: number;
  readonly count: number;
  /** Positions, 3 numbers per particle. Read after `step`. */
  readonly pos: Float64Array;
  readonly vel: Float64Array;
  /** Triangles of the grid (3 particle indices each), for meshes and air. */
  readonly tris: Uint32Array;
  /** Inverse mass per particle (0 = pinned). */
  readonly w: Float64Array;
  readonly settings: ClothSettings;
  /** Frames stepped since `reset`. */
  frames = 0;

  private readonly prev: Float64Array;
  private readonly wind: Float64Array;
  private readonly la: Int32Array;
  private readonly lb: Int32Array;
  private readonly lrest: Float64Array;
  private readonly lstiff: Float64Array;
  private pins: Int32Array;
  private pinPrev: Float64Array;
  private pinCur: Float64Array;
  private readonly invMass: number;
  // colliders: previous frame, this frame, and the interpolated state of the small step
  private colPrev = new Float64Array(MAX_COLLIDERS * SLOT);
  private colCur = new Float64Array(MAX_COLLIDERS * SLOT);
  private colNow = new Float64Array(MAX_COLLIDERS * SLOT);
  private colKind = new Int8Array(MAX_COLLIDERS);
  private colPrevKind = new Int8Array(MAX_COLLIDERS);
  private colCount = 0;
  private colPrevCount = 0;
  private colMove = new Float64Array(MAX_COLLIDERS * 6); // motion of the collider's two anchor points in one small step

  constructor(settings: ClothSettings) {
    const s = settings;
    this.settings = s;
    const nx = (this.nx = Math.max(2, Math.round(s.nx)));
    const ny = (this.ny = Math.max(2, Math.round(s.ny)));
    const n = (this.count = nx * ny);
    this.pos = new Float64Array(n * 3);
    this.prev = new Float64Array(n * 3);
    this.vel = new Float64Array(n * 3);
    this.wind = new Float64Array(n * 3);
    this.w = new Float64Array(n);
    const dx = s.width / (nx - 1), dy = s.height / (ny - 1);
    const m = Math.max(1e-5, s.density * s.width * s.height) / n;
    this.invMass = 1 / m;
    this.w.fill(this.invMass);
    this.pins = Int32Array.from(s.pins.filter((p) => p >= 0 && p < n));
    for (const p of this.pins) this.w[p] = 0;
    this.pinPrev = new Float64Array(this.pins.length * 3);
    this.pinCur = new Float64Array(this.pins.length * 3);

    const la: number[] = [], lb: number[] = [], lr: number[] = [], ls: number[] = [];
    const add = (i0: number, j0: number, i1: number, j1: number, rest: number, k: number) => {
      la.push(j0 * nx + i0);
      lb.push(j1 * nx + i1);
      lr.push(rest);
      ls.push(k);
    };
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    const d = Math.hypot(dx, dy);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (i + 1 < nx) add(i, j, i + 1, j, dx, clamp01(s.stretch));
        if (j + 1 < ny) add(i, j, i, j + 1, dy, clamp01(s.stretch));
      }
    }
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        add(i, j, i + 1, j + 1, d, clamp01(s.shear));
        add(i + 1, j, i, j + 1, d, clamp01(s.shear));
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (i + 2 < nx) add(i, j, i + 2, j, 2 * dx, clamp01(s.bend));
        if (j + 2 < ny) add(i, j, i, j + 2, 2 * dy, clamp01(s.bend));
      }
    }
    this.la = Int32Array.from(la);
    this.lb = Int32Array.from(lb);
    this.lrest = Float64Array.from(lr);
    this.lstiff = Float64Array.from(ls);

    const tris: number[] = [];
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
        // (mesh.ts has the drawing order; the solver only needs the pairs)
        tris.push(a, b, c, b, e, c);
      }
    }
    this.tris = Uint32Array.from(tris);
  }

  /** A flat sheet at the origin in the x-y plane (x right, row 0 on top), hanging from y = height: handy for tests and a first pose. */
  flatPose(origin: readonly [number, number, number] = [0, 0, 0]): Float64Array {
    const out = new Float64Array(this.count * 3);
    const { width, height } = this.settings;
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const k = (j * this.nx + i) * 3;
        out[k] = origin[0] + (i / (this.nx - 1)) * width;
        out[k + 1] = origin[1] + height - (j / (this.ny - 1)) * height;
        out[k + 2] = origin[2];
      }
    }
    return out;
  }

  /** Put the cloth at `positions` (3 per particle), at rest. Pinned particles take their targets from `pins` (default: where they are). */
  reset(positions: ArrayLike<number>, pins?: ArrayLike<number> | null): void {
    for (let k = 0; k < this.count * 3; k++) {
      const v = Number(positions[k]);
      this.pos[k] = this.prev[k] = Number.isFinite(v) ? v : 0;
    }
    this.vel.fill(0);
    this.frames = 0;
    this.colCount = this.colPrevCount = 0;
    for (let p = 0; p < this.pins.length; p++) {
      for (let c = 0; c < 3; c++) {
        const v = pins ? Number(pins[p * 3 + c]) : this.pos[this.pins[p] * 3 + c];
        const x = Number.isFinite(v) ? v : this.pos[this.pins[p] * 3 + c];
        this.pinPrev[p * 3 + c] = this.pinCur[p * 3 + c] = x;
        this.pos[this.pins[p] * 3 + c] = this.prev[this.pins[p] * 3 + c] = x;
      }
    }
  }

  /** Advance one project frame. */
  step(frame: ClothFrame = {}): void {
    const s = this.settings;
    const sub = Math.max(1, Math.round(s.substeps));
    const dt = 1 / Math.max(1, s.fps) / sub;

    // pin targets: this frame's become "previous" for the next
    this.pinPrev.set(this.pinCur);
    if (frame.pins) {
      for (let k = 0; k < this.pinCur.length; k++) {
        const v = Number(frame.pins[k]);
        if (Number.isFinite(v)) this.pinCur[k] = v;
      }
    }
    // colliders
    this.colPrev.set(this.colCur);
    this.colPrevKind.set(this.colKind);
    this.colPrevCount = this.colCount;
    const list = frame.colliders ?? [];
    this.colCount = Math.min(MAX_COLLIDERS, list.length);
    for (let c = 0; c < this.colCount; c++) this.colKind[c] = pack(list[c], this.colCur, c * SLOT);
    let same = this.colPrevCount === this.colCount && this.frames > 0;
    for (let c = 0; same && c < this.colCount; c++) if (this.colKind[c] !== this.colPrevKind[c]) same = false;
    if (!same) this.colPrev.set(this.colCur); // no usable history: the colliders simply stand where they are
    else {
      // a quaternion and its negative are the same turn: put this frame's on the side of the previous one so the blend does not pass through zero
      for (let c = 0; c < this.colCount; c++) {
        if (this.colKind[c] !== K_BOX) continue;
        const o = c * SLOT + 6;
        if (this.colPrev[o] * this.colCur[o] + this.colPrev[o + 1] * this.colCur[o + 1] + this.colPrev[o + 2] * this.colCur[o + 2] + this.colPrev[o + 3] * this.colCur[o + 3] < 0) {
          for (let q = 0; q < 4; q++) this.colCur[o + q] = -this.colCur[o + q];
        }
      }
    }

    // wind of this frame, sampled once per particle at the middle of the frame (noise is slow; this keeps the cost per frame small)
    const wt = (this.frames + 0.5) / s.fps;
    if (!this.stepOnCore(sub, dt, frame.wind ?? null, wt)) {
      this.sampleWind(frame.wind ?? null, wt);
      for (let k = 0; k < sub; k++) this.substep(dt, (k + 1) / sub, 1 / sub);
    }
    this.frames++;
  }

  /**
   * The wind of the frame and all the small steps in ONE call to the Rust core (rust/core/src/cloth.rs), which does the same maths in the same order
   * as `substep` below (bit for bit). Everything is copied into the core's scratch memory and positions and speeds copied back, once per
   * frame, so the core keeps nothing between frames (nothing to free, and a dropped cloth cannot leak). Returns false when the core is
   * off or refuses, and the JavaScript steps run instead (nothing was changed in that case).
   */
  private stepOnCore(sub: number, dt: number, wd: ClothWind | null, wt: number): boolean {
    const c = getCore();
    if (!c) return false;
    try {
      const n = this.count, nl = this.la.length, nt = this.tris.length / 3, np = this.pins.length;
      const CS = MAX_COLLIDERS * SLOT;
      const ptr = {
        pos: scratch(c, 'cl.pos', n * 24), prev: scratch(c, 'cl.prev', n * 24), vel: scratch(c, 'cl.vel', n * 24), wind: scratch(c, 'cl.wind', n * 24),
        w: scratch(c, 'cl.w', n * 8), la: scratch(c, 'cl.la', nl * 4), lb: scratch(c, 'cl.lb', nl * 4), lrest: scratch(c, 'cl.lrest', nl * 8),
        lstiff: scratch(c, 'cl.lstiff', nl * 8), tris: scratch(c, 'cl.tris', nt * 12), pins: scratch(c, 'cl.pins', np * 4),
        pinPrev: scratch(c, 'cl.pinprev', np * 24), pinCur: scratch(c, 'cl.pincur', np * 24),
        colPrev: scratch(c, 'cl.colprev', CS * 8), colCur: scratch(c, 'cl.colcur', CS * 8), colKind: scratch(c, 'cl.colkind', MAX_COLLIDERS),
        colNow: scratch(c, 'cl.colnow', CS * 8), colMove: scratch(c, 'cl.colmove', MAX_COLLIDERS * 48),
        u: scratch(c, 'cl.u', 24 * 4), f: scratch(c, 'cl.f', 17 * 8),
      };
      // views are made after the last allocation (growing the memory detaches older ones)
      view(c, Float64Array, ptr.pos, n * 3).set(this.pos);
      view(c, Float64Array, ptr.vel, n * 3).set(this.vel);
      view(c, Float64Array, ptr.w, n).set(this.w);
      view(c, Int32Array, ptr.la, nl).set(this.la);
      view(c, Int32Array, ptr.lb, nl).set(this.lb);
      view(c, Float64Array, ptr.lrest, nl).set(this.lrest);
      view(c, Float64Array, ptr.lstiff, nl).set(this.lstiff);
      view(c, Uint32Array, ptr.tris, nt * 3).set(this.tris);
      view(c, Int32Array, ptr.pins, np).set(this.pins);
      view(c, Float64Array, ptr.pinPrev, np * 3).set(this.pinPrev);
      view(c, Float64Array, ptr.pinCur, np * 3).set(this.pinCur);
      view(c, Float64Array, ptr.colPrev, CS).set(this.colPrev);
      view(c, Float64Array, ptr.colCur, CS).set(this.colCur);
      view(c, Int8Array, ptr.colKind, MAX_COLLIDERS).set(this.colKind);
      view(c, Uint32Array, ptr.u, 24).set([
        n, nl, nt, np, this.colCount, sub, ptr.pos, ptr.prev, ptr.vel, ptr.wind, ptr.w, ptr.la, ptr.lb, ptr.lrest, ptr.lstiff, ptr.tris, ptr.pins,
        ptr.pinPrev, ptr.pinCur, ptr.colPrev, ptr.colCur, ptr.colKind, ptr.colNow, ptr.colMove,
      ]);
      const s = this.settings;
      const wv = wd?.velocity;
      view(c, Float64Array, ptr.f, 17).set([
        dt, s.gravity[0], s.gravity[1], s.gravity[2], s.damping, s.airDrag, s.airLift, s.thickness, s.friction,
        wd ? 1 : 0, wv?.[0] ?? 0, wv?.[1] ?? 0, wv?.[2] ?? 0, wd?.gust ?? 0, wd?.turbulence ?? 0, s.seed, wt,
      ]);
      if (c.rs_cloth_step(ptr.u, ptr.f) !== 0) return false;
      const vPos = view(c, Float64Array, ptr.pos, n * 3), vVel = view(c, Float64Array, ptr.vel, n * 3);
      this.pos.set(vPos);
      this.vel.set(vVel);
      return true;
    } catch {
      return false; // out of memory in the core, or a trap: our arrays are untouched (results are only copied back at the very end)
    }
  }

  private sampleWind(wd: ClothWind | null, t: number): void {
    const out = this.wind;
    if (!wd) {
      out.fill(0);
      return;
    }
    const [vx, vy, vz] = wd.velocity;
    const sp = Math.hypot(vx, vy, vz);
    const seed = this.settings.seed;
    // the whole wind swells and drops together (gusts), and varies in space and time (turbulence)
    const gustK = 1 + wd.gust * (0.75 * noise3(t * 0.45, 0.5, 0.5, seed) + 0.25 * noise3(t * 1.7, 3.1, 0.5, seed + 1));
    const g = Math.max(0, gustK);
    const tb = wd.turbulence * sp * 0.9;
    for (let p = 0; p < this.count; p++) {
      const x = this.pos[p * 3], y = this.pos[p * 3 + 1], z = this.pos[p * 3 + 2];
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

  private substep(dt: number, alpha: number, dAlpha: number): void {
    const s = this.settings;
    const { pos, prev, vel, w, count } = this;
    const [gx, gy, gz] = s.gravity;

    // colliders at the end of this small step, and how far they moved during it
    for (let c = 0; c < this.colCount; c++) {
      const o = c * SLOT;
      const a0 = alpha - dAlpha;
      for (let q = 0; q < SLOT; q++) this.colNow[o + q] = lerp(this.colPrev[o + q], this.colCur[o + q], alpha);
      const kind = this.colKind[c];
      const mv = c * 6;
      // anchor 1 and 2 (sphere / box: the centre; capsule: the two ends; plane: none)
      const dc = (idx: number) => lerp(this.colPrev[o + idx], this.colCur[o + idx], alpha) - lerp(this.colPrev[o + idx], this.colCur[o + idx], a0);
      if (kind === K_CAPSULE) {
        this.colMove[mv] = dc(0); this.colMove[mv + 1] = dc(1); this.colMove[mv + 2] = dc(2);
        this.colMove[mv + 3] = dc(3); this.colMove[mv + 4] = dc(4); this.colMove[mv + 5] = dc(5);
      } else if (kind === K_PLANE) this.colMove.fill(0, mv, mv + 6);
      else {
        this.colMove[mv] = dc(0); this.colMove[mv + 1] = dc(1); this.colMove[mv + 2] = dc(2);
        this.colMove[mv + 3] = this.colMove[mv]; this.colMove[mv + 4] = this.colMove[mv + 1]; this.colMove[mv + 5] = this.colMove[mv + 2];
      }
      if (kind === K_BOX) {
        // keep the interpolated quaternion a unit one
        const l = Math.hypot(this.colNow[o + 6], this.colNow[o + 7], this.colNow[o + 8], this.colNow[o + 9]) || 1;
        for (let q = 6; q < 10; q++) this.colNow[o + q] /= l;
      }
    }

    // air: pressure on every triangle from its speed relative to the air
    if (s.airDrag > 0 || s.airLift > 0) this.aero(dt);

    // integrate
    const damp = Math.max(0, 1 - s.damping * dt);
    for (let p = 0; p < count; p++) {
      const k = p * 3;
      prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
      if (w[p] === 0) continue;
      let vx = (vel[k] + gx * dt) * damp, vy = (vel[k + 1] + gy * dt) * damp, vz = (vel[k + 2] + gz * dt) * damp;
      const sp = Math.hypot(vx, vy, vz);
      if (sp > MAX_SPEED) {
        const f = MAX_SPEED / sp;
        vx *= f; vy *= f; vz *= f;
      }
      vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz;
      pos[k] += vx * dt; pos[k + 1] += vy * dt; pos[k + 2] += vz * dt;
    }
    // pins follow their targets
    for (let q = 0; q < this.pins.length; q++) {
      const k = this.pins[q] * 3;
      pos[k] = lerp(this.pinPrev[q * 3], this.pinCur[q * 3], alpha);
      pos[k + 1] = lerp(this.pinPrev[q * 3 + 1], this.pinCur[q * 3 + 1], alpha);
      pos[k + 2] = lerp(this.pinPrev[q * 3 + 2], this.pinCur[q * 3 + 2], alpha);
    }

    // one pass over the links (XPBD with lambda = 0 at the start of every small step)
    const { la, lb, lrest, lstiff } = this;
    for (let c = 0; c < la.length; c++) {
      const a = la[c], b = lb[c];
      const wa = w[a], wb = w[b];
      const ws = wa + wb;
      if (ws === 0) continue;
      const ia = a * 3, ib = b * 3;
      const dx = pos[ia] - pos[ib], dy = pos[ia + 1] - pos[ib + 1], dz = pos[ia + 2] - pos[ib + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-12) continue;
      const st = lstiff[c];
      if (st <= 0) continue;
      const C = len - lrest[c];
      // alpha~ = (1 - st) / st * ws  ->  d(lambda) = -C / (ws + alpha~) = -st * C / ws
      const dl = (-st * C) / ws / len;
      pos[ia] += wa * dl * dx; pos[ia + 1] += wa * dl * dy; pos[ia + 2] += wa * dl * dz;
      pos[ib] -= wb * dl * dx; pos[ib + 1] -= wb * dl * dy; pos[ib + 2] -= wb * dl * dz;
    }

    if (this.colCount) this.collide();

    // velocities from the movement of the step
    const inv = 1 / dt;
    for (let p = 0; p < count; p++) {
      const k = p * 3;
      const vx = (pos[k] - prev[k]) * inv, vy = (pos[k + 1] - prev[k + 1]) * inv, vz = (pos[k + 2] - prev[k + 2]) * inv;
      vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz;
    }
  }

  /** Aerodynamic force of each triangle: pressure on its face from the relative air speed along the normal (drag), plus lift. */
  private aero(dt: number): void {
    const { pos, vel, wind, w, tris } = this;
    const cd = 0.5 * AIR_DENSITY * this.settings.airDrag;
    const cl = 0.5 * AIR_DENSITY * this.settings.airLift;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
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
      // force opposes the cloth's motion through the air, along the normal: quadratic in the normal speed (drag), linear in it
      // times the speed along the cloth (lift: the push on a tilted flat plate)
      let f = (-area * (cd * Math.abs(vn) + cl * vt) * vn) / 3;
      const wa = w[a / 3], wb = w[b / 3], wc = w[c / 3];
      // a force applied at the start of a small step must not turn the triangle's normal speed round (that is what blows up a light
      // cloth in a strong wind): its change is capped to half of that speed
      const dvn = Math.abs(f) * dt * (wa + wb + wc) / 3;
      if (dvn > 0.5 * Math.abs(vn)) f *= (0.5 * Math.abs(vn)) / dvn;
      const fx = f * nx * dt, fy = f * ny * dt, fz = f * nz * dt;
      vel[a] += fx * wa; vel[a + 1] += fy * wa; vel[a + 2] += fz * wa;
      vel[b] += fx * wb; vel[b + 1] += fy * wb; vel[b + 2] += fz * wb;
      vel[c] += fx * wc; vel[c + 1] += fy * wc; vel[c + 2] += fz * wc;
    }
  }

  /** Push every free particle out of every collider (at its interpolated place), with friction against the collider's own motion. */
  private collide(): void {
    const { pos, prev, w, count } = this;
    const margin = this.settings.thickness;
    const mu = this.settings.friction;
    const cn = this.colNow;
    for (let c = 0; c < this.colCount; c++) {
      const o = c * SLOT, mv = c * 6;
      const kind = this.colKind[c];
      for (let p = 0; p < count; p++) {
        if (w[p] === 0) continue;
        const k = p * 3;
        const px = pos[k], py = pos[k + 1], pz = pos[k + 2];
        let nx = 0, ny = 0, nz = 0, pen = 0;
        let mx = 0, my = 0, mz = 0; // motion of the collider at the contact
        if (kind === K_SPHERE || kind === K_CAPSULE) {
          let cx = cn[o], cy = cn[o + 1], cz = cn[o + 2];
          let r = cn[o + 3];
          let tt = 0;
          if (kind === K_CAPSULE) {
            const bx = cn[o + 3] - cx, by = cn[o + 4] - cy, bz = cn[o + 5] - cz;
            r = cn[o + 6];
            const bb = bx * bx + by * by + bz * bz;
            tt = bb > 1e-12 ? Math.min(1, Math.max(0, ((px - cx) * bx + (py - cy) * by + (pz - cz) * bz) / bb)) : 0;
            cx += bx * tt; cy += by * tt; cz += bz * tt;
          }
          const dx = px - cx, dy = py - cy, dz = pz - cz;
          const d2 = dx * dx + dy * dy + dz * dz;
          const R = r + margin;
          if (d2 >= R * R) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-9) { nx = dx / d; ny = dy / d; nz = dz / d; } else { nx = 0; ny = 1; nz = 0; }
          pen = R - d;
          mx = lerp(this.colMove[mv], this.colMove[mv + 3], tt);
          my = lerp(this.colMove[mv + 1], this.colMove[mv + 4], tt);
          mz = lerp(this.colMove[mv + 2], this.colMove[mv + 5], tt);
        } else if (kind === K_PLANE) {
          const dist = px * cn[o] + py * cn[o + 1] + pz * cn[o + 2] - cn[o + 3];
          if (dist >= margin) continue;
          nx = cn[o]; ny = cn[o + 1]; nz = cn[o + 2];
          pen = margin - dist;
        } else {
          // oriented box: work in the box's own axes (rotate by the inverse quaternion)
          const qx = cn[o + 6], qy = cn[o + 7], qz = cn[o + 8], qw = cn[o + 9];
          const rx = px - cn[o], ry = py - cn[o + 1], rz = pz - cn[o + 2];
          // v' = q^-1 v q  (conjugate)
          rotateConj(qx, qy, qz, qw, rx, ry, rz, TMP);
          const lx = TMP[0], ly = TMP[1], lz = TMP[2];
          const hx = cn[o + 3], hy = cn[o + 4], hz = cn[o + 5];
          const ex = Math.abs(lx) - hx, ey = Math.abs(ly) - hy, ez = Math.abs(lz) - hz;
          const ox = Math.max(ex, 0), oy = Math.max(ey, 0), oz = Math.max(ez, 0);
          const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
          let sdf: number;
          let bx = 0, by = 0, bz = 0;
          if (outside > 0) {
            sdf = outside;
            bx = (ox / outside) * Math.sign(lx || 1); by = (oy / outside) * Math.sign(ly || 1); bz = (oz / outside) * Math.sign(lz || 1);
          } else {
            sdf = Math.max(ex, ey, ez);
            if (ex >= ey && ex >= ez) bx = Math.sign(lx || 1);
            else if (ey >= ez) by = Math.sign(ly || 1);
            else bz = Math.sign(lz || 1);
          }
          if (sdf >= margin) continue;
          pen = margin - sdf;
          rotate(qx, qy, qz, qw, bx, by, bz, TMP);
          nx = TMP[0]; ny = TMP[1]; nz = TMP[2];
          mx = this.colMove[mv]; my = this.colMove[mv + 1]; mz = this.colMove[mv + 2];
        }
        // project out of the collider
        pos[k] = px + nx * pen; pos[k + 1] = py + ny * pen; pos[k + 2] = pz + nz * pen;
        // friction: the sliding of the particle over the collider (relative to its motion) is reduced by up to mu * depth
        if (mu > 0) {
          const rx = pos[k] - prev[k] - mx, ry = pos[k + 1] - prev[k + 1] - my, rz = pos[k + 2] - prev[k + 2] - mz;
          const rn = rx * nx + ry * ny + rz * nz;
          const tx = rx - rn * nx, ty = ry - rn * ny, tz = rz - rn * nz;
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (tl > 1e-12) {
            const cut = Math.min(tl, mu * pen) / tl;
            pos[k] -= tx * cut; pos[k + 1] -= ty * cut; pos[k + 2] -= tz * cut;
          }
        }
      }
    }
  }
}

const TMP = [0, 0, 0];

/** v rotated by quaternion q (x, y, z, w). */
function rotate(qx: number, qy: number, qz: number, qw: number, vx: number, vy: number, vz: number, out: number[]): void {
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
}
const rotateConj = (qx: number, qy: number, qz: number, qw: number, vx: number, vy: number, vz: number, out: number[]): void => rotate(-qx, -qy, -qz, qw, vx, vy, vz, out);
