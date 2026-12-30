import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderLiquid, LIQUID_LOOKS, type LiquidLook, type Rgb } from '../../lib/liquid/render';
import { CPU_MAX_PARTICLES, canRunLiquidOnGpu, liquidGpuStatus, makeLiquidGpuRun } from '../../lib/liquid/gpu-sim';
import { getLiquidRun, rainAir, rainBorn, type LiquidContainer, type LiquidRunLike, type LiquidSpec, type LiquidStart } from '../../lib/liquid/sim';
import { liquidPart, modelValue } from '../../lib/model-value';
import { collidersFromModels, shiftColliders, MAX_FLOATERS, normalizeFloaters, BODY_V4, type ColliderSet } from '../../lib/liquid/colliders';
import { prepareFeed } from '../../lib/liquid/feed';
import { rainStreaks, sitOn, splitBeads, STREAK_WIDTH, type RainPicture } from '../../lib/liquid/streaks';
import { airRain, rainWet, WET_HISTORY, type RainWet } from '../../lib/liquid/wet';
import { eulerFromQuat } from '../../lib/physics/rotation';
import type { CameraValue, ModelValue, MotionValue, OutputDef } from '../../types';

/**
 * Liquid 3D: a small 3D particle liquid (water, honey, slime, lava, milk) that pours, splashes and settles, drawn as one smooth surface.
 *
 * The simulation is lib/liquid/sim.ts (position based fluids on the CPU, fixed step, every frame cached so scrubbing and export agree);
 * the picture is lib/liquid/render.ts (particles drawn as spheres into a depth buffer through the same camera maths as 3D Object, smoothed,
 * then shaded). With Loop on the liquid starts again from its start every loop (a fluid cannot loop), like Physics.
 * Units: scene units, y up; the floor is at y = -1 by default, where a default 3D Object stands.
 */

type Look = 'water' | 'honey' | 'slime' | 'lava' | 'milk' | 'custom';
const LOOK_NAMES: Record<Look, string> = { water: 'Water', honey: 'Honey', slime: 'Slime', lava: 'Lava', milk: 'Milk', custom: 'Custom' };
/** How thick (0..1) and how sticky (0..1) each look is. */
const FEEL: Record<Exclude<Look, 'custom'>, { visc: number; cohesion: number }> = {
  water: { visc: 0.02, cohesion: 0.1 },
  honey: { visc: 0.8, cohesion: 0.3 },
  slime: { visc: 0.55, cohesion: 0.3 },
  lava: { visc: 0.65, cohesion: 0.2 },
  milk: { visc: 0.05, cohesion: 0.1 },
};
const COUNT = { phone: 1500, normal: 4000, high: 8000, veryHigh: 30000, ultra: 100000 } as const;
type Quality = keyof typeof COUNT;

const isCustom = (p: Record<string, unknown>) => p.look === 'custom';
const isBox = (p: Record<string, unknown>) => p.container === 'box';
/** Width and depth: the walls of a box, or the area it rains over. */
const hasArea = (p: Record<string, unknown>) => isBox(p) || p.start === 'rain';
/** Rain that has fallen this far under the floor height is not drawn (it would only stretch the surface's grid). */
const RAIN_GONE = 1;
/** Rain's beads are drawn smaller than its particle spacing, so they stay fine. */
const RAIN_THIN = 0.62;
/** Particle frames of history held at once: with very many particles the trails reach back less far. */
const HISTORY_PARTICLES = 1.2e6;
/** The frames the water on things is made from: every even one the trails reach back over, and the last seven (splashes). */
function wetFrames(k: number, count: number): number[] {
  const span = Math.min(WET_HISTORY, Math.max(8, Math.floor(HISTORY_PARTICLES / Math.max(1, count))));
  const out: number[] = [];
  for (let f = Math.max(0, k - span); f <= k; f++) if (f % 2 === 0 || f >= k - 6) out.push(f);
  return out;
}
/** The same frame is the same value (the 3D Scene caches by it). */
const wetSeen = new WeakMap<Float32Array, { key: string; wet: RainWet }>();
/** What is drawn of a frame of rain, kept so that the same frame is the same array (the 3D Scene caches by it). */
type RainSeen = RainPicture & { split: ReturnType<typeof splitBeads> };
const rainSeen = new WeakMap<Float32Array, { key: string; out: RainSeen }>();
function rainInSight(run: LiquidRunLike, cur: Float32Array, prev: Float32Array, frame: number, things: ColliderSet): RainSeen {
  const s = run.spec;
  const key = `${frame} ${s.floor} ${things.sig}`;
  const hit = rainSeen.get(cur);
  if (hit && hit.key === key) return hit.out;
  const seen = rainStreaks({ cur, prev, spacing: run.spacing, frameSeconds: 1 / Math.max(1, s.fps), bornBefore: rainBorn(s, s.count, Math.max(0, frame - 1)), born: rainBorn(s, s.count, frame), cap: s.count, birth: rainAir(s).birth, lowest: s.floor - RAIN_GONE });
  const drops = sitOn(seen.drops, things, run.spacing);
  const out = { ...seen, drops, split: splitBeads(drops, seen.ids, run.spacing) };
  rainSeen.set(cur, { key, out });
  return out;
}
const isBlobOrPour = (p: Record<string, unknown>) => p.start !== 'dam';
const floaterCount = (p: Record<string, unknown>): number => normalizeFloaters(p.floaters).length;
/** The Motion output of floater `i` (1-based): it moves the object that floats or sinks. */
export const floaterPort = (i: number): string => `motion${i}`;
const motionOutputs: Record<string, OutputDef> = {};
for (let i = 1; i <= MAX_FLOATERS; i++) motionOutputs[floaterPort(i)] = { type: 'motion', label: `Thing ${i}`, visibleIf: (p) => floaterCount(p) >= i };
const rgb3 = (c: unknown): Rgb => [(c as number[])[0], (c as number[])[1], (c as number[])[2]];

export default defineNode({
  id: 'liquid-3d',
  title: 'Liquid 3D',
  category: 'elements',
  description:
    'A small 3D liquid that pours, splashes and settles: water, honey, slime, lava or milk, drawn as one smooth glossy surface. Add it and water pours from above into an invisible box standing on the floor. Pick a Look, or choose a different Start (drop a blob, dam break, rain). Seen through the same Camera as 3D Objects, so it lines up with them in a Stack. It starts again from the start every loop.',
  guide: {
    does: 'A real 3D liquid that pours, splashes and settles into a pool, drawn as glossy water (or honey, slime, lava, milk). It pours as soon as you add it, with nothing wired.',
    steps: [
      'Add it. Water already pours from above into an invisible box on the floor (y = -1, where a default 3D Object stands). Pick a Look (Water, Honey, Slime, Lava, Milk) and a Start (Pour from above, Drop a blob, Dam break, Rain). Rain falls over the whole box the entire time, as thin streaks that bead on things and run down upright sides; Amount sets how much falls and Slant makes wind drive it.',
      'Amount is how much liquid. Container sets what holds it: a box, just the open floor, or nothing. Quality sets how many particles it uses: Phone-friendly is light enough for real time. Calculate on chooses the graphics card (fast) or the processor (slower, works everywhere).',
      'To see it from another angle, wire a Camera into Camera; to layer it with 3D Objects or a Water Surface, put them in a Stack with the same Camera. Or press Put in a 3D Scene: the scene draws it with its own Camera, Sky and light, and Position X, Y and Z move the liquid\'s box. A 360 sky picture in Sky picture changes what it reflects.',
      'To make a 3D Object float or sink in it, select the object and choose Floats or Sinks under Put in liquid. Liquid flows around it wires the object\'s 3D Model into Things in the liquid: the liquid meets the real shape of up to 32 parts (the largest), further parts and plain boxes count as boxes (up to 32), posed characters as capsules. Rain on it (on a 3D Object, 3D Modeler or 3D Scene) sets up rain over your models in one press. A liquid cannot loop: it starts again every loop, like Physics. Start at delays the pour.',
    ],
    seeAlso: ['object-3d', 'water-surface', 'physics', 'fluid-2d'],
  },
  keywords: ['liquid', 'fluid', 'water', 'pour', 'splash', 'honey', 'slime', 'lava', 'milk', 'simulation', '3d', 'sph', 'particles', 'drip', 'spill', 'flood', 'dam break', 'goo', 'rain', 'raindrops', 'shower', 'wet'],
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    environment: { type: 'image', label: 'Sky picture (360°)' },
    size: { type: 'image', label: 'Size from' },
    things: { type: 'model', label: 'Things in the liquid', multi: true, addLabel: '+ add thing' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' }, model: { type: 'model', label: '3D Model' }, ...motionOutputs },
  optionalOutputs: ['depth', 'model'],
  defaultPins: ['look', 'start'],
  params: {
    look: {
      type: 'enum',
      default: 'water',
      label: 'Look',
      hint: 'What the liquid is. Water is thin and clear and splashes, Honey and Slime are thick and slow, Lava glows, Milk is white and creamy. Custom lets you choose the color and feel.',
      options: (Object.keys(LOOK_NAMES) as Look[]).map((value) => ({ value, label: LOOK_NAMES[value] })),
    },
    start: {
      type: 'enum',
      default: 'pour',
      label: 'Start',
      hint: 'How the liquid begins. Pour from above: a stream falls in. Drop a blob: one big drop falls and splashes. Dam break: a block of liquid at one side is let go and sloshes across. Rain: drops fall from the Height all over Box width x Box depth, for the whole clip.',
      options: [
        { value: 'pour', label: 'Pour from above' },
        { value: 'drop', label: 'Drop a blob' },
        { value: 'dam', label: 'Dam break' },
        { value: 'rain', label: 'Rain' },
      ],
    },
    amount: { type: 'number', default: 1, min: 0.2, max: 3, step: 0.01, label: 'Amount', hint: 'How much liquid there is. 1 fills the default box about a quarter full. The same number of particles is spread over more or less liquid, so it stays smooth. For Rain it is how much falls at once; the drops stay small.' },
    fineDrops: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Fine drops', group: 'Rain', hint: 'The mist of tiny drops that gathers on the things in the rain, seen in a 3D Scene. 0 is none.', visibleIf: (p) => p.start === 'rain' },
    airRain: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Rain around', group: 'Rain', hint: 'Rain falling all around the box, only to be seen: it never touches anything. 0 is none.', visibleIf: (p) => p.start === 'rain' },
    slant: { type: 'number', default: 0, min: 0, max: 60, step: 1, unit: 'deg', label: 'Slant', group: 'Rain', hint: 'How far the rain leans, as in wind. 0 falls straight down. Slanted rain hits upright things, like the lenses of glasses.', visibleIf: (p) => p.start === 'rain' },
    slantDir: { advanced: true, type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Slant direction', group: 'Rain', hint: 'Which way the wind blows the rain. 0 is away from you, 90 to the right, -90 to the left, 180 toward you.', visibleIf: (p) => p.start === 'rain' && (p.slant as number) > 0 },
    pourX: { advanced: true, type: 'number', default: 0, min: -10, max: 10, step: 0.01, scrubSpan: 4, label: 'Pour X', group: 'Pour', hint: 'Where the stream or blob is: left and right. 0 is the middle of the box.', visibleIf: isBlobOrPour },
    pourZ: { advanced: true, type: 'number', default: 0, min: -10, max: 10, step: 0.01, scrubSpan: 4, label: 'Pour Z', group: 'Pour', hint: 'Where the stream or blob is: toward or away from the camera (away is positive).', visibleIf: isBlobOrPour },
    pourHeight: { advanced: true, type: 'number', default: 2, min: 0.3, max: 10, softMax: 5, step: 0.01, scrubSpan: 4, label: 'Height', group: 'Pour', hint: 'How high above the floor the stream starts, or the blob hangs.', visibleIf: isBlobOrPour },
    container: {
      type: 'enum',
      default: 'box',
      label: 'Container',
      group: 'Container',
      hint: 'What holds the liquid. Box: invisible walls around the floor, so it fills up. Open floor: just the floor, so it spreads out. None: no floor, it falls forever.',
      options: [
        { value: 'box', label: 'Box' },
        { value: 'open', label: 'Open floor' },
        { value: 'none', label: 'None' },
      ],
    },
    boxWidth: { advanced: true, type: 'number', default: 2, min: 0.5, max: 8, step: 0.01, scrubSpan: 4, label: 'Box width', group: 'Container', hint: 'Left to right: the walls of the box, or how wide an area Rain falls on. The default 3D Object is about 2 wide.', visibleIf: hasArea },
    boxDepth: { advanced: true, type: 'number', default: 2, min: 0.5, max: 8, step: 0.01, scrubSpan: 4, label: 'Box depth', group: 'Container', hint: 'Toward and away from the camera: the walls of the box, or how deep an area Rain falls on.', visibleIf: hasArea },
    floorHeight: { advanced: true, type: 'number', default: -1, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Floor height', group: 'Container', hint: 'Up is positive. The default -1 is the bottom of a default 3D Object.', visibleIf: (p) => p.container !== 'none' || p.start === 'rain' },
    posX: { type: 'number', default: 0, min: -100, max: 100, softMax: 10, step: 0.01, scrubSpan: 8, label: 'Position X', group: 'Place in a scene', hint: 'Moves the whole liquid and its box: left and right. 0 keeps it where it is on its own. Moving it does not restart the liquid.' },
    posY: { type: 'number', default: 0, min: -100, max: 100, softMax: 10, step: 0.01, scrubSpan: 8, label: 'Position Y', group: 'Place in a scene', hint: 'Moves the whole liquid and its box: up is positive. The box floor starts at the Floor height; raise this to stand it on a table or hill.' },
    posZ: { type: 'number', default: 0, min: -100, max: 100, softMax: 10, step: 0.01, scrubSpan: 8, label: 'Position Z', group: 'Place in a scene', hint: 'Moves the whole liquid and its box: toward or away from the camera (away is positive).' },
    gravity: { advanced: true, type: 'number', default: 9.81, min: 0, max: 60, softMax: 30, step: 0.01, label: 'Gravity', group: 'Physics', hint: 'How strongly the liquid falls. Lower is slow motion, 0 floats.' },
    startAt: { type: 'number', moment: true, default: 0, min: 0, max: 600, softMax: 20, step: 0.01, unit: 's', label: 'Start at', group: 'Physics', hint: 'When the liquid is let go, in seconds. Before this a blob or block waits where it starts. A liquid cannot carry on across the loop point, so every loop starts again from here.' },
    quality: {
      type: 'enum',
      default: 'phone',
      label: 'Quality',
      group: 'Quality',
      hint: 'How many particles the liquid has. Phone-friendly (about 1,500) plays in real time on a phone. Normal (about 4,000) and High (about 8,000) look smoother and finer but are slower to calculate. Very high (about 30,000) and Ultra (about 100,000) are very smooth but need the graphics card: on the processor they use 8,000.',
      options: [
        { value: 'phone', label: 'Phone-friendly' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
        { value: 'veryHigh', label: 'Very high' },
        { value: 'ultra', label: 'Ultra' },
      ],
    },
    device: {
      type: 'enum',
      default: 'gpu',
      label: 'Calculate on',
      group: 'Quality',
      hint: 'Where the liquid is worked out. The graphics card is much faster and is needed for Very high and Ultra. If the graphics card cannot do it, the processor is used automatically, which is slower and uses at most about 8,000 particles. The picture looks the same either way.',
      options: [
        { value: 'gpu', label: 'Graphics card' },
        { value: 'cpu', label: 'Processor' },
      ],
    },
    color: { type: 'color', default: [0.3, 0.7, 0.92, 1], label: 'Color', group: 'Custom look', hint: 'The color of the liquid.', visibleIf: isCustom },
    thickness: { advanced: true, type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Thickness', group: 'Custom look', hint: 'How thick and syrupy it is. 0 is thin like water, 1 is thick like honey.', visibleIf: isCustom },
    glossiness: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Glossiness', group: 'Custom look', hint: 'How shiny it is: the sky reflection and the little sun glints.', visibleIf: isCustom },
    clarity: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Clarity', group: 'Custom look', hint: '1 is clear like water, 0 is solid color like paint.', visibleIf: isCustom },
    thingsShape: {
      advanced: true,
      type: 'enum',
      default: 'real',
      absent: 'box', // a liquid saved before this setting keeps its flow
      label: 'Shape of things',
      group: 'Physics',
      hint: 'What the liquid meets of the things wired in. Real shape: it flows through holes and round curves (up to 32 parts). Boxes: a simple box round each part.',
      showWhenWired: 'things',
      visibleIf: (p) => p.start !== 'rain',
      options: [
        { value: 'real', label: 'Real shape' },
        { value: 'box', label: 'Boxes' },
      ],
    },
    floaters: { type: 'json', default: [], label: 'Floating things', visibleIf: () => false },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', advanced: true, group: 'Lighting', hint: 'Left to right.' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    lightFromCamera: { type: 'bool', default: true, label: 'Light from camera', advanced: true, group: 'Lighting', hint: 'When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above.' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting', visibleIf: () => false },
  },
  heavy: {
    best: () => ({ quality: 'ultra' }),
    liveWarning: (p) => (p.quality === 'veryHigh' || p.quality === 'ultra' ? 'This many particles may stutter live. Pick Phone-friendly or Normal.' : null),
  },
  summary: (p, wired) => {
    const q = (COUNT[p.quality as Quality] ? p.quality : 'phone') as Quality;
    const gpu = p.device !== 'cpu' && !liquidGpuStatus.unavailable;
    const count = gpu ? COUNT[q] : Math.min(COUNT[q], CPU_MAX_PARTICLES);
    const k = `${count / 1000}k`;
    const where = p.device === 'cpu' ? 'processor' : liquidGpuStatus.unavailable ? 'processor (graphics card not available)' : 'graphics card';
    const fl = normalizeFloaters(p.floaters);
    const heavy = fl.filter((f) => f.heavy === 'sinks').length;
    const bits = [fl.length - heavy ? `${fl.length - heavy} floating` : '', heavy ? `${heavy} sinking` : '', wired?.has('things') ? 'things in the way' : ''].filter(Boolean);
    return `${LOOK_NAMES[p.look as Look] ?? 'Water'} · ${k} particles · ${where}${bits.length ? ` · ${bits.join(', ')}` : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params as typeof ctx.params & { ambient: number }, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const fps = ctx.time.fps;
    const key = (COUNT[p.quality as Quality] ? p.quality : 'phone') as Quality;

    // the look
    let look: LiquidLook;
    let feel: { visc: number; cohesion: number };
    if (p.look === 'custom') {
      const c = rgb3(p.color);
      const clarity = p.clarity as number;
      look = {
        color: c,
        deep: c.map((v) => v * 0.35) as Rgb,
        density: 1.2 + (1 - clarity) * 5,
        // rain: small drops stay see-through
        minOpacity: 1 - clarity * (p.start === 'rain' ? 0.65 : 0.5),
        reflect: 0.3 + (p.glossiness as number) * 0.9,
        glint: 0.3 + (p.glossiness as number) * 0.9,
        gloss: 20 + (p.glossiness as number) * 260,
        glow: 0,
      };
      feel = { visc: p.thickness as number, cohesion: 0.1 + (p.thickness as number) * 0.2 };
    } else {
      look = LIQUID_LOOKS[p.look as string] ?? LIQUID_LOOKS.water;
      feel = FEEL[p.look as Exclude<Look, 'custom'>] ?? FEEL.water;
    }

    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    // graphics card or processor: the card is the default; when it cannot run this many particles the processor takes over (capped)
    const wantGpu = p.device !== 'cpu';
    const gpuCount = COUNT[key];
    const useGpu = wantGpu && !liquidGpuStatus.unavailable && canRunLiquidOnGpu(ctx.gpu, gpuCount);
    const spec: LiquidSpec = {
      device: useGpu ? 'gpu' : 'cpu',
      count: useGpu ? gpuCount : Math.min(gpuCount, CPU_MAX_PARTICLES),
      start: p.start as LiquidStart,
      // rain's drop size comes from the area, its Amount is how much falls (flow)
      volume: p.start === 'rain' ? 0 : r3(2.4 * (p.amount as number)),
      ...(p.start === 'rain' ? { flow: r3(p.amount as number) } : {}),
      ...(p.start === 'rain' && (p.slant as number) > 0 ? { slant: r3(p.slant as number), slantDir: r3(p.slantDir as number) } : {}),
      pour: [r3(p.pourX as number), r3(p.pourZ as number)],
      height: r3(p.pourHeight as number),
      container: p.container as LiquidContainer,
      boxW: r3(p.boxWidth as number),
      boxD: r3(p.boxDepth as number),
      floor: r3(p.floorHeight as number),
      gravity: r3(p.gravity as number),
      viscosity: r3(feel.visc),
      cohesion: r3(feel.cohesion),
      fps,
    };
    const floaters = normalizeFloaters(p.floaters);
    if (floaters.length) spec.floaters = floaters;
    const thingsWired = ctx.inputSignature('things') !== '';
    // two Liquid 3D nodes that look the same but have different things wired must not share a run
    if (thingsWired) spec.feed = ctx.path;

    // time: the liquid starts at "Start at"; with Loop on it starts again from there every loop
    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const frame = ctx.time.loop ? ((ctx.time.frame % total) + total) % total : ctx.time.frame;
    const k = Math.max(0, frame - Math.round((p.startAt as number) * fps));
    // the solid things wired in: now, and at another frame of the run (asked for at that time)
    const place: [number, number, number] = [(p.posX as number) || 0, (p.posY as number) || 0, (p.posZ as number) || 0];
    // rain always lands on the thing itself: on boxes it would lie on air (and no rain is older than the setting's old meaning)
    const realShapes = p.start === 'rain' || p.thingsShape !== 'box';
    const currentSet = shiftColliders(collidersFromModels((ctx.in.things as ModelValue[] | undefined) ?? [], realShapes), place);
    const wires = ((ctx.in.things as ModelValue[] | undefined) ?? []).length;
    const startFrame = Math.round((p.startAt as number) * fps);
    const feedFor = (r: LiquidRunLike) =>
      thingsWired
        ? prepareFeed(r, k, {
            varies: ctx.inputVaries('things'),
            current: currentSet,
            currentFrame: k,
            at: async (f) => {
              const at = { seconds: (startFrame + f) / fps };
              const models: (ModelValue | null)[] = [];
              for (let w = 0; w < wires; w++) models.push((await ctx.pull('things', { ...at, wire: w })) as ModelValue | null);
              return shiftColliders(collidersFromModels(models, realShapes), place);
            },
          })
        : Promise.resolve(undefined);
    let run: LiquidRunLike | null = null;
    if (spec.device === 'gpu') {
      try {
        run = getLiquidRun(spec, () => {
          const r = makeLiquidGpuRun(spec, ctx.gpu);
          if (!r) throw new Error('liquid: graphics card run not available');
          return r;
        }, ctx.gpu.device);
      } catch {
        liquidGpuStatus.unavailable = true;
        run = null;
      }
    }
    if (!run) {
      spec.device = 'cpu';
      spec.count = Math.min(spec.count, CPU_MAX_PARTICLES);
      run = getLiquidRun(spec);
    }
    let positions: Float32Array;
    // rain is drawn from two frames (the streaks of the falling drops)
    let before: Float32Array | null = null;
    // and, for a 3D Scene, from the frames before it: where the water on things has been
    let history: { frame: number; positions: Float32Array }[] = [];
    const wantWet = spec.start === 'rain' && ctx.wants('model');
    const fetch = async (r: LiquidRunLike) => {
      const feed = await feedFor(r);
      const opts = { lookahead: ctx.quality === 'preview' };
      history = [];
      // (oldest first: a run that holds only its last frames never has to go back)
      if (wantWet) for (const f of wetFrames(k, spec.count)) history.push({ frame: f, positions: await r.get(f, feed, opts) });
      if (spec.start === 'rain') before = await r.get(Math.max(0, k - 1), feed, opts);
      return r.get(k, feed, opts);
    };
    try {
      positions = await fetch(run);
    } catch (e) {
      if (spec.device !== 'gpu') throw e;
      // the graphics card failed mid-run (for example it was reset): carry on with the processor
      liquidGpuStatus.unavailable = true;
      spec.device = 'cpu';
      spec.count = Math.min(spec.count, CPU_MAX_PARTICLES);
      run = getLiquidRun(spec);
      positions = await fetch(run);
    }
    let streaks: { data: Float32Array; width: number; look: Float32Array } | undefined;
    // the normal view draws lone rain drops one by one; Raytraced takes them all from `positions`
    let split: ReturnType<typeof splitBeads> | undefined;
    if (before) {
      const seen = rainInSight(run, positions, before, k, currentSet);
      positions = seen.drops;
      split = seen.split;
      streaks = { data: seen.streaks, width: run.spacing * STREAK_WIDTH, look: seen.look };
      if (frame >= Math.round((p.startAt as number) * fps)) {
        const around = airRain({ center: spec.pour, boxW: spec.boxW, boxD: spec.boxD, floor: spec.floor, top: spec.floor + spec.height, birth: rainAir(spec).birth, frame: k, fps, flow: spec.flow ?? 1, amount: p.airRain as number });
        const join = (a: Float32Array, b: Float32Array) => {
          const all = new Float32Array(a.length + b.length);
          all.set(a);
          all.set(b, a.length);
          return all;
        };
        streaks = { data: join(streaks.data, around.data), width: streaks.width, look: join(streaks.look, around.look) };
      }
    }
    // where each floating thing is now: the Motion wire of the object it belongs to
    const out: Record<string, unknown> = {};
    const bodies = floaters.length ? run.bodies(k) : null;
    floaters.forEach((_, i) => {
      const o = i * BODY_V4 * 4;
      const b = bodies && bodies.length > o + 7 ? bodies : null;
      out[floaterPort(i + 1)] = b
        ? ({ kind: 'motion', pos: [r3(b[o] + place[0]), r3(b[o + 1] + place[1]), r3(b[o + 2] + place[2])], rot: eulerFromQuat([b[o + 4], b[o + 5], b[o + 6], b[o + 7]]).map(r3), ...(ctx.in.camera ? { camera: ctx.in.camera } : {}) } as MotionValue)
        : null;
    });

    const drawn = spec.start === 'rain' ? run.spacing * RAIN_THIN : run.spacing;
    const cam: CameraValue = ctx.in.camera ?? simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.6, x: 0.5, y: 0.5, width: size.width, height: size.height });
    const az = ((p.lightAzimuth as number) * Math.PI) / 180;
    const el = ((p.lightElevation as number) * Math.PI) / 180;
    const { image, depth } = renderLiquid(ctx.gpu, {
      positions: split?.pool ?? positions,
      beads: split?.beads,
      spacing: drawn,
      center: [0, spec.floor + 0.6, 0],
      offset: place,
      camera: cam,
      size: { width: size.width, height: size.height, unit: size.unit ?? 1 },
      look,
      light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
      env: ctx.in.environment ?? null,
      skyTop: [0.16, 0.4, 0.88],
      skyHorizon: [0.92, 0.96, 1],
      wantDepth: ctx.wants('depth'),
      streaks,
    });
    let model = null;
    if (ctx.wants('model')) {
      const rain = spec.start === 'rain';
      const w = spec.container === 'box' || rain ? spec.boxW / 2 : 2;
      const d = spec.container === 'box' || rain ? spec.boxD / 2 : 2;
      const top = spec.floor + (rain ? Math.max(1.5, spec.height + 0.2) : 1.5);
      let wet: RainWet | undefined;
      if (wantWet) {
        const last = history[history.length - 1].positions;
        const things = (ctx.in.things as ModelValue[] | undefined) ?? [];
        const key = `${k} ${currentSet.sig} ${p.fineDrops} ${spec.flow} ${spec.floor} ${run.spacing}`;
        const hit = wetSeen.get(last);
        wet = hit?.key === key ? hit.wet : undefined;
        if (!wet) {
          const parts = things.flatMap((m) => m?.parts ?? []).map((q) => (q.matrix.length === 16 ? { ...q, matrix: q.matrix.map((v, i) => (i >= 12 && i < 15 ? v - place[i - 12] : v)) } : q));
          wet = rainWet({ history, frame: k, set: currentSet, parts, spacing: run.spacing, fps, birth: rainAir(spec).birth, top: spec.floor + spec.height, floor: spec.container === 'none' ? null : spec.floor, gravity: spec.gravity, flow: spec.flow ?? 1, fineShare: p.fineDrops as number });
          wetSeen.set(last, { key, wet });
        }
      }
      model = modelValue([liquidPart({ positions: wet ? wet.pool : positions, spacing: drawn, look, ...(streaks ? { streaks } : {}), ...(wet ? { wet } : {}), box: { min: [-w, spec.floor, -d], max: [w, top, d] } }, place)]);
    }
    return { image, depth, model, ...out } as never;
  },
});
