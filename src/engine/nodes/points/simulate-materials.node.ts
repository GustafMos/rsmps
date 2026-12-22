import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { gpuPointsTextures, pointsOnCpu } from '../../lib/points-gpu';
import { getKeptRun, hasKeptRun } from '../../lib/points-sim/run';
import { showCachedFrame, type PointsCacheMeta } from '../../lib/points-sim/cache';
import { simFrame } from '../../lib/points-sim/spec';
import { demoParticles, demoSpec } from '../../lib/mpm/demo';
import { boxFor, particlesFromPoints, type MpmInput } from '../../lib/mpm/input';
import { MpmRun } from '../../lib/mpm/run';
import { liveWork, livePacer } from '../../lib/mpm/pace';
import { mpmCacheEstimate, runMpmCache, showCachedSplit, type MpmSetup } from '../../lib/mpm/cache';
import type { MpmThings } from '../../lib/mpm/solver';
import { MAX_THINGS, ThingFrames, partsOfModels, thingsKey, type ThingPart } from '../../lib/mpm/things';
import { defaultMpmSpec, mpmSignature, type MpmSpec } from '../../lib/mpm/spec';
import type { ModelValue, NodeGpu, PointsValue } from '../../types';

/**
 * Material Solver: liquid, sand, snow and jelly points moving together, calculated on the graphics card (lib/mpm). The output is a
 * GPU-only Points wire (PointsValue.gpu): Draw Points shows it with no copy back. With nothing wired it shows a demo (liquid falling
 * beside a pile of sand), so something moves the moment the node is added. Only the points as they are at the start of the project
 * are used (like Simulate Points' emitter); frame k is the state after the same number of steps however it is reached.
 */

type P = Record<string, unknown>;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Draft / Good / Fine: grid cell size in particle spacings (Good = 8 particles a cell). */
const CELL_SCALE: Record<string, number> = { draft: 3, good: 2, fine: 1.7 };

/** The settings that change the physics (everything but how the result is shown). Same string = same simulation. */
export function physicsOf(p: P, fps: number): MpmSpec {
  const speed = Math.max(0.05, Math.min(8, num(p.speed, 1)));
  return {
    ...defaultMpmSpec(),
    gravity: num(p.gravity, 9.8),
    floorOn: p.floorOn !== false,
    floorY: num(p.floorY, -1),
    floorFriction: Math.max(0, Math.min(2, num(p.friction, 0.4))),
    cellScale: CELL_SCALE[String(p.detail)] ?? 2,
    fps: Math.max(1, fps) / speed,
    seed: Math.max(0, Math.round(num(p.seed, 1))),
    rest: p.rest === true,
  };
}

/** The demo's grid detail (0..1, see MpmSpec.detail) for each Detail choice. */
/** (Good was 31 000 points: too much for a phone to open. Good is now about 10 000, Fine what Good was, with the grid scaled the same.) */
const DEMO_DETAIL: Record<string, number> = { draft: 0.05, good: 0.15, fine: 0.35 };

const wallsKey = (p: P) => (p.walls === true ? `walls:${num(p.boxSize, 2)}` : 'open');

/** Particles and settings for a wired value (or the demo). */
export function setupFor(p: P, fps: number, wired: MpmInput | null): { setup: MpmSetup; input: MpmInput | null } {
  const base = physicsOf(p, fps);
  if (!wired) {
    // the demo carries its own box and seeds at its own grid (Detail picks how fine: Draft about 3 500 points, Good 10 000, Fine 31 000)
    const d = demoParticles({ ...demoSpec(), detail: DEMO_DETAIL[String(p.detail)] ?? 0.15 });
    return { setup: { particles: d.particles, spec: { ...d.spec, gravity: base.gravity, floorOn: base.floorOn, floorY: p.floorOn === false ? d.spec.floorY : Math.max(0, base.floorY), floorFriction: base.floorFriction, fps: base.fps } }, input: null };
  }
  const spec = boxFor(wired.particles.P, wired.particles.count, { ...base, spacing: wired.spacing }, p.walls === true, num(p.boxSize, 2));
  return { setup: { particles: wired.particles, spec }, input: wired };
}

/** The most wires the Things in the way socket is asked about. */
const MAX_THING_WIRES = 16;
const processSig = (p: P, inputSig: string, fps: number, thingsSig = '') =>
  JSON.stringify({ spec: mpmSignature(physicsOf(p, fps)), walls: wallsKey(p), from: inputSig, ...(thingsSig ? { things: thingsSig, grip: num(p.grip, 0.5), push: num(p.push, 1) } : {}) });

const matricesOf = (parts: readonly ThingPart[]): number[][] => parts.map((x) => x.matrix);

/** What the things in the way do to the material (the objects are filled in by the caller). */
const thingsConfig = (p: P, parts: ThingPart[]): MpmThings => ({ parts, frames: new ThingFrames(parts.length), grip: num(p.grip, 0.5), push: num(p.push, 1) });

export default defineNode({
  id: 'simulate-materials',
  title: 'Material Solver',
  category: 'points',
  description:
    'Makes liquid, sand, snow, jelly, metal and foam points move and touch each other: water pours and splashes, sand piles up, snow packs, jelly wobbles, metal bends and keeps its dent, foam holds a heap and then slumps. Add it and a demo plays (liquid falling beside sand). Wire points in (use Set Material to say what they are made of) to simulate your own. Draw Points after it shows them; for a smooth liquid surface wire the Liquid only output into Liquid Surface. To put 3D objects in the way (a ball to roll through sand, a cup to hold water, a paddle to stir), tick them under Things in the way. Everything is calculated on the graphics card.',
  keywords: ['simulate', 'materials', 'sand', 'snow', 'jelly', 'liquid', 'water', 'fluid', 'mpm', 'flip', 'melt', 'crumble', 'physics', 'points', 'pour', 'splash', 'Simulate Materials'],
  guide: {
    does: 'Runs liquid, sand, snow, jelly, metal and foam points together on the graphics card, frame by frame. With nothing wired it plays a demo.',
    steps: [
      'Add a 3D Object, then To Points with Where set to Fill the inside.',
      'Add Set Material and pick Liquid, Sand, Snow, Jelly, Metal or Foam.',
      'Wire it into Material Solver, then Draw Points to see it. For liquid that looks like water, wire Liquid only into Liquid Surface and Everything else into Draw Points.',
      'Quick ways: select the 3D Object, open Do more and press Turn into sand. To put a ball, box, cup or paddle in the way, click Material Solver and tick it under Things in the way (up to 8; moving ones push).',
    ],
    seeAlso: ['set-material', 'to-points', 'draw-points', 'liquid-surface', 'simulate-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', lazy: true, freezeLive: true },
    // shown only while something is wired (the tick list in the inspector wires it): hidden until used, like the repo's other helper sockets
    things: { type: 'model', label: 'Things in the way', lazy: true, freezeLive: true, multi: true, addLabel: '+ add thing', visibleIf: () => false },
  },
  outputs: {
    points: { type: 'points', label: 'Points' },
    image: { type: 'image', label: 'Picture' },
    liquid: { type: 'points', label: 'Liquid only', visibleIf: (p) => p.splitOutputs === true },
    solids: { type: 'points', label: 'Everything else', visibleIf: (p) => p.splitOutputs === true },
  },
  optionalOutputs: ['image', 'liquid', 'solids'],
  previewOutput: 'image',
  defaultPins: ['gravity', 'floorOn', 'detail'],
  params: {
    gravity: { type: 'number', default: 9.8, min: -50, max: 50, softMax: 20, step: 0.05, label: 'Gravity', hint: 'How hard everything is pulled down. 0 = it floats.' },
    floorOn: { type: 'bool', default: true, label: 'Floor', group: 'Floor', hint: 'A floor that nothing falls through. 1 unit below the middle, where a default 3D Object stands.' },
    floorY: { type: 'number', default: -1, min: -20, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Floor height', group: 'Floor', hint: 'How high the floor is.', visibleIf: (p) => p.floorOn !== false },
    detail: {
      type: 'enum',
      default: 'good',
      label: 'Detail',
      hint: 'How fine the calculation is. Draft is the quickest and a bit blobby, Fine is slower and sharper. More points (To Points) give more detail too.',
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'good', label: 'Good' },
        { value: 'fine', label: 'Fine' },
      ],
    },
    simulation: {
      type: 'enum',
      default: 'live',
      label: 'Simulation',
      group: 'Quality',
      hint: 'Live calculates as you play. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for many points, and the camera can still move. If anything changed since, it shows live again until you cache again.',
      options: [
        { value: 'live', label: 'Live' },
        { value: 'cache', label: 'Use cache' },
      ],
    },
    speed: { advanced: true, type: 'number', default: 1, min: 0.1, max: 4, softMax: 2, step: 0.05, label: 'Speed of time', group: 'Quality', hint: '1 = real time. Lower is slow motion, higher is fast forward.' },
    friction: { advanced: true, type: 'number', default: 0.4, min: 0, max: 2, softMax: 1, step: 0.01, label: 'Floor friction', group: 'Floor', hint: 'How much the floor grips. 0 = ice, 1 = rough.', visibleIf: (p) => p.floorOn !== false },
    walls: { advanced: true, type: 'bool', default: false, label: 'Walls', group: 'Box', hint: 'Keep everything inside a box around where it starts, like a tank. Off: the box is wider, but things still stop at its edge.' },
    boxSize: { advanced: true, type: 'number', default: 2, min: 1, max: 8, softMax: 4, step: 0.05, label: 'Box size', group: 'Box', hint: 'How big the box is, in times the size of the start shape.', visibleIf: (p) => p.walls === true },
    splitOutputs: { advanced: true, type: 'bool', default: false, label: 'Split off liquid', group: 'Outputs', hint: 'Adds two outputs: Liquid only and Everything else. Wire Liquid only into Liquid Surface for a smooth water surface, and Everything else into Draw Points for the sand, snow and jelly.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Quality', hint: 'Reserved for a different random start. Same number = same result.' },
    rest: {
      advanced: true,
      type: 'bool',
      default: false,
      label: 'Rest when still',
      group: 'Quality',
      hint: 'Sand, snow and the like that have stopped moving are left alone until something bumps them, so a pile that has settled costs almost nothing. Off by default: it saves a lot only when most of the picture sits still, and a resting pile is frozen a hair early.',
    },
    grip: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Grip', group: 'Things in the way', showWhenWired: 'things', hint: 'How much the material sticks to the things in the way. 0 = it slides off them, 1 = it sticks.' },
    push: { advanced: true, type: 'number', default: 1, min: 0, max: 4, softMax: 2, step: 0.05, label: 'Push strength', group: 'Things in the way', showWhenWired: 'things', hint: 'How hard a moving thing pushes the material. 1 = as fast as the thing goes, 0 = things only block, they never push.' },
  },
  process: {
    title: 'Cache simulation',
    description: 'Calculate every frame of the project once and store it. It then plays from that stored calculation by itself (Simulation switches to Use cache). Stored with 3 digits of position precision.',
    standIn: 'preview',
    paramsOnDone: { simulation: 'cache' },
    required: 'never',
    gpu: true,
    signature: (p, inputs) => processSig(p as P, inputs.points ?? '', 30, inputs.things ?? ''),
    estimate: (p, project) => mpmCacheEstimate(demoParticles({ ...demoSpec(), detail: DEMO_DETAIL[String((p as P).detail)] ?? 0.15 }).particles.count, Math.max(1, Math.round(project.duration * project.fps))),
    async run(job) {
      const p = job.params as P;
      let wired: MpmInput | null = null;
      const pulled = await job.pull('points', { frame: 0, quality: 'final' });
      try {
        const v = pulled.value as PointsValue | null;
        if (v && v.count > 0) wired = particlesFromPoints(v.gpu && v.P.length === 0 ? await pointsOnCpu(job.gpu as unknown as NodeGpu, v) : v);
      } finally {
        pulled.release();
      }
      // the things in the way: their meshes at frame 0, and where they are at every frame (pulled as the cache runs)
      let things: MpmSetup['things'];
      const modelsAt = async (frame: number): Promise<{ parts: ThingPart[]; ignored: number }> => {
        const models: (ModelValue | null)[] = [];
        for (let w = 0; w < MAX_THING_WIRES; w++) {
          const pl = await job.pull('things', { frame, wire: w, quality: 'final' });
          try {
            models.push(pl.value as ModelValue | null);
          } finally {
            pl.release();
          }
        }
        return partsOfModels(models);
      };
      const first = await modelsAt(0);
      if (first.parts.length) {
        const cfg = thingsConfig(p, first.parts);
        things = { ...cfg, prepare: async (frame: number) => void cfg.frames.set(frame, matricesOf(frame === 0 ? first.parts : (await modelsAt(frame)).parts)) };
      }
      return runMpmCache(job, { ...setupFor(p, job.fps, wired).setup, things }, `${job.signature}|${job.fps}`);
    },
  },
  heavy: {
    best: () => ({ detail: 'fine' }),
    liveWarning: (p, { cached }) => {
      if (p.simulation === 'cache') return cached ? null : 'Set to use the cache, but it is not cached yet. Press Cache simulation.';
      return p.detail === 'fine' ? 'Fine detail calculated live may stutter with many points, especially on a phone. Cache it (Cache simulation) or use Good detail.' : null;
    },
  },
  summary: (p, wired) => {
    const things = wired?.has('things') ? ` · things in the way (up to ${MAX_THINGS})` : '';
    if (!wired?.has('points')) return `Showing a demo. Wire in points.${things}`;
    const detail = p.detail === 'draft' ? 'Draft' : p.detail === 'fine' ? 'Fine' : 'Good';
    const where = p.floorOn === false ? 'no floor' : `floor at ${Math.round(num(p.floorY, -1) * 100) / 100}`;
    return `Simulating the wired points (liquid, sand, snow, jelly, metal, foam; no material set = sand) · ${detail} detail · ${where}${things}${p.simulation === 'cache' ? ' · cached (live if out of date)' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params as unknown as P;
    const fps = ctx.time.fps;
    const frame = simFrame(ctx.time);
    const inputSig = ctx.inputSignature('points');
    const ps = ctx.process;
    const background = ps?.background === true;
    const alloc = { create: (d: GPUBufferDescriptor) => ctx.gpu.createBuffer(d, 'mpm'), destroy: (b: GPUBuffer) => ctx.gpu.destroyBuffer(b), createTexture: (d: GPUTextureDescriptor) => ctx.gpu.createTexture(d, 'mpm'), destroyTexture: (t: GPUTexture) => ctx.gpu.destroyTexture(t) };
    const value = (count: number, gpu: NonNullable<PointsValue['gpu']>): PointsValue => ({ kind: 'points', count, P: new Float32Array(0), attrs: {}, gpu });
    // the Picture output (the viewer's default) draws the points as plain dots so the node shows something with no Draw Points after it
    const shown = async (points: PointsValue, split?: { liquid: PointsValue; solids: PointsValue }) => ({
      points,
      // from the cache the split sets come from the stored material bytes; a cache made before those were stored has none: empty until cached again
      liquid: split?.liquid ?? none,
      solids: split?.solids ?? none,
      image: ctx.wants('image') ? await drawPoints(ctx.gpu, points, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit }) : null,
    });
    const none = { kind: 'points', count: 0, P: new Float32Array(0), attrs: {} } as PointsValue;
    const empty = { points: none, image: null, liquid: none, solids: none };

    // a stored calculation: its size is in its own record, so nothing is read from the wired points
    const thingsSig = ctx.inputSignature('things');
    const cacheSig = `${processSig(p, inputSig, 30, thingsSig)}|${fps}`;
    if (ps && (p.simulation === 'cache' || background)) {
      const cap = Number((ps.result?.meta as { cap?: number } | undefined)?.cap) || 0;
      if (cap > 0) {
        const stored = gpuPointsTextures(ctx.gpu, cap, false);
        const liquidTex = ctx.wants('liquid') ? gpuPointsTextures(ctx.gpu, cap, false) : null;
        const solidsTex = ctx.wants('solids') ? gpuPointsTextures(ctx.gpu, cap, false) : null;
        let split = false;
        const after = async (player: Parameters<typeof showCachedSplit>[2], f: number, meta: PointsCacheMeta) => {
          split = await showCachedSplit(ctx.gpu, ps, player, f, meta, { liquid: liquidTex, solids: solidsTex });
        };
        if (await showCachedFrame(ctx.gpu, ps, { maxPoints: cap }, cacheSig, frame, stored, background, after)) {
          return shown(value(cap, stored), split ? { liquid: liquidTex ? value(cap, liquidTex) : none, solids: solidsTex ? value(cap, solidsTex) : none } : undefined);
        }
      }
      if (background) return empty;
    }
    // the things in the way: the meshes now (a different shape = a new run); where they are at every frame is recorded below
    const thingsAt = async (seconds?: number): Promise<{ parts: ThingPart[]; ignored: number }> => {
      const models: (ModelValue | null)[] = [];
      for (let w = 0; w < MAX_THING_WIRES; w++) models.push((await ctx.pull('things', seconds === undefined ? { wire: w } : { wire: w, seconds })) as ModelValue | null);
      return partsOfModels(models);
    };
    const found = thingsSig ? await thingsAt() : null;
    const parts = found?.parts ?? [];
    const sig = `${processSig(p, inputSig, fps, parts.length ? thingsSig : '')}${parts.length ? `|${thingsKey(parts, found?.ignored)}` : ''}`;
    const key = ctx.path;
    let pulled: MpmInput | null = null;
    if (inputSig && !hasKeptRun(ctx.gpu.device, key, sig)) {
      const v = (await ctx.pull('points', { seconds: 0 })) as PointsValue | null;
      if (!v || v.count <= 0) return empty; // wired, but nothing in it yet
      pulled = particlesFromPoints(v.gpu && v.P.length === 0 ? await pointsOnCpu(ctx.gpu, v) : v);
    }
    const run = getKeptRun(ctx.gpu.device, key, sig, () => {
      const { setup } = setupFor(p, fps, pulled);
      return new MpmRun(ctx.gpu.device, setup.spec, setup.particles, alloc, parts.length ? thingsConfig(p, parts) : null);
    });
    // Live: leave the card idle gaps (a phone must not run flat out for the whole of playback). An export (final) goes as fast as it can.
    run.pacer = ctx.quality === 'final' ? null : livePacer(ctx.gpu.device);
    // Live: one evaluation steps at most a work budget (about 120 ms) and shows the newest frame it reached; the player asks again (see
    // RenderCtx.provisional). Without this a play, a jump ahead or an opened project far from frame 0 froze a phone for seconds.
    const maxWork = ctx.quality === 'final' ? undefined : liveWork.budget;
    if (parts.length) {
      if (run.thingsSig !== thingsSig) {
        // something upstream of the things was edited (an animation, a position): what was recorded may be out of date
        run.forgetThings();
        run.thingsSig = thingsSig;
      }
      if (!ctx.inputVaries('things')) run.recordThings(0, matricesOf(parts), true);
      else {
        run.recordThings(frame, matricesOf(parts));
        // every frame the run steps through needs its own pose (a jump ahead pulls them all once; playing pulls one a frame). A run that
        // catches up in pieces only needs the poses up to the frame this piece reaches.
        for (const f of run.missingThingFrames(run.nextReach(frame, maxWork))) run.recordThings(f, matricesOf((await thingsAt(f / fps)).parts));
      }
    }
    const tex = gpuPointsTextures(ctx.gpu, run.solver.count, true);
    await run.frame(frame, maxWork);
    if (run.current < frame) ctx.provisional(`Catching up · frame ${run.current} of ${frame}`);
    // the split sets are only made when their output is wired; the kind of each point is read from the live state on the card
    const liquidTex = ctx.wants('liquid') ? gpuPointsTextures(ctx.gpu, run.solver.count, true) : null;
    const solidsTex = ctx.wants('solids') ? gpuPointsTextures(ctx.gpu, run.solver.count, true) : null;
    run.solver.copyToTextures(tex, { liquid: liquidTex, solids: solidsTex });
    return shown(value(run.solver.count, tex), { liquid: liquidTex ? value(run.solver.count, liquidTex) : none, solids: solidsTex ? value(run.solver.count, solidsTex) : none });
  },
});
