import { defineNode } from '../../define';
import { bendPass, cameraLens } from '../filter/lens-distortion.node';
import { publishView } from '../../lib/live-view';
import { drawPoints } from '../../lib/points-draw';
import { makePoints, pointsBounds } from '../../lib/points';
import { capturePoints, keepSamples, packCatch, sampleStep, unpackCatch, type Captured, type DepthMap, type PlaceBy } from '../../lib/freeze-points';
import { catchesOf, MAX_CATCHES, type CatchEntry } from '../../lib/freeze-catch-list';
import type { CameraValue, ImageValue, NodeGpu, PointsValue } from '../../types';

/**
 * Freeze into Points (clip mode). Catches a thing at the moments in the hidden `moments` param and keeps it as points standing in the room,
 * drawn as cubes, while the video and the camera move on.
 *
 * For each moment m the node pulls Picture, What to freeze, Depth and Camera AT m (`ctx.pull(input, { seconds: m, proxy })`), reads the
 * picture / mask / depth on a small grid over the thing (three small read-backs, never per frame) and turns the samples into room positions
 * with `capturePoints` (lib/freeze-points.ts). The result of each moment is kept in a small module memo keyed by the moment, the structural
 * signature of the four inputs and the capture settings, so after the first frame nothing upstream is pulled again and a frame costs one
 * draw. The pulls use a fixed proxy (long side about 512), so preview and export catch the same points. Nothing here is random.
 * What is wired is all that matters: no Shot camera wired = a fixed camera in front (the cubes stay on screen). The Shot camera is the one
 * that filmed the picture: it captures the points and, unless View from is wired, draws them. View from only draws.
 */

/** Hard limits (docs: design 3.3). */
export const MAX_FREEZES = 24;
const MAX_POINTS_SHOWN = 300_000;
const CAPTURE_LONG_SIDE = 512;
const MASK_LONG_SIDE = 128;

/** Counters for tests: how many upstream pulls and captures happened. */
export const freezeStats = { pulls: 0, captures: 0 };

/** The camera of old projects' stored live catches: at the origin looking to -z. Only used for them (`standAt` 'old'). */
export const FRONT_CAMERA: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 4, position: [0, 0, 0], target: [0, 0, -1], roll: 0, shift: [0, 0] };

/**
 * The camera used when no Shot camera is wired: in front of the picture, looking straight at it, so the frozen thing stands in the middle
 * of the room and any 3D Camera sees its front.
 */
export const frontCamera = (distance: number): CameraValue => ({ ...FRONT_CAMERA, position: [0, 0, -distance], target: [0, 0, 0] });

const isWired = (p: Record<string, unknown>, key: string) => Array.isArray(p.__wired) && (p.__wired as string[]).includes(key);

/** Room positions of spots the camera really saw (Camera Tracker's `known`). Empty when the camera carries none. */
const KNOWN_NONE = new Float32Array(0);
const knownSpotsOf = (camera: CameraValue): Float32Array => (camera.known && camera.known.length >= 3 ? Float32Array.from(camera.known) : KNOWN_NONE);

/** The moments of the param, cleaned: finite, not below 0, rounded to the millisecond, sorted, no duplicates, at most MAX_FREEZES. */
export function momentsOf(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out = [...new Set(raw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).map((v) => Math.max(0, Math.round(v * 1000) / 1000)))];
  return out.sort((a, b) => a - b).slice(0, MAX_FREEZES);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Memo                                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

interface Frozen {
  cap: Captured;
  /** 'room' or 'relative' as it was read; for the summary and tests. */
  how: Captured['how'];
}
const MEMO = new Map<string, Promise<Frozen | null>>();
const MEMO_MAX = 96;
function memo(key: string, make: () => Promise<Frozen | null>): Promise<Frozen | null> {
  const hit = MEMO.get(key);
  if (hit) {
    MEMO.delete(key);
    MEMO.set(key, hit); // most recently used last
    return hit;
  }
  const p = make().catch((err) => {
    MEMO.delete(key);
    throw err;
  });
  MEMO.set(key, p);
  while (MEMO.size > MEMO_MAX) MEMO.delete(MEMO.keys().next().value as string);
  return p;
}
/** Tests: forget everything kept. */
export function clearFreezeMemo(): void {
  MEMO.clear();
  MODES.clear();
  COMBINED.clear();
  DECODED.clear();
  CAUGHT.clear();
  HELD.clear();
}

/* Live catches. A catch is stored data (a hidden asset, see src/io/freeze-catches.ts): read once per asset and kept here. */
const DECODED = new Map<string, Promise<Frozen | null>>();
const DECODED_MAX = 64;
const decodedOf = (cap: Captured | null): Frozen | null => (cap ? { cap, how: cap.how } : null);
function decodedMemo(asset: string, make: () => Promise<Frozen | null>): Promise<Frozen | null> {
  const hit = DECODED.get(asset);
  if (hit) {
    DECODED.delete(asset);
    DECODED.set(asset, hit);
    return hit;
  }
  const p = make().then(
    (v) => {
      if (!v) DECODED.delete(asset); // not there (yet): ask again next time
      return v;
    },
    () => {
      DECODED.delete(asset);
      return null;
    },
  );
  DECODED.set(asset, p);
  while (DECODED.size > DECODED_MAX) DECODED.delete(DECODED.keys().next().value as string);
  return p;
}
/** Presses already caught (`path|tick`), so one press catches once however often the node renders. */
const CAUGHT = new Set<string>();
/** The biggest stored catch the node will read (bytes). */
export const MAX_CATCH_BYTES = 8 * 1024 * 1024;
/** Assets that are not a catch (or are too big / damaged): remembered, so a bad name is not read again on every frame. */
const REJECTED = new Set<string>();
function reject(asset: string): null {
  REJECTED.add(asset);
  while (REJECTED.size > 500) REJECTED.delete(REJECTED.values().next().value as string);
  return null;
}
/** Is this asset one of the live catches (made by the node's own store) and of sane size? */
function catchAssetOk(info: unknown): boolean {
  const i = info as { freezeCatch?: unknown; size?: unknown } | null;
  return !!i && i.freezeCatch === true && (typeof i.size !== 'number' || (i.size >= 0 && i.size <= MAX_CATCH_BYTES));
}

/** A number for a freeze that is not a moment (an asset name or a press): stable, above any moment index, exact in a float32. */
function stableId(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619) >>> 0;
  return 1000 + (h % 1_000_000);
}
/** Catches that could not be stored (a host without storage): shown for this session only, newest last. */
const HELD = new Map<string, { tick: number; at: number; f: Frozen }[]>();

/** The last few combined point sets (LRU); a node deleted simply stops touching its entries and they age out. */
const MODES = new Map<string, Promise<boolean>>();
function modeMemo(key: string, make: () => Promise<boolean>): Promise<boolean> {
  const hit = MODES.get(key);
  if (hit) return hit;
  const pr = make().catch((err) => {
    MODES.delete(key);
    throw err;
  });
  MODES.set(key, pr);
  while (MODES.size > MEMO_MAX) MODES.delete(MODES.keys().next().value as string);
  return pr;
}
const COMBINED = new Map<string, PointsValue>();
export const COMBINED_MAX = 4;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Reading the grid                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

type Pic = { texture: GPUTexture; width: number; height: number };

const GRID_COLOR = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = (u.box.xy + uv * u.box.zw) / u.pic;
  let c = textureSampleLevel(pic, smp, p, 0.0);
  let rgb = clamp(c.rgb / max(c.a, 1e-4), vec3f(0.0), vec3f(1.0));
  var m = 1.0;
  if (u.hasMask > 0.5) { m = textureSampleLevel(msk, smp, p, 0.0).r; }
  return vec4f(rgb, m);
}`;

/** Depth is stored in 16 bits as log2(1 + d) over 12 octaves: room units up to 4095, relative precision about 1.3e-4 (12+ bits) everywhere. */
const DEPTH_OCTAVES = 12;
const DEPTH_MAX = 2 ** DEPTH_OCTAVES - 1;
const decodeDepth = (hi: number, lo: number): number => 2 ** (((hi * 256 + lo) / 65535) * DEPTH_OCTAVES) - 1;

const GRID_DEPTH = /* wgsl */ `
const DEPTH_MAX: f32 = ${DEPTH_MAX}.0;
const DEPTH_OCTAVES: f32 = ${DEPTH_OCTAVES}.0;
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = (u.box.xy + uv * u.box.zw) / u.pic;
  let d = textureSampleLevel(dep, smpNearest, p, 0.0);
  let q = floor(clamp(log2(1.0 + clamp(d.r, 0.0, DEPTH_MAX)) / DEPTH_OCTAVES, 0.0, 1.0) * 65535.0 + 0.5);
  let hi = floor(q / 256.0);
  return vec4f(hi / 255.0, (q - hi * 256.0) / 255.0, 0.0, d.a);
}`;

const MASK_SMALL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(msk, smp, uv, 0.0).r, 0.0, 0.0, 1.0); }`;

interface Settings {
  detail: number;
  placeBy: PlaceBy;
  knownHeight: number;
  distance: number;
  depthAmount: number;
  depthIs: string;
  trim: number;
  /** Automatic depth mode, decided once for all moments by `depthIsRoom`. */
  room?: boolean;
}

/**
 * Is the Depth picture made of distances in room units (3D nodes) rather than a 0..1 picture? Read from the WHOLE depth frame on a small grid:
 * any value above 1.05, or any pixel with nothing hit (alpha under 0.5), says room units. Decided once per node so all moments agree.
 */
export async function depthIsRoom(gpu: NodeGpu, depth: Pic): Promise<boolean> {
  const long = Math.max(depth.width, depth.height);
  const sw = Math.max(1, Math.round((depth.width / long) * 96));
  const sh = Math.max(1, Math.round((depth.height / long) * 96));
  const img = gpu.pass({ label: 'freeze depth mode', size: { width: sw, height: sh }, textures: { dep: depth }, uniforms: { box: [0, 0, depth.width, depth.height], pic: [depth.width, depth.height], hasMask: 0 }, wgsl: GRID_DEPTH });
  const d = await gpu.read(img, false);
  gpu.recycle(img);
  for (let i = 0; i < sw * sh; i++) if (d[i * 4 + 3] < 128 || decodeDepth(d[i * 4], d[i * 4 + 1]) > 1.05) return true;
  return false;
}

async function capture(gpu: NodeGpu, pic: Pic, mask: Pic | null, depth: Pic | null, camera: CameraValue, s: Settings): Promise<Frozen | null> {
  const W = pic.width;
  const H = pic.height;
  // 1. the thing: its box and area, from the mask at 128 px
  let bx0 = 0, by0 = 0, bx1 = W, by1 = H;
  let areaPx = W * H;
  if (mask) {
    const sw = Math.max(1, Math.round((W / Math.max(W, H)) * MASK_LONG_SIDE));
    const sh = Math.max(1, Math.round((H / Math.max(W, H)) * MASK_LONG_SIDE));
    const small = gpu.pass({ label: 'freeze mask', size: { width: sw, height: sh }, textures: { msk: mask }, wgsl: MASK_SMALL });
    const d = await gpu.read(small, false);
    gpu.recycle(small);
    let x0 = sw, y0 = sh, x1 = -1, y1 = -1, n = 0;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      if (d[(y * sw + x) * 4] > 127) {
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (n === 0) return null; // nothing to freeze at this moment
    bx0 = Math.max(0, ((x0 - 1) / sw) * W);
    by0 = Math.max(0, ((y0 - 1) / sh) * H);
    bx1 = Math.min(W, ((x1 + 2) / sw) * W);
    by1 = Math.min(H, ((y1 + 2) / sh) * H);
    areaPx = n * (W / sw) * (H / sh);
  }
  // 2. the grid over the box
  const step = sampleStep(areaPx, s.detail);
  const gw = Math.max(1, Math.ceil((bx1 - bx0) / step));
  const gh = Math.max(1, Math.ceil((by1 - by0) / step));
  const uniforms = { box: [bx0, by0, gw * step, gh * step], pic: [W, H], hasMask: mask ? 1 : 0 };
  const colorImg = gpu.pass({ label: 'freeze grid', size: { width: gw, height: gh }, textures: { pic, msk: mask ?? pic }, uniforms, wgsl: GRID_COLOR });
  const col = await gpu.read(colorImg, false);
  gpu.recycle(colorImg);
  let dep: Uint8ClampedArray | null = null;
  if (depth) {
    const depImg = gpu.pass({ label: 'freeze grid depth', size: { width: gw, height: gh }, textures: { dep: depth }, uniforms, wgsl: GRID_DEPTH });
    dep = await gpu.read(depImg, false);
    gpu.recycle(depImg);
  }
  // 2b. with known spots and a relative depth, the whole depth picture (256 px) to read the spots against (case B1)
  let depthMap: DepthMap | undefined;
  const known = knownSpotsOf(camera);
  if (depth && known.length && !(s.depthIs === 'scene' || (s.depthIs === 'auto' && s.room))) {
    const sw = Math.max(1, Math.round((depth.width / Math.max(depth.width, depth.height)) * 256));
    const sh = Math.max(1, Math.round((depth.height / Math.max(depth.width, depth.height)) * 256));
    const img = gpu.pass({ label: 'freeze whole depth', size: { width: sw, height: sh }, textures: { dep: depth }, uniforms: { box: [0, 0, depth.width, depth.height], pic: [depth.width, depth.height], hasMask: 0 }, wgsl: GRID_DEPTH });
    const d = await gpu.read(img, false);
    gpu.recycle(img);
    const data = new Float32Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) data[i] = decodeDepth(d[i * 4], d[i * 4 + 1]);
    depthMap = { width: sw, height: sh, data };
  }
  // 3. the kept samples
  const maskGrid = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) maskGrid[i] = mask ? col[i * 4 + 3] / 255 : 1;
  const keep = keepSamples(maskGrid, gw, gh);
  const depthAt = (i: number) => (dep ? decodeDepth(dep[i * 4], dep[i * 4 + 1]) : 0);
  // a depth above 1 is a distance in room units (3D nodes), otherwise a 0..1 picture depth
  const room = s.depthIs === 'scene' || (s.depthIs === 'auto' && !!s.room);
  const px: number[] = [];
  const py: number[] = [];
  const colors: number[] = [];
  const dv: number[] = [];
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const k = j * gw + i;
    if (!keep[k]) continue;
    if (dep && room && dep[k * 4 + 3] < 128) continue; // a 3D depth with nothing hit here
    px.push(bx0 + (i + 0.5) * step);
    py.push(by0 + (j + 0.5) * step);
    colors.push(col[k * 4] / 255, col[k * 4 + 1] / 255, col[k * 4 + 2] / 255, 1);
    if (dep) dv.push(depthAt(k));
  }
  if (!px.length) return null;
  freezeStats.captures++;
  const cap = capturePoints({
    camera,
    width: W,
    height: H,
    px: Float32Array.from(px),
    py: Float32Array.from(py),
    color: Float32Array.from(colors),
    step,
    depth: dep ? Float32Array.from(dv) : null,
    depthKind: room ? 'room' : 'relative',
    nearIsHigh: s.depthIs !== 'black-near',
    placeBy: s.placeBy,
    knownHeight: s.knownHeight,
    distance: s.distance,
    depthAmount: s.depthAmount,
    trim: s.trim,
    known: known.length ? known : undefined,
    depthMap,
  });
  return { cap, how: cap.how };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Putting the freezes together                                                                                        */
/* ------------------------------------------------------------------------------------------------------------------ */

function combine(frozen: { index: number; f: Frozen }[], key: string): PointsValue {
  const hit = COMBINED.get(key);
  if (hit) {
    COMBINED.delete(key);
    COMBINED.set(key, hit);
    return hit;
  }
  let n = 0;
  for (const { f } of frozen) n += f.cap.count;
  const P = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const size = new Float32Array(n);
  const N = new Float32Array(n * 3);
  const fr = new Float32Array(n);
  let o = 0;
  for (const { index, f } of frozen) {
    const c = f.cap;
    P.set(c.P, o * 3);
    Cd.set(c.Cd, o * 4);
    size.set(c.size, o);
    N.set(c.N, o * 3);
    fr.fill(index, o, o + c.count);
    o += c.count;
  }
  const v = makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: size }, N: { size: 3, data: N }, freeze: { size: 1, data: fr } }, { key });
  COMBINED.set(key, v);
  while (COMBINED.size > COMBINED_MAX) COMBINED.delete(COMBINED.keys().next().value as string);
  return v;
}

export default defineNode({
  id: 'freeze-to-points',
  title: 'Freeze into Points',
  category: 'points',
  description: 'Catches a thing at the moments you choose and keeps it as points standing in the room, drawn as cubes, while the video and the camera move on.',
  keywords: ['freeze', 'statue', 'points', 'cubes', 'catch', 'ghost', 'trail', 'voxel', 'depth', 'room', '3d', 'stand still'],
  guide: {
    does: 'Catches a thing at the moments you choose and keeps it as points standing in the room, drawn as cubes, while the video and the camera move on.',
    steps: [
      'Wire your video into Picture and a mask of the thing into What to freeze.',
      'Move to the moment you want and press Freeze now; press again for more. On a live camera it keeps what the camera sees right now.',
      'Wire the camera of the shot (Camera Tracker or World AR Camera) into Shot camera so the cubes stay put in the room.',
      'Wire a Depth picture for real 3D shape. Know how tall the thing is? Set Place by to Known height. To look from another side, use Orbit view.',
    ],
    needs: [{ input: 'image', hint: 'Wire a video or camera here.' }],
    seeAlso: ['draw-points', 'to-points', 'person-mask'],
  },
  inputs: {
    image: { type: 'image', label: 'Picture', required: true },
    mask: { type: 'mask', label: 'What to freeze', lazy: true },
    camera: { type: 'camera', label: 'Shot camera', hint: 'The camera that filmed the picture.' },
    view: { type: 'camera', label: 'View from', hint: 'Look at the frozen points from another side.' },
    depth: { type: 'image', label: 'Depth', lazy: true },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, points: { type: 'points', label: 'Points' } },
  previewOutput: 'image',
  defaultPins: ['detail', 'cubeSize'],
  params: {
    moments: { type: 'json', default: [], label: 'Moments', visibleIf: () => false },
    catchTick: { type: 'number', default: 0, label: 'Catch now', visibleIf: () => false, hint: 'Set by the Freeze now button while a live camera plays: the time of the press. The node then catches the frame it is drawing.' },
    catches: { type: 'json', default: [], label: 'Live catches', visibleIf: () => false, hint: 'The live catches kept in the project (hidden stored media).' },
    // Where points stand without a Shot camera. Projects saved before this hold live catches made with the old camera (see render).
    standAt: { type: 'enum', default: 'middle', absent: 'old', label: 'Stand at', visibleIf: () => false, options: [{ value: 'middle', label: 'Middle' }, { value: 'old', label: 'Old place' }] },
    detail: { type: 'number', default: 20000, min: 500, max: 60000, softMax: 40000, step: 100, integer: true, scrubSpan: 20000, label: 'Points per freeze', hint: 'How many points one freeze is made of. More points look finer and take longer to catch.' },
    cubeSize: { type: 'number', default: 1, min: 0.1, max: 4, softMax: 2, step: 0.01, label: 'Cube size', hint: '1 = cubes just touch. Smaller leaves gaps, bigger makes them overlap.' },
    visible: {
      type: 'enum',
      default: 'from',
      label: 'Show each freeze',
      advanced: true,
      options: [
        { value: 'from', label: 'From its moment on' },
        { value: 'always', label: 'All the time' },
      ],
      hint: 'Each freeze can appear when its moment comes (the statues stand up one by one) or be there all the time (a loop then has no pop).',
    },
    keepNewest: { type: 'number', default: 0, min: 0, max: MAX_FREEZES, step: 1, integer: true, label: 'Keep newest', advanced: true, hint: 'Only show this many of the latest freezes; older ones disappear. 0 = all of them.' },
    placeBy: {
      type: 'enum',
      default: 'auto',
      label: 'Place by',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'known', label: 'Camera\'s known spots' },
        { value: 'floor', label: 'The floor' },
        { value: 'distance', label: 'Set distance' },
        { value: 'size', label: 'Known height' },
      ],
      hint: 'How far away the thing is. Automatic guesses from the best clue it has (spots the camera saw, the floor, or the Distance in the advanced settings). Known height works it out from how tall the thing really is. A depth from 3D nodes is already exact.',
    },
    knownHeight: { type: 'number', default: 1.7, min: 0.01, max: 100, softMax: 3, step: 0.01, label: 'Real height', hint: 'How tall the thing is in the room when you freeze it, in scene units. If 1 unit is 1 metre, a standing person is about 1.7. Not used with depth from 3D nodes or a camera without perspective.', visibleIf: (p) => isWired(p, 'knownHeight') || p.placeBy === 'size' },
    distance: { type: 'number', default: 4.5, min: 0.1, max: 100, softMax: 20, step: 0.05, label: 'Distance', advanced: true, hint: 'How far away the thing sits when nothing else says so.', visibleIf: (p) => isWired(p, 'distance') || p.placeBy !== 'size' },
    depthAmount: { type: 'number', default: 1, min: 0, max: 4, softMax: 2, step: 0.01, label: 'Depth amount', advanced: true, hint: 'How deep the shape is when the Depth picture has no real size. 1 = as deep as the thing is wide.', visibleIf: (p) => p.depthIs !== 'scene' },
    depthIs: {
      type: 'enum',
      default: 'auto',
      label: 'Depth picture is',
      advanced: true,
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'white-near', label: 'White = near' },
        { value: 'black-near', label: 'Black = near' },
        { value: 'scene', label: 'From 3D nodes' },
      ],
      hint: 'How the wired Depth picture is read. Automatic takes a picture with real distances (from 3D nodes) as it is and anything else as white = near.',
    },
    trim: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Trim stray points', advanced: true, hint: 'Drops points far in front of or behind the thing, which a sloppy mask edge catches. 0 = keep everything.' },
    behind: {
      type: 'enum',
      default: 'picture',
      label: 'Behind the cubes',
      advanced: true,
      options: [
        { value: 'picture', label: 'The picture' },
        { value: 'nothing', label: 'Nothing' },
      ],
      hint: 'The picture shows the cubes over your video. Nothing is see-through: only the cubes are left, to layer by hand.',
    },
  },
  summary: (p, wired) => {
    if (!wired?.has('image')) return 'Wire a video or camera into Picture';
    const n = momentsOf(p.moments).length + catchesOf(p.catches).length;
    if (!n) return 'Press Freeze now to catch the first one';
    const parts = [`${n} ${n === 1 ? 'freeze' : 'freezes'}`];
    parts.push(wired.has('mask') ? 'only what you wired' : 'whole picture');
    if (!wired.has('depth')) parts.push('flat (wire a Depth picture for real shape)');
    if (!wired.has('camera')) parts.push('stays on screen (wire a Shot camera to make it stay in the room)');
    return parts.join(' · ');
  },
  async render(ctx) {
    const p = ctx.params;
    const pic = ctx.in.image as ImageValue;
    const stored = catchesOf(p.catches);
    const front = p.standAt === 'old' && stored.length > 0 ? FRONT_CAMERA : frontCamera(p.distance);
    const camera = ctx.in.camera ?? front;
    const view = ctx.in.view ?? null;
    const moments = momentsOf(p.moments);
    const now = ctx.time.seconds;
    // the freezes in the order they were made: moments (a clip) and live catches share one list, so "Keep newest" counts both
    // `id` is the freeze's own number (its place in the moments list, or a number made from the asset name): it does not change when
    // other freezes come and go, so the `freeze` attribute and the combine key keep meaning the same freeze
    type Item = { kind: 'moment'; m: number; at: number; id: number } | { kind: 'catch'; entry: CatchEntry; at: number; id: number } | { kind: 'held'; f: Frozen; at: number; id: number };
    const held = HELD.get(ctx.path) ?? [];
    const items: Item[] = [
      ...moments.filter((m) => p.visible === 'always' || m <= now + 1e-6).map((m): Item => ({ kind: 'moment', m, at: m, id: moments.indexOf(m) })),
      // a live catch stands in the room from the moment it is made: a live camera's clock wraps round, so its time is only the order
      ...stored.map((entry): Item => ({ kind: 'catch', entry, at: entry.at, id: stableId(entry.asset) })),
      ...held.slice(-MAX_CATCHES).map((h): Item => ({ kind: 'held', f: h.f, at: h.at, id: stableId(`held${h.tick}`) })),
    ].sort((a, b) => a.at - b.at);
    const shownItems = p.keepNewest >= 1 ? items.slice(-p.keepNewest) : items;
    let shown = shownItems.map((item) => ({ item, index: item.id }));

    const long = Math.max(1, ctx.canvasAt(1).width, ctx.canvasAt(1).height);
    const proxy = Math.min(1, CAPTURE_LONG_SIDE / long);
    const sigs = `${ctx.path}|${proxy.toFixed(4)}|${ctx.inputSignature('image')}|${ctx.inputSignature('mask')}|${ctx.inputSignature('depth')}|${ctx.inputSignature('camera')}|${p.detail}|${p.placeBy}|${p.distance}|${p.depthAmount}|${p.depthIs}|${p.trim}|${p.placeBy === 'size' ? `h${p.knownHeight}|` : ''}${ctx.item.index}|${ctx.inputProcessKey('image')}|${ctx.inputProcessKey('mask')}|${ctx.inputProcessKey('depth')}|${ctx.inputProcessKey('camera')}|${front.position[2]}`;
    const settings: Settings = { detail: p.detail, placeBy: p.placeBy as PlaceBy, knownHeight: p.knownHeight, distance: p.distance, depthAmount: p.depthAmount, depthIs: p.depthIs, trim: p.trim };
    const wantsMask = !!ctx.inputSignature('mask');
    const wantsDepth = !!ctx.inputSignature('depth');
    const wantsCamera = !!ctx.inputSignature('camera');

    // automatic depth mode: decided once from the whole depth frame of the first moment, so all moments agree
    let room = false;
    if (wantsDepth && p.depthIs === 'auto' && moments.length && shownItems.some((i) => i.kind === 'moment')) {
      room = await modeMemo(`${sigs}|mode|${moments[0]}`, async () => {
        const dp = await ctx.pull('depth', { seconds: moments[0], proxy });
        return dp ? depthIsRoom(ctx.gpu, dp) : false;
      });
      settings.room = room;
    }

    // 'Freeze now' on a live camera: the button wrote the time of the press into `catchTick`. This frame's picture, mask, depth and
    // camera are one instant by construction, so the catch is taken right here, handed to the host to be stored, and from then on read
    // back from storage like any saved catch (so a recording and a later export show the same statues).
    // The host remembers the press (`catchPending`) until the catch is stored: no clock here, so a slow frame never loses a press, and only
    // the interactive view takes it (an export or a final render must not consume a press that belongs to the live picture).
    const tick = p.catchTick as number;
    if (typeof tick === 'number' && tick > 0 && ctx.quality === 'preview' && ctx.host.catchPending?.(ctx.path, tick) && !CAUGHT.has(`${ctx.path}|${tick}`)) {
      CAUGHT.add(`${ctx.path}|${tick}`);
      while (CAUGHT.size > 200) CAUGHT.delete(CAUGHT.values().next().value as string);
      const here = { seconds: now };
      const mk = wantsMask ? await ctx.pull('mask', here) : null;
      const dp = wantsDepth ? await ctx.pull('depth', here) : null;
      const s2: Settings = { ...settings };
      if (dp && p.depthIs === 'auto') s2.room = await depthIsRoom(ctx.gpu, dp);
      if (!wantsMask || mk) {
        const f = await capture(ctx.gpu, pic, mk, dp, camera, s2);
        if (f) {
          const bytes = packCatch(f.cap);
          const asset = (await ctx.host.publishCatch?.(ctx.path, { tick, at: Math.round(now * 1000) / 1000, bytes, count: f.cap.count }).catch(() => null)) ?? null;
          const back = decodedOf(unpackCatch(bytes)); // what storage will give back: the statue looks the same now and after a reload
          if (asset && back) DECODED.set(asset, Promise.resolve(back));
          else if (back) {
            const list = HELD.get(ctx.path) ?? [];
            list.push({ tick, at: now, f: back });
            HELD.set(ctx.path, list.slice(-MAX_CATCHES));
            shown = [...shown, { item: { kind: 'held', f: back, at: now, id: stableId(`held${tick}`) }, index: stableId(`held${tick}`) }];
          }
          if (asset) shown = [...shown, { item: { kind: 'catch', entry: { asset, at: now, count: f.cap.count }, at: now, id: stableId(asset) }, index: stableId(asset) }];
        }
      }
    }

    const frozen: { index: number; f: Frozen }[] = [];
    for (const { item, index } of shown) {
      if (item.kind === 'held') {
        frozen.push({ index, f: item.f });
        continue;
      }
      if (item.kind === 'catch') {
        const { asset } = item.entry;
        if (REJECTED.has(asset)) continue;
        const f = await decodedMemo(asset, async () => {
          // only our own stored catches, and not huge ones (a file from outside can name any asset); not loaded yet = ask again next frame
          const info = ctx.host.assetInfo(asset);
          if (!info) return null;
          if (!catchAssetOk(info)) return reject(asset);
          const bytes = await ctx.host.assetBytes?.(asset);
          if (!bytes) return null;
          const back = bytes.byteLength <= MAX_CATCH_BYTES ? decodedOf(unpackCatch(new Uint8Array(bytes))) : null;
          return back ?? reject(asset);
        });
        if (f) frozen.push({ index, f });
        continue;
      }
      const m = item.m;
      const f = await memo(`${sigs}|${m}|${room ? 'R' : 'r'}`, async () => {
        const pull = async <T>(fn: () => Promise<T>): Promise<T> => {
          freezeStats.pulls++;
          return fn();
        };
        const at = { seconds: m, proxy };
        const pc = await pull(() => ctx.pull('image', at));
        if (!pc) return null;
        const mk = wantsMask ? await pull(() => ctx.pull('mask', at)) : null;
        const dp = wantsDepth ? await pull(() => ctx.pull('depth', at)) : null;
        const cm = wantsCamera ? await pull(() => ctx.pull('camera', at)) : null;
        return capture(ctx.gpu, pc, mk, dp, cm ?? front, settings);
      });
      if (f) frozen.push({ index, f });
    }
    // the newest win when there are too many points to draw
    let total = 0;
    const kept: { index: number; f: Frozen }[] = [];
    for (let i = frozen.length - 1; i >= 0; i--) {
      if (total + frozen[i].f.cap.count > MAX_POINTS_SHOWN && kept.length) break;
      total += frozen[i].f.cap.count;
      kept.unshift(frozen[i]);
    }
    const key = `${sigs}|${kept.map((k) => k.index).join(',')}|${moments.join(',')}|${stored.map((c) => c.asset).join(',')}|${shown.map((s) => (s.item.kind === 'catch' ? s.item.entry.asset : s.item.kind === 'held' ? `h${s.item.at}` : '')).join(',')}`;
    const points = combine(kept, key);
    let image: ImageValue = pic;
    const drawnBy = view ?? camera;
    if (points.count) publishView(ctx.path, view ? null : drawnBy, points.P.length >= points.count * 3 ? pointsBounds(points).center : drawnBy.target);
    if (points.count || p.behind === 'nothing') {
      let cubes = points.count
        ? await drawPoints(ctx.gpu, points, { look: 'cube', sizeScale: p.cubeSize, glow: 0, fade: 0, camera: drawnBy, width: pic.width, height: pic.height, unit: pic.unit })
        : null;
      // the capture undid the camera's lens bend; the footage is still bent, so the cubes get the same bend before they are laid over it
      const lens = cubes && !view ? cameraLens(camera, cubes.width, cubes.height) : null;
      if (cubes && lens) cubes = bendPass(ctx.gpu, cubes, lens.k, false, lens.center, 1, 0);
      // seen from another side the picture no longer fits behind the cubes (it is only right from the shot camera): the cubes stand alone
      if (p.behind === 'nothing' || (view && cubes)) image = cubes ?? ctx.gpu.pass({ label: 'freeze nothing', size: pic, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
      else if (cubes) {
        image = ctx.gpu.pass({
          label: 'freeze over picture',
          size: pic,
          textures: { base: pic, top: cubes },
          wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let t = textureSampleLevel(top, smp, uv, 0.0); return t + textureSampleLevel(base, smp, uv, 0.0) * (1.0 - t.a); }',
        });
      }
    }
    return { image, points };
  },
});
