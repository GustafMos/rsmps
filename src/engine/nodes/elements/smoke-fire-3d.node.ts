import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { FIRE_LOOK_NAMES, GAS_QUALITY, defaultGasCamera, fireGeo, fireLook, fireSpec, qualityOf, type FireParams } from '../../lib/gas/looks';
import { cacheEstimate, gasFrame, pickField, runGasCache } from '../../lib/gas/node-run';
import { gasToAtlas, renderGas } from '../../lib/gas/render';
import { gasPart, modelValue } from '../../lib/model-value';
import { gasPointsGpu } from '../../lib/volume-points';
import { gasSignature } from '../../lib/gas/sim';
import { splatEmission, type Emission } from '../../lib/gas/points-source';
import { pointsOnCpu } from '../../lib/points-gpu';
import { jobSolid, liveSolid } from '../../lib/gas/obstacles';
import { seamLoopFrames } from '../../lib/loop-seam';
import type { ImageValue, NodeGpu, PointsValue } from '../../types';

/** One frame's emission of a points value (the value is immutable, so the splat is kept with it). */
const splats = new WeakMap<PointsValue, Map<string, Emission>>();
async function emissionOf(gpu: NodeGpu, raw: PointsValue, geo: ReturnType<typeof fireGeo>): Promise<Emission> {
  const key = `${geo.nx}x${geo.ny}x${geo.nz}|${geo.cell}|${geo.lo.join(',')}`;
  let m = splats.get(raw);
  if (!m) splats.set(raw, (m = new Map()));
  let hit = m.get(key);
  if (!hit) {
    hit = splatEmission(await pointsOnCpu(gpu, raw), geo);
    if (m.size > 3) m.clear();
    m.set(key, hit);
  }
  return hit;
}

/**
 * Smoke & Fire 3D: real-time 3D fire, smoke and steam. A 3D grid gas simulation on the GPU (lib/gas/sim.ts: heat makes the gas rise, swirls
 * roll up, burning fuel makes flame and smoke) ray-marched through the same camera as 3D Object and Liquid 3D (lib/gas/render.ts), so it lines
 * up with them in a Stack. With nothing wired it is a small campfire on the floor (y = -1, where a default 3D Object stands).
 *
 * Time: frame k = the simulation stepped k times (a campfire has already been burning for a moment when frame 0 shows). Playing forward continues
 * from the kept state, scrubbing back builds again from a copy of frame 0 (or from empty); with Loop on the frames repeat every loop, and
 * Loop seam = Blend (the default) mixes the last moments into the warm-up before frame 0, so there is no jump. "Cache simulation" (Process mode)
 * simulates the whole project once and stores the 8-bit grid of every frame, so playback is smooth and the camera can still move.
 */

const FLOOR = -1;
/** The gas settings, with the solid switch on when things are wired into "Things in the fire". */
const specOf = (p: FireParams, fps: number, things: boolean) => {
  const spec = fireSpec(p, fireGeo(p, FLOOR), fps);
  return things ? { ...spec, solid: true } : spec;
};
const isCustom = (p: Record<string, unknown>) => p.look === 'custom';
const hasGlow = (p: Record<string, unknown>) => p.look === undefined || p.look === 'campfire' || p.look === 'torch' || (p.look === 'custom' && (p.customFlame as number) > 0.02);

export default defineNode({
  id: 'smoke-fire-3d',
  title: 'Smoke & Fire 3D',
  category: 'elements',
  description:
    'Real-time 3D fire, smoke and steam. Add it and a small campfire burns on the floor, with smoke rising from it. Pick a Look (Campfire, Torch, Smoke column, Steam, Chimney smoke), blow wind through it, move the fire, make it bigger. Seen through the same Camera as 3D Objects, so it lines up with them in a Stack. Heavy scenes can be cached so they play smoothly.',
  guide: {
    does: 'Fire and smoke that really flows: flames flicker and lick upward, smoke billows, rises and drifts in the wind. It shows a campfire as soon as you add it, with nothing wired.',
    steps: [
      'Add it. A small campfire already burns on the floor (y = -1, where a default 3D Object stands). Pick a Look: Campfire, Torch, Smoke column, Steam or Chimney smoke. Size makes it bigger, Amount is how much fuel it burns. Flame color changes the fire; Your own colors lets you pick a Core color (the hot middle) and an Edge color (the tips).',
            'To put it among 3D Objects: right-click it and choose "Put in a 3D Scene". The fire then burns inside the scene: objects in front hide it, it hides what is behind it, and the scene\'s Camera and light are used. It also lights the 3D Objects near it with a warm flickering glow (switch "Lights the scene" off to stop that). (The older way still works: a Stack with the same Camera, and the Hide behind switch.)',
      'To set something on fire: wire Points into "Burn from these points" (a Simulate Points cloud, or a model\'s skin from To Points), or right-click a node that makes points and choose "Set on fire". The campfire is then replaced: fire and smoke pour out of every point, where it is and as it moves. Bigger points burn more, brighter points burn hotter, and old points fade. The points must be inside the invisible box (2 wide at Size 1: raise Size for a bigger cloud). It is calculated live, one step per frame, and repeats every loop (Loop seam, under Quality, blends the end into the start). For a heavy scene press "Cache simulation" in the panel: it calculates every frame once and then plays from it; if you change the fire, press it again. In a project set to Live this happens by itself: a moment after you stop changing it, it caches in the background while everything else keeps playing, and shows a striped "Caching in the background" card until it is ready. Any result can also be baked with the Cache / Bake node.',
      'Wind strength blows it sideways; Wind direction says where to (0 = to the right, 90 = away from the camera). Source X and Source Z move where it burns. Quality sets how finely the air is simulated: Phone-friendly is light enough for real time. To put things in the fire: select the fire and tick the objects standing in it (the list "Things in the fire"). The smoke and flames then flow round them instead of through them.',
    ],
    seeAlso: ['simulate-points', 'to-points', 'explosion-3d', 'liquid-3d', 'fog-3d', 'object-3d', 'cache'],
  },
  keywords: ['fire', 'smoke', 'steam', 'flame', 'campfire', 'torch', 'bonfire', 'chimney', 'burn', 'burning', 'fume', 'simulation', 'volumetric', 'vapor', 'candle', '3d', 'fluid'],
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    points: { type: 'points', label: 'Burn from these points' },
    sizeFrom: { type: 'image', label: 'Size from' },
    things: { type: 'model', multi: true, label: 'Things in the fire', addLabel: '+ add thing', visibleIf: () => false },
    hide: { type: 'image', label: 'Hide behind (Depth)', visibleIf: (p) => p.hideBehind === true },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    depth: { type: 'image', label: 'Depth' },
    model: { type: 'model', label: '3D Model' },
    points: { type: 'points', label: 'Points', hint: 'A point wherever the smoke and fire are thick enough, coloured like the look and moving with the air. Its Color alpha is how thick it is there.' },
  },
  optionalOutputs: ['depth', 'model', 'points'],
  skippableOutputs: ['image'],
  defaultPins: ['look', 'amount'],
  params: {
    look: {
      type: 'enum',
      default: 'campfire',
      label: 'Look',
      hint: 'What is burning. Campfire is a wide flame with a little smoke. Torch is a thin tall flame. Smoke column is dark smoke with no flame. Steam is white and light. Chimney smoke is grey and narrow. Custom lets you choose the flame, smoke and size yourself.',
      options: (Object.keys(FIRE_LOOK_NAMES) as (keyof typeof FIRE_LOOK_NAMES)[]).map((value) => ({ value, label: FIRE_LOOK_NAMES[value] })),
    },
    size: { type: 'number', default: 1, min: 0.2, max: 5, softMax: 3, step: 0.01, label: 'Size', hint: 'How big the whole fire is. 1 is a small campfire next to a default 3D Object.' },
    amount: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: 'Amount', hint: 'How much it burns or smokes. Higher is a bigger, fiercer fire and thicker smoke. Lower is a small flame.' },
    flameColor: {
      type: 'enum',
      default: 'natural',
      label: 'Flame color',
      group: 'Fire',
      hint: 'The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color.',
      visibleIf: hasGlow,
      options: [
        { value: 'natural', label: 'Natural' },
        { value: 'blue', label: 'Blue' },
        { value: 'green', label: 'Green' },
        { value: 'purple', label: 'Purple' },
        { value: 'custom', label: 'Your own colors' },
      ],
    },
    flameInner: { type: 'color', default: [1, 0.8, 0.25, 1], label: 'Core color', group: 'Fire', hint: 'The color in the hottest middle of the flame.', visibleIf: (p) => hasGlow(p) && p.flameColor === 'custom' },
    flameOuter: { type: 'color', default: [1, 0.3, 0.04, 1], label: 'Edge color', group: 'Fire', hint: 'The color at the tips and edges of the flame.', visibleIf: (p) => hasGlow(p) && p.flameColor === 'custom' },
    windStrength: { type: 'number', default: 0, min: 0, max: 4, softMax: 2, step: 0.01, label: 'Wind', group: 'Wind', hint: 'How hard the wind blows it sideways. 0 is still air.' },
    windDirection: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Wind direction', group: 'Wind', hint: '0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera.', visibleIf: (p) => (p.windStrength as number) > 0 },
    sourceX: { type: 'number', default: 0, min: -4, max: 4, step: 0.01, scrubSpan: 4, label: 'Source X', group: 'Source', hint: 'Where it burns: left and right. 0 is the middle.' },
    sourceZ: { type: 'number', default: 0, min: -4, max: 4, step: 0.01, scrubSpan: 4, label: 'Source Z', group: 'Source', hint: 'Where it burns: toward or away from the camera (away is positive).' },
    quality: {
      type: 'enum',
      default: 'phone',
      label: 'Quality',
      group: 'Quality',
      hint: 'How finely the air is calculated. Phone-friendly (about 40 cells across) plays in real time on a phone. Normal (64) and High (96) look finer and swirlier but are slower to calculate.',
      options: (['phone', 'normal', 'high'] as const).map((value) => ({ value, label: GAS_QUALITY[value].name })),
    },
    loopSeam: {
      advanced: true,
      type: 'enum',
      default: 'blend',
      absent: 'restart', // projects saved before this setting start over at every loop, as before
      label: 'Loop seam',
      group: 'Quality',
      hint: '@@HINT@@',
      options: [
        { value: 'blend', label: 'Blend' },
        { value: 'restart', label: 'Start over' },
      ],
    },
    simulation: {
      type: 'enum',
      default: 'live',
      label: 'Simulation',
      group: 'Quality',
      hint: 'Live calculates the fire as you play, one step per frame. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for heavy scenes, and the camera can still move. If the fire has changed since, it shows live again until you cache again.',
      options: [
        { value: 'live', label: 'Live' },
        { value: 'cache', label: 'Use cache' },
      ],
    },
    rise: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Rise', group: 'Fire', hint: 'How strongly hot air lifts the flames and smoke. Lower is a lazy flame, higher is a roaring one.' },
    swirl: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Swirl', group: 'Fire', hint: 'How much it twists and flickers. 0 is smooth and calm.' },
    coolDown: { advanced: true, type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Cool-down', group: 'Fire', hint: 'How fast the flame cools and goes out as it rises. Higher is a short flame, lower is a tall one.', visibleIf: hasGlow },
    smokeDarkness: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Smoke darkness', group: 'Fire', hint: 'How dark and thick the smoke looks. 0 is pale and thin, 2 is black and heavy.' },
    boxHeight: { advanced: true, type: 'number', default: 3, min: 1, max: 6, step: 0.01, label: 'Box height', group: 'Box', hint: 'How tall the invisible box the fire lives in is (at Size 1). Smoke fades out at the top. Taller boxes use more cells.' },
    alreadyBurning: { advanced: true, type: 'bool', default: true, label: 'Burning at start', group: 'Box', hint: 'On: the fire has been burning for a moment when the project starts, so the first picture already shows flames and smoke. Off: it starts from nothing.' },
    customFlame: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Flame', group: 'Custom look', hint: 'How much flame. 0 is smoke only.', visibleIf: isCustom },
    customSmoke: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: 'Smoke', group: 'Custom look', hint: 'How much smoke comes off it.', visibleIf: isCustom },
    customSourceSize: { advanced: true, type: 'number', default: 0.4, min: 0.1, max: 1.5, step: 0.01, label: 'Width', group: 'Custom look', hint: 'How wide the burning spot is, in scene units.', visibleIf: isCustom },
    customSmokeColor: { advanced: true, type: 'color', default: [0.2, 0.19, 0.18, 1], label: 'Smoke color', group: 'Custom look', hint: 'The color of the smoke.', visibleIf: isCustom },
    lightsScene: { type: 'bool', default: true, label: 'Lights the scene', hint: 'Inside a 3D Scene, the side of each 3D Object that faces the fire glows warm and flickers with the flames; the closer it is, the brighter. Smoke and fog alone give no light. Switch it off for an unlit scene.' },
    hideBehind: { advanced: true, type: 'bool', default: false, label: 'Hide behind', group: 'Layering', hint: 'Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the smoke and fire.' },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', advanced: true, group: 'Lighting', hint: 'Left to right.' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    lightFromCamera: { type: 'bool', default: true, label: 'Light from camera', advanced: true, group: 'Lighting', hint: 'When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above.' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting', visibleIf: () => false },
  },
  process: {
    title: 'Cache simulation',
    description: 'Calculate the fire for every frame of the project once and store it. It then plays from that stored calculation by itself (Simulation switches to Use cache). The camera can still move.',
    standIn: 'preview',
    backgroundInLive: true,
    paramsOnDone: { simulation: 'cache' },
    required: 'never',
    gpu: true,
    signature: (p, inputs) => gasSignature(specOf({ ...(p as unknown as FireParams), fromPoints: !!inputs.points }, 30, !!inputs.things)) + (inputs.points ? `|${inputs.points}` : '') + (inputs.things ? `|things:${inputs.things}` : '') + (p.loopSeam === 'blend' ? '|seam' : ''),
    estimate: (p, project) => cacheEstimate(fireSpec(p as unknown as FireParams, fireGeo(p as unknown as FireParams, FLOOR), project.fps), Math.max(1, Math.round(project.duration * project.fps))),
    async run(job) {
      const p = job.params as unknown as FireParams;
      const geo = fireGeo(p, FLOOR);
      // points wired: they are the source, pulled frame by frame as the cache runs
      const first = await job.pull('points', { frame: 0, quality: 'final' });
      const wired = first.value !== null && first.value !== undefined;
      first.release();
      // things in the fire: each frame's models are pulled as the cache runs and turned into solid cells
      const solidAt = await jobSolid(job, geo);
      const spec = specOf({ ...p, fromPoints: wired }, job.fps, !!solidAt);
      const loopFrames = seamLoopFrames(job.params.loopSeam, job.loop, job.loopSeconds ?? job.duration, job.fps);
      if (!wired) return runGasCache(job, spec, undefined, solidAt, loopFrames);
      return runGasCache(job, spec, async (frame) => {
        const pulled = await job.pull('points', { frame, quality: 'final' });
        try {
          const v = pulled.value as PointsValue | null;
          if (!v || v.count <= 0) return null;
          return splatEmission(v.gpu && v.P.length === 0 ? await pointsOnCpu(job.gpu as unknown as NodeGpu, v) : v, geo).data;
        } finally {
          pulled.release();
        }
      }, undefined, loopFrames);
    },
  },
  heavy: {
    best: () => ({ quality: 'high', simulation: 'live' }),
    liveWarning: (p, { cached }) => {
      if (p.simulation === 'cache') return cached ? null : 'Set to use the cache, but it is not cached yet. Press Cache simulation, or pick Phone-friendly.';
      return p.quality === 'phone' ? null : 'Smoke and fire is calculated live at this quality and may stutter. Cache it (Cache simulation) or pick Phone-friendly.';
    },
  },
  summary: (p, wired) => `${wired?.has('points') ? 'Burning from the points · ' : ''}${wired?.has('things') ? 'flows round the things in it · ' : ''}${FIRE_LOOK_NAMES[p.look as keyof typeof FIRE_LOOK_NAMES] ?? 'Campfire'} · ${GAS_QUALITY[qualityOf(p.quality)].name} · ${p.simulation === 'cache' ? 'cached (live if out of date)' : 'live'}`,
  async render(ctx) {
    const p = applyCameraLight(ctx.params as typeof ctx.params & { ambient: number }, ctx.in.camera);
    const raw = ctx.in.points as PointsValue | null | undefined;
    const fp = { ...(p as unknown as FireParams), fromPoints: !!raw };
    const size = ctx.in.sizeFrom ?? ctx.canvas;
    const fps = ctx.time.fps;
    const geo = fireGeo(fp, FLOOR);
    // things in the fire: this frame's models become solid cells (kept per model, so a still thing costs nothing)
    const solid = liveSolid(ctx.in.things, geo);
    const spec = specOf(fp, fps, solid !== undefined);
    const frame = gasFrame(ctx.time);
    // points as the source: this frame's emission grid (nothing emits when the cloud is empty)
    const emission = raw ? (raw.count > 0 ? (await emissionOf(ctx.gpu, raw, geo)).data : null) : undefined;
    // Loop seam: blended only with Loop on (the clock is only asked for the loop then)
    const loopFrames = ctx.params.loopSeam === 'blend' && ctx.time.loop ? seamLoopFrames('blend', true, ctx.time.loopSeconds, fps) : 0;
    const field = await pickField(ctx.gpu, ctx.process, spec, frame, p.simulation, emission, solid, { loopFrames, velocity: ctx.wants('points') });
    if (!field) {
      // Being cached in the background: not live, and nothing stored to show yet.
      const card = await ctx.process!.standIn();
      return { image: card.image ?? null, depth: null, model: null, points: null } as never;
    }
    const az = (p.lightAzimuth * Math.PI) / 180;
    const el = (p.lightElevation * Math.PI) / 180;
    const camera = ctx.in.camera ?? defaultGasCamera(size.width, size.height);
    // The picture itself is only drawn when something uses it (a part wired to a 3D Scene only gives its 3D Model, which the scene draws).
    let image: ImageValue | null = null;
    let depth: ImageValue | null = null;
    if (ctx.wants('image') || ctx.wants('depth')) {
      ({ image, depth } = renderGas(ctx.gpu, {
        field: field.buffer,
        nx: geo.nx,
        ny: geo.ny,
        nz: geo.nz,
        lo: geo.lo,
        hi: geo.hi,
        camera,
        size: { width: size.width, height: size.height, unit: size.unit ?? 1 },
        light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
        time: frame / fps,
        look: fireLook(fp),
        hide: p.hideBehind ? ((ctx.in.hide as ImageValue | null) ?? null) : null,
        wantDepth: ctx.wants('depth'),
        maxSteps: geo.nx > 64 ? 150 : 110,
      }));
    }
    // for a 3D Scene: this frame's field as a picture of tiles that rides on the model wire (the scene draws it with its own camera and sun)
    let model = null;
    let points = null;
    if (ctx.wants('model') || ctx.wants('points')) {
      const atlas = gasToAtlas(ctx.gpu, field.buffer, geo.nx, geo.ny, geo.nz, size.unit ?? 1);
      if (ctx.wants('model')) model = modelValue([
        gasPart({
          atlas: atlas.image,
          cols: atlas.cols,
          nx: geo.nx,
          ny: geo.ny,
          nz: geo.nz,
          lo: geo.lo,
          hi: geo.hi,
          look: fireLook(fp),
          time: frame / fps,
          maxSteps: geo.nx > 64 ? 150 : 110,
          lights: p.lightsScene !== false,
        }),
      ]);
      if (ctx.wants('points')) points = gasPointsGpu(ctx.gpu, { atlas: atlas.image, cols: atlas.cols, nx: geo.nx, ny: geo.ny, nz: geo.nz, lo: geo.lo, hi: geo.hi, look: fireLook(fp), velocity: field.velocity });
    }
    field.release();
    return { image, depth, model, points } as never;
  },
});
