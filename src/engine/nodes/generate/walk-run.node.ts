import { defineNode } from '../../define';
import { CLIP_LIST, bodyOf, loadClip, mixPeople, samplePerson, clipSeconds, type AnimClip } from '../../lib/anim-library';
import type { BodyPerson } from '../../types';

const MOVES = CLIP_LIST.map((c) => ({ value: c.id, label: c.name }));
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

const AIR_LAUNCH = 0.3; // where in the jump move the feet leave the ground (fraction of the move)
const AIR_PEAK = 0.6; // and where the tucked pose in the air is
const LAND_FROM = 0.7; // the landing part of the move starts here

export default defineNode({
  id: 'walk-run',
  title: 'Walk and Run',
  category: 'generate',
  keepsState: true,
  description:
    'Picks the right move for a character from how fast it moves: standing still, walking, running, and jumping or falling when it is in the air. Wire a Motion in (for example from a Walker) and wire Body pose into a 3D Character.',
  keywords: ['walk', 'run', 'idle', 'jump', 'fall', 'locomotion', 'character', 'animation', 'game', 'speed', 'motion', 'walker', 'blend'],
  guide: {
    does: 'Makes a 3D Character stand, walk, run, jump and fall by itself, by looking at how fast the thing it follows is moving.',
    steps: [
      'Wire a Motion into "Motion", for example from a Walker. Without it the character just stands.',
      'Wire this node\'s "Body pose" into a 3D Character\'s "Body pose".',
      'Still: it stands. About "Walk speed": it walks. About "Run speed": it runs. In between it blends, and the feet follow the speed.',
      'When the Motion says the character left the ground, it jumps or falls and then lands.',
      'Feet slide when your Walker moves faster or slower than "Walk speed" and "Run speed". Set them to the speeds your Walker really has.',
    ],
    needs: [{ input: 'motion', hint: 'A Motion with speed, for example from a Walker.' }],
    seeAlso: ['character-3d', 'animation'],
  },
  inputs: { motion: { type: 'motion', label: 'Motion', hint: 'How the character moves, for example from a Walker.' } },
  outputs: { body: { type: 'body', label: 'Body pose', hint: 'Wire into a 3D Character\'s Body pose.' } },
  params: {
    walkSpeed: { type: 'number', default: 1.6, min: 0.1, max: 20, step: 0.05, label: 'Walk speed', hint: 'How fast the character moves, in scene units per second, when it should walk at the normal pace.' },
    runSpeed: { type: 'number', default: 4.5, min: 0.2, max: 40, step: 0.05, label: 'Run speed', hint: 'How fast it moves when it should run at the normal pace.' },
    idleMove: { advanced: true, type: 'enum', default: 'idle', label: 'Standing', options: MOVES, group: 'Moves' },
    walkMove: { advanced: true, type: 'enum', default: 'walk', label: 'Walking', options: MOVES, group: 'Moves' },
    runMove: { advanced: true, type: 'enum', default: 'run', label: 'Running', options: MOVES, group: 'Moves' },
    jumpMove: { advanced: true, type: 'enum', default: 'jump', label: 'Jumping', options: MOVES, group: 'Moves' },
    fallMove: { advanced: true, type: 'enum', default: 'fall', label: 'Falling', options: MOVES, group: 'Moves' },
  },
  defaultPins: [],
  summary: (p, wired) => (wired?.has('motion') ? `Stands, walks (${p.walkSpeed}) and runs (${p.runSpeed}) by speed` : 'Standing still: wire a Motion (e.g. from a Walker)'),
  async render(ctx) {
    const p = ctx.params;
    const [idle, walk, run, jump, fall] = await Promise.all([p.idleMove, p.walkMove, p.runMove, p.jumpMove, p.fallMove].map((id) => loadClip(id)));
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

    // ground: stand -> walk -> run by speed. One shared stride phase, so changing gait keeps the same foot forward.
    const toWalk = smooth(speed / (0.6 * wSpeed)); // 0 standing .. 1 walking
    const toRun = smooth((speed - wSpeed) / (rSpeed - wSpeed)); // 0 walking .. 1 running
    const walkRate = (speed / wSpeed) / cycle(walk); // cycles per second that keeps the feet from sliding at walk pace
    const runRate = (speed / rSpeed) / cycle(run);
    const rate = Math.max(0.3 * (1 / cycle(walk)) * toWalk, walkRate + (runRate - walkRate) * toRun);
    const phase = (((prev.phase + rate * dt) % 1) + 1) % 1;
    const at = (c: AnimClip) => samplePerson(c, phase * clipSeconds(c));
    let ground: BodyPerson = mixPeople(standing, mixPeople(at(walk), at(run), toRun), toWalk);

    // air: the jump move from the moment the feet leave the ground, then the falling pose; on landing the end of the jump move eases out.
    let air: number | null = null;
    let land: number | null = null;
    const jd = clipSeconds(jump);
    if (!grounded) {
      air = (prev.air ?? 0) + dt;
      const t0 = Math.min(AIR_PEAK * jd, AIR_LAUNCH * jd + air);
      const toFall = smooth((air - (AIR_PEAK - AIR_LAUNCH) * jd) / 0.25);
      const body = mixPeople(samplePerson(jump, t0, { loop: false }), samplePerson(fall, air), toFall);
      return { body: bodyOf(body), state: { phase, air, land } satisfies WalkState };
    }
    if (prev.air !== null) land = 0;
    else if (prev.land !== null) land = prev.land + dt;
    const landTime = (1 - LAND_FROM) * jd;
    if (land !== null && land < landTime) {
      ground = mixPeople(samplePerson(jump, LAND_FROM * jd + land, { loop: false }), ground, smooth(land / landTime));
    } else land = null;
    return { body: bodyOf(ground), state: { phase, air, land } satisfies WalkState };
  },
});

/** Seconds of one full stride cycle of a move. */
const cycle = (c: AnimClip): number => Math.max(0.2, clipSeconds(c));
