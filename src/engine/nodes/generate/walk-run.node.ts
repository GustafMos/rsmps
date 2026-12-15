import { defineNode } from '../../define';
import { CLIP_LIST, bodyOf, loadClip, mixPeople, samplePerson, clipSeconds, stridePhase, type AnimClip } from '../../lib/anim-library';
import type { BodyPerson } from '../../types';

const MOVES = CLIP_LIST.map((c) => ({ value: c.id, label: c.name, group: c.group }));
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/** What the node keeps between frames so the legs never jump: how far through the stride it is, and the jump/landing clocks. */
interface WalkState {
  /** 0..1 position in one walk or run cycle. */
  phase: number;
  /** Seconds since the feet left the ground (null while on the ground). */
  air: number | null;
  /** Seconds since the last landing (null when not landing). */
  land: number | null;
}

const JUMP_FROM = 0.1; // seconds into the take-off move where the feet are about to leave the ground (the crouch before is skipped)
const JUMP_BLEND = 0.1; // seconds to ease from the ground pose into the take-off
const LAND_BLEND = 0.12; // seconds to ease from the air pose into the landing
const LAND_TIME = 0.55; // seconds of the landing move that play before it hands over to the ground pose

export default defineNode({
  id: 'walk-run',
  title: 'Locomotion',
  category: 'generate',
  keepsState: true,
  description:
    'Picks the right move for a character from how fast it moves: standing still, walking, running, and jumping or falling when it is in the air. Wire a Motion in (for example from a Walker) and wire Body pose into a 3D Character.',
  keywords: ['walk', 'run', 'idle', 'jump', 'fall', 'locomotion', 'character', 'animation', 'game', 'speed', 'motion', 'walker', 'blend', 'Walk and Run'],
  guide: {
    does: 'Makes a 3D Character stand, walk, run, jump and fall by itself, by looking at how fast the thing it follows is moving.',
    steps: [
      'Wire a Motion into "Motion", for example from a Walker (without it the character just stands), and wire this node\'s "Body pose" into a 3D Character\'s "Body pose".',
      'Still: it stands. About "Walk speed": it walks. About "Run speed": it runs. In between it blends, and the feet follow the speed.',
      'When the Motion says the character left the ground, it jumps, stays in the air pose and then lands. Above "Run speed" the run turns into a sprint.',
      'Feet slide when your Walker moves faster or slower than "Walk speed" and "Run speed". Set them to the speeds your Walker really has.',
    ],
    needs: [{ input: 'motion', hint: 'A Motion with speed, for example from a Walker.' }],
    seeAlso: ['character-3d', 'animation'],
  },
  inputs: { motion: { type: 'motion', label: 'Motion', hint: 'How the character moves, for example from a Walker.' } },
  outputs: { body: { type: 'body', label: 'Body pose', hint: 'Wire into a 3D Character\'s Body pose.' } },
  params: {
    walkSpeed: { type: 'number', default: 1.6, min: 0.1, max: 20, step: 0.05, label: 'Walk speed', hint: 'How fast the character moves, in scene units per second, when it should walk at the normal pace.' },
    runSpeed: { type: 'number', default: 4.5, min: 0.2, max: 40, step: 0.05, label: 'Run speed', hint: 'How fast it moves when it should run (jog) at the normal pace.' },
    sprintSpeed: { advanced: true, type: 'number', default: 8, min: 0.3, max: 60, step: 0.05, label: 'Sprint speed', group: 'Moves', hint: 'Faster than "Run speed" the run turns into a sprint, fully at this speed.' },
    idleMove: { advanced: true, type: 'enum', default: 'idle', label: 'Standing', options: MOVES, group: 'Moves' },
    walkMove: { advanced: true, type: 'enum', default: 'walk', label: 'Walking', options: MOVES, group: 'Moves' },
    runMove: { advanced: true, type: 'enum', default: 'run', label: 'Running', options: MOVES, group: 'Moves' },
    sprintMove: { advanced: true, type: 'enum', default: 'sprint', label: 'Sprinting', options: MOVES, group: 'Moves' },
    jumpMove: { advanced: true, type: 'enum', default: 'jump', label: 'Jumping', options: MOVES, group: 'Moves' },
    fallMove: { advanced: true, type: 'enum', default: 'fall', label: 'In the air', options: MOVES, group: 'Moves' },
    landMove: { advanced: true, type: 'enum', default: 'jump-land', label: 'Landing', options: MOVES, group: 'Moves' },
  },
  defaultPins: [],
  summary: (p, wired) => (wired?.has('motion') ? `Stands, walks (${p.walkSpeed}) and runs (${p.runSpeed}) by speed` : 'Standing still: wire a Motion (e.g. from a Walker)'),
  async render(ctx) {
    const p = ctx.params;
    const [idle, walk, run, sprint, jump, fall, land] = await Promise.all([p.idleMove, p.walkMove, p.runMove, p.sprintMove, p.jumpMove, p.fallMove, p.landMove].map((id) => loadClip(id)));
    const sec = ctx.time.seconds;
    const motion = ctx.in.motion ?? null;
    const standing = samplePerson(idle, sec);
    if (!motion) return { body: bodyOf(standing), state: { phase: 0, air: null, land: null } satisfies WalkState };

    const last = ctx.lastState<WalkState>();
    const dt = last ? Math.min(0.1, Math.max(0, (ctx.time.frame - last.frame) / ctx.time.fps)) : 0;
    const prev: WalkState = last?.state ?? { phase: 0, air: null, land: null };
    const speed = motion.vel ? Math.hypot(motion.vel[0], motion.vel[2]) : 0;
    const grounded = motion.grounded !== false;
    const wSpeed = Math.max(0.01, p.walkSpeed);
    const rSpeed = Math.max(wSpeed + 0.01, p.runSpeed);
    const sSpeed = Math.max(rSpeed + 0.01, p.sprintSpeed);

    // ground: stand -> walk -> run -> sprint by speed. One shared stride phase (0 = the left foot furthest forward in every move), so
    // changing gait keeps the same foot forward.
    const toWalk = smooth(speed / (0.6 * wSpeed)); // 0 standing .. 1 walking
    const toRun = smooth((speed - wSpeed) / (rSpeed - wSpeed)); // 0 walking .. 1 running
    const toSprint = smooth((speed - rSpeed) / (sSpeed - rSpeed)); // 0 running .. 1 sprinting
    const walkRate = (speed / wSpeed) / cycle(walk); // cycles per second that keeps the feet from sliding at walk pace
    const runRate = (speed / rSpeed) / cycle(run);
    const sprintRate = (speed / sSpeed) / cycle(sprint);
    const rate = Math.max(0.3 * (1 / cycle(walk)) * toWalk, walkRate + (runRate - walkRate) * toRun + (sprintRate - runRate) * toSprint);
    const phase = (((prev.phase + rate * dt) % 1) + 1) % 1;
    const at = (c: AnimClip) => samplePerson(c, ((((phase + stridePhase(c)) % 1) + 1) % 1) * clipSeconds(c));
    let ground: BodyPerson = mixPeople(standing, mixPeople(mixPeople(at(walk), at(run), toRun), at(sprint), toSprint), toWalk);

    // air: the take-off move from just before the feet leave the ground; it hands over to the in-the-air move; on landing the landing
    // move plays and eases out into the ground pose.
    let air: number | null = null;
    let landing: number | null = null;
    if (!grounded) {
      air = (prev.air ?? 0) + dt;
      const jd = clipSeconds(jump);
      const takeOff = samplePerson(jump, JUMP_FROM + air, { loop: false });
      const inAir = samplePerson(fall, air);
      const toFall = smooth((JUMP_FROM + air - (jd - 0.3)) / 0.3);
      const body = mixPeople(mixPeople(ground, takeOff, smooth(air / JUMP_BLEND)), inAir, toFall);
      return { body: bodyOf(body), state: { phase, air, land: null } satisfies WalkState };
    }
    if (prev.air !== null) landing = 0;
    else if (prev.land !== null) landing = prev.land + dt;
    if (landing !== null && landing < LAND_TIME) {
      const touch = mixPeople(samplePerson(fall, prev.air ?? 0), samplePerson(land, landing, { loop: false }), smooth(landing / LAND_BLEND));
      ground = mixPeople(touch, ground, smooth((landing - 0.25 * LAND_TIME) / (0.75 * LAND_TIME)));
    } else landing = null;
    return { body: bodyOf(ground), state: { phase, air, land: landing } satisfies WalkState };
  },
});

/** Seconds of one full stride cycle of a move. */
const cycle = (c: AnimClip): number => Math.max(0.2, clipSeconds(c));
