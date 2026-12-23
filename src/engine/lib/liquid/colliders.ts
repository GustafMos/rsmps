/**
 * Things in the liquid: what the Liquid 3D solvers (sim.ts on the processor, gpu-sim.ts on the graphics card) share about solid things.
 *
 * Three kinds (SHAPES, a distance field per mesh, are described in shapes.ts), all described in plain numbers so that both solvers read the SAME packed array (`PACK_V4` vec4s, see `packColliders`):
 *   - OBSTACLES: oriented boxes and capsules taken from the 3D Models wired into "Things in the liquid" (`collidersFromModels`). They move
 *     only by what is wired (frame by frame, see `ColliderSet`); the liquid flows around them and a moving one pushes the liquid.
 *   - FLOATERS: rigid bodies (a box or a ball) that live inside the liquid step: gravity, buoyancy and drag from the liquid around them,
 *     the floor and walls. The `floaters` setting of the node lists them, each has a Motion output that moves the object it belongs to.
 *
 * Packed layout (vec4 = 4 floats), the same on the card:
 *   boxes   MAX_BOXES x 7: [centre,0] [half sizes,0] [axis x,0] [axis y,0] [axis z,0] [velocity,0] [spin (rad/s),0]
 *   caps    MAX_CAPS  x 4: [a, radius] [b,0] [velocity of a,0] [velocity of b,0]
 *   bodies  MAX_FLOATERS x 8: see `BODY` below (written by the body step, read by the particles)
 *
 * Particles are pushed out of a collider to its surface plus a small margin; a particle in contact takes a share of the collider's
 * velocity. The buoyancy of a floater is the volume of it below the liquid's surface (the highest settled particle near it), the
 * drag is toward the liquid's average velocity there. Integer fixed-point sums make the order of the particles irrelevant, so a
 * run is the same every time.
 */
import type { ModelPart, ModelValue } from '../../types';
import { matrixFromQuat, quatFromEuler, type Quat, type Vec3 } from '../physics/rotation';
import { MAX_SHAPES, TRACE_STEPS, shapeFieldOf, shapeRes, stretchedMesh, type ShapeField } from './shapes';

export { MAX_SHAPES };

export const MAX_BOXES = 32;
export const MAX_CAPS = 32;
export const MAX_FLOATERS = 8;
export const BOX_V4 = 7;
export const CAP_V4 = 4;
export const BODY_V4 = 8;
export const CAP0 = MAX_BOXES * BOX_V4;
export const BODY0 = CAP0 + MAX_CAPS * CAP_V4;
export const PACK_V4 = BODY0 + MAX_FLOATERS * BODY_V4;
/** Shapes (distance fields) sit after the bodies: per shape [origin, size] [axis x, open] [axis y, field offset] [axis z,0] [velocity,0] [spin,0] [field corner, voxel] [field dims,0]. */
export const SHAPE_V4 = 8;
export const SHAPE0 = PACK_V4;
/** The card's buffer holds the fields themselves (4 floats a vec4) from here on. */
export const FIELD0 = SHAPE0 + MAX_SHAPES * SHAPE_V4;
/** floats of the packed array the processor side writes */
export const PACK_FLOATS = FIELD0 * 4;
/** floats of the body block */
export const BODY_FLOATS = MAX_FLOATERS * BODY_V4 * 4;
/** Density of a floating / sinking thing relative to the liquid. */
export const FLOAT_RATIO = 0.5;
export const SINK_RATIO = 2.5;
/** Body accumulator slots per body: highest settled particle, summed velocity (x y z), particle count. */
export const ACC = 8;
export const Y_OFF = 1000;
export const Y_FIX = 1024;
export const V_FIX = 256;
/** A particle counts for the surface level and the flow only with at least this many neighbours (spray is left out). */
export const SETTLED = 12;

export interface BoxCollider {
  c: Vec3;
  ax: Vec3;
  ay: Vec3;
  az: Vec3;
  half: Vec3;
}
export interface CapsuleCollider {
  a: Vec3;
  b: Vec3;
  r: number;
}
/** A part with its real shape: a distance field in the mesh's space, placed by the mesh's origin, unit axes and one size. */
export interface ShapeCollider {
  c: Vec3;
  ax: Vec3;
  ay: Vec3;
  az: Vec3;
  size: number;
  field: ShapeField;
}
/** The solid things at one frame. `sig` names them (to tell whether a simulated frame is still valid); `ignored` counts what did not fit. */
export interface ColliderSet {
  boxes: BoxCollider[];
  caps: CapsuleCollider[];
  shapes?: ShapeCollider[];
  sig: string;
  ignored: number;
}
export const EMPTY_SET: ColliderSet = { boxes: [], caps: [], sig: '', ignored: 0 };

/** The same things seen from a liquid placed at `place` in the scene (the simulation runs in the liquid's own space). */
export function shiftColliders(set: ColliderSet, place: Vec3): ColliderSet {
  if (!place[0] && !place[1] && !place[2]) return set;
  const sub = (v: Vec3): Vec3 => [v[0] - place[0], v[1] - place[1], v[2] - place[2]];
  return {
    boxes: set.boxes.map((b) => ({ ...b, c: sub(b.c) })),
    caps: set.caps.map((c) => ({ ...c, a: sub(c.a), b: sub(c.b) })),
    ...(set.shapes ? { shapes: set.shapes.map((s) => ({ ...s, c: sub(s.c) })) } : {}),
    sig: set.sig ? `${set.sig}@${place.join(',')}` : set.sig,
    ignored: set.ignored,
  };
}

/* ---- from models --------------------------------------------------------------------------------------------------------- */

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** FNV-1a over rounded numbers: a short name for a set. */
function sigOf(boxes: BoxCollider[], caps: CapsuleCollider[], shapes: ShapeCollider[] = []): string {
  let h = 2166136261;
  const mix = (n: number) => {
    const v = Math.round(n * 1e3) | 0;
    h = Math.imul(h ^ (v & 0xffff), 16777619);
    h = Math.imul(h ^ (v >>> 16), 16777619);
  };
  for (const b of boxes) [...b.c, ...b.ax, ...b.ay, ...b.az, ...b.half].forEach(mix);
  h = Math.imul(h ^ 0x9e37, 16777619);
  for (const c of caps) [...c.a, ...c.b, c.r].forEach(mix);
  for (const s of shapes) {
    for (let i = 0; i < s.field.key.length; i++) mix(s.field.key.charCodeAt(i) / 1e3);
    [...s.c, ...s.ax, ...s.ay, ...s.az, s.size].forEach(mix);
  }
  return `${boxes.length}.${caps.length}${shapes.length ? `.${shapes.length}` : ''}.${(h >>> 0).toString(36)}`;
}

/** The box of a part: its mesh's bounding box carried by the part's matrix (column-major; only the scale and turn of it are used). */
function boxOfPart(part: ModelPart): BoxCollider | null {
  const m = part.matrix;
  const bb = part.mesh?.bounds;
  if (!m || m.length < 16 || !bb) return null;
  const col = (i: number): Vec3 => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]];
  const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
  const cx = col(0);
  const cy = col(1);
  const cz = col(2);
  const [sx, sy, sz] = [len(cx), len(cy), len(cz)];
  if (!(sx > 1e-9 && sy > 1e-9 && sz > 1e-9)) return null;
  const mid: Vec3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
  const hl: Vec3 = [(bb.max[0] - bb.min[0]) / 2, (bb.max[1] - bb.min[1]) / 2, (bb.max[2] - bb.min[2]) / 2];
  const c: Vec3 = [m[0] * mid[0] + m[4] * mid[1] + m[8] * mid[2] + m[12], m[1] * mid[0] + m[5] * mid[1] + m[9] * mid[2] + m[13], m[2] * mid[0] + m[6] * mid[1] + m[10] * mid[2] + m[14]];
  const nrm = (v: Vec3, s: number): Vec3 => [v[0] / s, v[1] / s, v[2] / s];
  const half: Vec3 = [Math.max(0.005, hl[0] * sx), Math.max(0.005, hl[1] * sy), Math.max(0.005, hl[2] * sz)];
  const out: BoxCollider = { c, ax: nrm(cx, sx), ay: nrm(cy, sy), az: nrm(cz, sz), half };
  return [...c, ...half].every(Number.isFinite) ? out : null;
}

/** A part with triangles whose real shape the liquid meets (null: it keeps its box). `res`: voxels across its field. */
function shapeOfPart(part: ModelPart, res: number): ShapeCollider | null {
  const m = part.matrix;
  let mesh = part.mesh;
  if (!m || m.length < 16 || !mesh?.indices || mesh.indices.length < 3) return null;
  const col = (i: number): Vec3 => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]];
  const axes = [col(0), col(1), col(2)];
  const s = axes.map((v) => Math.hypot(v[0], v[1], v[2]));
  let size = Math.cbrt(s[0] * s[1] * s[2]);
  if (!(size > 1e-9) || !Number.isFinite(size)) return null;
  // stretched unevenly: the stretch goes into the mesh (steps of about 1%, so a slow squash does not measure it anew every frame)
  if (s.some((v) => Math.abs(v / size - 1) > 0.02)) {
    const step = (v: number) => (v > 1e-9 ? Number(v.toPrecision(3)) : 1e-9);
    mesh = stretchedMesh(mesh, [step(s[0]), step(s[1]), step(s[2])]) as ModelPart['mesh'];
    size = 1;
  }
  const field = shapeFieldOf(mesh, res);
  if (!field) return null;
  const [ax, ay, az] = axes.map((v, i) => [v[0] / s[i], v[1] / s[i], v[2] / s[i]] as Vec3);
  return { c: [m[12], m[13], m[14]], ax, ay, az, size, field };
}

/**
 * The colliders of the models wired in: the real shape of a part where it has one (the MAX_SHAPES largest), else a box per part (a posed
 * 3D Character's parts give their body capsules instead). At most MAX_BOXES boxes and MAX_CAPS capsules are used; `ignored` says how
 * many parts did not fit. `realShapes` off: every part is its box.
 */
export function collidersFromModels(models: readonly (ModelValue | null | undefined)[], realShapes = true): ColliderSet {
  const boxes: BoxCollider[] = [];
  const caps: CapsuleCollider[] = [];
  const solid: { part: ModelPart; box: BoxCollider | null }[] = [];
  let ignored = 0;
  for (const model of models) {
    if (!model || model.kind !== 'model') continue;
    for (const part of model.parts) {
      if (part.body) {
        for (const c of part.body.capsules) {
          if (caps.length >= MAX_CAPS) ignored++;
          else caps.push({ a: [c.a[0], c.a[1], c.a[2]], b: [c.b[0], c.b[1], c.b[2]], r: Math.max(0.005, c.radius) });
        }
        continue;
      }
      solid.push({ part, box: boxOfPart(part) });
    }
  }
  const real = new Map<number, ShapeCollider>();
  if (realShapes) {
    const size = (i: number) => (solid[i].box ? Math.hypot(...solid[i].box!.half) : 0);
    const res = shapeRes(solid.length);
    for (const i of solid.map((_, i) => i).sort((a, b) => size(b) - size(a) || a - b)) {
      if (real.size >= MAX_SHAPES) break;
      const shape = shapeOfPart(solid[i].part, res);
      if (shape) real.set(i, shape);
    }
  }
  const shapes: ShapeCollider[] = [];
  solid.forEach(({ box }, i) => {
    const shape = real.get(i);
    if (shape) shapes.push(shape);
    else if (!box) return;
    else if (boxes.length >= MAX_BOXES) ignored++;
    else boxes.push(box);
  });
  return { boxes, caps, ...(shapes.length ? { shapes } : {}), sig: boxes.length || caps.length || shapes.length ? sigOf(boxes, caps, shapes) : '', ignored };
}

/* ---- packing for a substep ------------------------------------------------------------------------------------------------ */

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

type Axes = { ax: Vec3; ay: Vec3; az: Vec3 };

/** The axes `t` of the way from one frame's to the next (made square again: a frame's turn is small) and the spin that turn is. */
function blendAxes(b0: Axes, b1: Axes, t: number, moving: boolean, inv: number): Axes & { w: Vec3 } {
  const ax = norm(lerp3(b0.ax, b1.ax, t));
  let ay = lerp3(b0.ay, b1.ay, t);
  ay = norm(sub3(ay, [ax[0] * dot(ay, ax), ax[1] * dot(ay, ax), ax[2] * dot(ay, ax)]));
  let az = cross(ax, ay);
  if (dot(az, lerp3(b0.az, b1.az, t)) < 0) az = [-az[0], -az[1], -az[2]];
  // spin from how the axes moved: w = 1/2 * sum(a x da/dt)
  const w: Vec3 = [0, 0, 0];
  if (moving) {
    for (const [a0, a1] of [[b0.ax, b1.ax], [b0.ay, b1.ay], [b0.az, b1.az]] as [Vec3, Vec3][]) {
      const k = cross(a1, [(a1[0] - a0[0]) * inv, (a1[1] - a0[1]) * inv, (a1[2] - a0[2]) * inv]);
      w[0] += 0.5 * k[0];
      w[1] += 0.5 * k[1];
      w[2] += 0.5 * k[2];
    }
  }
  return { ax, ay, az, w };
}

const velOf = (a: Vec3, b: Vec3, moving: boolean, inv: number): Vec3 => (moving ? [(b[0] - a[0]) * inv, (b[1] - a[1]) * inv, (b[2] - a[2]) * inv] : [0, 0, 0]);

/**
 * Write the colliders for the substep that ends `t` (0..1) of the way from the frame `prev` to the frame `cur`, into `out` (the packed
 * array; only the box, capsule and shape blocks are written; a shape's field offset is left for the card). Returns [boxes, capsules, shapes].
 * The velocity is the frame's motion per second, so a thing that moves pushes the liquid; with no earlier frame (or a different number of
 * things) it does not move.
 */
export function packColliders(prev: ColliderSet | null, cur: ColliderSet, t: number, frameSeconds: number, out: Float32Array): [number, number, number] {
  const inv = 1 / Math.max(1e-6, frameSeconds);
  const shapes = cur.shapes ?? [];
  const matched = prev && prev.boxes.length === cur.boxes.length && prev.caps.length === cur.caps.length && (prev.shapes?.length ?? 0) === shapes.length ? prev : null;
  for (let i = 0; i < cur.boxes.length; i++) {
    const b1 = cur.boxes[i];
    const b0 = matched ? matched.boxes[i] : b1;
    const c = lerp3(b0.c, b1.c, t);
    const { ax, ay, az, w } = blendAxes(b0, b1, t, !!matched, inv);
    const v = velOf(b0.c, b1.c, !!matched, inv);
    const o = i * BOX_V4 * 4;
    out.set([...c, 0, ...b1.half, 0, ...ax, 0, ...ay, 0, ...az, 0, ...v, 0, ...w, 0], o);
  }
  for (let i = 0; i < cur.caps.length; i++) {
    const c1 = cur.caps[i];
    const c0 = matched ? matched.caps[i] : c1;
    const a = lerp3(c0.a, c1.a, t);
    const b = lerp3(c0.b, c1.b, t);
    const va = velOf(c0.a, c1.a, !!matched, inv);
    const vb = velOf(c0.b, c1.b, !!matched, inv);
    out.set([...a, c1.r, ...b, 0, ...va, 0, ...vb, 0], (CAP0 + i * CAP_V4) * 4);
  }
  for (let i = 0; i < shapes.length; i++) {
    const s1 = shapes[i];
    const s0 = matched ? matched.shapes![i] : s1;
    const { ax, ay, az, w } = blendAxes(s0, s1, t, !!matched, inv);
    const v = velOf(s0.c, s1.c, !!matched, inv);
    const f = s1.field;
    out.set([...lerp3(s0.c, s1.c, t), s1.size, ...ax, f.open ? 1 + (f.shell ?? 0) * s1.size : 0, ...ay, 0, ...az, 0, ...v, 0, ...w, 0, ...f.lo, f.voxel, ...f.dims, 0], (SHAPE0 + i * SHAPE_V4) * 4);
  }
  return [cur.boxes.length, cur.caps.length, shapes.length];
}

/* ---- floaters ------------------------------------------------------------------------------------------------------------ */

export interface FloaterSpec {
  shape: 'box' | 'sphere';
  /** Like Physics: a ball is [radius], a box is its full [width, height, depth]. */
  size: [number, number, number];
  pos: Vec3;
  /** Degrees, the 3D nodes' convention. */
  rot: Vec3;
  heavy: 'floats' | 'sinks';
}

const finite = (v: unknown, d: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length >= 3 ? [finite(v[0], d[0], -1e4, 1e4), finite(v[1], d[1], -1e4, 1e4), finite(v[2], d[2], -1e4, 1e4)] : d);

/** The stored `floaters` setting made safe: at most MAX_FLOATERS, every number in range. */
export function normalizeFloaters(v: unknown): FloaterSpec[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MAX_FLOATERS).map((raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const shape = o.shape === 'sphere' ? 'sphere' : 'box';
    const sz = Array.isArray(o.size) ? o.size : [];
    return {
      shape,
      size: shape === 'sphere' ? [finite(sz[0], 0.3, 0.02, 20), 1, 1] : [finite(sz[0], 0.6, 0.02, 20), finite(sz[1], 0.6, 0.02, 20), finite(sz[2], 0.6, 0.02, 20)],
      pos: vec(o.pos, [0, 0, 0]),
      rot: vec(o.rot, [0, 0, 0]),
      heavy: o.heavy === 'sinks' ? 'sinks' : 'floats',
    } satisfies FloaterSpec;
  });
}

/** Body block layout (vec4 each): 0 [pos, shape 0 box / 1 ball] 1 [quat] 2 [velocity] 3 [spin rad/s, density ratio] 4 [half sizes, volume] 5 [reach in xz] 6 [1/inertia per mass x y z]. */
export function initBodies(floaters: readonly FloaterSpec[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(BODY_FLOATS);
  floaters.slice(0, MAX_FLOATERS).forEach((f, i) => {
    const o = i * BODY_V4 * 4;
    const q = quatFromEuler(f.rot[0], f.rot[1], f.rot[2]);
    const ball = f.shape === 'sphere';
    const half: Vec3 = ball ? [f.size[0], f.size[0], f.size[0]] : [f.size[0] / 2, f.size[1] / 2, f.size[2] / 2];
    const vol = ball ? (4 / 3) * Math.PI * half[0] ** 3 : 8 * half[0] * half[1] * half[2];
    const reach = ball ? half[0] : Math.hypot(half[0], half[2]);
    const k: Vec3 = ball ? [0.4 * half[0] ** 2, 0.4 * half[0] ** 2, 0.4 * half[0] ** 2] : [(half[1] ** 2 + half[2] ** 2) / 3, (half[0] ** 2 + half[2] ** 2) / 3, (half[0] ** 2 + half[1] ** 2) / 3];
    out.set([...f.pos, ball ? 1 : 0, q[0], q[1], q[2], q[3], 0, 0, 0, 0, 0, 0, 0, f.heavy === 'sinks' ? SINK_RATIO : FLOAT_RATIO, ...half, vol, reach, 0, 0, 0, 1 / k[0], 1 / k[1], 1 / k[2], 0], o);
  });
  return out;
}

/** World constants the body step needs. */
export interface BodyWorld {
  dt: number;
  g: number;
  /** kernel radius of the liquid and particle spacing */
  h: number;
  d: number;
  floor: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Drag toward the liquid (per second, scaled by how much of the thing is under), and the same for spinning. */
const DRAG = 4;
const SPIN_DRAG = 3;
const SAMPLES = 5;

/**
 * One substep of the rigid bodies, in place (mirrored line by line in gpu-sim.ts's `bodyStep` kernel). `acc` holds what the particles
 * measured near each body this substep (fixed-point sums); it is cleared here.
 */
export function stepBodies(bod: Float32Array, n: number, acc: Int32Array, w: BodyWorld): void {
  const { dt, g } = w;
  for (let b = 0; b < n; b++) {
    const o = b * BODY_V4 * 4;
    const ao = b * ACC;
    const ball = bod[o + 3] > 0.5;
    const q: Quat = [bod[o + 4], bod[o + 5], bod[o + 6], bod[o + 7]];
    const m = matrixFromQuat(q); // row-major; the columns are the local axes
    const ratio = bod[o + 15];
    const half: Vec3 = [bod[o + 16], bod[o + 17], bod[o + 18]];
    const vol = bod[o + 19];
    const invK: Vec3 = [bod[o + 24], bod[o + 25], bod[o + 26]];
    let px = bod[o];
    let py = bod[o + 1];
    let pz = bod[o + 2];
    let vx = bod[o + 8];
    let vy = bod[o + 9];
    let vz = bod[o + 10];
    let wx = bod[o + 12];
    let wy = bod[o + 13];
    let wz = bod[o + 14];
    const has = acc[ao] > 0;
    const level = has ? acc[ao] / Y_FIX - Y_OFF - 0.5 * w.d : -1e9;
    const cnt = acc[ao + 4];
    const lv: Vec3 = cnt > 0 ? [acc[ao + 1] / V_FIX / cnt, acc[ao + 2] / V_FIX / cnt, acc[ao + 3] / V_FIX / cnt] : [0, 0, 0];
    acc.fill(0, ao, ao + ACC);
    // how much of it is under the surface, and the turn that makes
    let inside = 0;
    for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) for (let k = 0; k < SAMPLES; k++) {
      const l = [((i + 0.5) / SAMPLES * 2 - 1) * half[0], ((j + 0.5) / SAMPLES * 2 - 1) * half[1], ((k + 0.5) / SAMPLES * 2 - 1) * half[2]];
      if (!ball || l[0] * l[0] + l[1] * l[1] + l[2] * l[2] <= half[0] * half[0]) inside++;
    }
    const vs = vol / Math.max(1, inside);
    let fy = 0;
    let tx = 0;
    let tz = 0;
    let wet = 0;
    for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) for (let k = 0; k < SAMPLES; k++) {
      const l = [((i + 0.5) / SAMPLES * 2 - 1) * half[0], ((j + 0.5) / SAMPLES * 2 - 1) * half[1], ((k + 0.5) / SAMPLES * 2 - 1) * half[2]];
      if (ball && l[0] * l[0] + l[1] * l[1] + l[2] * l[2] > half[0] * half[0]) continue;
      const rx = m[0] * l[0] + m[1] * l[1] + m[2] * l[2];
      const ry = m[3] * l[0] + m[4] * l[1] + m[5] * l[2];
      const rz = m[6] * l[0] + m[7] * l[1] + m[8] * l[2];
      const s = Math.min(1, Math.max(0, (level - (py + ry)) / w.h + 0.5));
      const f = g * vs * s;
      fy += f;
      tx += -rz * f;
      tz += rx * f;
      wet += s;
    }
    const sfrac = wet / Math.max(1, inside);
    const mass = ratio * vol;
    // the turn: torque in the body's own frame, divided by its inertia, back to the world
    const tl = [m[0] * tx + m[3] * 0 + m[6] * tz, m[1] * tx + m[4] * 0 + m[7] * tz, m[2] * tx + m[5] * 0 + m[8] * tz];
    const al = [tl[0] * invK[0] / mass, tl[1] * invK[1] / mass, tl[2] * invK[2] / mass];
    const ax = m[0] * al[0] + m[1] * al[1] + m[2] * al[2];
    const ay = m[3] * al[0] + m[4] * al[1] + m[5] * al[2];
    const az = m[6] * al[0] + m[7] * al[1] + m[8] * al[2];
    const kd = 0.05 + DRAG * sfrac;
    vy += (-g + fy / mass) * dt;
    vx = (vx + kd * dt * lv[0] * sfrac) / (1 + kd * dt);
    vy = (vy + kd * dt * lv[1] * sfrac) / (1 + kd * dt);
    vz = (vz + kd * dt * lv[2] * sfrac) / (1 + kd * dt);
    const ka = 0.05 + SPIN_DRAG * sfrac;
    wx = (wx + ax * dt) / (1 + ka * dt);
    wy = (wy + ay * dt) / (1 + ka * dt);
    wz = (wz + az * dt) / (1 + ka * dt);
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    // reach of the body along x, y, z (its support in each direction)
    const ex = ball ? half[0] : Math.abs(m[0]) * half[0] + Math.abs(m[1]) * half[1] + Math.abs(m[2]) * half[2];
    const ey = ball ? half[0] : Math.abs(m[3]) * half[0] + Math.abs(m[4]) * half[1] + Math.abs(m[5]) * half[2];
    const ez = ball ? half[0] : Math.abs(m[6]) * half[0] + Math.abs(m[7]) * half[1] + Math.abs(m[8]) * half[2];
    let touching = false;
    if (py - ey < w.floor) {
      py = w.floor + ey;
      if (vy < 0) vy = 0;
      const f = 1 / (1 + 6 * dt);
      vx *= f;
      vz *= f;
      wx *= f;
      wy *= f;
      wz *= f;
      touching = true;
    }
    if (px - ex < w.x0) {
      px = w.x0 + ex;
      if (vx < 0) vx = 0;
    } else if (px + ex > w.x1) {
      px = w.x1 - ex;
      if (vx > 0) vx = 0;
    }
    if (pz - ez < w.z0) {
      pz = w.z0 + ez;
      if (vz < 0) vz = 0;
    } else if (pz + ez > w.z1) {
      pz = w.z1 - ez;
      if (vz > 0) vz = 0;
    }
    // a box lying on the floor settles flat: its axis closest to up is turned up
    if (touching && !ball) {
      const ups = [m[3], m[4], m[5]];
      let best = 0;
      for (let a = 1; a < 3; a++) if (Math.abs(ups[a]) > Math.abs(ups[best])) best = a;
      const sgn = ups[best] >= 0 ? 1 : -1;
      const axw: Vec3 = [m[best] * sgn, m[3 + best] * sgn, m[6 + best] * sgn];
      const c = cross(axw, [0, 1, 0]);
      wx += c[0] * 30 * dt;
      wy += c[1] * 30 * dt;
      wz += c[2] * 30 * dt;
    }
    // turn: q += 1/2 dt (w, 0) q
    const hx = 0.5 * dt;
    const nq: Quat = [
      q[0] + hx * (wx * q[3] + wy * q[2] - wz * q[1]),
      q[1] + hx * (wy * q[3] + wz * q[0] - wx * q[2]),
      q[2] + hx * (wz * q[3] + wx * q[1] - wy * q[0]),
      q[3] + hx * (-wx * q[0] - wy * q[1] - wz * q[2]),
    ];
    const nl = Math.hypot(nq[0], nq[1], nq[2], nq[3]) || 1;
    bod.set([px, py, pz, ball ? 1 : 0, nq[0] / nl, nq[1] / nl, nq[2] / nl, nq[3] / nl, vx, vy, vz, 0, wx, wy, wz], o);
  }
}

/* ---- particles meet colliders (the processor's version; the card's is the same maths in WGSL) -------------------------------- */

/** What a particle at p finds at one collider: the distance to its surface (negative inside), the way out, and the collider's velocity there. */
export interface Hit {
  sd: number;
  nx: number;
  ny: number;
  nz: number;
  vx: number;
  vy: number;
  vz: number;
  /** An open sheet's half thickness (0 for a solid). */
  thick?: number;
}
const sgn = (v: number) => (v >= 0 ? 1 : -1);

function boxHit(col: Float32Array, o: number, x: number, y: number, z: number, h: Hit): void {
  const qx = x - col[o];
  const qy = y - col[o + 1];
  const qz = z - col[o + 2];
  const l0 = qx * col[o + 8] + qy * col[o + 9] + qz * col[o + 10];
  const l1 = qx * col[o + 12] + qy * col[o + 13] + qz * col[o + 14];
  const l2 = qx * col[o + 16] + qy * col[o + 17] + qz * col[o + 18];
  const d0 = Math.abs(l0) - col[o + 4];
  const d1 = Math.abs(l1) - col[o + 5];
  const d2 = Math.abs(l2) - col[o + 6];
  const o0 = Math.max(d0, 0);
  const o1 = Math.max(d1, 0);
  const o2 = Math.max(d2, 0);
  const od = Math.hypot(o0, o1, o2);
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;
  if (od > 1e-6) {
    h.sd = od;
    n0 = (o0 / od) * sgn(l0);
    n1 = (o1 / od) * sgn(l1);
    n2 = (o2 / od) * sgn(l2);
  } else {
    h.sd = Math.max(d0, d1, d2);
    if (d0 >= d1 && d0 >= d2) n0 = sgn(l0);
    else if (d1 >= d2) n1 = sgn(l1);
    else n2 = sgn(l2);
  }
  h.nx = col[o + 8] * n0 + col[o + 12] * n1 + col[o + 16] * n2;
  h.ny = col[o + 9] * n0 + col[o + 13] * n1 + col[o + 17] * n2;
  h.nz = col[o + 10] * n0 + col[o + 14] * n1 + col[o + 18] * n2;
  // velocity of the box at the particle: v + w x (p - c)
  h.vx = col[o + 20] + col[o + 25] * qz - col[o + 26] * qy;
  h.vy = col[o + 21] + col[o + 26] * qx - col[o + 24] * qz;
  h.vz = col[o + 22] + col[o + 24] * qy - col[o + 25] * qx;
}

function capHit(col: Float32Array, o: number, x: number, y: number, z: number, h: Hit): void {
  const ax = col[o];
  const ay = col[o + 1];
  const az = col[o + 2];
  const bx = col[o + 4] - ax;
  const by = col[o + 5] - ay;
  const bz = col[o + 6] - az;
  const len2 = bx * bx + by * by + bz * bz;
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / len2)) : 0;
  const dx = x - (ax + bx * t);
  const dy = y - (ay + by * t);
  const dz = z - (az + bz * t);
  const dl = Math.hypot(dx, dy, dz);
  h.sd = dl - col[o + 3];
  if (dl > 1e-6) {
    h.nx = dx / dl;
    h.ny = dy / dl;
    h.nz = dz / dl;
  } else {
    h.nx = 0;
    h.ny = 1;
    h.nz = 0;
  }
  h.vx = col[o + 8] + (col[o + 12] - col[o + 8]) * t;
  h.vy = col[o + 9] + (col[o + 13] - col[o + 9]) * t;
  h.vz = col[o + 10] + (col[o + 14] - col[o + 10]) * t;
}

function bodyHit(col: Float32Array, o: number, x: number, y: number, z: number, h: Hit): void {
  const qx = x - col[o];
  const qy = y - col[o + 1];
  const qz = z - col[o + 2];
  const wx = col[o + 12];
  const wy = col[o + 13];
  const wz = col[o + 14];
  h.vx = col[o + 8] + wy * qz - wz * qy;
  h.vy = col[o + 9] + wz * qx - wx * qz;
  h.vz = col[o + 10] + wx * qy - wy * qx;
  if (col[o + 3] > 0.5) {
    const dl = Math.hypot(qx, qy, qz);
    h.sd = dl - col[o + 16];
    if (dl > 1e-6) {
      h.nx = qx / dl;
      h.ny = qy / dl;
      h.nz = qz / dl;
    } else {
      h.nx = 0;
      h.ny = 1;
      h.nz = 0;
    }
    return;
  }
  const m = matrixFromQuat([col[o + 4], col[o + 5], col[o + 6], col[o + 7]]);
  const l0 = qx * m[0] + qy * m[3] + qz * m[6];
  const l1 = qx * m[1] + qy * m[4] + qz * m[7];
  const l2 = qx * m[2] + qy * m[5] + qz * m[8];
  const d0 = Math.abs(l0) - col[o + 16];
  const d1 = Math.abs(l1) - col[o + 17];
  const d2 = Math.abs(l2) - col[o + 18];
  const o0 = Math.max(d0, 0);
  const o1 = Math.max(d1, 0);
  const o2 = Math.max(d2, 0);
  const od = Math.hypot(o0, o1, o2);
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;
  if (od > 1e-6) {
    h.sd = od;
    n0 = (o0 / od) * sgn(l0);
    n1 = (o1 / od) * sgn(l1);
    n2 = (o2 / od) * sgn(l2);
  } else {
    h.sd = Math.max(d0, d1, d2);
    if (d0 >= d1 && d0 >= d2) n0 = sgn(l0);
    else if (d1 >= d2) n1 = sgn(l1);
    else n2 = sgn(l2);
  }
  h.nx = m[0] * n0 + m[1] * n1 + m[2] * n2;
  h.ny = m[3] * n0 + m[4] * n1 + m[5] * n2;
  h.nz = m[6] * n0 + m[7] * n1 + m[8] * n2;
}

/** A shape: the trilinear distance and its slope in the mesh's space, carried to the scene (the card's `shapeHit` is the same). */
function shapeHit(col: Float32Array, o: number, field: ShapeField, shell: number, x: number, y: number, z: number, h: Hit): void {
  const qx = x - col[o];
  const qy = y - col[o + 1];
  const qz = z - col[o + 2];
  const size = col[o + 3];
  const lx = (qx * col[o + 4] + qy * col[o + 5] + qz * col[o + 6]) / size;
  const ly = (qx * col[o + 8] + qy * col[o + 9] + qz * col[o + 10]) / size;
  const lz = (qx * col[o + 12] + qy * col[o + 13] + qz * col[o + 14]) / size;
  const voxel = col[o + 27];
  const nx = col[o + 28];
  const ny = col[o + 29];
  const nz = col[o + 30];
  const gx = (lx - col[o + 24]) / voxel - 0.5;
  const gy = (ly - col[o + 25]) / voxel - 0.5;
  const gz = (lz - col[o + 26]) / voxel - 0.5;
  const cx = Math.min(nx - 1, Math.max(0, gx));
  const cy = Math.min(ny - 1, Math.max(0, gy));
  const cz = Math.min(nz - 1, Math.max(0, gz));
  // an open mesh has a thickness: the margin, or more for a coarse field (col[o + 7] - 1)
  const half = col[o + 7] > 0.5 ? Math.max(shell, col[o + 7] - 1) : 0;
  h.thick = half;
  // outside the field: the value at its edge plus the way there
  const out = Math.hypot(gx - cx, gy - cy, gz - cz) * voxel;
  h.vx = col[o + 16] + col[o + 21] * qz - col[o + 22] * qy;
  h.vy = col[o + 17] + col[o + 22] * qx - col[o + 20] * qz;
  h.vz = col[o + 18] + col[o + 20] * qy - col[o + 21] * qx;
  if (out * size > FIELD_NEAR * shell + half) {
    // at least this far (the tracing of a fast particle steps by it)
    h.sd = out * size - half;
    h.nx = 0;
    h.ny = 1;
    h.nz = 0;
    return;
  }
  const i = Math.min(Math.floor(cx), nx - 2);
  const j = Math.min(Math.floor(cy), ny - 2);
  const k = Math.min(Math.floor(cz), nz - 2);
  const fx = cx - i;
  const fy = cy - j;
  const fz = cz - k;
  const d = field.data;
  const a = i + nx * (j + ny * k);
  const b = a + nx;
  const c = a + nx * ny;
  const e = c + nx;
  const v00 = d[a] + (d[a + 1] - d[a]) * fx;
  const v10 = d[b] + (d[b + 1] - d[b]) * fx;
  const v01 = d[c] + (d[c + 1] - d[c]) * fx;
  const v11 = d[e] + (d[e + 1] - d[e]) * fx;
  const v0 = v00 + (v10 - v00) * fy;
  const v1 = v01 + (v11 - v01) * fy;
  h.sd = (v0 + (v1 - v0) * fz + out) * size - half;
  const sx0 = d[a + 1] - d[a] + (d[b + 1] - d[b] - d[a + 1] + d[a]) * fy;
  const sx1 = d[c + 1] - d[c] + (d[e + 1] - d[e] - d[c + 1] + d[c]) * fy;
  const sx = sx0 + (sx1 - sx0) * fz;
  const sy = v10 - v00 + (v11 - v01 - v10 + v00) * fz;
  const sz = v1 - v0;
  const wx = col[o + 4] * sx + col[o + 8] * sy + col[o + 12] * sz;
  const wy = col[o + 5] * sx + col[o + 9] * sy + col[o + 13] * sz;
  const wz = col[o + 6] * sx + col[o + 10] * sy + col[o + 14] * sz;
  const l = Math.hypot(wx, wy, wz);
  if (l > 1e-9) {
    h.nx = wx / l;
    h.ny = wy / l;
    h.nz = wz / l;
  } else {
    h.nx = 0;
    h.ny = 1;
    h.nz = 0;
  }
}

const hit: Hit = { sd: 0, nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0 };

/** Counts of what is in the packed array right now. */
export interface PackCounts {
  boxes: number;
  caps: number;
  bodies: number;
  /** shapes, their fields (the processor's copy) */
  shapes?: number;
  fields?: ShapeField[];
}

/** Push (x, y, z) out of every collider to its surface plus `margin`; the result is written to `out`. Returns true when anything moved it. */
export function pushOut(col: Float32Array, n: PackCounts, margin: number, x: number, y: number, z: number, out: Float64Array): boolean {
  let moved = false;
  const go = (f: (col: Float32Array, o: number, x: number, y: number, z: number, h: Hit) => void, o: number) => {
    f(col, o, x, y, z, hit);
    if (hit.sd < margin) {
      const k = margin - hit.sd;
      x += hit.nx * k;
      y += hit.ny * k;
      z += hit.nz * k;
      moved = true;
    }
  };
  for (let i = 0; i < n.boxes; i++) go(boxHit, i * BOX_V4 * 4);
  for (let i = 0; i < n.caps; i++) go(capHit, (CAP0 + i * CAP_V4) * 4);
  for (let i = 0; i < (n.shapes ?? 0); i++) {
    shapeHit(col, (SHAPE0 + i * SHAPE_V4) * 4, n.fields![i], margin, x, y, z, hit);
    if (hit.sd < margin) {
      const k = margin - hit.sd;
      x += hit.nx * k;
      y += hit.ny * k;
      z += hit.nz * k;
      moved = true;
    }
  }
  for (let i = 0; i < n.bodies; i++) go(bodyHit, (BODY0 + i * BODY_V4) * 4);
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return moved;
}

/**
 * The velocity of the collider a particle at (x, y, z) touches (within `reach` margins of its surface; the nearest one), written to
 * `out` 0..2; 3..5 the way out of it, 6 the distance
 * and 7 the half thickness of an open sheet, when `out` has room for them.
 */
export function contactVelocity(col: Float32Array, n: PackCounts, margin: number, x: number, y: number, z: number, out: Float64Array, reach = 1.5): boolean {
  let best = margin * reach;
  let found = false;
  const take = () => {
    if (!(hit.sd < best)) return;
    best = hit.sd;
    out[0] = hit.vx;
    out[1] = hit.vy;
    out[2] = hit.vz;
    out[3] = hit.nx;
    out[4] = hit.ny;
    out[5] = hit.nz;
    out[6] = hit.sd;
    out[7] = hit.thick ?? 0;
    found = true;
  };
  hit.thick = 0;
  for (let i = 0; i < n.boxes; i++) {
    boxHit(col, i * BOX_V4 * 4, x, y, z, hit);
    take();
  }
  for (let i = 0; i < n.caps; i++) {
    capHit(col, (CAP0 + i * CAP_V4) * 4, x, y, z, hit);
    take();
  }
  for (let i = 0; i < (n.shapes ?? 0); i++) {
    shapeHit(col, (SHAPE0 + i * SHAPE_V4) * 4, n.fields![i], margin, x, y, z, hit);
    take();
  }
  hit.thick = 0;
  for (let i = 0; i < n.bodies; i++) {
    bodyHit(col, (BODY0 + i * BODY_V4) * 4, x, y, z, hit);
    take();
  }
  return found;
}

const near: Hit = { sd: 0, nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0 };

/** The closest thing to a point, for tracing: the shapes, and with `solid` the boxes and capsules too. */
function nearest(col: Float32Array, n: PackCounts, margin: number, x: number, y: number, z: number, solid: boolean): Hit {
  near.sd = 1e9;
  const take = () => {
    if (hit.sd < near.sd) Object.assign(near, hit);
  };
  for (let i = 0; solid && i < n.boxes; i++) {
    boxHit(col, i * BOX_V4 * 4, x, y, z, hit);
    take();
  }
  for (let i = 0; solid && i < n.caps; i++) {
    capHit(col, (CAP0 + i * CAP_V4) * 4, x, y, z, hit);
    take();
  }
  for (let i = 0; i < (n.shapes ?? 0); i++) {
    shapeHit(col, (SHAPE0 + i * SHAPE_V4) * 4, n.fields![i], margin, x, y, z, hit);
    take();
  }
  return near;
}

/**
 * A fast particle must not jump through a thin part: when its step from `x, y, z` to the guess in `p` is longer than half the margin, it
 * is walked along by the distance to the nearest thing (at least half a margin, TRACE_STEPS places at most). At the first contact it is put
 * back out and keeps only the part of the rest that runs along the surface; out of places, it stops where it got to. The result is written
 * to `p`. `solid`: boxes and capsules count too (rain). (The card's `sweep` is the same.)
 */
export function sweepShapes(col: Float32Array, n: PackCounts, margin: number, x: number, y: number, z: number, p: Float64Array, solid = false): void {
  const dx = p[0] - x;
  const dy = p[1] - y;
  const dz = p[2] - z;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0.5 * margin)) return;
  let t = 0;
  let h = nearest(col, n, margin, x, y, z, solid);
  for (let s = 1; s < TRACE_STEPS; s++) {
    t += Math.max(h.sd - margin, 0.5 * margin) / len;
    if (t >= 1) return;
    const qx = x + dx * t;
    const qy = y + dy * t;
    const qz = z + dz * t;
    h = nearest(col, n, margin, qx, qy, qz, solid);
    if (h.sd >= margin) continue;
    const k = margin - h.sd;
    let rx = p[0] - qx;
    let ry = p[1] - qy;
    let rz = p[2] - qz;
    const into = Math.min(0, rx * h.nx + ry * h.ny + rz * h.nz);
    rx -= h.nx * into;
    ry -= h.ny * into;
    rz -= h.nz * into;
    p[0] = qx + h.nx * k + rx;
    p[1] = qy + h.ny * k + ry;
    p[2] = qz + h.nz * k + rz;
    return;
  }
  p[0] = x + dx * t;
  p[1] = y + dy * t;
  p[2] = z + dz * t;
}

/** Share of a contact particle's velocity that becomes the collider's (per substep). */
export const CONTACT_PULL = 0.3;
/** Rain sticks: more friction, a wider contact (margins), and drops leaving slower than this (units per second) are held. */
export const RAIN_PULL = 0.8;
export const RAIN_REACH = 2.2;
/** Farther than this (margins) outside a field only the way to the field is known, not the way to the thing. More than any contact reaches, or drops would rest on the empty edge of the field. */
export const FIELD_NEAR = RAIN_REACH + 0.5;
export const RAIN_HOLD = 0.6;

/** Add what a settled particle at (x, y, z) tells each body near it: the surface level and the flow (fixed-point sums). */
export function accumulateLevel(bod: Float32Array, nb: number, acc: Int32Array, h: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
  for (let b = 0; b < nb; b++) {
    const o = b * BODY_V4 * 4;
    const dx = x - bod[o];
    const dz = z - bod[o + 2];
    const r = bod[o + 20] + 1.5 * h;
    if (dx * dx + dz * dz >= r * r) continue;
    const a = b * ACC;
    const yf = Math.trunc((y + Y_OFF) * Y_FIX);
    if (yf > acc[a]) acc[a] = yf;
    acc[a + 1] += Math.trunc(vx * V_FIX);
    acc[a + 2] += Math.trunc(vy * V_FIX);
    acc[a + 3] += Math.trunc(vz * V_FIX);
    acc[a + 4] += 1;
  }
}

/** A body's pose as the Motion wire wants it: scene position and the 3D nodes' Euler angles (degrees). */
export function bodyPose(bod: Float32Array, i: number): { pos: Vec3; quat: Quat } {
  const o = i * BODY_V4 * 4;
  return { pos: [r4(bod[o]), r4(bod[o + 1]), r4(bod[o + 2])], quat: [bod[o + 4], bod[o + 5], bod[o + 6], bod[o + 7]] };
}
