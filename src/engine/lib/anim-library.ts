/**
 * Ready-made human moves (idle, walk, run, jump ...) as BODY POSE data: 33 BlazePose points per frame, in metres, hip-centred, RSMPS
 * axes (+x right, +y up, +z toward the camera). That is exactly what the Body Pose (camera mocap) node outputs, so a move plugs into a
 * 3D Character's "Body pose" input and the existing retargeting (lib/character-retarget.ts) turns it into bone rotations for any rig.
 *
 * ORIENTATION / MIRROR. 3D Character defaults to Mirror ON (like a selfie): the character's LEFT limbs read the picture's RIGHT-hand
 * landmarks with x negated (see `bodyPoints`). The moves are therefore STORED the way a person facing the camera would be filmed: a
 * move authored as "the character's left arm swings" is saved under the right-arm landmarks (index swapped, x negated). With the
 * default Mirror the character's own left arm then does it, and the character faces +z, toward the camera. With Mirror off the
 * left and right are swapped. `toStored` is the one place that does the conversion; every move is authored in the character's own
 * frame (faces +z, its left at +x).
 *
 * The points are hip-CENTRED, so a body pose carries no height: a crouch shows in the bent legs, the jump height belongs to whatever
 * moves the character (a Walker's Motion).
 *
 * ADDING REAL CLIPS LATER (not built yet). A converted pack (e.g. CC0 Quaternius moves) would be two files under public/animations/:
 * `library.json` (an index: [{ id, name, group, loop, fps, frames, offset }]) and `library.bin` (all clips' frames*33*3 float32 values,
 * little endian, one after another; `offset` counts floats). `loadExternalClip` below is the stub for that path; `CLIP_LIST` would
 * gain the index entries. The public API (`CLIP_LIST`, `loadClip`, `samplePerson`, `mixPeople`) stays the same.
 */
import type { BodyPerson } from '../types';

export interface AnimClip {
  id: string;
  name: string;
  group: string;
  /** Plays over and over (true) or plays once and holds its last frame (false). */
  loop: boolean;
  fps: number;
  frames: number;
  /** frames * 33 * 3 values: x, y, z of point i of frame f at ((f * 33) + i) * 3. Stored mirror-ready, see the file comment. */
  points: Float32Array;
  /** Optional frames * 33 values, 0..1. Missing = every point is fully visible. */
  visibility?: Float32Array;
}

export interface ClipInfo {
  id: string;
  name: string;
  group: string;
  loop: boolean;
}

type V3 = [number, number, number];
const TAU = Math.PI * 2;
const D = Math.PI / 180;
const POINTS = 33;
const FPS = 30;

// ---- authoring: a small figure with joint angles -> 33 points ------------------------------------------------------

const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const rotY = (v: V3, a: number): V3 => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const addv = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dotv = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Mannequin proportions (lib/character-mannequin.ts), relative to the hip joints' height (y = 0.92). */
const SIZE = {
  hipX: 0.085,
  thigh: 0.42,
  shin: 0.41,
  shoulderX: 0.19,
  shoulderY: 0.48,
  upperArm: 0.29,
  foreArm: 0.26,
  neckY: 0.54,
  foot: 0.2,
};

/** One side's angles, radians. Forward = toward +z. */
interface Side {
  /** Thigh swings forward (+) or back (-). */
  hip: number;
  /** Thigh goes out to the side (+). */
  hipOut: number;
  /** Knee bends (shin goes back relative to the thigh), 0 = straight. */
  knee: number;
  /** Absolute pitch of the foot: + toes up, - toes down, -0.2 = flat on the floor. */
  foot: number;
  /** Upper arm swings forward (+) or back (-); 90 degrees = straight ahead, 180 = straight up. */
  arm: number;
  /** Upper arm goes out to the side (+), 90 degrees = level with the shoulder. */
  armOut: number;
  /** Elbow bend, 0 = straight. */
  elbow: number;
  /** The forearm bends toward this direction (default: forward). */
  bendTo: V3;
}
interface Figure {
  pelvisYaw: number;
  pelvisRoll: number;
  /** Torso leans forward (+). */
  lean: number;
  /** Torso turns about its own up axis, relative to the pelvis. */
  twist: number;
  /** Torso bends to its side (+ = toward its left, +x). */
  side: number;
  headYaw: number;
  headPitch: number;
  /** The shoulders rise (+) by this many metres (breathing). */
  shrug: number;
  L: Side;
  R: Side;
}

const FRONT: V3 = [0, 0, 1];
const flatSide = (): Side => ({ hip: 0, hipOut: 0.03, knee: 0.05, foot: -0.2, arm: 0, armOut: 12 * D, elbow: 10 * D, bendTo: FRONT });
const neutral = (): Figure => ({ pelvisYaw: 0, pelvisRoll: 0, lean: 0, twist: 0, side: 0, headYaw: 0, headPitch: 0, shrug: 0, L: flatSide(), R: flatSide() });

/** Joint angles -> the 33 points in the character's own frame (faces +z, its left at +x). */
function figurePoints(f: Figure): V3[] {
  const pel = (v: V3): V3 => rotY(rotZ(v, f.pelvisRoll), f.pelvisYaw);
  const tor = (v: V3): V3 => pel(rotX(rotZ(rotY(v, f.twist), f.side), f.lean));
  const P: V3[] = Array.from({ length: POINTS }, () => [0, 0, 0] as V3);
  const set = (i: number, v: V3) => (P[i] = v);

  // torso and head
  const neck: V3 = [0, SIZE.neckY, 0];
  const head = (v: V3): V3 => {
    const rel: V3 = [v[0], v[1] - SIZE.neckY, v[2]];
    return tor(addv(neck, rotX(rotY(rel, f.headYaw), f.headPitch)));
  };
  set(0, head([0, 0.7, 0.095])); // nose
  set(1, head([0.03, 0.725, 0.08])); set(2, head([0.035, 0.725, 0.085])); set(3, head([0.04, 0.725, 0.08])); // left eye
  set(4, head([-0.03, 0.725, 0.08])); set(5, head([-0.035, 0.725, 0.085])); set(6, head([-0.04, 0.725, 0.08])); // right eye
  set(7, head([0.09, 0.72, -0.01])); set(8, head([-0.09, 0.72, -0.01])); // ears
  set(9, head([0.025, 0.665, 0.08])); set(10, head([-0.025, 0.665, 0.08])); // mouth
  const rise = f.shrug;
  for (const [s, shoulder, elbowI, wristI, pinky, index, thumb, sd] of [
    [1, 11, 13, 15, 17, 19, 21, f.L],
    [-1, 12, 14, 16, 18, 20, 22, f.R],
  ] as [number, number, number, number, number, number, number, Side][]) {
    const sh = tor([SIZE.shoulderX * s, SIZE.shoulderY + rise, 0]);
    // upper arm: swing forward about X, then out to the side about Z (for the right side the sign flips)
    const swung = rotX([0, -1, 0], -sd.arm);
    const out = rotZ(swung, sd.armOut * s);
    const u = unit(tor(out));
    const el = addv(sh, scl(u, SIZE.upperArm));
    // forearm: the upper arm direction turned toward `bendTo` by the elbow angle
    const b0 = tor(sd.bendTo);
    const perp = unit(addv(b0, scl(u, -dotv(b0, u))));
    const fore = unit(addv(scl(u, Math.cos(sd.elbow)), scl(perp, Math.sin(sd.elbow))));
    const wr = addv(el, scl(fore, SIZE.foreArm));
    set(shoulder, sh);
    set(elbowI, el);
    set(wristI, wr);
    // hand points on along the forearm: index and pinky a little to either side, thumb toward the body
    const sv: V3 = [s, 0, 0];
    const lat = addv(sv, scl(fore, -dotv(sv, fore)));
    const side = Math.hypot(lat[0], lat[1], lat[2]) > 0.2 ? unit(lat) : ([0, 0, 1] as V3);
    set(pinky, addv(wr, addv(scl(fore, 0.07), scl(side, 0.012))));
    set(index, addv(wr, addv(scl(fore, 0.09), scl(side, -0.012))));
    set(thumb, addv(wr, addv(scl(fore, 0.05), scl(side, -0.03))));
  }
  // hips and legs
  for (const [s, hipI, kneeI, ankleI, heelI, toeI, sd] of [
    [1, 23, 25, 27, 29, 31, f.L],
    [-1, 24, 26, 28, 30, 32, f.R],
  ] as [number, number, number, number, number, number, Side][]) {
    const hp = pel([SIZE.hipX * s, 0, 0]);
    const thighDir = unit(pel(rotZ(rotX([0, -1, 0], -sd.hip), sd.hipOut * s)));
    const kn = addv(hp, scl(thighDir, SIZE.thigh));
    const shinAng = sd.hip - sd.knee;
    const shinDir = unit(pel(rotZ(rotX([0, -1, 0], -shinAng), sd.hipOut * s * 0.5)));
    const an = addv(kn, scl(shinDir, SIZE.shin));
    const footDir = unit(pel([0, Math.sin(sd.foot), Math.cos(sd.foot)]));
    set(hipI, hp);
    set(kneeI, kn);
    set(ankleI, an);
    set(toeI, addv(an, scl(footDir, SIZE.foot)));
    set(heelI, addv(an, addv(scl(footDir, -0.06), [0, -0.04, 0])));
  }
  return P;
}
/** Authored points (character frame) -> stored points (mirror-ready, see the file comment). */
const SWAP: number[] = Array.from({ length: POINTS }, (_, i) => i);
for (const [a, b] of [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]) {
  SWAP[a] = b;
  SWAP[b] = a;
}
/** Exported so tests and tools can build a frame the same way. */
export function toStored(authored: V3[]): V3[] {
  const out: V3[] = new Array(POINTS);
  for (let i = 0; i < POINTS; i++) out[SWAP[i]] = [-authored[i][0], authored[i][1], authored[i][2]];
  return out;
}
/** A figure from joint angles (radians) -> stored points. For tests and tools. */
export function figureToStored(edit: (f: Figure) => void): V3[] {
  const f = neutral();
  edit(f);
  return toStored(figurePoints(f));
}

// ---- curves ----------------------------------------------------------------------------------------------------------

type Key = [number, number];
/** Smooth curve through (position, value) keys (Catmull-Rom). `period` makes it wrap round (keys must cover 0..period). */
function curve(keys: Key[], period?: number): (x: number) => number {
  const n = keys.length;
  return (x0) => {
    let x = x0;
    if (period) x = ((x % period) + period) % period;
    let i = 0;
    if (period) {
      while (i < n - 1 && keys[i + 1][0] <= x) i++;
    } else {
      if (x <= keys[0][0]) return keys[0][1];
      if (x >= keys[n - 1][0]) return keys[n - 1][1];
      while (keys[i + 1][0] <= x) i++;
    }
    const at = (j: number): Key => {
      if (period) {
        const w = ((j % (n - 1)) + (n - 1)) % (n - 1);
        const turns = Math.floor(j / (n - 1));
        return [keys[w][0] + turns * period, keys[w][1]];
      }
      return keys[Math.min(n - 1, Math.max(0, j))];
    };
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const span = p2[0] - p1[0] || 1;
    const t = (x - p1[0]) / span;
    const m1 = ((p2[1] - p0[1]) / ((p2[0] - p0[0]) || 1)) * span;
    const m2 = ((p3[1] - p1[1]) / ((p3[0] - p1[0]) || 1)) * span;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}
const deg = (keys: Key[], period?: number) => {
  const c = curve(keys, period);
  return (x: number) => c(x) * D;
};

// ---- the built-in moves ------------------------------------------------------------------------------------------------

interface Recipe {
  name: string;
  group: string;
  loop: boolean;
  /** Seconds. A looping move's last frame is NOT stored (it equals the first). */
  seconds: number;
  pose(t: number): Figure;
}

/** Gait cycles: phase 0 = the LEFT heel touches down. Values are for the left leg; the right leg is half a cycle later. */
function gait(o: {
  hip: Key[]; knee: Key[]; foot: Key[];
  arm: number; elbow: [number, number]; lean: number; yaw: number; twist: number; armOut: number; roll: number;
}): (phase: number) => Figure {
  const hip = deg(o.hip, 1), knee = deg(o.knee, 1), foot = deg(o.foot, 1);
  return (ph) => {
    const f = neutral();
    for (const [side, p] of [[f.L, ph], [f.R, ph + 0.5]] as [Side, number][]) {
      side.hip = hip(p);
      side.hipOut = 0.04;
      side.knee = knee(p);
      side.foot = foot(p);
      // the arm opposite to the leg: it goes back while the same-side leg is forward
      const swing = -Math.cos(TAU * p);
      side.arm = o.arm * D * swing + 0.05;
      side.armOut = o.armOut * D;
      side.elbow = (o.elbow[0] + (o.elbow[1] - o.elbow[0]) * (0.5 + 0.5 * swing)) * D;
    }
    f.pelvisYaw = -o.yaw * D * Math.cos(TAU * ph);
    f.twist = o.twist * D * Math.cos(TAU * ph);
    f.pelvisRoll = o.roll * D * Math.sin(TAU * ph * 2) * 0.5;
    f.lean = o.lean * D + 0.01 * Math.sin(TAU * 2 * ph);
    f.headYaw = -(f.pelvisYaw + f.twist) * 0.8;
    f.headPitch = -o.lean * D * 0.7;
    return f;
  };
}

const walkPose = gait({
  hip: [[0, 26], [0.2, 15], [0.4, 0], [0.6, -17], [0.75, 4], [0.9, 22], [1, 26]],
  knee: [[0, 5], [0.1, 17], [0.25, 8], [0.45, 7], [0.6, 36], [0.72, 62], [0.85, 36], [0.95, 9], [1, 5]],
  foot: [[0, 10], [0.1, -11], [0.4, -11], [0.55, -38], [0.65, -28], [0.8, -6], [0.95, 8], [1, 10]],
  arm: 24, elbow: [14, 34], lean: 3, yaw: 5, twist: 5, armOut: 7, roll: 2,
});
const runPose = gait({
  hip: [[0, 36], [0.15, 14], [0.35, -20], [0.55, 6], [0.72, 46], [0.88, 52], [1, 36]],
  knee: [[0, 16], [0.1, 40], [0.22, 26], [0.35, 20], [0.55, 100], [0.7, 108], [0.86, 70], [0.95, 32], [1, 16]],
  foot: [[0, 0], [0.1, -14], [0.3, -14], [0.4, -42], [0.55, -32], [0.8, -14], [1, 0]],
  arm: 46, elbow: [78, 108], lean: 11, yaw: 8, twist: 10, armOut: 4, roll: 3,
});

const idlePose = (t: number): Figure => {
  const f = neutral();
  const br = Math.sin((TAU * t) / 4); // breathing, one breath per 4 s
  const sway = Math.sin((TAU * t) / 4 + 0.6);
  f.shrug = 0.006 * br;
  f.lean = (0.8 + 0.9 * br) * D;
  f.pelvisRoll = 1.6 * D * sway;
  f.side = -1.2 * D * sway;
  f.headYaw = 4 * D * Math.sin((TAU * t) / 4 * 0.5 + 1);
  f.headPitch = 1.5 * D * br - 1 * D;
  f.L.knee = (5 + 3 * Math.max(0, sway)) * D;
  f.R.knee = (5 + 3 * Math.max(0, -sway)) * D;
  f.L.hipOut = 0.05; f.R.hipOut = 0.05;
  for (const s of [f.L, f.R]) {
    s.armOut = (11 + 2 * br) * D;
    s.arm = 2 * D * br;
    s.elbow = 12 * D;
  }
  return f;
};

const jumpAngles = {
  // time (s) -> angles (degrees). Crouch, launch, tuck in the air, land and absorb, stand up.
  hip: deg([[0, 4], [0.1, 40], [0.26, 60], [0.36, 6], [0.5, 32], [0.62, 36], [0.74, 14], [0.84, 52], [0.96, 22], [1.1, 4]]),
  knee: deg([[0, 8], [0.1, 70], [0.26, 100], [0.36, 8], [0.5, 54], [0.62, 62], [0.74, 12], [0.84, 88], [0.96, 36], [1.1, 8]]),
  foot: deg([[0, -11], [0.26, 0], [0.36, -48], [0.55, -34], [0.74, -22], [0.84, -4], [1.1, -11]]),
  lean: deg([[0, 1], [0.26, 26], [0.36, 4], [0.55, 12], [0.74, 4], [0.84, 24], [1.1, 1]]),
  // arms: swing back as the legs bend, throw up, drop out to the sides in the air, down again
  arm: deg([[0, 2], [0.12, -30], [0.26, -48], [0.38, 160], [0.55, 110], [0.74, 70], [0.84, 6], [0.96, 20], [1.1, 2]]),
  armOut: deg([[0, 11], [0.26, 6], [0.38, 14], [0.55, 52], [0.74, 38], [0.84, 14], [1.1, 11]]),
  elbow: deg([[0, 12], [0.26, 16], [0.4, 8], [0.55, 26], [0.84, 20], [1.1, 12]]),
};
const jumpPose = (t: number): Figure => {
  const f = neutral();
  const J = jumpAngles;
  f.L.hip = J.hip(t); f.R.hip = J.hip(t) * 0.92;
  f.L.knee = J.knee(t); f.R.knee = J.knee(t) * 0.94;
  f.L.foot = J.foot(t); f.R.foot = J.foot(t);
  f.L.hipOut = 0.08; f.R.hipOut = 0.08;
  f.lean = J.lean(t);
  f.headPitch = -J.lean(t) * 0.8;
  for (const s of [f.L, f.R]) {
    s.arm = J.arm(t); s.armOut = J.armOut(t); s.elbow = J.elbow(t);
  }
  return f;
};

const fallPose = (t: number): Figure => {
  const f = neutral();
  const w = Math.sin((TAU * t) / 1.2);
  f.lean = 6 * D + 3 * D * w;
  f.pelvisRoll = 2 * D * w;
  f.headPitch = -8 * D;
  f.L.hip = (34 + 8 * w) * D; f.R.hip = (6 - 8 * w) * D;
  f.L.knee = (46 - 6 * w) * D; f.R.knee = (30 + 6 * w) * D;
  f.L.foot = -0.7; f.R.foot = -0.6;
  f.L.hipOut = 0.1; f.R.hipOut = 0.14;
  f.L.arm = (150 + 10 * w) * D; f.R.arm = (140 - 10 * w) * D;
  f.L.armOut = (40 + 6 * w) * D; f.R.armOut = (46 - 6 * w) * D;
  f.L.elbow = (28 + 8 * w) * D; f.R.elbow = (34 - 8 * w) * D;
  return f;
};

const wavePose = (t: number): Figure => {
  const f = idlePose(t);
  const c = Math.sin(TAU * 2 * t); // two waves a second
  const ramp = Math.min(1, t / 0.35); // the arm comes up in the first third of a second ...
  const ease = ramp * ramp * (3 - 2 * ramp);
  f.R.armOut = (12 + 82 * ease) * D;
  f.R.arm = 6 * D * ease;
  f.R.bendTo = unit([0, 1, 0.12]);
  f.R.elbow = (14 * (1 - ease) + (88 + 22 * c) * ease) * D;
  f.headYaw = -6 * D * ease;
  f.side = f.side + 3 * D * ease;
  return f;
};

const dancePose = (t: number): Figure => {
  const f = neutral();
  const beat = TAU * t; // one sway a second, a knee bend every half second (120 bpm); the whole dance repeats every 2 s
  const bounce = 0.5 - 0.5 * Math.cos(beat * 2);
  const sway = Math.sin(beat);
  f.pelvisRoll = 6 * D * sway;
  f.pelvisYaw = 10 * D * sway;
  f.twist = -14 * D * sway;
  f.side = -7 * D * sway;
  f.lean = (4 + 3 * bounce) * D;
  f.headYaw = 10 * D * sway;
  f.headPitch = (3 - 6 * bounce) * D;
  f.L.knee = (14 + 26 * bounce + 8 * Math.max(0, sway)) * D;
  f.R.knee = (14 + 26 * bounce + 8 * Math.max(0, -sway)) * D;
  f.L.hip = (8 * bounce + 8 * Math.max(0, sway)) * D;
  f.R.hip = (8 * bounce + 8 * Math.max(0, -sway)) * D;
  f.L.hipOut = 0.09 + 0.05 * sway; f.R.hipOut = 0.09 - 0.05 * sway;
  // arms pump up and down in turn, elbows bent
  f.L.arm = (80 + 62 * Math.sin(beat + 0.4)) * D;
  f.R.arm = (80 - 62 * Math.sin(beat + 0.4)) * D;
  f.L.armOut = (34 + 10 * Math.cos(beat * 2)) * D;
  f.R.armOut = (34 + 10 * Math.cos(beat * 2)) * D;
  f.L.elbow = (70 + 24 * Math.cos(beat + 0.4)) * D;
  f.R.elbow = (70 - 24 * Math.cos(beat + 0.4)) * D;
  return f;
};

const RECIPES: Record<string, Recipe> = {
  idle: { name: 'Stand still', group: 'Standing', loop: true, seconds: 4, pose: idlePose },
  walk: { name: 'Walk', group: 'Moving', loop: true, seconds: 1.1, pose: (t) => walkPose(t / 1.1) },
  run: { name: 'Run', group: 'Moving', loop: true, seconds: 0.72, pose: (t) => runPose(t / 0.72) },
  jump: { name: 'Jump', group: 'In the air', loop: false, seconds: 1.1, pose: jumpPose },
  fall: { name: 'Fall', group: 'In the air', loop: true, seconds: 1.2, pose: fallPose },
  wave: { name: 'Wave hello', group: 'Gestures', loop: true, seconds: 2, pose: wavePose },
  dance: { name: 'Dance', group: 'Gestures', loop: true, seconds: 2, pose: dancePose },
};

/** Every move the library has, in menu order (built-in ones now; a converted pack would add its entries here). */
export const CLIP_LIST: ClipInfo[] = Object.entries(RECIPES).map(([id, r]) => ({ id, name: r.name, group: r.group, loop: r.loop }));

// ---- clips ---------------------------------------------------------------------------------------------------------------

function bake(id: string, r: Recipe): AnimClip {
  const frames = Math.round(r.seconds * FPS) + (r.loop ? 0 : 1);
  const points = new Float32Array(frames * POINTS * 3);
  for (let fr = 0; fr < frames; fr++) {
    const stored = toStored(figurePoints(r.pose(fr / FPS)));
    for (let i = 0; i < POINTS; i++) points.set(stored[i], (fr * POINTS + i) * 3);
  }
  return { id, name: r.name, group: r.group, loop: r.loop, fps: FPS, frames, points };
}

const cache = new Map<string, Promise<AnimClip>>();
const done = new Map<string, AnimClip>();

/**
 * STUB for the converted pack (see the file comment): fetch `animations/library.json` and `animations/library.bin` once, slice the
 * clip out of the binary, return it. Not built; there is no data file yet.
 */
async function loadExternalClip(id: string): Promise<AnimClip> {
  throw new Error(`There is no move called "${id}" in the library.`);
}

/** One move by id (made once, then kept). Rejects for an id that is not in the library. */
export function loadClip(id: string): Promise<AnimClip> {
  let p = cache.get(id);
  if (!p) {
    const r = RECIPES[id];
    p = r ? Promise.resolve(bake(id, r)) : loadExternalClip(id);
    cache.set(id, p);
    p.then((c) => done.set(id, c), () => cache.delete(id));
  }
  return p;
}

/** The move when it is already made (every built-in move is, after its first use), else null. */
export function clipNow(id: string): AnimClip | null {
  if (!done.has(id) && RECIPES[id]) done.set(id, bake(id, RECIPES[id]));
  return done.get(id) ?? null;
}

/** How long one play of the move lasts, in seconds. */
export const clipSeconds = (c: AnimClip): number => (c.loop ? c.frames : Math.max(1, c.frames - 1)) / c.fps;

// ---- playing ---------------------------------------------------------------------------------------------------------------

/** Plausible picture position of a world point: the hip centre at the middle, about 0.4 of the picture per metre. */
const imageOf = (x: number, y: number): [number, number] => [0.5 + 0.4 * x, 0.55 - 0.4 * y];

/**
 * The person at `seconds` into the move (linear between frames). A looping move wraps round; a one-shot holds its last frame.
 * `opts.loop` overrides the move's own setting.
 */
export function samplePerson(clip: AnimClip, seconds: number, opts: { loop?: boolean } = {}): BodyPerson {
  const loop = opts.loop ?? clip.loop;
  const n = clip.frames;
  let pos = Math.max(0, seconds) * clip.fps;
  let i0: number, i1: number, f: number;
  if (loop) {
    pos = ((pos % n) + n) % n;
    i0 = Math.floor(pos);
    f = pos - i0;
    i1 = (i0 + 1) % n;
  } else {
    pos = Math.min(pos, n - 1);
    i0 = Math.floor(pos);
    f = pos - i0;
    i1 = Math.min(n - 1, i0 + 1);
  }
  const world: [number, number, number][] = [];
  const image: [number, number][] = [];
  const visibility: number[] = [];
  for (let i = 0; i < POINTS; i++) {
    const a = (i0 * POINTS + i) * 3, b = (i1 * POINTS + i) * 3;
    const x = clip.points[a] + (clip.points[b] - clip.points[a]) * f;
    const y = clip.points[a + 1] + (clip.points[b + 1] - clip.points[a + 1]) * f;
    const z = clip.points[a + 2] + (clip.points[b + 2] - clip.points[a + 2]) * f;
    world.push([x, y, z]);
    image.push(imageOf(x, y));
    const va = clip.visibility ? clip.visibility[i0 * POINTS + i] : 1, vb = clip.visibility ? clip.visibility[i1 * POINTS + i] : 1;
    visibility.push(va + (vb - va) * f);
  }
  return { world, image, visibility, score: 1 };
}

/** Blend two people: t = 0 is `a`, 1 is `b`. */
export function mixPeople(a: BodyPerson, b: BodyPerson, t: number): BodyPerson {
  const k = Math.min(1, Math.max(0, t));
  if (k === 0) return a;
  if (k === 1) return b;
  return {
    world: a.world.map((p, i) => [p[0] + (b.world[i][0] - p[0]) * k, p[1] + (b.world[i][1] - p[1]) * k, p[2] + (b.world[i][2] - p[2]) * k] as [number, number, number]),
    image: a.image.map((p, i) => [p[0] + (b.image[i][0] - p[0]) * k, p[1] + (b.image[i][1] - p[1]) * k] as [number, number]),
    visibility: a.visibility.map((v, i) => v + (b.visibility[i] - v) * k),
    score: a.score + (b.score - a.score) * k,
  };
}

/** A body pose value holding one person. */
export const bodyOf = (person: BodyPerson) => ({ kind: 'body' as const, people: [person] });
