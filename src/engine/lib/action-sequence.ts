/**
 * Action Sequence (pure): a text list of what a person does and when ("0 walk", "9.5 idle", "12 kneel-down" ...) -> the body pose at
 * any moment. Everything is worked out from the time (and the distance walked), never from the frame before, so scrubbing and export agree.
 *
 * THE WALK is made here, not taken from a clip: each foot is put down on a spot and stays there while the hips pass over it (two-bone
 * reaching), so it never slides, whatever the speed of the Motion. `hurt` makes the steps short and uneven, limping on one leg.
 */
import { clipSeconds, figureToStored, samplePerson, stridePhase, toStored, type AnimClip } from './anim-library';
import { add, blendBones, len, mul, reach, sub, turn, unit, mix, type P3, type Points } from './body-bones';
import { groundLift, type Floor } from './body-ground';
import { mulberry32 } from './prng';
import type { BodyPerson } from '../types';

export interface Action {
  at: number;
  move: string;
  blend: number;
  speed: number;
}

export interface SequenceSettings {
  actions: Action[];
  hurt: number;
  hand: 'none' | 'belly' | 'side' | 'chest';
  handSide: 'left' | 'right';
  /** The person's height in metres: the walk's steps are as long as that person's. */
  height: number;
  seed: number;
  /** The slope of the ground where the person kneels and lies, degrees: forward = rising ahead, side = rising to the person's left. */
  slopeForward?: number;
  slopeSide?: number;
}

/** The height of the figure everything is authored on (the mannequin). */
export const FIGURE_HEIGHT = 1.75;
export const DEFAULT_BLEND = 0.4;
/** Walking pace without a Motion, metres a second. */
const PACE = 1.1;

/** The text: one action a line, `when move [blend=0.4] [speed=0.8]`. A readable message about the first line that cannot be read. */
export function parseActions(text: string, moves: readonly string[]): Action[] | string {
  const out: Action[] = [];
  for (const [n, raw] of String(text ?? '').split(/[\n;]/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [when, move, ...rest] = line.split(/\s+/);
    const at = Number(when.replace(/s$/, ''));
    const bad = (why: string) => `Line ${n + 1} "${line}": ${why}`;
    if (!Number.isFinite(at) || at < 0 || !move) return bad('write seconds, then a move, like "9.5 idle".');
    if (!moves.includes(move)) return bad(`there is no move "${move}". Try walk, idle, kneel-down, kneel, fall-side, lie-side.`);
    const a: Action = { at, move, blend: DEFAULT_BLEND, speed: 1 };
    for (const word of rest) {
      const m = /^(blend|speed)=([0-9.]+)$/.exec(word);
      if (!m || !Number.isFinite(Number(m[2]))) return bad(`"${word}" should be blend=0.4 or speed=0.8.`);
      a[m[1] as 'blend' | 'speed'] = Number(m[2]);
    }
    out.push(a);
  }
  if (!out.length) return 'Write at least one action, like "0 walk".';
  return out.sort((a, b) => a.at - b.at);
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const D = Math.PI / 180;

/** Stored (mirror-ready) points <-> the character's own frame: the same swap both ways. */
const flip = (points: ArrayLike<ArrayLike<number>>): Points => toStored(Array.from(points as P3[], (p) => [p[0], p[1], p[2]] as P3));

interface Pose {
  p: Points;
  /** Where the hips are over the ground, [left, forward]. */
  shift: [number, number];
  /** Lift of its own (a jump); null = stands on the ground. */
  lift: number | null;
  /** 0 standing .. 1 down on the ground (the hand lets go, the body leans with a slope). */
  down: number;
}

const fromPerson = (person: BodyPerson, down: number, own: boolean): Pose => ({
  p: flip(person.world),
  shift: person.hipsShift ? [-person.hipsShift[0], person.hipsShift[1]] : [0, 0],
  lift: own ? (person.hipsLift ?? 0) : null,
  down,
});

const stand = (seconds: number): Points =>
  flip(
    figureToStored((f) => {
      const br = Math.sin((Math.PI * 2 * seconds) / 4);
      f.shrug = 0.006 * br;
      f.lean = (1 + br) * D;
      f.headPitch = 2 * D * br;
      for (const s of [f.L, f.R]) {
        s.armOut = (11 + 2 * br) * D;
        s.elbow = 14 * D;
        s.knee = 6 * D;
        s.hipOut = 0.06;
        s.foot = FLAT;
      }
    }),
  );

const ANKLE = 0.09;
const LEG = 0.828; // thigh + shin, a hair short of straight
const FOOT = 0.2; // the pose's ankle-to-toe points (only their direction drives the foot)
// the mannequin's own foot: how far the toe joint is from the ankle, and how it points down to it standing flat
const TOE = 0.13;
const FLAT = -Math.atan2(0.05, 0.12);

interface Gait {
  cycle: number;
  /** Per foot [left, right]: the share of the cycle it is on the ground, and when (share of the cycle) it lands. */
  duty: [number, number];
  lands: [number, number];
  /** 0 = left, 1 = right: the leg that limps. */
  bad: 0 | 1;
}

function gaitOf(s: SequenceSettings): Gait {
  const h = s.hurt;
  const bad = s.handSide === 'left' ? 0 : 1;
  const duty: [number, number] = [0.6, 0.6];
  const lands: [number, number] = [0, 0.5];
  // the hurt leg is on the ground for less time, and the step onto it is the shorter one
  duty[bad] = 0.6 - 0.02 * h;
  duty[1 - bad] = 0.6 + 0.13 * h;
  lands[bad] = bad === 0 ? 0 + 0.09 * h : 0.5 - 0.09 * h;
  return { cycle: 1.3 * (1 - 0.38 * h), duty, lands, bad: bad as 0 | 1 };
}

/** One foot `s` metres into the walk: how far ahead of the hips its ankle is, how high, the foot's pitch, and whether it is planted. */
function footAt(g: Gait, i: 0 | 1, s: number, hurt: number): { z: number; y: number; pitch: number; planted: boolean; swing: number } {
  const c = g.cycle, duty = g.duty[i];
  const u = (((s / c - g.lands[i]) % 1) + 1) % 1; // 0 = just landed
  const lead = duty * c * 0.46;
  const OFF = FLAT - (i === g.bad ? 0.38 * (1 - 0.5 * hurt) : 0.55); // the heel's rise as the foot is about to leave
  /** Heel-off turns the foot about its toe, which stays where it is. */
  const rolled = (k: number) => {
    const pitch = FLAT + (OFF - FLAT) * k;
    return { z: TOE * (Math.cos(FLAT) - Math.cos(pitch)), y: TOE * (Math.sin(FLAT) - Math.sin(pitch)), pitch };
  };
  if (u < duty) {
    const r = rolled(smooth((u / duty - 0.6) / 0.4));
    return { z: lead - u * c + r.z, y: ANKLE + r.y, pitch: r.pitch, planted: true, swing: 0 };
  }
  const v = (u - duty) / (1 - duty);
  const from = rolled(1);
  const start = lead - duty * c + from.z;
  const ease = v * v * (3 - 2 * v);
  // over the ground it leaves and lands gently (it moves a whole cycle); seen from the hips, which go on meanwhile, it comes forward
  const z = start + (c - from.z) * ease - (1 - duty) * c * v;
  const clear = (i === g.bad ? 0.075 - 0.02 * hurt : 0.085) * Math.sin(Math.PI * v);
  const pitch = v < 0.6 ? from.pitch + (-0.1 - from.pitch) * smooth(v / 0.6) : -0.1 + (FLAT + 0.1) * smooth((v - 0.6) / 0.4);
  return { z, y: ANKLE + from.y * (1 - smooth(v)) + Math.max(0, clear), pitch, planted: false, swing: v };
}

/** A stumble now and then when hurt: 0..1, by the stride number. */
function stumble(s: SequenceSettings, g: Gait, dist: number): number {
  if (!(s.hurt > 0.25)) return 0;
  const x = dist / g.cycle;
  const k = Math.floor(x);
  if (k < 1 || mulberry32((Math.round(s.seed) * 7919 + k) >>> 0)() > 0.22 * s.hurt) return 0;
  return Math.sin(Math.PI * (x - k)) ** 2 * s.hurt;
}

/** The torso bent forward and toward the hurt side, the head down: the upper body turned about the hips. */
function bent(p: Points, s: SequenceSettings, more: number): Points {
  const h = s.hurt;
  if (!h && !more) return p;
  const toBad = s.handSide === 'left' ? 1 : -1;
  const out = p.slice() as Points;
  const hips: P3 = [0, 0.03, 0];
  for (let i = 0; i <= 22; i++) {
    let v = sub(p[i], hips);
    v = turn(v, [1, 0, 0], (17 * h + more) * D); // forward
    v = turn(v, [0, 0, 1], -7 * h * toBad * D); // sideways, toward the hurt side
    out[i] = add(hips, v);
  }
  const neck = mix(out[11], out[12], 0.5);
  for (let i = 0; i <= 10; i++) out[i] = add(neck, turn(sub(out[i], neck), [1, 0, 0], 10 * h * D));
  return out;
}

/** The walk `dist` metres in. `slope` = how much the ground rises per metre ahead. */
function walkPose(s: SequenceSettings, clip: AnimClip, dist: number, slope: number): Pose {
  const g = gaitOf(s);
  const phase = (((dist / g.cycle) % 1) + 1) % 1;
  // the arms, torso and head of the walk clip, in step: the left foot lands at 0
  const upper = flip(samplePerson(clip, (((phase + stridePhase(clip)) % 1) + 1) % 1 * clipSeconds(clip)).world);
  const legsFrom = blendBones(upper, upper, 0);
  const feet = [footAt(g, 0, dist, s.hurt), footAt(g, 1, dist, s.hurt)];
  const trip = stumble(s, g, dist);
  // the hips ride as high as the planted legs allow
  let hip = 0.905 - 0.03 * s.hurt;
  for (const f of feet) {
    if (!f.planted) continue;
    const dy = Math.sqrt(Math.max(0.05, LEG * LEG - f.z * f.z));
    const want = f.y + slope * f.z + dy;
    hip += (want - hip) * clamp01((hip - want) / 0.02 + 0.5); // a soft minimum: no kink at the change of legs
    hip = Math.min(hip, want + 0.004);
  }
  const overBad = feet[g.bad].planted && !feet[1 - g.bad].planted ? Math.sin(Math.PI * clamp01(((((dist / g.cycle - g.lands[g.bad]) % 1) + 1) % 1) / g.duty[g.bad])) : 0;
  hip -= 0.035 * s.hurt * overBad + 0.05 * trip;
  const sway = 0.022 * Math.sin(2 * Math.PI * (phase + 0.1)) * (1 + s.hurt);
  const p = bent(legsFrom, s, 9 * s.hurt * overBad + 14 * trip).slice() as Points;
  for (const i of [0, 1] as const) {
    const side = i === 0 ? 1 : -1;
    const f = feet[i];
    const hp: P3 = [0.085 * side, 0, 0];
    const ankle: P3 = [0.09 * side - sway, f.y + slope * f.z - hip, f.z];
    const { joint, end } = reach(hp, ankle, 0.42, 0.41, [0.05 * side, 0, 1]);
    const dir: P3 = unit([0.08 * side, Math.sin(f.pitch), Math.cos(f.pitch)]);
    p[23 + i] = hp;
    p[25 + i] = joint;
    p[27 + i] = end;
    p[31 + i] = add(end, mul(dir, FOOT));
    p[29 + i] = add(end, add(mul(dir, -0.06), [0, -0.04, 0]));
  }
  return { p, shift: [sway, 0], lift: null, down: 0 };
}

/** How far a looping move carries its planted foot back in one play, metres (so it can be driven by distance walked). */
const strides = new WeakMap<AnimClip, number>();
export function strideLength(clip: AnimClip): number {
  let d = strides.get(clip);
  if (d !== undefined) return d;
  const n = 64;
  const feet = Array.from({ length: n + 1 }, (_, i) => blendBones(flip(samplePerson(clip, ((i % n) / n) * clipSeconds(clip), { loop: true }).world), flip(samplePerson(clip, ((i % n) / n) * clipSeconds(clip), { loop: true }).world), 0));
  d = 0;
  for (let i = 0; i < n; i++) {
    const low = feet[i][27][1] < feet[i][28][1] ? 27 : 28;
    d += Math.max(0, feet[i][low][2] - feet[i + 1][low][2]);
  }
  d = Math.max(0.3, d);
  strides.set(clip, d);
  return d;
}

/** Moves that travel: their cycle follows the distance walked. */
export const TRAVEL_MOVES = ['walk-formal', 'run', 'sprint', 'crouch-walk'];
/** Moves done on one spot of ground: they stand on the slope there (slopeForward, slopeSide). */
const RESTING = ['kneel-down', 'kneel', 'fall-side', 'lie-side'];
const DOWN: Record<string, (t: number) => number> = { 'fall-side': (t) => smooth((t - 0.1) / 0.7), 'lie-side': () => 1 };

export interface Walked {
  /** Metres walked at this moment; null = walk in place at the usual pace. */
  distance: number | null;
  /** Rise of the ground per metre ahead, where it walks. */
  slope?: number;
}

/** The body at `seconds`. `clips` holds every move the actions name, and 'walk'. */
export function sequencePose(s: SequenceSettings, clips: ReadonlyMap<string, AnimClip>, seconds: number, walked: Walked): BodyPerson {
  const metres = walked.distance === null ? null : walked.distance * (FIGURE_HEIGHT / Math.max(0.3, s.height));
  const sample = (a: Action): Pose => {
    const t = Math.max(0, seconds - a.at);
    if (a.move === 'walk') {
      const d = metres ?? seconds * PACE * a.speed;
      const base = walkPose(s, clips.get('walk')!, d, walked.slope ?? 0);
      return base;
    }
    if (a.move === 'idle') {
      const p = stand(t * a.speed);
      return { p: bent(p, s, 0), shift: [0, 0], lift: null, down: 0 };
    }
    const clip = clips.get(a.move)!;
    if (TRAVEL_MOVES.includes(a.move)) {
      const stride = strideLength(clip);
      const d = metres ?? seconds * (stride / clipSeconds(clip)) * a.speed;
      return fromPerson(samplePerson(clip, (((d / stride) % 1) + 1) % 1 * clipSeconds(clip)), 0, false);
    }
    const ownHeight = !['kneel-down', 'kneel', 'fall-side', 'lie-side', 'wave'].includes(a.move);
    return fromPerson(samplePerson(clip, t * a.speed), DOWN[a.move]?.(t * a.speed) ?? 0, ownHeight);
  };
  let i = 0;
  while (i + 1 < s.actions.length && s.actions[i + 1].at <= seconds) i++;
  const cur = s.actions[i];
  let pose = sample(cur);
  const k = i > 0 && cur.blend > 0 ? smooth((seconds - cur.at) / cur.blend) : 1;
  if (k < 1) {
    const before = sample(s.actions[i - 1]);
    pose = {
      p: blendBones(before.p, pose.p, k),
      shift: [before.shift[0] + (pose.shift[0] - before.shift[0]) * k, before.shift[1] + (pose.shift[1] - before.shift[1]) * k],
      lift: before.lift === null && pose.lift === null ? null : (before.lift ?? 0) + ((pose.lift ?? 0) - (before.lift ?? 0)) * k,
      down: before.down + (pose.down - before.down) * k,
    };
  } else pose = { ...pose, p: blendBones(pose.p, pose.p, 0) };
  const rests = (a: Action) => (RESTING.includes(a.move) ? 1 : 0);
  const rest = k < 1 ? rests(s.actions[i - 1]) + (rests(cur) - rests(s.actions[i - 1])) * k : rests(cur);

  if (s.hand !== 'none') pose = { ...pose, p: handOn(pose.p, s.hand, s.handSide, 1 - smooth(pose.down * 1.4)) };

  // the ground under it: the walk's own slope on the way, the end spot's once it kneels; lying, the body leans with it
  const forward = Math.tan((s.slopeForward ?? 0) * D), across = Math.tan((s.slopeSide ?? 0) * D);
  const walking = walked.slope ?? 0;
  const floor: Floor = { side: across * rest, forward: walking + (forward - walking) * rest };
  if (pose.down > 0 && (forward || across)) {
    const down = pose.down;
    pose = { ...pose, p: pose.p.map((v) => turn(turn(v, [1, 0, 0], -Math.atan(forward) * down), [0, 0, 1], Math.atan(across) * down)) };
  }
  const stored = toStored(pose.p);
  const lift = pose.lift ?? groundLift(stored, floor, pose.shift);
  return {
    world: stored,
    image: stored.map((p) => [0.5 + 0.4 * p[0], 0.55 - 0.4 * p[1]] as [number, number]),
    visibility: stored.map(() => 1),
    score: 1,
    hipsLift: lift,
    hipsShift: [-pose.shift[0], pose.shift[1]],
  };
}

/** Where on the body the palm rests, in the torso's own axes: [toward the hurt side, up the spine, out of the front]. */
const SPOTS: Record<'belly' | 'side' | 'chest', P3> = { belly: [0.05, 0.14, 0.115], side: [0.135, 0.15, 0.035], chest: [0.05, 0.36, 0.135] };

/** The arm reaches so that the hand lies on the body (`k` 0..1 fades it in). */
export function handOn(p: Points, where: 'belly' | 'side' | 'chest', which: 'left' | 'right', k: number): Points {
  if (!(k > 0)) return p;
  const s = which === 'left' ? 1 : -1;
  const [sh, el, wr] = which === 'left' ? [11, 13, 15] : [12, 14, 16];
  const hips = mix(p[23], p[24], 0.5);
  const chest = mix(p[11], p[12], 0.5);
  const up = unit(sub(chest, hips));
  let across = sub(p[11], p[12]);
  across = unit(sub(across, mul(up, across[0] * up[0] + across[1] * up[1] + across[2] * up[2])));
  const front: P3 = unit([across[1] * up[2] - across[2] * up[1], across[2] * up[0] - across[0] * up[2], across[0] * up[1] - across[1] * up[0]]);
  const at = (v: P3): P3 => add(hips, add(mul(across, v[0] * s), add(mul(up, v[1]), mul(front, v[2]))));
  const spot = SPOTS[where];
  // the hand points across the body and a little down; its middle lies on the spot
  const hand: P3 = unit(add(mul(across, -s), add(mul(up, -0.25), mul(front, where === 'side' ? 0.5 : -0.05))));
  const wrist = sub(at(spot), mul(hand, 0.055));
  const pole = add(mul(across, s), add(mul(front, -0.55), mul(up, -0.15)));
  const got = reach(p[sh], wrist, 0.29, 0.26, pole);
  const q = p.slice() as Points;
  q[el] = got.joint;
  q[wr] = got.end;
  const flat: P3 = unit(add(mul(up, 1), mul(across, 0.15 * s)));
  const [pinky, index, thumb] = which === 'left' ? [17, 19, 21] : [18, 20, 22];
  q[pinky] = add(got.end, add(mul(hand, 0.07), mul(flat, -0.012)));
  q[index] = add(got.end, add(mul(hand, 0.09), mul(flat, 0.012)));
  q[thumb] = add(got.end, add(mul(hand, 0.05), mul(flat, 0.03)));
  return len(sub(q[wr], p[wr])) && k < 1 ? blendBones(p, q, k) : q;
}
