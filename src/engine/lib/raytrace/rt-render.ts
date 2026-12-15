/**
 * Raytraced 3D Scene, layer 1, Brief D: the part between the 3D Scene's draw and the tracer.
 *
 *   renderRaytraced(ctx, request)   one ask of the 3D Scene: the picture, or "draw it the normal way"
 *   rtDispose(gpu)                  frees everything this module holds on one device (tests, the idle timer)
 *
 * What the user sees (design.md section 3): the first answer to a new picture is the normal (raster) picture, then within a moment the
 * traced one, already smoothed, which keeps sharpening. While the scene is moving (a drag, a playing animation) nothing is traced at all.
 *
 * How: a preview ask works about 100 ms and returns `ctx.provisional(...)` until the wanted number of passes is reached; the player asks
 * again at once, so the sum buffer of the picture grows from ask to ask. At the end the answer is an ordinary cached node result.
 * 'final' quality (export) traces every pass in one call. Both give the same bytes: random numbers depend on pixel, pass and the seed only.
 *
 * Nothing here is global behaviour of the app: one small LRU of scenes and pictures per graphics device, freed after 20 s without an ask.
 */
import type { CameraValue, ImageValue, ModelPart, NodeGpu, SkyValue } from '../../types';
import type { ModelRenderCtx, PartsDrawParams } from '../model-render';
import { resolveAndDenoise } from './rt-denoise';
import { RT_MAX_PIXELS, RT_STACK, RT_TILE_MIN, type RtFrame, type RtPacked } from './rt-layout';
import { packScene, rtForgetLive, rtRole, type PackOptions, rtLiveCount, rtUnsupported } from './rt-scene';
import { createAccum, destroyAccum, destroyScene, disposeSkyTables, skyTable, tracePasses, uploadScene, type RtAccum, type RtScene } from './rt-trace';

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
  /** 16 | 64 | 256. */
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
}

export type RtAnswer = { kind: 'picture'; image: ImageValue; depth: ImageValue | null } | { kind: 'raster' };

/** How long one preview ask traces before it hands back what it has. */
const ASK_BUDGET_MS = 100;
/** The brightest light (luminance) the part of a sample after the first bounce may carry: stops single bright specks. */
const LIGHT_CLAMP = 32;
/** One tile slower than this at the smallest tile size: the card is too slow for this scene. */
const TOO_SLOW_TILE_MS = 200;
const IDLE_MS = 20_000;
const REMEMBER_KEYS = 4;
const MAX_SCENES = 2;
const BIG_PICTURE = 1920 * 1080;
/** Sky: the node's own light is an extra sun of this strength x (1 - ambient). It is `sk.q.w` in the fragment shader of model-render.ts (set to 0.7 with the Sky uniform). */
const RASTER_SKY_SUN = 0.7;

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
  /** Keys that cannot be traced here, with the note to show. */
  refused: Map<string, string>;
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

/** Parts the tracer holds (traced and stand-ins): the overlay (Hologram, Wire), smoke, fire and fog are redrawn every ask and stay out of the key. */
function tracedParts(parts: readonly ModelPart[]): ModelPart[] {
  return parts.filter((q) => { const k = rtRole(q); return k === 'traced' || k === 'standIn'; });
}

function requestHash(r: RtRequest, parts: readonly ModelPart[]): { key: string; seed: number } {
  const h = new Hasher();
  h.num(r.width); h.num(r.height); h.num(r.unit);
  const c = r.camera;
  h.str(c.projection); h.num(c.fov); h.num(c.orthoSize); h.nums(c.position); h.nums(c.target); h.num(c.roll); h.nums(c.shift);
  h.nums(r.light); h.num(r.p.ambient); h.num(r.p.shadowSoftness ?? 0.5);
  if (r.sky) { h.id(r.sky); h.id(r.sky.texture); h.num(r.sky.strength); h.num(r.sky.turn); } else h.num(-1);
  h.num(r.skyBehind ? 1 : 0); h.num(r.passes);
  if (r.ground) { h.num(r.ground.y); h.nums(r.ground.center); h.num(r.ground.radius); h.num(r.ground.strength); } else h.num(-2);
  h.str(r.lightsKey ?? '');
  for (const q of parts) {
    h.id(q.mesh); h.num(q.mesh.triangleCount); h.nums(q.mesh.bounds.min); h.nums(q.mesh.bounds.max);
    h.nums(q.matrix); h.str(q.shading ?? 'smooth'); h.num(q.catcher ? 1 : 0);
    if (q.tint) { h.str(q.tint.mode); h.nums(q.tint.color); }
    const m = q.material;
    if (m) {
      h.str(m.model); h.nums(m.base); h.nums(m.a); h.nums(m.b); h.num(m.flags.emission ? 1 : 0); h.num(m.flags.triplanar ? 1 : 0); h.num(m.pictureOnly ? 1 : 0);
      h.nums(m.c); h.nums(m.d); h.nums(m.e); h.nums(m.f); h.num(m.flags.rim ? 1 : 0);
      h.id(m.maps.colorMap); h.id(m.maps.normalMap); h.id(m.maps.roughnessMap); h.id(m.maps.emissionMap);
    } else h.str('file');
  }
  return { key: h.key, seed: h.seed };
}

// ---------------------------------------------------------------- state
function stateOf(gpu: NodeGpu): DeviceState {
  let st = states.get(gpu.device);
  if (!st) {
    st = { gpu, asked: [], scenes: [], entries: [], refused: new Map() };
    states.set(gpu.device, st);
    live.set(gpu.device, st);
  }
  st.gpu = gpu; // the newest facade of this device
  return st;
}

function freeState(st: DeviceState): void {
  for (const e of st.entries) destroyAccum(st.gpu, e.accum);
  for (const s of st.scenes) destroyScene(st.gpu, s);
  st.entries = [];
  st.scenes = [];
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
  const sun = r.sky ? RASTER_SKY_SUN * (1 - amb) : 1 - amb;
  return {
    width: r.width,
    height: r.height,
    camera: r.camera,
    sun: { dir: r.light, color: [sun, sun, sun], radius: (soft * 3 * Math.PI) / 180 },
    sky: { texture: r.sky?.texture ?? null, strength: r.sky?.strength ?? 1, turn: r.sky?.turn ?? 0, even: [amb, amb, amb], showBehind: r.skyBehind, cdf },
    seed,
    pass: 0,
    lightClamp: LIGHT_CLAMP,
    lights: r.lights ?? null,
  };
}

function resolve(r: RtRequest, gpu: NodeGpu, accum: RtAccum, passes: number): { image: ImageValue; depth: ImageValue | null } {
  const out = resolveAndDenoise(
    gpu,
    { buffer: accum.buffer, cover: accum.cover, width: accum.width, height: accum.height },
    { normalDepth: { texture: accum.normalDepth }, albedo: { texture: accum.albedo } },
    passes,
    { sky: !!r.sky, toneWgsl: r.toneWgsl, skyBehind: r.skyBehind, unit: r.unit },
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
    return s;
  }
  let prev: RtScene | undefined;
  if (st.scenes.length >= MAX_SCENES) {
    prev = st.scenes.shift();
    // pictures in progress that were made from it lose their scene with it
    for (const e of st.entries.filter((x) => x.scene === prev)) dropEntry(st, e);
  }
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

async function renderRaytracedNow(ctx: ModelRenderCtx, r: RtRequest): Promise<RtAnswer> {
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
  const st = stateOf(gpu);
  touchIdleTimer();
  // 3. who is asking (a cheap walk, nothing packed)
  const tparts = tracedParts(r.parts);
  const { key, seed } = requestHash(r, tparts);
  const refused = st.refused.get(key);
  if (refused) {
    note(refused);
    return raster;
  }
  const pack = async (): Promise<RtPacked | null> => {
    const decoded = await decodePictures(ctx, tparts);
    const packed = packScene(tparts, { decoded, ground: r.ground ?? null }, st.scenes[st.scenes.length - 1]?.packed ?? null);
    if (rtLiveCount() > 16) {
      const keep = new Set<string>();
      for (const q of tparts) if (q.mesh.liveKey) keep.add(q.mesh.liveKey);
      rtForgetLive(keep);
    }
    if (packed.maxDepth > RT_STACK - 2) {
      st.refused.set(key, NOTE_DEEP);
      note(NOTE_DEEP);
      return null;
    }
    return packed;
  };
  const upload = (packed: RtPacked): RtScene | null => {
    try {
      return sceneFor(st, packed);
    } catch (err) {
      if (err instanceof Error && /too large/.test(err.message)) {
        st.refused.set(key, NOTE_BIG);
        note(NOTE_BIG);
        return null;
      }
      throw err;
    }
  };
  const frame = frameOf(r, seed, r.sky ? await skyTable(gpu, r.sky) : null);

  // 4. an export: every pass in one call, no provisional answer
  if (ctx.quality === 'final') {
    const packed = await pack();
    if (!packed) return raster;
    const scene = upload(packed);
    if (!scene) return raster;
    const accum = createAccum(gpu, r.width, r.height);
    try {
      await tracePasses(gpu, scene, frame, accum, 0, r.passes, 0);
      const out = resolve(r, gpu, accum, r.passes);
      return { kind: 'picture', image: out.image, depth: out.depth };
    } finally {
      destroyAccum(gpu, accum);
    }
  }

  // 5. a preview: the normal picture first, then the traced one in pieces
  st.entries = st.entries.filter((e) => !e.scene.destroyed);
  let entry = st.entries.find((e) => e.key === key);
  if (!entry && !st.asked.includes(key)) {
    st.asked.push(key);
    if (st.asked.length > REMEMBER_KEYS) st.asked.shift();
    ctx.provisional?.('Raytraced · starting');
    return raster;
  }
  if (entry) entry.frame.lights = r.lights ?? null;
  if (entry && ctx.host.refineNow?.() === false) {
    // playback runs: no tracing now, the picture so far stands in
    ctx.provisional?.(entry.note);
    if (entry.passes <= 0) return raster;
    const out = resolve(r, gpu, entry.accum, entry.passes);
    return { kind: 'picture', image: out.image, depth: out.depth };
  }
  if (!entry && ctx.host.refineNow?.() === false) {
    ctx.provisional?.('Raytraced · starting');
    return raster;
  }
  if (!entry) {
    const packed = await pack();
    if (!packed) return raster;
    const scene = upload(packed);
    if (!scene) return raster;
    room(st, r.width * r.height);
    entry = { key, accum: createAccum(gpu, r.width, r.height), scene, frame, passes: 0, note: 'Raytraced · starting' };
    st.entries.push(entry);
  } else {
    st.entries = st.entries.filter((e) => e !== entry);
    st.entries.push(entry);
  }
  const e = entry;
  e.frame.lights = r.lights ?? null; // the buffer of an earlier ask is gone
  const done = await tracePasses(gpu, e.scene, e.frame, e.accum, e.passes, r.passes - e.passes, ASK_BUDGET_MS);
  e.passes += done;
  // a card that needs more than 200 ms for even the smallest tile: not for this scene
  if (e.scene.tile <= RT_TILE_MIN && e.scene.lastPassTiles > 0 && e.scene.lastPassMs / e.scene.lastPassTiles > TOO_SLOW_TILE_MS) {
    dropEntry(st, e);
    st.refused.set(key, NOTE_SLOW);
    note(NOTE_SLOW);
    return raster;
  }
  const out = resolve(r, gpu, e.accum, e.passes);
  if (e.passes < r.passes) {
    e.note = `Raytraced · sharpening ${e.passes} of ${r.passes}`;
    ctx.provisional?.(e.note);
  } else {
    // finished: the engine now caches this picture. The sum buffer is freed, the scene stays for the next picture.
    dropEntry(st, e);
    note('Raytraced · done');
  }
  return { kind: 'picture', image: out.image, depth: out.depth };
}
