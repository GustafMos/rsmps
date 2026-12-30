import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { BLAST_LOOK_NAMES, GAS_QUALITY, blastGeo, blastLook, blastSparks, blastSpec, defaultGasCamera, qualityOf, type BlastParams } from '../../lib/gas/looks';
import { jobSolid, liveSolid } from '../../lib/gas/obstacles';
import { cacheEstimate, gasFrame, pickField, runGasCache } from '../../lib/gas/node-run';
import { gasToAtlas, renderGas } from '../../lib/gas/render';
import { gasPart, modelValue } from '../../lib/model-value';
import { gasPointsGpu } from '../../lib/volume-points';
import { gasSignature } from '../../lib/gas/sim';
import { seamLoopFrames } from '../../lib/loop-seam';
import type { BlastValue, ImageValue } from '../../types';

/**
 * Explosion 3D: a real-time 3D explosion. At "Go off at" a burst of hot fuel is thrown into the same gas simulation as Smoke & Fire 3D
 * (lib/gas): the fireball expands (burning gas expands the air), rises, cools and turns into a rolling dark smoke cloud that fades.
 * Optional sparks are drawn into the same picture. Same camera maths as 3D Object, so it lines up in a Stack. Before Go off at the box is
 * empty. Time, Loop and "Cache simulation" work exactly as in Smoke & Fire 3D.
 */

const FLOOR = -1;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The blast as pure data from the settings alone: where, when, how far and how hard it pushes. It does not change with time. */
function blastFromParams(p: { size: number; power: number; push: number; goOffAt: number; positionX: number; positionY: number; positionZ: number }): BlastValue {
  return { kind: 'blast', center: [r3(p.positionX), r3(p.positionY), r3(p.positionZ)], at: r3(p.goOffAt), radius: r3(2.5 * p.size), speed: r3(8 * p.power * p.push) };
}

/** The gas settings, with the solid switch on when things are wired into "Things in blast". */
const specOf = (p: BlastParams, fps: number, things: boolean) => {
  const spec = blastSpec(p, blastGeo(p, FLOOR), fps);
  return things ? { ...spec, solid: true } : spec;
};
const hasFlame = (p: Record<string, unknown>) => p.look !== 'dust';
const isCustom = (p: Record<string, unknown>) => p.look === 'custom';

export default defineNode({
  id: 'explosion-3d',
  title: 'Explosion 3D',
  category: 'elements',
  description:
    'A real-time 3D explosion: a fireball bursts out, rises and turns into a rolling cloud of dark smoke that fades. Add it and a fireball goes off half a second in. Pick a Look (Fireball, Smoky blast, Dust burst), how big and how powerful, and when it goes off. Seen through the same Camera as 3D Objects, so it lines up with them in a Stack.',
  guide: {
    does: 'An explosion that really flows: a flash and fireball, then a billowing smoke cloud that rolls up and fades, with sparks flying out. It plays as soon as you add it, with nothing wired.',
    steps: [
      'Add it. A fireball goes off half a second in, above the floor (y = -1, where a default 3D Object stands). Pick a Look: Fireball (bright flame and dark smoke), Smoky blast or Dust burst.',
      'Go off at is the second it explodes. Size makes it bigger. Power makes it fiercer and faster. Position X, Y and Z move where it goes off. Flame color changes the fire and sparks; Your own colors lets you pick a Core color and an Edge color.',
      'To put it among 3D Objects: right-click it and choose "Put in a 3D Scene". The blast then goes off inside the scene: objects in front hide it, it hides what is behind it, and the scene\'s Camera and light are used. It also lights the 3D Objects near it with a warm flickering glow (switch "Lights the scene" off to stop that). To blow objects away, select the explosion and tick them in the "Blows these away" list: they fall under Physics and fly off when it goes off (Push, in the advanced settings, is how hard). To make the fire and smoke flow round solid objects, tick them in the "Things in the blast" list.',
      'It is calculated live, one step per frame, and goes off again every loop (Loop seam, under Quality, fades the leftover smoke out first). For a heavy scene press "Cache simulation" in the panel: it calculates every frame once and then plays from it. In a project set to Live this happens by itself: a moment after you stop changing it, it caches in the background while everything else keeps playing, and shows a striped "Caching in the background" card until it is ready. Any result can also be baked into pictures with the Cache / Bake node.',
    ],
    seeAlso: ['physics', 'smoke-fire-3d', 'liquid-3d', 'object-3d', 'cache'],
  },
  keywords: ['explosion', 'explode', 'blast', 'fireball', 'bomb', 'boom', 'detonation', 'mushroom cloud', 'dust', 'smoke', 'fire', 'burst', 'debris', 'sparks', 'simulation', '3d', 'vfx'],
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    sizeFrom: { type: 'image', label: 'Size from' },
    // afterSlot: the Blast output does not read the things, so an object this blast throws (Physics) can also block it without a loop
    things: { type: 'model', multi: true, afterSlot: true, label: 'Things in blast', addLabel: '+ add thing', visibleIf: () => false },
    hide: { type: 'image', label: 'Hide behind (Depth)', visibleIf: (p) => p.hideBehind === true },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    depth: { type: 'image', label: 'Depth' },
    model: { type: 'model', label: '3D Model' },
    blast: { type: 'blast', slot: true, label: 'Blast', hint: 'The explosion as a push: wire it into a Physics node (Explosion socket) and the objects in it fly away when it goes off.' },
    points: { type: 'points', label: 'Points', hint: 'A point wherever the smoke and fire are thick enough, coloured like the look and moving with the air. Its Color alpha is how thick it is there.' },
  },
  optionalOutputs: ['image', 'depth', 'model', 'points', 'blast'],
  defaultPins: ['look', 'goOffAt'],
  params: {
    look: {
      type: 'enum',
      default: 'fireball',
      label: 'Look',
      hint: 'What kind of blast. Fireball is bright flame and dark smoke. Smoky blast is mostly thick dark smoke. Dust burst is a cloud of dust with no fire. Custom lets you choose.',
      options: (Object.keys(BLAST_LOOK_NAMES) as (keyof typeof BLAST_LOOK_NAMES)[]).map((value) => ({ value, label: BLAST_LOOK_NAMES[value] })),
    },
    size: { type: 'number', default: 1, min: 0.2, max: 4, softMax: 3, step: 0.01, label: 'Size', hint: 'How big the explosion is. 1 fills the view next to a default 3D Object.' },
    power: { type: 'number', default: 1, min: 0.3, max: 2, step: 0.01, label: 'Power', hint: 'How violent it is: a fiercer, faster, bigger fireball. Lower is a small puff.' },
    goOffAt: { type: 'number', moment: true, default: 0.5, min: 0, max: 600, softMax: 10, step: 0.01, unit: 's', label: 'Go off at', hint: 'The second the explosion goes off. Before it the picture is empty. With Loop on it goes off again every loop.' },
    positionX: { type: 'number', default: 0, min: -4, max: 4, step: 0.01, scrubSpan: 4, label: 'Position X', group: 'Position', hint: 'Where it goes off: left and right. 0 is the middle.' },
    positionY: { type: 'number', default: -0.4, min: -1, max: 4, step: 0.01, scrubSpan: 4, label: 'Position Y', group: 'Position', hint: 'How high it goes off. -1 is the floor, where a default 3D Object stands.' },
    positionZ: { type: 'number', default: 0, min: -4, max: 4, step: 0.01, scrubSpan: 4, label: 'Position Z', group: 'Position', hint: 'Toward or away from the camera (away is positive).' },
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
      hint: 'What happens when Loop brings you back to the start. Blend: whatever smoke is left fades away over the last moments, then the explosion goes off again. Start over: it vanishes at once. No effect with Loop off.',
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
      hint: 'Live calculates the explosion as you play, one step per frame. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for heavy scenes, and the camera can still move. If the explosion has changed since, it shows live again until you cache again.',
      options: [
        { value: 'live', label: 'Live' },
        { value: 'cache', label: 'Use cache' },
      ],
    },
    smokeLinger: { advanced: true, type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Smoke linger', group: 'Blast', hint: 'How long the smoke cloud hangs around before it fades. Higher stays longer.' },
    rise: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Rise', group: 'Blast', hint: 'How strongly the hot cloud lifts. Higher gives a taller mushroom.' },
    swirl: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Swirl', group: 'Blast', hint: 'How much the cloud rolls and billows. 0 is smooth.' },
    flash: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Flash brightness', group: 'Blast', hint: 'How bright the flash is in the first moment. 0 is no flash.' },
    sparks: { advanced: true, type: 'number', default: 1, min: 0, max: 1.2, step: 0.01, label: 'Sparks', group: 'Blast', hint: 'Hot specks that fly out and fall. 0 is none.', visibleIf: (p) => p.look !== 'dust' },
    flameColor: {
      type: 'enum',
      default: 'natural',
      label: 'Flame color',
      hint: 'The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color.',
      visibleIf: hasFlame,
      options: [
        { value: 'natural', label: 'Natural' },
        { value: 'blue', label: 'Blue' },
        { value: 'green', label: 'Green' },
        { value: 'purple', label: 'Purple' },
        { value: 'custom', label: 'Your own colors' },
      ],
    },
    flameInner: { type: 'color', default: [1, 0.8, 0.25, 1], label: 'Core color', hint: 'The color in the hottest middle of the flame.', visibleIf: (p) => hasFlame(p) && p.flameColor === 'custom' },
    flameOuter: { type: 'color', default: [1, 0.3, 0.04, 1], label: 'Edge color', hint: 'The color at the tips and edges of the flame.', visibleIf: (p) => hasFlame(p) && p.flameColor === 'custom' },
    customFire: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Fire', group: 'Custom look', hint: 'How much flame. 0 is smoke only.', visibleIf: isCustom },
    customSmoke: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Smoke', group: 'Custom look', hint: 'How much smoke.', visibleIf: isCustom },
    customSmokeColor: { advanced: true, type: 'color', default: [0.12, 0.115, 0.11, 1], label: 'Smoke color', group: 'Custom look', hint: 'The color of the smoke.', visibleIf: isCustom },
    lightsScene: { type: 'bool', default: true, label: 'Lights the scene', hint: 'Inside a 3D Scene, the side of each 3D Object that faces the explosion glows warm and flickers with the flames; the closer it is, the brighter. Smoke and fog alone give no light. Switch it off for an unlit scene.' },
    push: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Push', group: 'Blast', hint: 'How hard the explosion throws Physics objects away (when wired into a Physics node). 0 pushes nothing, 3 is a very hard shove.' },
    hideBehind: { advanced: true, type: 'bool', default: false, label: 'Hide behind', group: 'Layering', hint: 'Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the explosion.' },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', advanced: true, group: 'Lighting', hint: 'Left to right.' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    lightFromCamera: { type: 'bool', default: true, label: 'Light from camera', advanced: true, group: 'Lighting', hint: 'When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above.' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting', visibleIf: () => false },
  },
  process: {
    title: 'Cache simulation',
    description: 'Calculate the explosion for every frame of the project once and store it. It then plays from that stored calculation by itself (Simulation switches to Use cache). The camera can still move.',
    standIn: 'preview',
    backgroundInLive: true,
    paramsOnDone: { simulation: 'cache' },
    required: 'never',
    gpu: true,
    signature: (p, inputs) => gasSignature(specOf(p as unknown as BlastParams, 30, !!inputs.things)) + (inputs.things ? `|things:${inputs.things}` : '') + (p.loopSeam === 'blend' ? '|seam' : ''),
    estimate: (p, project) => cacheEstimate(blastSpec(p as unknown as BlastParams, blastGeo(p as unknown as BlastParams, FLOOR), project.fps), Math.max(1, Math.round(project.duration * project.fps))),
    async run(job) {
      const p = job.params as unknown as BlastParams;
      // things in the blast: each frame's models are pulled as the cache runs and turned into solid cells
      const solidAt = await jobSolid(job, blastGeo(p, FLOOR));
      const loopFrames = seamLoopFrames(job.params.loopSeam, job.loop, job.loopSeconds ?? job.duration, job.fps);
      return runGasCache(job, specOf(p, job.fps, !!solidAt), undefined, solidAt, loopFrames);
    },
  },
  heavy: {
    best: () => ({ quality: 'high', simulation: 'live' }),
    liveWarning: (p, { cached }) => {
      if (p.simulation === 'cache') return cached ? null : 'Set to use the cache, but it is not cached yet. Press Cache simulation, or pick Phone-friendly.';
      return p.quality === 'phone' ? null : 'The explosion is calculated live at this quality and may stutter. Cache it (Cache simulation) or pick Phone-friendly.';
    },
  },
  summary: (p, wired) => `${wired?.has('things') ? 'flows round the things in it · ' : ''}${BLAST_LOOK_NAMES[p.look as keyof typeof BLAST_LOOK_NAMES] ?? 'Fireball'} · goes off at ${Math.round((p.goOffAt as number) * 100) / 100} s · ${GAS_QUALITY[qualityOf(p.quality)].name} · ${p.simulation === 'cache' ? 'cached (live if out of date)' : 'live'}`,
  async render(ctx) {
    const p = applyCameraLight(ctx.params as typeof ctx.params & { ambient: number }, ctx.in.camera);
    // The push alone (a Physics node pulls it) is the node's early part: it comes from the settings and never steps the gas.
    if (ctx.part === 'slot') return { blast: blastFromParams(p) } as never;
    const bp = p as unknown as BlastParams;
    const size = ctx.in.sizeFrom ?? ctx.canvas;
    const fps = ctx.time.fps;
    const geo = blastGeo(bp, FLOOR);
    // things in the blast: this frame's models become solid cells (kept per model, so a still thing costs nothing)
    const solid = liveSolid(ctx.in.things, geo);
    const spec = specOf(bp, fps, solid !== undefined);
    const frame = gasFrame(ctx.time);
    // Loop seam: blended only with Loop on (the clock is only asked for the loop then)
    const loopFrames = ctx.params.loopSeam === 'blend' && ctx.time.loop ? seamLoopFrames('blend', true, ctx.time.loopSeconds, fps) : 0;
    const field = await pickField(ctx.gpu, ctx.process, spec, frame, p.simulation, undefined, solid, { loopFrames, velocity: ctx.wants('points') });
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
        look: blastLook(bp, frame, fps),
        hide: p.hideBehind ? ((ctx.in.hide as ImageValue | null) ?? null) : null,
        wantDepth: ctx.wants('depth'),
        sparks: blastSparks(bp, frame, fps, FLOOR),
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
          look: blastLook(bp, frame, fps),
          sparks: blastSparks(bp, frame, fps, FLOOR),
          time: frame / fps,
          maxSteps: geo.nx > 64 ? 150 : 110,
          lights: p.lightsScene !== false,
        }),
      ]);
      if (ctx.wants('points')) points = gasPointsGpu(ctx.gpu, { atlas: atlas.image, cols: atlas.cols, nx: geo.nx, ny: geo.ny, nz: geo.nz, lo: geo.lo, hi: geo.hi, look: blastLook(bp, frame, fps), velocity: field.velocity });
    }
    field.release();
    return { image, depth, model, points } as never;
  },
});
