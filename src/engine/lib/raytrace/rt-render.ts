/**
 * Raytraced 3D Scene, layer 1, Brief D: the part between the 3D Scene's draw and the tracer.
 *
 *   renderRaytraced(ctx, request)   one ask of the 3D Scene: the picture, or "draw it the normal way"
 *   rtDispose(gpu)                  frees everything this module holds on one device (tests, the idle timer)
 *
 * What the user sees (design.md section 3): the first answer to a new picture is the normal (raster) picture, then within a moment the
 * traced one, already smoothed, which keeps sharpening. While the picture is changing (orbiting, a drag, an animated camera) a small
 * one-sample picture is traced instead and enlarged ("moving", like the first pass of a Cycles viewport); a playing animation traces nothing.
 *
 * How: a preview ask works about 100 ms (it can stop between two bands of tiles, so even a slow card or a heavy scene answers in time) and
 * returns `ctx.provisional(...)` until the wanted number of passes (the Viewport samples) is reached; the player asks again at once, so the
 * sum buffer of the picture grows from ask to ask. At the end the answer is an ordinary cached node result and the scene does NOTHING more
 * until something changes. 'final' quality (export) traces every pass (the Render samples) in one call. Both give the same bytes for the
 * same number of samples: random numbers depend on pixel, pass and the seed only.
 * A new camera alone reuses the packed scene, its BVHs, the Sky's table and the kernel: only tracing is redone (`sceneKey`).
 *
 * Nothing here is global behaviour of the app: one small LRU of scenes and pictures per graphics device, freed after 20 s without an ask.
 */
import { physVectors } from '../gen-physical';
import type { CameraValue, ImageValue, ModelPart, NodeGpu, SkyValue } from '../../types';
import type { ModelRenderCtx, PartsDrawParams } from '../model-render';
import { sunRgb, sunToLinear } from '../sun-color';
import { resolveAndDenoise } from './rt-denoise';
import { RT_MAX_PIXELS, RT_MAX_SPARKS, RT_MAX_VOLUMES, RT_STACK, RT_TILE_MIN, type RtFrame, type RtPacked, type RtVolume } from './rt-layout';
import { failNote, rtBlock, rtBlocked, rtGuard, rtWatchLost } from './rt-guard';
import { packScene, rtForgetLive, rtRole, type PackOptions, rtLiveCount, rtUnsupported } from './rt-scene';
import { rtPipeline, rtPipelineReady, createAccum, destroyAccum, destroyScene, disposeSkyTables, skyTable, tracePasses, uploadScene, type RtAccum, type RtScene } from './rt-trace';

export interface RtRequest {
  p: PartsDrawParams & { shadowSoftness?: number };
  width: number;
  height: number;
  unit: number;
  /** Already resolved (the built-in camera included). */
  camera: CameraValue;
  parts: readonly ModelPart[];
  /** Toward the sun: the vector the normal draw computed. */
  light: [number, number, number];
  sky: SkyValue | null;
  skyBehind: boolean;
  /** Samples (passes) to reach: the Viewport samples in a preview, the Render samples in an export. */
  passes: number;
  wantDepth: boolean;
  /** Ground shadow: the floor square (height, middle, size of the scene, strength), or null / absent = none. */
  ground?: PackOptions['ground'];
  /** Fire lights in raster's layout; the buffer lives for this ask only (it is copied into the picture's frame on every ask). null / absent = none. */
  lights?: GPUBuffer | null;
  /** What the lights are made of (their numbers): mixed into the picture's key and seed, so a changed fire starts a new picture. */
  lightsKey?: string;
  /** WGSL of `skyToDisplay` (model-render's TONE_WGSL), passed in so this module does not import model-render's code. */
  toneWgsl: string;
  /** "Antialiasing" other than Fast. */
  aa?: boolean;
}

export type RtAnswer = { kind: 'picture'; image: ImageValue; depth: ImageValue | null } | { kind: 'raster' };

/** How long one preview ask traces before it hands back what it has. */
const ASK_BUDGET_MS = 100;
/** The moving picture is traced at 1 / this many pixels per axis (Cycles' viewport does the same while you move), one sample, then enlarged. */
export const RT_MOVE_SCALE = 4;
/** A new picture asked within this long after the last ask means the view is changing (orbit, drag, animated camera). */
export const RT_MOVE_WINDOW_MS = 400;
/** The picture must stay the same this long before the full size picture starts to sharpen. */
export const RT_STILL_MS = 200;
const NOTE_MOVING = 'Raytraced · moving';
const NOTE_NO_TIME = 'Raytraced · no time for even one sample: this is the normal view';
/** The clock of the moving test (a box so a test can drive it). */
export const rtClock = { now: (): number => performance.now() };

/** What the tracer did (counters; read by the tests, and by anybody who wants to know where a slow ask went). */
export const rtStats = {
  asks: 0,
  moving: 0,
  packs: 0,
  uploads: 0,
  sceneReuse: 0,
  accums: 0,
  traceCalls: 0,
  passes: 0,
  resolves: 0,
  skyTables: 0,
  /** Milliseconds per phase, summed over asks: key, pack, upload, sky, accum, trace, resolve, moving. */
  ms: {} as Record<string, number>,
};
export function rtStatsReset(): void {
  for (const k of Object.keys(rtStats) as (keyof typeof rtStats)[]) {
    if (k === 'ms') rtStats.ms = {};
    else (rtStats[k] as number) = 0;
  }
}
const phase = async <T>(name: string, fn: () => T | Promise<T>): Promise<T> => {
  const t = performance.now();
  try {
    return await fn();
  } finally {
    rtStats.ms[name] = (rtStats.ms[name] ?? 0) + (performance.now() - t);
  }
};
/** The brightest light (luminance) the part of a sample after the first bounce may carry: stops single bright specks. */
const LIGHT_CLAMP = 32;
/** One tile slower than this at the smallest tile size: the card is too slow for this scene. */
const TOO_SLOW_TILE_MS = 200;
/**
 * For a headless caller that takes pictures (src/cli/picture.ts). `keep`: a name for "this graph at this moment": the sum of an export
 * picture stays on the card under it, and the next ask for the same picture goes on from there. `last`: how many samples the last
 * export picture has and how many it asked for (null: it was not traced).
 */
export const rtExport: { keep: string | null; last: { done: number; asked: number } | null } = { keep: null, last: null };
/** So many export pictures are kept at most. */
const MAX_KEPT = 2;

/** The limit in force (a box so a test on a software card, whose speed varies from run to run, can switch the slow-card refusal off; nothing else changes it). */
export const rtLimits: { tooSlowTileMs: number; askBudgetMs: number; /** A fixed tile edge for a test (unset: tiles follow the card's speed). */ tile?: number } = { tooSlowTileMs: TOO_SLOW_TILE_MS, askBudgetMs: ASK_BUDGET_MS };
const IDLE_MS = 20_000;
const REMEMBER_KEYS = 4;
const MAX_SCENES = 2;
const BIG_PICTURE = 1920 * 1080;
/** Sky: the node's own light is an extra sun of this strength x (1 - ambient). It is `sk.q.w` in the fragment shader of model-render.ts (set to 0.7 with the Sky uniform). */
const RASTER_SKY_SUN = 0.7;

/** Keys of pictures that cannot be traced are remembered up to this many (oldest dropped). */
const REFUSED_KEYS = 32;
/** The march of the camera ray never takes more steps than this in the tracer (the box's own limit counts below it). */
const VOL_CAMERA_STEPS = 64;
const VOL_LATER_STEPS = 24;
const VOL_SHADOW_STEPS = 16;
/** Sun and fire light on smoke, 1 = as bright as on a matte face (Brief H's measured ratio to the normal march was inside 0.6 to 1.6). */
const VOL_LIGHT_GAIN = 1;

const NOTE_PHONE = 'Raytraced pictures are made on a computer. Showing the normal picture.';
const NOTE_PIXELS = 'Raytracing handles pictures up to 4K. Showing the normal picture.';
const NOTE_DEEP = 'Raytracing cannot draw one of these models yet (its shape is too uneven). Showing the normal picture.';
const NOTE_SLOW = 'This graphics card is too slow to raytrace this scene. Showing the normal picture.';
const NOTE_BIG = 'This scene is too large to raytrace on this graphics card. Showing the normal picture.';

interface Entry {
  key: string;
  accum: RtAccum;
  scene: RtScene;
  frame: RtFrame;
  passes: number;
  /** Where pass number `passes` was cut when the ask ran out of time (band 0 = it was not): the next ask goes on from there. */
  cut: { y: number; x: number; band: number };
  /** Milliseconds spent tracing so far (all calls), for the speed line. */
  ms: number;
  note: string;
}

interface DeviceState {
  gpu: NodeGpu;
  /** The last keys asked, oldest first. */
  asked: string[];
  /** Least recently used first. */
  scenes: RtScene[];
  /** Pictures in progress, least recently used first. */
  entries: Entry[];
  /** Export pictures that can go on (rtExport.keep), newest last. */
  kept: { key: string; accum: RtAccum; passes: number; cut: { y: number; x: number; band: number; ms: number; tiles: number } | null }[];
  /** Keys that cannot be traced here, with the note to show. */
  refused: Map<string, string>;
  /** The key and time of the last preview ask, and when the picture last changed under a quick succession of asks (the view is moving). */
  lastKey: string | null;
  lastAt: number;
  movedAt: number;
  /** Scenes by the key of what is in them (parts, ground; not the camera): a camera move finds its scene here without packing. */
  byScene: Map<string, RtScene>;
  /** The small one-sample picture of the moving view (one per card; the buffer is reused). */
  low: { accum: RtAccum; key: string; passes: number } | null;
}

const states = new WeakMap<GPUDevice, DeviceState>();
const live = new Map<GPUDevice, DeviceState>();
let busy = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

// ---------------------------------------------------------------- identity of a request (no packing)
const ids = new WeakMap<object, number>();
let idCounter = 0;
const idOf = (o: object): number => {
  let n = ids.get(o);
  if (n === undefined) ids.set(o, (n = ++idCounter));
  return n;
};

/** Two FNV-1a hashes over the same walk: `key` also takes object identities (this session only), `seed` takes numbers only. */
class Hasher {
  private k = 0x811c9dc5;
  private s = 0x811c9dc5;
  private readonly f = new Float64Array(1);
  private readonly u = new Uint32Array(this.f.buffer);
  private mixK(v: number): void {
    this.k = Math.imul(this.k ^ v, 0x01000193) >>> 0;
  }
  private mixS(v: number): void {
    this.s = Math.imul(this.s ^ v, 0x01000193) >>> 0;
  }
  /** A number that is part of both. */
  num(n: number): void {
    this.f[0] = n;
    this.mixK(this.u[0]); this.mixK(this.u[1]);
    this.mixS(this.u[0]); this.mixS(this.u[1]);
  }
  nums(a: ArrayLike<number>): void {
    for (let i = 0; i < a.length; i++) this.num(a[i]);
  }
  /** An object identity: only in the key. */
  id(o: object | null | undefined): void {
    this.mixK(o ? idOf(o) : 0);
  }
  str(t: string): void {
    for (let i = 0; i < t.length; i++) { this.mixK(t.charCodeAt(i)); this.mixS(t.charCodeAt(i)); }
  }
  get key(): string { return this.k.toString(36); }
  get seed(): number { return this.s >>> 0; }
}

/** Feeds the same numbers to two hashers. */
const fan = (a: Hasher, b: Hasher) => ({
  num: (n: number) => { a.num(n); b.num(n); },
  nums: (x: ArrayLike<number>) => { a.nums(x); b.nums(x); },
  id: (o: object | null | undefined) => { a.id(o); b.id(o); },
  str: (t: string) => { a.str(t); b.str(t); },
});

const gasBox = (q: ModelPart): number => {
  const g = q.volume!.gas!;
  return (g.hi[0] - g.lo[0]) * (g.hi[1] - g.lo[1]) * (g.hi[2] - g.lo[2]);
};

/** The gas parts the tracer draws itself: biggest box first, at most RT_MAX_VOLUMES. Pure: same parts in, same list out. */
export function rtTracedGases(parts: readonly ModelPart[]): ModelPart[] {
  return parts
    .map((q, i) => ({ q, i }))
    .filter((e) => !!e.q.volume?.gas && e.q.matrix.length === 16)
    .sort((a, b) => gasBox(b.q) - gasBox(a.q) || a.i - b.i)
    .slice(0, RT_MAX_VOLUMES)
    .map((e) => e.q);
}

const lin = (c: readonly number[]): [number, number, number] => [Math.pow(Math.max(c[0], 0), 2.2), Math.pow(Math.max(c[1], 0), 2.2), Math.pow(Math.max(c[2], 0), 2.2)];

/** The kernel's gas boxes for this ask (the atlas belongs to this ask's value). Sparks: at most RT_MAX_SPARKS over all boxes, boxes nearest the camera first. */
function volumesOf(r: RtRequest): RtVolume[] {
  const gases = rtTracedGases(r.parts);
  if (!gases.length) return [];
  const cam = r.camera.position;
  const dist = (g: NonNullable<NonNullable<ModelPart['volume']>['gas']>) =>
    Math.hypot((g.lo[0] + g.hi[0]) / 2 - cam[0], (g.lo[1] + g.hi[1]) / 2 - cam[1], (g.lo[2] + g.hi[2]) / 2 - cam[2]);
  const budget = new Map<number, number>();
  let left = RT_MAX_SPARKS;
  gases
    .map((q, i) => ({ i, d: dist(q.volume!.gas!) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .forEach((e) => {
      const n = Math.min(left, qSparks(gases[e.i]).length);
      budget.set(e.i, n);
      left -= n;
    });
  return gases.map((q, i) => {
    const g = q.volume!.gas!;
    const look = g.look;
    return {
      atlas: g.atlas.texture,
      cols: g.cols, nx: g.nx, ny: g.ny, nz: g.nz,
      lo: [g.lo[0], g.lo[1], g.lo[2]], hi: [g.hi[0], g.hi[1], g.hi[2]],
      smoke: lin(look.smoke), sigma: look.sigma,
      flame: look.flame.map(lin),
      flameGain: look.flameGain * look.exposure,
      fireSigma: look.fireSigma, detail: look.detail, time: g.time,
      steps: Math.max(1, Math.min(g.maxSteps, VOL_CAMERA_STEPS)),
      lightGain: VOL_LIGHT_GAIN,
      sparks: qSparks(q).slice(0, budget.get(i) ?? 0).map((s) => ({ x: s.x, y: s.y, z: s.z, r: s.r, b: s.b, heat: 0.62 + s.b * 0.38 })),
    };
  });
}
const qSparks = (q: ModelPart) => q.volume!.gas!.sparks ?? [];

/** Parts the tracer holds (traced, stand-ins and liquids): the overlay (Hologram, Wire), smoke, fire and fog are redrawn every ask and stay out of the key. */
function tracedParts(parts: readonly ModelPart[]): ModelPart[] {
  return parts.filter((q) => { const k = rtRole(q); return k === 'traced' || k === 'standIn' || k === 'liquid'; });
}

function requestHash(r: RtRequest, parts: readonly ModelPart[]): { key: string; seed: number; sceneKey: string } {
  const h = new Hasher();
  const hs = new Hasher(); // what the PACKED scene is made of: the parts and the ground, nothing about the camera, the light or the sample count
  h.num(r.width); h.num(r.height); h.num(r.unit);
  const c = r.camera;
  h.str(c.projection); h.num(c.fov); h.num(c.orthoSize); h.nums(c.position); h.nums(c.target); h.num(c.roll); h.nums(c.shift);
  h.nums(r.light); h.num(r.p.ambient); h.num(r.p.shadowSoftness ?? 0.5);
  if ((r.p.sun ?? 1) !== 1) h.num(r.p.sun!);
  if (sunRgb(r.p.sunColor).some((v) => v !== 1)) h.nums(sunRgb(r.p.sunColor));
  if (r.sky) { h.id(r.sky); h.id(r.sky.texture); h.num(r.sky.strength); h.num(r.sky.turn); } else h.num(-1);
  h.num(r.skyBehind ? 1 : 0); h.num(r.passes);
  if (r.ground) { h.num(r.ground.y); h.nums(r.ground.center); h.num(r.ground.radius); h.num(r.ground.strength); hs.num(r.ground.y); hs.nums(r.ground.center); hs.num(r.ground.radius); hs.num(r.ground.strength); } else { h.num(-2); hs.num(-2); }
  h.str(r.lightsKey ?? '');
  if (r.aa) h.str('aa');
  // traced smoke and fire: every number of the box and its look (a playing fire is a new picture each frame); the atlas only by identity
  for (const q of rtTracedGases(r.parts)) {
    const g = q.volume!.gas!;
    h.nums(g.lo); h.nums(g.hi); h.num(g.nx); h.num(g.ny); h.num(g.nz); h.num(g.cols); h.num(g.time); h.num(g.maxSteps);
    const l = g.look;
    h.nums(l.smoke); h.num(l.sigma); h.num(l.flameGain); h.num(l.fireSigma); h.num(l.detail); h.num(l.ambient); h.num(l.exposure);
    for (const c of l.flame) h.nums(c);
    for (const sp of g.sparks ?? []) { h.num(sp.x); h.num(sp.y); h.num(sp.z); h.num(sp.r); h.num(sp.b); }
    h.id(g.atlas.texture);
  }
  const hh = fan(h, hs);
  for (const q of parts) {
    if (q.liquid) {
      // a liquid: its particle array by identity, the spacing, the move (only the move is used) and every number of the look
      const l = q.liquid;
      hh.id(l.positions); hh.num(l.positions.length); hh.num(l.spacing); hh.num(q.matrix[12] ?? 0); hh.num(q.matrix[13] ?? 0); hh.num(q.matrix[14] ?? 0);
      hh.nums(l.look.color); hh.nums(l.look.deep); hh.num(l.look.density); hh.num(l.look.minOpacity); hh.num(l.look.reflect); hh.num(l.look.glint); hh.num(l.look.gloss); hh.num(l.look.glow);
      continue;
    }
    hh.id(q.mesh); hh.num(q.mesh.triangleCount); hh.nums(q.mesh.bounds.min); hh.nums(q.mesh.bounds.max);
    hh.nums(q.matrix); hh.str(q.shading ?? 'smooth'); hh.num(q.catcher ? 1 : 0);
    if (q.tint) { hh.str(q.tint.mode); hh.nums(q.tint.color); }
    if (q.vary) hh.nums(q.vary);
    if (q.over) {
      hh.id(q.over.reach); hh.num(q.over.heightBlend);
      for (const t of q.over.terms) { hh.num(t.slot); hh.num(t.high ? 1 : 0); hh.nums(t.numbers); }
      hh.id(q.over.under.maps.height ?? null); hh.id(q.material?.maps.height ?? null);
    }
    const m = q.material;
    if (m) {
      hh.str(m.model); hh.nums(m.base); hh.nums(m.a); hh.nums(m.b); hh.num(m.flags.emission ? 1 : 0); hh.num(m.flags.triplanar ? 1 : 0); hh.num(m.pictureOnly ? 1 : 0);
      hh.nums(m.c); hh.nums(m.d); hh.nums(m.e); hh.nums(m.f); hh.num(m.flags.rim ? 1 : 0);
      hh.id(m.maps.colorMap); hh.id(m.maps.normalMap); hh.id(m.maps.roughnessMap); hh.id(m.maps.emissionMap);
      if (m.phys) { hh.id(m.maps.packA ?? null); hh.id(m.maps.packB ?? null); hh.id(m.maps.packC ?? null); }
      if (m.phys) hh.nums(physVectors(m.phys));
    } else hh.str('file');
  }
  return { key: h.key, seed: h.seed, sceneKey: hs.key };
}

// ---------------------------------------------------------------- state
function stateOf(gpu: NodeGpu): DeviceState {
  let st = states.get(gpu.device);
  if (!st) {
    st = { gpu, asked: [], scenes: [], entries: [], kept: [], refused: new Map(), lastKey: null, lastAt: 0, movedAt: 0, byScene: new Map(), low: null };
    states.set(gpu.device, st);
    live.set(gpu.device, st);
  }
  st.gpu = gpu; // the newest facade of this device
  return st;
}

/** Tests only: forget what the last asks said (the moving detector, the asked keys, pictures in progress), so one test's asks never colour the next. Scenes stay (they are keyed by content). */
export function rtResetForTests(): void {
  for (const st of live.values()) {
    for (const e of st.entries) destroyAccum(st.gpu, e.accum);
    st.entries = [];
    st.asked = [];
    st.lastKey = null;
    st.lastAt = 0;
    st.movedAt = 0;
  }
}

/** Remember that a picture cannot be traced here (the newest REFUSED_KEYS only). */
function refuse(st: DeviceState, key: string, why: string): void {
  st.refused.delete(key);
  st.refused.set(key, why);
  while (st.refused.size > REFUSED_KEYS) st.refused.delete(st.refused.keys().next().value as string);
}

function freeState(st: DeviceState): void {
  for (const e of st.entries) destroyAccum(st.gpu, e.accum);
  for (const k of st.kept) destroyAccum(st.gpu, k.accum);
  st.kept = [];
  for (const s of st.scenes) destroyScene(st.gpu, s);
  if (st.low) destroyAccum(st.gpu, st.low.accum);
  st.entries = [];
  st.scenes = [];
  st.byScene.clear();
  st.low = null;
}

/** Frees everything this module holds on this device: pictures in progress, scenes, remembered keys. */
export function rtDispose(gpu: NodeGpu): void {
  const st = states.get(gpu.device);
  if (!st) return;
  freeState(st);
  disposeSkyTables(gpu);
  states.delete(gpu.device);
  live.delete(gpu.device);
  if (!live.size && idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function touchIdleTimer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (busy > 0) return touchIdleTimer(); // an ask is still tracing: its buffers must not be freed under it
    for (const st of [...live.values()]) {
      try {
        rtDispose(st.gpu);
      } catch {
        /* the device may be gone: the Gpu forgets its handles itself */
      }
    }
  }, IDLE_MS);
  (idleTimer as { unref?: () => void }).unref?.();
}

// ---------------------------------------------------------------- pictures of files
const wrapped = new WeakMap<GPUTexture, ImageValue>();

/** Decodes the encoded pictures of file materials (the host keeps the textures), one stable ImageValue per texture. */
async function decodePictures(ctx: ModelRenderCtx, parts: readonly ModelPart[]): Promise<Map<ArrayBuffer, ImageValue>> {
  const out = new Map<ArrayBuffer, ImageValue>();
  if (!ctx.host.decodeImageBytes) return out;
  for (const q of parts) {
    if (q.material?.maps.colorMap) continue;
    for (const fm of q.mesh.materials) {
      const t = fm.texture;
      if (!t || t.image || out.has(t.data)) continue;
      const d = await ctx.host.decodeImageBytes(t.data, t.mime);
      if (!d) continue;
      let img = wrapped.get(d.texture);
      if (!img) wrapped.set(d.texture, (img = { kind: 'image', texture: d.texture, width: d.width, height: d.height, unit: 1 }));
      out.set(t.data, img);
    }
  }
  return out;
}

// ---------------------------------------------------------------- the frame
function frameOf(r: RtRequest, seed: number, cdf: GPUTexture | null): RtFrame {
  const amb = r.p.ambient;
  const soft = Math.min(1, Math.max(0, r.p.shadowSoftness ?? 0.5));
  // A matte face square to the sun reads its base colour as in the normal picture: ambient + (1 - ambient) of the sun (without a Sky).
  // With a Sky the normal picture adds the node's own light as an extra sun of 0.7 x (1 - ambient) on top of the Sky's light.
  const sun = (r.sky ? RASTER_SKY_SUN * (1 - amb) : 1 - amb) * Math.min(1, Math.max(0, r.p.sun ?? 1));
  return {
    width: r.width,
    height: r.height,
    camera: r.camera,
    sun: { dir: r.light, color: sunRgb(r.p.sunColor).map((c) => sun * sunToLinear(c)) as [number, number, number], radius: (soft * 3 * Math.PI) / 180 },
    sky: { texture: r.sky?.texture ?? null, strength: r.sky?.strength ?? 1, turn: r.sky?.turn ?? 0, even: [amb, amb, amb], showBehind: r.skyBehind, cdf },
    seed,
    pass: 0,
    lightClamp: LIGHT_CLAMP,
    lights: r.lights ?? null,
    volumes: volumesOf(r),
    volLaterSteps: VOL_LATER_STEPS,
    volShadowSteps: VOL_SHADOW_STEPS,
    aa: r.aa,
  };
}

function resolve(r: RtRequest, gpu: NodeGpu, accum: RtAccum, passes: number, partial: { y: number; band: number; x: number } | null = null): { image: ImageValue; depth: ImageValue | null } {
  rtStats.resolves++;
  const out = resolveAndDenoise(
    gpu,
    { buffer: accum.buffer, cover: accum.cover, width: accum.width, height: accum.height },
    { normalDepth: { texture: accum.normalDepth }, albedo: { texture: accum.albedo } },
    passes,
    { sky: !!r.sky, toneWgsl: r.toneWgsl, skyBehind: r.skyBehind, unit: r.unit, partial, keepEdges: r.aa },
  );
  if (!r.wantDepth) {
    gpu.recycle(out.depth);
    return { image: out.image, depth: null };
  }
  return out;
}

// ---------------------------------------------------------------- scenes
/** The packed scene of this request on the card: an equal one that is already there, else packed (reusing the last one's meshes) and uploaded. */
function sceneFor(st: DeviceState, packed: RtPacked): RtScene {
  const gpu = st.gpu;
  st.scenes = st.scenes.filter((s) => !s.destroyed);
  const at = st.scenes.findIndex((s) => s.packed.key === packed.key);
  if (at >= 0) {
    const [s] = st.scenes.splice(at, 1);
    st.scenes.push(s);
    rtStats.sceneReuse++;
    return s;
  }
  let prev: RtScene | undefined;
  if (st.scenes.length >= MAX_SCENES) {
    prev = st.scenes.shift();
    // pictures in progress that were made from it lose their scene with it
    for (const e of st.entries.filter((x) => x.scene === prev)) dropEntry(st, e);
  }
  rtStats.uploads++;
  const s = uploadScene(gpu, packed, prev);
  st.scenes.push(s);
  return s;
}

function dropEntry(st: DeviceState, e: Entry): void {
  destroyAccum(st.gpu, e.accum);
  st.entries = st.entries.filter((x) => x !== e);
}

function room(st: DeviceState, pixels: number): void {
  const limit = pixels > BIG_PICTURE || st.entries.some((e) => e.accum.width * e.accum.height > BIG_PICTURE) ? 1 : 2;
  while (st.entries.length >= limit) dropEntry(st, st.entries[0]);
}

// ---------------------------------------------------------------- the ask
/** One ask at a time per card: two overlapping asks must not replace a scene the other is still tracing (its buffers would be freed under it). */
const queues = new WeakMap<object, Promise<unknown>>();
export function renderRaytraced(ctx: ModelRenderCtx, r: RtRequest): Promise<RtAnswer> {
  const key = ctx.gpu.device;
  busy++;
  const run = (queues.get(key) ?? Promise.resolve()).then(() => renderRaytracedNow(ctx, r)).finally(() => { busy--; touchIdleTimer(); });
  queues.set(key, run.catch(() => undefined));
  return run;
}

/** The one plain line the owner can read off a real card: passes, measured milliseconds per pass, and the tile edge the card settled on. */
export function speedLine(e: { passes: number; ms: number; scene: { tile: number } }): string {
  const each = e.passes > 0 && e.ms > 0 ? ` · ${Math.max(1, Math.round(e.ms / e.passes))} ms each · ${e.scene.tile} px tiles` : '';
  return `Raytraced · done · ${e.passes} samples${each}`;
}

const SCALE_UP = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }';
const SCALE_UP_NEAREST = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smpNearest, uv, 0.0); }';

/**
 * Never throws into the frame loop: any failure (a GPU error caught in a scope, a lost device, a bug) switches raytracing off for the
 * session with one plain note, frees what was held, and answers "draw it the normal way".
 */
async function renderRaytracedNow(ctx: ModelRenderCtx, r: RtRequest): Promise<RtAnswer> {
  if (ctx.host.canRaytrace?.() !== false) {
    const blocked = rtBlocked();
    if (blocked) {
      ctx.note?.(blocked);
      return { kind: 'raster' };
    }
  }
  try {
    return await traceNow(ctx, r);
  } catch (err) {
    const text = failNote(err);
    console.warn('Raytraced switched off:', err);
    rtBlock(text);
    try {
      rtDispose(ctx.gpu);
    } catch {
      /* the device may be gone */
    }
    ctx.note?.(rtBlocked() ?? text);
    return { kind: 'raster' };
  }
}

async function traceNow(ctx: ModelRenderCtx, r: RtRequest): Promise<RtAnswer> {
  const raster: RtAnswer = { kind: 'raster' };
  const note = (t: string) => ctx.note?.(t);
  // 1. a phone draws the normal picture
  if (ctx.host.canRaytrace?.() === false) {
    note(NOTE_PHONE);
    return raster;
  }
  // 2. things the traced picture cannot draw yet
  const why = rtUnsupported(r.parts, r.p as unknown as Record<string, unknown>, r.camera);
  if (why) {
    note(why);
    return raster;
  }
  if (r.width * r.height > RT_MAX_PIXELS) {
    note(NOTE_PIXELS);
    return raster;
  }
  const gpu = ctx.gpu;
  rtWatchLost(gpu.device);
  const G = <T>(fn: () => T | Promise<T>): Promise<T> => rtGuard(gpu.device, fn);
  const st = stateOf(gpu);
  touchIdleTimer();
  // 3. who is asking (a cheap walk, nothing packed)
  const tparts = tracedParts(r.parts);
  const { key, seed, sceneKey } = await phase('key', () => requestHash(r, tparts));
  const refused = st.refused.get(key);
  if (refused) {
    note(refused);
    return raster;
  }
  // the kernel is built in the background; until then the normal picture stands in (a refusal throws into the fail-safe above)
  const layered = tparts.some((q) => q.over);
  if (ctx.quality === 'final') await rtPipeline(gpu, layered);
  else if (!rtPipelineReady(gpu, layered)) {
    ctx.provisional?.('Raytraced · preparing');
    return raster;
  }
  const pack = async (): Promise<RtPacked | null> => {
    rtStats.packs++;
    const decoded = await decodePictures(ctx, tparts);
    const packed = packScene(tparts, { decoded, ground: r.ground ?? null }, st.scenes[st.scenes.length - 1]?.packed ?? null);
    if (rtLiveCount() > 16) {
      const keep = new Set<string>();
      for (const q of tparts) if (q.mesh.liveKey) keep.add(q.mesh.liveKey);
      rtForgetLive(keep);
    }
    if (packed.maxDepth > RT_STACK - 2) {
      refuse(st, key, NOTE_DEEP);
      note(NOTE_DEEP);
      return null;
    }
    if (packed.dropped) note(`Raytraced: ${packed.dropped} pictures did not fit, so the smallest parts show their material without them`);
    return packed;
  };
  const upload = async (packed: RtPacked): Promise<RtScene | null> => {
    try {
      return await G(() => sceneFor(st, packed));
    } catch (err) {
      if (err instanceof Error && /too large/.test(err.message)) {
        refuse(st, key, NOTE_BIG);
        note(NOTE_BIG);
        return null;
      }
      throw err;
    }
  };
  rtStats.asks++;
  const sky = r.sky ? await phase('sky', () => G(() => { rtStats.skyTables++; return skyTable(gpu, r.sky!); })) : null;
  const frame = frameOf(r, seed, sky);
  /** The scene of this ask: the one already on the card when only the camera (or the light, or the sample count) changed, else packed and uploaded. */
  const sceneOf = async (): Promise<RtScene | null> => {
    const known = st.byScene.get(sceneKey);
    if (known && !known.destroyed && st.scenes.includes(known)) {
      st.scenes = st.scenes.filter((x) => x !== known);
      st.scenes.push(known);
      rtStats.sceneReuse++;
      return known;
    }
    const packed = await phase('pack', pack);
    if (!packed) return null;
    const scene = await phase('upload', () => upload(packed));
    if (scene) st.byScene.set(sceneKey, scene);
    for (const [k, v] of st.byScene) if (v.destroyed) st.byScene.delete(k);
    return scene;
  };

  // 4. an export: every pass in one call, no provisional answer
  if (ctx.quality === 'final') {
    const scene = await sceneOf();
    if (!scene) return raster;
    // the same picture as one that was kept: it goes on where it stopped
    const name = rtExport.keep === null ? null : `${rtExport.keep} ${seed} ${r.width}x${r.height}`;
    let kept = name === null ? undefined : st.kept.find((k) => k.key === name);
    if (kept) st.kept = st.kept.filter((k) => k !== kept);
    const accum = kept?.accum ?? (await G(() => createAccum(gpu, r.width, r.height)));
    let done = kept?.passes ?? 0;
    let cut = kept?.cut ?? null;
    let stays = false;
    try {
      rtStats.traceCalls++;
      const before = done;
      if (ctx.deadline === undefined) {
        if (done < r.passes) await phase('trace', () => tracePasses(gpu, scene, frame, accum, done, r.passes - done, 0, { resume: cut ?? undefined }));
        done = r.passes;
        cut = null;
      } else {
        // a caller with a time limit: passes in slices, leaving room to denoise and hand the picture back
        const reserve = Math.min(1000 + (r.width * r.height) / 500, 0.4 * Math.max(0, ctx.deadline - performance.now()));
        while (done < r.passes) {
          // the first pass may use the reserve too: without it there is no picture
          const left = ctx.deadline - performance.now() - (done ? reserve : 0);
          if (left <= 0) break;
          const stop = { y: 0, x: 0, band: 0, ms: 0, tiles: 0 };
          done += await phase('trace', () => tracePasses(gpu, scene, frame, accum, done, r.passes - done, Math.min(left, 1000), { resume: cut ?? undefined, stop, tile: rtLimits.tile }));
          cut = stop.band > 0 ? stop : null;
        }
      }
      rtExport.last = { done, asked: r.passes };
      if (name !== null) {
        stays = true;
        st.kept.push({ key: name, accum, passes: done, cut });
        while (st.kept.length > MAX_KEPT) destroyAccum(gpu, st.kept.shift()!.accum);
      }
      if (done < 1) {
        note(NOTE_NO_TIME);
        return raster;
      }
      if (done < r.passes) note(`Raytraced · stopped at ${done} of ${r.passes} samples`);
      rtStats.passes += done - before;
      const out = await phase('resolve', () => G(() => resolve(r, gpu, accum, done, cut)));
      return { kind: 'picture', image: out.image, depth: out.depth };
    } finally {
      if (!stays) destroyAccum(gpu, accum);
    }
  }

  // 5. a preview. Is the view changing? A different picture asked soon after the last ask (an orbit, a drag, a moving camera) is "moving".
  const now = rtClock.now();
  if (st.lastKey !== null && key !== st.lastKey && now - st.lastAt < RT_MOVE_WINDOW_MS) st.movedAt = now;
  st.lastKey = key;
  st.lastAt = now;
  st.entries = st.entries.filter((e) => !e.scene.destroyed);
  let entry = st.entries.find((e) => e.key === key);
  const moving = !entry && st.movedAt > 0 && now - st.movedAt < RT_STILL_MS && ctx.host.refineNow?.() !== false;
  if (moving) return phase('moving', () => movingPicture(ctx, r, st, key, frame, sceneOf));

  // 6. the normal picture first, then the traced one in pieces
  if (!entry && !st.asked.includes(key)) {
    st.asked.push(key);
    if (st.asked.length > REMEMBER_KEYS) st.asked.shift();
    ctx.provisional?.('Raytraced · starting');
    return raster;
  }
  if (entry) { entry.frame.lights = r.lights ?? null; entry.frame.volumes = volumesOf(r); }
  if (entry && ctx.host.refineNow?.() === false) {
    // playback runs: no tracing now, the picture so far stands in
    ctx.provisional?.(entry.note);
    if (entry.passes <= 0) return raster;
    const out = await G(() => resolve(r, gpu, entry!.accum, entry!.passes, entry!.cut.band > 0 ? entry!.cut : null));
    return { kind: 'picture', image: out.image, depth: out.depth };
  }
  if (!entry && ctx.host.refineNow?.() === false) {
    ctx.provisional?.('Raytraced · starting');
    return raster;
  }
  if (!entry) {
    const scene = await sceneOf();
    if (!scene) return raster;
    room(st, r.width * r.height);
    rtStats.accums++;
    entry = { key, accum: await phase('accum', () => G(() => createAccum(gpu, r.width, r.height))), scene, frame, passes: 0, cut: { y: 0, x: 0, band: 0 }, ms: 0, note: 'Raytraced · starting' };
    st.entries.push(entry);
  } else {
    st.entries = st.entries.filter((e) => e !== entry);
    st.entries.push(entry);
  }
  const e = entry;
  e.frame.lights = r.lights ?? null; // the buffer of an earlier ask is gone
  e.frame.volumes = volumesOf(r); // so is the atlas of an earlier ask
  const stop = { y: 0, x: 0, band: 0, ms: 0, tiles: 0 };
  rtStats.traceCalls++;
  const done = await phase('trace', () => tracePasses(gpu, e.scene, e.frame, e.accum, e.passes, r.passes - e.passes, rtLimits.askBudgetMs, { resume: e.cut, stop, tile: rtLimits.tile }));
  rtStats.passes += done;
  e.passes += done;
  e.cut = { y: stop.y, x: stop.x, band: stop.band };
  e.ms += stop.ms;
  // a card that needs more than 200 ms for even the smallest tile: not for this scene
  if (e.scene.tile <= RT_TILE_MIN && e.scene.lastPassTiles > 0 && e.scene.lastPassMs / e.scene.lastPassTiles > rtLimits.tooSlowTileMs) {
    dropEntry(st, e);
    refuse(st, key, NOTE_SLOW);
    note(NOTE_SLOW);
    return raster;
  }
  if (e.passes < 1) {
    // the first pass is not whole yet (its first rows have no normals and colours to filter by): the normal picture stands in
    e.note = 'Raytraced · starting';
    ctx.provisional?.(e.note);
    return raster;
  }
  const out = await phase('resolve', () => G(() => resolve(r, gpu, e.accum, e.passes, e.cut.band > 0 ? e.cut : null)));
  if (e.passes < r.passes) {
    e.note = `Raytraced · ${e.passes} of ${r.passes}`;
    ctx.provisional?.(e.note);
  } else {
    // finished: the engine now caches this picture. The sum buffer is freed, the scene stays for the next picture.
    dropEntry(st, e);
    note(speedLine(e));
  }
  return { kind: 'picture', image: out.image, depth: out.depth };
}

/**
 * The picture while the view is moving: one sample at 1 / RT_MOVE_SCALE of the pixels per axis (16 times fewer), denoised, enlarged to the
 * picture's size and handed back as provisional. The scene, its BVHs and the Sky's table are the ones already on the card, so a camera move costs
 * one small trace. The same picture asked again is not traced again.
 */
async function movingPicture(
  ctx: ModelRenderCtx,
  r: RtRequest,
  st: DeviceState,
  key: string,
  frame: RtFrame,
  sceneOf: () => Promise<RtScene | null>,
): Promise<RtAnswer> {
  const gpu = ctx.gpu;
  const G = <T>(fn: () => T | Promise<T>): Promise<T> => rtGuard(gpu.device, fn);
  const scene = await sceneOf();
  if (!scene) return { kind: 'raster' };
  rtStats.moving++;
  if (!st.asked.includes(key)) {
    st.asked.push(key); // once it stops, the picture sharpens at once (no "starting" flash of the normal picture)
    if (st.asked.length > REMEMBER_KEYS) st.asked.shift();
  }
  const lw = Math.max(8, Math.ceil(r.width / RT_MOVE_SCALE));
  const lh = Math.max(8, Math.ceil(r.height / RT_MOVE_SCALE));
  if (st.low && (st.low.accum.width !== lw || st.low.accum.height !== lh)) {
    destroyAccum(gpu, st.low.accum);
    st.low = null;
  }
  if (!st.low) st.low = { accum: await G(() => createAccum(gpu, lw, lh)), key: '', passes: 0 };
  const low = st.low;
  if (low.key !== key || low.passes < 1) {
    const small: RtFrame = { ...frame, width: lw, height: lh, volumes: volumesOf(r) };
    low.passes = 0;
    rtStats.traceCalls++;
    // one whole small pass (no cut: a cut one could not be shown); a card too slow even for that falls back to the normal picture
    const stop = { y: 0, x: 0, band: 0, ms: 0, tiles: 0 };
    await tracePasses(gpu, scene, small, low.accum, 0, 1, 0, { stop });
    rtStats.passes += 1;
    low.key = key;
    low.passes = 1;
  }
  const tiny = await G(() => resolve({ ...r, width: lw, height: lh, wantDepth: r.wantDepth }, gpu, low.accum, 1));
  const size = { width: r.width, height: r.height, unit: r.unit };
  const image = gpu.pass({ label: 'rt moving enlarge', size, textures: { src: tiny.image }, wgsl: SCALE_UP });
  gpu.recycle(tiny.image);
  let depth: ImageValue | null = null;
  if (tiny.depth) {
    depth = gpu.pass({ label: 'rt moving enlarge depth', size, format: 'rgba16float', textures: { src: tiny.depth }, wgsl: SCALE_UP_NEAREST });
    gpu.recycle(tiny.depth);
  }
  ctx.provisional?.(NOTE_MOVING);
  return { kind: 'picture', image, depth };
}
