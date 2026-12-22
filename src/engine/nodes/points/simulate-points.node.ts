import { defineNode } from '../../define';
import { gpuPointsTextures } from '../../lib/points-gpu';
import { cacheEstimate, runPointsCache, showCachedFrame } from '../../lib/points-sim/cache';
import { colliderFrom, type ColliderData } from '../../lib/points-sim/collider';
import { emitterFrom, giveEmitter } from '../../lib/points-sim/emitter';
import { NO_SLOW, slowFrom } from '../../lib/points-sim/slow';
import { NO_SHAPE, shapeFrom } from '../../lib/points-sim/spec';
import { getPointsRun, hasPointsRun, peekPointsRun, PointsSimRun } from '../../lib/points-sim/run';
import { MAX_POINTS_LIMIT, dissolveAt, expectedAlive, simFrame, type PointsSimSpec } from '../../lib/points-sim/spec';
import { seamLoopFrames } from '../../lib/loop-seam';
import type { ImageValue, PointsValue } from '../../types';

/**
 * Simulate Points: a particle simulation on the graphics card. Points are born (from a small fountain on the floor, or from the points
 * wired in), pushed by gravity, wind, swirls, a vortex and an attractor, and bounce on the floor. The output is a GPU-only Points wire
 * (PointsValue.gpu): Draw Points shows it with no copy back. Dead or unborn points have size 0, which Draw Points skips.
 *
 * Time: fixed steps (lib/points-sim), frame k = the state after the same number of steps however it is reached (play, scrub, export).
 * With Loop on the frames repeat every loop. Loop seam = Blend (the default): a fountain that keeps flowing, with no changing input, is
 * exactly periodic, so there is no seam; other set-ups dissolve into frame 0 over the last moments of the loop (not with a live source:
 * there the simulation starts again). Start over (and projects from before the setting): the simulation simply starts again. Only what is
 * wired in reaches the simulation.
 *
 * A wired input that changes (Born from, Bump into picture, Slow down on picture, Pull into shape) does not start the simulation over: the
 * steps that lead into frame f use it as it is at frame f's time (a live source: the newest one). Points alive carry on; new ones are born
 * on the points of Born from as they are then. One that stays still is read once. A changed setting or wire starts it over.
 */

/** A changing input is asked for once per frame stepped: a preview does at most this many per render and then asks again. */
const PICTURES_PER_RENDER = 48;

type P = Record<string, unknown>;
const isRate = (p: P) => p.born !== 'start';
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** `loopFrames` > 0 (see `seamLoopFrames`): a flowing fountain is made periodic over that many frames. */
export function specOf(p: P, fps: number, collide = false, collideShape = false, slow = false, loopFrames = 0): PointsSimSpec {
  const wind = [num(p.windX, 1), num(p.windY, 0), num(p.windZ, 0)];
  const wl = Math.hypot(wind[0], wind[1], wind[2]) || 1;
  const ws = num(p.windStrength, 0);
  const color = (Array.isArray(p.color) ? p.color : [0.55, 0.8, 1, 1]) as number[];
  return {
    born: p.born === 'start' ? 'start' : 'rate',
    rate: num(p.rate, 20000),
    amount: num(p.amount, 100000),
    maxPoints: Math.max(1, Math.min(MAX_POINTS_LIMIT, Math.round(num(p.maxPoints, 200000)))),
    life: Math.max(0.05, num(p.life, 2.5)),
    lifeSpread: Math.max(0, Math.min(1, num(p.lifeSpread, 0.3))),
    speed: num(p.speed, 4.5),
    randomSpeed: num(p.randomSpeed, 0.4),
    inherit: p.inherit !== false,
    color: [color[0] ?? 1, color[1] ?? 1, color[2] ?? 1, color[3] ?? 1],
    size: Math.max(1e-5, num(p.size, 0.02)),
    fadeOut: p.fadeOut !== false,
    gravity: num(p.gravity, 9.8),
    drag: Math.max(0, num(p.drag, 0.1)),
    wind: [(wind[0] / wl) * ws, (wind[1] / wl) * ws, (wind[2] / wl) * ws],
    swirl: num(p.swirl, 0.4),
    swirlSize: Math.max(0.01, num(p.swirlSize, 1.5)),
    swirlChange: num(p.swirlChange, 0.5),
    vortex: num(p.vortex, 0),
    vortexAt: [num(p.vortexX, 0), num(p.vortexZ, 0)],
    attract: num(p.attract, 0),
    attractAt: [num(p.attractX, 0), num(p.attractY, 1), num(p.attractZ, 0)],
    floorOn: p.floorOn !== false,
    floorY: num(p.floorY, -1),
    bounce: Math.max(0, Math.min(1, num(p.bounce, 0.4))),
    friction: Math.max(0, Math.min(1, num(p.friction, 0.3))),
    fountain: [0, 0, Math.max(0, num(p.sourceSize, 0.25))],
    substeps: Math.max(1, Math.min(8, Math.round(num(p.substeps, 1)))),
    seed: Math.max(0, Math.round(num(p.seed, 1))),
    collide,
    grip: Math.max(0, Math.min(1, num(p.grip, 0.6))),
    thickness: Math.max(0, num(p.thickness, 0.03)),
    leave: p.leaveEdge !== false,
    flowing: p.flowing !== false,
    slow,
    slowHold: Math.max(0, Math.min(1, num(p.slowHold, 0.85))),
    shape: collideShape,
    shapeSnap: Math.max(0, Math.min(1, num(p.shapeSnap, 0.5))),
    fps: Math.max(1, fps),
    ...(loopFrames > 0 && p.born !== 'start' && p.flowing !== false ? { loopSteps: loopFrames * Math.max(1, Math.min(8, Math.round(num(p.substeps, 1)))) } : {}),
  };
}

/** What a stored cache depends on: every setting that changes the numbers, plus what feeds the emitter and the frame rate. */
const processSig = (p: P, inputSig: string, fps: number, collideSig = '', slowSig = '') => JSON.stringify({ spec: { ...specOf(p, 0, !!collideSig, false, !!slowSig), fps }, emitter: inputSig, collide: collideSig, slow: slowSig, ...(p.loopSeam === 'blend' ? { seam: 'blend' } : {}) });
/** What the stored frames must carry: the process signature and frame rate, and the loop length when they were made to blend over it. */
const cacheSig = (sig: string, fps: number, loopFrames: number) => `${sig}|${fps}${loopFrames > 0 ? `|loop:${loopFrames}` : ''}`;

const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString('en-US'));

export default defineNode({
  id: 'simulate-points',
  title: 'Simulate Points',
  category: 'points',
  description:
    'Particles that move on their own: a fountain, sparks, dust, a swarm. Add it and a fountain sprays up from the floor. Wire points into it to make them the place where new points are born. Draw Points after it shows them. Calculated on the graphics card, so hundreds of thousands of points keep moving.',
  keywords: ['particles', 'emitter', 'fountain', 'dust', 'sparks', 'swarm', 'simulation', 'gravity', 'wind', 'smoke', 'rain', 'snow', 'confetti', 'points', 'physics', 'swirl', 'turbulence'],
  guide: {
    does: 'Makes points that are born, fly, fall, swirl and fade away. With nothing wired it is a fountain on the floor, so you see motion at once.',
    steps: [
      'Add it and wire its Points output into Draw Points. A fountain sprays up from the floor.',
      'Change how it looks: Born (Per second or All at the start), Lifespan, Start speed, Max points. Gravity, Wind, Swirl, Vortex and Attract push the points around; Floor lets them bounce.',
      'To spray from a shape, wire points (a 3D model works too) into Born from: new points are born on them and leave along their surface direction. If they move or come from a camera, points already flying carry on and new ones are born where the source is now. To land on a picture, wire it into Bump into picture: a moving shape, video or camera is followed as it changes. To let points flow through a picture and gather on its bright parts, wire it into Slow down on picture (a changing one is followed too).',
      'To pull the points into a shape, wire points into Pull into shape and raise Pull into shape (0 = free, 1 = settled in it). A moving shape is followed. Key it 0, 1, 0 to form the shape and fall apart again. Cache simulation is not used while a shape is wired.',
    ],
    seeAlso: ['draw-points', 'set-point-value', 'noise-move-points', 'to-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Born from', lazy: true, freezeLive: true },
    collide: { type: 'image', label: 'Bump into picture', lazy: true },
    shape: { type: 'points', label: 'Pull into shape', lazy: true, freezeLive: true },
    slow: { type: 'image', label: 'Slow down on picture', lazy: true, freezeLive: true },
  },
  outputs: { points: { type: 'points', label: 'Points' } },
  defaultPins: ['rate', 'life', 'gravity', 'swirl'],
  params: {
    born: {
      type: 'enum',
      default: 'rate',
      label: 'Born',
      hint: 'Per second: new points keep being born, like a fountain. All at the start: every point is born in the first moment, like a burst.',
      options: [
        { value: 'rate', label: 'Per second' },
        { value: 'start', label: 'All at the start' },
      ],
    },
    rate: { type: 'number', default: 20000, min: 1, max: 2000000, softMax: 200000, step: 100, scrubSpan: 50000, label: 'Points per second', hint: 'How many points are born every second. Points alive = this x Lifespan (up to Max points).', visibleIf: isRate },
    amount: { type: 'number', default: 100000, min: 1, max: MAX_POINTS_LIMIT, softMax: 1000000, step: 1000, integer: true, scrubSpan: 100000, label: 'How many', hint: 'How many points are born at the start (never more than Max points).', visibleIf: (p) => !isRate(p) },
    life: { type: 'number', default: 2.5, min: 0.05, max: 120, softMax: 10, step: 0.05, unit: 's', label: 'Lifespan', hint: 'How long a point lives, in seconds, before it disappears.' },
    lifeSpread: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Lifespan spread', hint: 'How much lifespans differ. 0 = all the same, 1 = from nearly nothing to double.' },
    speed: { type: 'number', default: 4.5, min: -50, max: 50, softMax: 15, step: 0.05, label: 'Start speed', hint: 'How fast a point leaves where it is born, along the direction of the surface it is born on (up for the fountain). Negative goes inward.' },
    randomSpeed: { type: 'number', default: 0.4, min: 0, max: 50, softMax: 10, step: 0.05, label: 'Random speed', hint: 'Extra speed in a random direction, so points spread out. 0 = every point leaves the same way.' },
    maxPoints: { type: 'number', default: 200000, min: 1000, max: MAX_POINTS_LIMIT, softMax: 1000000, step: 1000, integer: true, scrubSpan: 200000, label: 'Max points', hint: 'The most points alive at once. More points are smoother but heavier. When more are born than fit, the oldest are replaced.' },
    inherit: { type: 'bool', default: true, label: 'Keep source colors', group: 'Look', hint: 'On: points born on wired points take their color and size. Off, or with nothing wired: they use the color and size below.' },
    color: { type: 'color', default: [0.55, 0.8, 1, 1], label: 'Color', group: 'Look', hint: 'The color of new points (when they do not take it from the points they are born on).' },
    size: { type: 'number', default: 0.02, min: 0.0005, max: 2, softMax: 0.2, step: 0.001, scrubSpan: 0.1, label: 'Dot size', group: 'Look', hint: 'How big each point is, in scene units. Draw Points can scale it.' },
    fadeOut: { type: 'bool', default: true, label: 'Fade out at end', group: 'Look', hint: 'Points fade away softly during the last third of their life instead of vanishing.' },
    gravity: { type: 'number', default: 9.8, min: -50, max: 50, softMax: 20, step: 0.05, label: 'Gravity', group: 'Forces', hint: 'How hard points are pulled down. 0 = they float. Negative = they rise like smoke.' },
    swirl: { type: 'number', default: 0.4, min: 0, max: 30, softMax: 6, step: 0.01, label: 'Swirl', group: 'Forces', hint: 'Soft swirling pushes that make the points curl and billow like smoke. 0 = none.' },
    swirlSize: { type: 'number', default: 1.5, min: 0.05, max: 20, softMax: 6, step: 0.05, label: 'Swirl size', group: 'Forces', hint: 'How wide each swirl is, in scene units.', visibleIf: (p) => num(p.swirl, 0) > 0 },
    swirlChange: { type: 'number', default: 0.5, min: 0, max: 10, softMax: 3, step: 0.01, label: 'Swirl changes', group: 'Forces', hint: 'How fast the swirls change over time. 0 = frozen swirls.', visibleIf: (p) => num(p.swirl, 0) > 0 },
    windStrength: { type: 'number', default: 0, min: 0, max: 50, softMax: 10, step: 0.05, label: 'Wind', group: 'Forces', hint: 'How hard the wind blows. 0 = still air.' },
    windX: { type: 'number', default: 1, min: -1, max: 1, step: 0.01, label: 'Wind goes right', group: 'Forces', hint: 'Wind direction: right (+) or left (-).', visibleIf: (p) => num(p.windStrength, 0) > 0 },
    windY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Wind goes up', group: 'Forces', hint: 'Wind direction: up (+) or down (-).', visibleIf: (p) => num(p.windStrength, 0) > 0 },
    windZ: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Wind goes away', group: 'Forces', hint: 'Wind direction: away from the front (+) or toward it (-).', visibleIf: (p) => num(p.windStrength, 0) > 0 },
    drag: { advanced: true, type: 'number', default: 0.1, min: 0, max: 20, softMax: 5, step: 0.01, label: 'Drag', group: 'Forces', hint: 'Air that slows points down. 0 = no slowing, higher = thick air.' },
    vortex: { type: 'number', default: 0, min: -50, max: 50, softMax: 10, step: 0.05, label: 'Vortex', group: 'Spin and pull', hint: 'Spins points around an upright line, like a tornado. Negative spins the other way. 0 = none.' },
    vortexX: { type: 'number', default: 0, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Vortex left-right', group: 'Spin and pull', hint: 'Where the upright line stands: left or right.', visibleIf: (p) => num(p.vortex, 0) !== 0 },
    vortexZ: { type: 'number', default: 0, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Vortex near-far', group: 'Spin and pull', hint: 'Where the upright line stands: toward or away from you.', visibleIf: (p) => num(p.vortex, 0) !== 0 },
    attract: { type: 'number', default: 0, min: -50, max: 50, softMax: 10, step: 0.05, label: 'Attract', group: 'Spin and pull', hint: 'Pulls points toward a spot (negative pushes them away). 0 = none.' },
    attractX: { type: 'number', default: 0, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Attract left-right', group: 'Spin and pull', hint: 'Where the spot is: left or right.', visibleIf: (p) => num(p.attract, 0) !== 0 },
    attractY: { type: 'number', default: 1, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Attract height', group: 'Spin and pull', hint: 'Where the spot is: up or down.', visibleIf: (p) => num(p.attract, 0) !== 0 },
    attractZ: { type: 'number', default: 0, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Attract near-far', group: 'Spin and pull', hint: 'Where the spot is: toward or away from you.', visibleIf: (p) => num(p.attract, 0) !== 0 },
    grip: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Grip', group: 'Bump into picture', hint: 'How much points hold on to the picture\'s edges. 0 = they slide straight off, 1 = they stick where they land.', showWhenWired: 'collide' },
    thickness: { type: 'number', default: 0.03, min: 0, max: 1, softMax: 0.2, step: 0.005, scrubSpan: 0.1, label: 'Rest distance', group: 'Bump into picture', hint: 'How far from the edge points come to rest (scene units). A bigger number makes a thicker layer of points gather along an edge.', showWhenWired: 'collide' },
    leaveEdge: { type: 'bool', default: true, label: 'Leave at the edge', group: 'Bump into picture', hint: 'On: a point that falls below the picture, or out of its sides, disappears, so points leave at the bottom. Off: they keep falling. (Also applies to Slow down on picture: with it wired, points leave the picture at the bottom and sides.)', showWhenWired: 'collide' },
    slowHold: { type: 'number', default: 0.85, min: 0, max: 1, step: 0.01, label: 'Hold on bright', group: 'Slow down on picture', hint: 'How much the bright parts of the picture hold points back. 0 = points fly through unchanged, 1 = they nearly stop on the brightest parts and on bright outlines, so they gather there.', showWhenWired: 'slow' },
    shapePull: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Pull into shape', group: 'Pull into shape', hint: 'How strongly the points are drawn into the wired shape. 0 = no pull (gravity and the rest act as usual), 1 = they settle firmly into the shape. Animate it to turn a shape into points and back.', showWhenWired: 'shape' },
    shapeSnap: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Snap', group: 'Pull into shape', hint: 'How quick and stiff the pull is. Low = lazy, high = snaps into the shape fast.', showWhenWired: 'shape' },
    floorOn: { type: 'bool', default: true, label: 'Floor', group: 'Floor', hint: 'A floor that points cannot fall through. 1 unit below the middle, where a default 3D Object stands.' },
    floorY: { type: 'number', default: -1, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Floor height', group: 'Floor', hint: 'How high the floor is.', visibleIf: (p) => p.floorOn !== false },
    bounce: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Bounce', group: 'Floor', hint: 'How much points bounce back up. 0 = they stick, 1 = they keep all their speed.', visibleIf: (p) => p.floorOn !== false },
    friction: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Friction', group: 'Floor', hint: 'How much points slow down sideways when they touch the floor. 0 = slide, 1 = stop dead.', visibleIf: (p) => p.floorOn !== false },
    simulation: {
      type: 'enum',
      default: 'live',
      label: 'Simulation',
      group: 'Quality',
      hint: 'Live calculates the points as you play. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for millions of points, and the camera can still move. If anything changed since, it shows live again until you cache again.',
      options: [
        { value: 'live', label: 'Live' },
        { value: 'cache', label: 'Use cache' },
      ],
    },
    flowing: { advanced: true, type: 'bool', default: true, label: 'Flowing at start', group: 'Quality', hint: 'On: the fountain has been running for one lifespan when the project starts, so the first picture is already full. Off: it starts empty.', visibleIf: isRate },
    sourceSize: { advanced: true, type: 'number', default: 0.25, min: 0, max: 5, softMax: 2, step: 0.01, label: 'Fountain width', group: 'Quality', hint: 'How wide the built-in fountain is. Only used when nothing is wired into Born from.' },
    loopSeam: {
      advanced: true,
      type: 'enum',
      default: 'blend',
      absent: 'restart', // projects saved before this setting start over at every loop, as before
      label: 'Loop seam',
      group: 'Quality',
      hint: 'What happens when Loop brings you back to the start. Blend: a flowing fountain carries on with no jump; a burst, a shape or a moving input dissolves into how it looks at the start. Start over: the points jump back to the start. No effect with Loop off or a live source.',
      options: [
        { value: 'blend', label: 'Blend' },
        { value: 'restart', label: 'Start over' },
      ],
    },
    substeps: { advanced: true, type: 'number', default: 1, min: 1, max: 8, step: 1, integer: true, label: 'Substeps', group: 'Quality', hint: 'Calculation steps per frame. More is more exact for fast points and floor bounces but slower.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Quality', hint: 'A different number gives a different random fountain.' },
  },
  process: {
    title: 'Cache simulation',
    description: 'Calculate the points for every frame of the project once and store them. It then plays from that stored calculation by itself (Simulation switches to Use cache). Stored with 3 digits of position precision.',
    standIn: 'preview',
    paramsOnDone: { simulation: 'cache' },
    required: 'never',
    gpu: true,
    signature: (p, inputs) => processSig(p as P, inputs.points ?? '', 30, inputs.collide ?? '', inputs.slow ?? ''),
    estimate: (p, project) => cacheEstimate(specOf(p as P, project.fps, false), Math.max(1, Math.round(project.duration * project.fps))),
    async run(job) {
      const loopFrames = seamLoopFrames((job.params as P).loopSeam, job.loop, job.loopSeconds ?? job.duration, job.fps);
      return runPointsCache(job, specOf(job.params as P, job.fps, false, false, false, loopFrames), cacheSig(job.signature, job.fps, loopFrames), loopFrames);
    },
  },
  heavy: {
    best: (p) => ({ substeps: Math.max(2, p.substeps as number) }),
    liveWarning: (p, { cached }) => {
      if (p.simulation === 'cache') return cached ? null : 'Set to use the cache, but it is not cached yet. Press Cache simulation, or lower Max points.';
      return (p.maxPoints as number) > 1_000_000 ? 'Over a million points calculated live may stutter, especially on a phone. Cache it (Cache simulation) or lower Max points.' : null;
    },
  },
  summary: (p, wired) => {
    const spec = specOf(p as P, 30);
    // The birth schedule is fixed, so without a picture to leave through the count is known: rate x lifespan, or the cap when more are born than fit.
    const n = expectedAlive(spec);
    const capped = spec.born === 'rate' && spec.rate * spec.life > spec.maxPoints;
    const leaves = !!wired?.has('collide') && spec.leave;
    const alive = spec.born === 'start' ? `${short(n)} points` : `${spec.lifeSpread > 0 || leaves ? 'about ' : ''}${short(n)} points alive${capped ? ' (the most it allows)' : ''}${leaves ? ', fewer where they leave the picture' : ''}`;
    const from = wired?.has('points') ? 'born from the points wired in' : 'fountain';
    const pulled = wired?.has('shape') ? ` · pulled into the wired shape (${Math.round(num(p.shapePull, 0.5) * 100)}%)` : '';
    const slowed = wired?.has('slow') ? ' · held back on the bright parts of the wired picture' : '';
    const bump = wired?.has('collide') ? ' · lands on the wired picture (shape = its transparency, or its brightness if it has none; followed as it changes)' : '';
    return `${from}: ${alive}${bump}${slowed}${pulled}${p.simulation === 'cache' ? ' · cached (live if out of date)' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params as unknown as P;
    const fps = ctx.time.fps;
    // A live source changes all the time without the simulation starting over, so the run is told apart without the live tick.
    const collideSig = ctx.inputSignature('collide', { ignoreLiveTick: true });
    const shapeSig = ctx.inputSignature('shape', { ignoreLiveTick: true });
    const slowSig = ctx.inputSignature('slow', { ignoreLiveTick: true });
    const emitterSig = ctx.inputSignature('points', { ignoreLiveTick: true });
    const loopFrames = p.loopSeam === 'blend' && ctx.time.loop ? seamLoopFrames(p.loopSeam, true, ctx.time.loopSeconds, fps) : 0;
    const periodic = specOf(p, fps, !!collideSig, !!shapeSig, !!slowSig, loopFrames);
    const frame = simFrame(ctx.time);
    const runSig = `${emitterSig}${collideSig ? `|solid:${collideSig}` : ''}${shapeSig ? `|shape:${shapeSig}` : ''}${slowSig ? `|slow:${slowSig}` : ''}`;
    const ps = ctx.process;
    const background = ps?.background === true;
    const value = (gpu: NonNullable<PointsValue['gpu']>): PointsValue => ({ kind: 'points', count: periodic.maxPoints, P: new Float32Array(0), attrs: {}, gpu });
    // the stored frames know nothing of a shape (it can be animated), so with a shape wired the points are always calculated live
    if (ps && !shapeSig && (p.simulation === 'cache' || background)) {
      // the stored frames have no velocity: this path never allocates the velocity texture
      const stored = gpuPointsTextures(ctx.gpu, periodic.maxPoints, false);
      // (the job's signature is made of the inputs' full ones)
      const sig = cacheSig(processSig(p, ctx.inputSignature('points'), 30, collideSig, ctx.inputSignature('slow')), fps, loopFrames);
      if (await showCachedFrame(ctx.gpu, ps, periodic, sig, frame, stored, background)) return { points: value(stored) };
      if (background) return { points: { kind: 'points', count: 0, P: new Float32Array(0), attrs: {} } as PointsValue };
    }
    const tex = gpuPointsTextures(ctx.gpu, periodic.maxPoints, true);
    const alloc = { create: (d: GPUBufferDescriptor) => ctx.gpu.createBuffer(d, 'points-sim'), destroy: (b: GPUBuffer) => ctx.gpu.destroyBuffer(b), createTexture: (d: GPUTextureDescriptor) => ctx.gpu.createTexture(d, 'points-sim'), destroyTexture: (t: GPUTexture) => ctx.gpu.destroyTexture(t) };
    type Source = 'points' | 'collide' | 'shape' | 'slow';
    type Seconds = { seconds: number };
    /** Is this input live, changing with time, or still (then `value` is what it holds)? */
    const look = async (name: Source, sig: string): Promise<{ mode: 'timed' | 'live' | null; value: unknown }> => {
      if (!sig) return { mode: null, value: null };
      if (ctx.inputIsLive(name)) return { mode: 'live', value: null };
      const got = await ctx.pull(name, { seconds: 0 });
      return ctx.inputVaries(name) ? { mode: 'timed', value: null } : { mode: null, value: got };
    };
    const isPicture = (v: unknown): v is ImageValue => !!v && (v as { kind?: string }).kind === 'image';
    const lookAll = async () => ({
      born: await look('points', emitterSig),
      wall: await look('collide', collideSig),
      shaping: await look('shape', shapeSig),
      slowing: await look('slow', slowSig),
    });
    // The fountain is periodic only while no wired input changes. That is found by looking at the inputs when a run is made; after that the
    // kept run remembers it (`follows`), so a frame costs no extra pull.
    let spec = periodic;
    let looked: Awaited<ReturnType<typeof lookAll>> | null = null;
    if (!hasPointsRun(ctx.gpu.device, ctx.path, periodic, runSig)) {
      const plain = periodic.loopSteps ? specOf(p, fps, !!collideSig, !!shapeSig, !!slowSig) : periodic;
      if (peekPointsRun(ctx.gpu.device, ctx.path, plain, runSig)?.follows) spec = plain;
      else {
        looked = await lookAll();
        if (Object.values(looked).some((l) => l.mode)) spec = plain;
      }
    }
    let made: PointsSimRun | null = null;
    if (looked) {
      const { born, wall, shaping, slowing } = looked;
      // points that already live on the card are handed over there, after the run is made
      const onCard = born.value as PointsValue | null;
      const emitter = born.mode ? 'moving' : onCard?.gpu ? null : await emitterFrom(ctx.gpu, onCard);
      const collider: ColliderData | 'moving' | null = wall.mode ? 'moving' : isPicture(wall.value) ? await colliderFrom(ctx.gpu, wall.value) : null;
      const shape = shaping.mode ? NO_SHAPE : shaping.value ? shapeFrom(await emitterFrom(ctx.gpu, shaping.value as PointsValue)) : null;
      const slow = slowing.mode ? NO_SLOW : isPicture(slowing.value) ? await slowFrom(ctx.gpu, slowing.value) : null;
      made = getPointsRun(ctx.gpu.device, ctx.path, spec, runSig, () => {
        const r = new PointsSimRun(ctx.gpu.device, spec, emitter, alloc, ctx.gpu.device, collider, shape, slow);
        r.born = born.mode;
        r.wall = wall.mode;
        r.shaping = shaping.mode;
        r.slowing = slowing.mode;
        return r;
      });
      if (!born.mode && onCard?.gpu) await giveEmitter(made.solver, ctx.gpu, onCard);
    }
    const run = made ?? getPointsRun(ctx.gpu.device, ctx.path, spec, runSig, () => new PointsSimRun(ctx.gpu.device, spec, null, alloc));
    /** Hand the solver what `name` holds now (`at` omitted) or at a time. */
    const give = async (name: Source, at?: Seconds) => {
      const got = (await ctx.pull(name, at)) as unknown;
      if (name === 'collide') run.solver.setPicture(got as ImageValue | null, !at);
      else if (name === 'slow') {
        if (isPicture(got)) run.solver.setSlow(await slowFrom(ctx.gpu, got));
      } else if (name === 'shape') run.solver.setShape(shapeFrom(await emitterFrom(ctx.gpu, got as PointsValue | null)));
      else if (!got || got !== run.bornValue) {
        await giveEmitter(run.solver, ctx.gpu, got as PointsValue | null);
        run.bornValue = got as object | null;
      }
    };
    const modes: [Source, 'timed' | 'live' | null][] = [['points', run.born], ['collide', run.wall], ['shape', run.shaping], ['slow', run.slowing]];
    for (const [name, mode] of modes) if (mode === 'live') await give(name);
    if (shapeSig) run.setPull(frame, num(p.shapePull, 0.5));
    const timed = modes.filter(([, mode]) => mode === 'timed');
    const follow = timed.length
      ? async (f: number) => {
          for (const [name] of timed) await give(name, { seconds: f / fps });
        }
      : undefined;
    await run.ensure(frame, follow, ctx.quality === 'final' ? Infinity : PICTURES_PER_RENDER);
    if (run.frame < frame) ctx.provisional(`Catching up · frame ${run.frame} of ${frame}`);
    // a fountain that is exactly periodic has no seam to blend (unless a shape pulls it, whose strength the warm-up cannot know)
    const u = (spec.loopSteps && !shapeSig) || run.frame !== frame ? 0 : dissolveAt(spec, loopFrames, frame);
    run.solver.copyToTextures(tex, u > 0 && run.dissolve(u));
    return { points: value(tex) };
  },
});
