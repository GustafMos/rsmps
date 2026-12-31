/**
 * Match Cut: many pictures and videos, one pattern. Process locates the pattern in every picture (process mode: once, saved with the
 * project); the render then moves, sizes and turns each picture so the pattern lands in one spot and cuts between them in the order
 * the Match curve asks for. Everything but what Process looks for is applied at render, so it changes at once.
 * The pictures are whatever is wired into Pictures, every batch item of each wire (`gathersItems`), pulled again when they are shown.
 * With nothing wired it plays made-up pictures of circles whose places are known.
 */
import { defineNode } from '../../define';
import { cutCount, orderCuts, placement, wantedStrength, type AlignOptions, type CurvePreset, type Placement, gradientOrder, lookOf } from '../../lib/match-cut';
import { demoShotPicture, demoShots } from '../../lib/match-demo';
import type { Match } from '../../lib/match-find';
import { MATCHERS, type MatchPattern } from '../../lib/match-matchers';
import { REGION_MODEL, regionReadyHint } from '../../lib/match-region-bridge';
import { presetLinear } from '../../lib/util-curve';
import { gaussianBlur } from '../filter/blur.node';
import type { CurveValue, ImageValue, NodeGpu, ProcessCtx } from '../../types';

/** Most pictures and moments of moving pictures Process looks at. */
export const MAX_CANDIDATES = 2000;
/** Earlier cuts left lying under the current one with "Stack previous". */
const STACK = 3;
/** Most made-up pictures (more cuts than this and they come round again). */
const DEMO_MAX = 48;

const PATTERN_WORDS: Record<MatchPattern, string> = { circle: 'circle', color: 'color patch', face: 'face', object: 'object', region: 'similar pattern' };
/** Longest side the reference picture of a Custom region is read at. */
const REFERENCE_SIDE = 1600;

/** One picture (or video frame) with its pattern found: which wire, batch item and moment it is. */
export type HoldUnit = 'seconds' | 'frames';
/** How long each picture stays, in seconds, whichever way Hold is counted. */
export const holdSeconds = (p: { hold: number; holdUnit?: HoldUnit; holdFrames?: number }, fps: number): number =>
  p.holdUnit === 'frames' ? Math.max(1, Math.round(p.holdFrames ?? 1)) / fps : p.hold;
/** Hold in words: "6 frames", "0.25 s". */
export const holdText = (p: { hold: number; holdUnit?: HoldUnit; holdFrames?: number }): string =>
  p.holdUnit === 'frames' ? `${p.holdFrames} ${p.holdFrames === 1 ? 'frame' : 'frames'}` : `${p.hold} s`;
/** Names one found picture: wire, batch item, moment. */
export const shotId = (s: { w: number; i: number; t: number }): string => `${s.w}:${s.i}:${s.t}`;
/** The picture on screen, per node: what "Start on this picture" and "End on this picture" take. */
export const SHOWN = new Map<string, string>();

export interface FoundShot extends Match {
  /** How it looks (match-cut.ts lookOf); absent in results stored before first and target pictures. */
  look?: number[];
  w: number;
  i: number;
  t: number;
}
/** Has a box been drawn on the reference picture? */
export const hasRegion = (p: Record<string, unknown>): boolean => {
  const s = p.regionSize as number[] | undefined;
  return !!s && s[0] > 0 && s[1] > 0;
};

/** The reference picture's place among all candidates (0 based): the "Reference" setting, kept inside what there is. */
export const referenceIndex = (refPicture: number, count: number): number => Math.min(Math.max(1, Math.round(refPicture) || 1), Math.max(1, count)) - 1;

interface Stored {
  shots: FoundShot[];
}

/** One batch item of one wire into Pictures. `clip`: seconds of the video file behind it (0: none). */
export interface PictureSource {
  w: number;
  i: number;
  clip: number;
}
/** One picture to look at: wire, batch item, moment (seconds). */
export interface Moment {
  w: number;
  i: number;
  t: number;
}

/** Every batch item of every wire into Pictures, in wire order. */
export function pictureSources(wires: number, itemsOn: (wire: number) => number, clipSeconds: (wire: number, item: number) => number): PictureSource[] {
  const out: PictureSource[] = [];
  for (let w = 0; w < wires; w++) for (let i = 0; i < itemsOn(w) && out.length < MAX_CANDIDATES; i++) out.push({ w, i, clip: clipSeconds(w, i) });
  return out;
}

/** Which moments of which sources to look at (`duration` 0: a still, one picture). Over the cap they are thinned evenly. */
export function candidates(sources: readonly { w: number; i: number; duration: number }[], step: number): { list: Moment[]; total: number } {
  const all: Moment[] = [];
  const s = Math.max(0.04, step);
  for (const f of sources) {
    const n = f.duration > 0 ? Math.max(1, Math.ceil(f.duration / s - 1e-6)) : 1;
    for (let k = 0; k < n; k++) all.push({ w: f.w, i: f.i, t: k * s });
  }
  if (all.length <= MAX_CANDIDATES) return { list: all, total: all.length };
  return { list: Array.from({ length: MAX_CANDIDATES }, (_, k) => all[Math.floor((k * all.length) / MAX_CANDIDATES)]), total: all.length };
}

/** How far a moving source is looked at: the project length, or its whole video when that is longer. */
const span = (clip: number, duration: number): number => Math.max(clip, duration);

/** The pictures "Reference" counts through (known without drawing anything): one per source, a video one every Frame step. */
export const referenceList = (sources: readonly PictureSource[], step: number, duration: number): Moment[] =>
  candidates(sources.map((s) => ({ ...s, duration: s.clip > 0 ? span(s.clip, duration) : 0 })), step).list;

interface Picture {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A box-averaged copy no longer than `side` (the matchers want small pictures; a wired chain comes at project size). */
function shrink(p: Picture, side: number): Picture {
  const k = Math.ceil(Math.max(p.width, p.height) / side - 0.25);
  if (k <= 1) return p;
  const width = Math.max(1, Math.floor(p.width / k));
  const height = Math.max(1, Math.floor(p.height / k));
  const rgba = new Uint8ClampedArray(width * height * 4);
  const sum = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sum.fill(0);
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) for (let c = 0; c < 4; c++) sum[c] += p.rgba[(Math.min(p.height - 1, y * k + dy) * p.width + Math.min(p.width - 1, x * k + dx)) * 4 + c];
      for (let c = 0; c < 4; c++) rgba[(y * width + x) * 4 + c] = Math.round(sum[c] / (k * k));
    }
  }
  return { rgba, width, height };
}

/** A short fingerprint of a picture's bytes (to see a repeat: a still seen at two moments, a looped video). */
function fingerprint(p: Picture): string {
  let h = 2166136261;
  for (let i = 0; i < p.rgba.length; i++) h = Math.imul(h ^ p.rgba[i], 16777619);
  return `${p.width}x${p.height}:${h >>> 0}`;
}

async function find(job: ProcessCtx): Promise<{ meta: Record<string, unknown> }> {
  const p = job.params as unknown as { frameStep: number; pattern: MatchPattern; color: number[]; tolerance: number; lookFor: string; refPicture: number; regionPos: number[]; regionSize: number[] };
  const sources = pictureSources(job.wires('pictures'), (w) => job.itemsOn('pictures', w), (w, i) => job.clipSeconds('pictures', w, i));
  if (!sources.length) throw new Error('Wire pictures into Pictures first.');
  /** The wired picture of one moment, or null when that wire has nothing (an empty Media In). */
  const pull = async (c: Moment, proxy: number) => {
    const res = await job.pull('pictures', { wire: c.w, item: c.i, frame: Math.round(c.t * job.fps), proxy });
    const error = res.errors.values().next().value;
    if (error) {
      res.release();
      throw new Error(String(error));
    }
    return res;
  };
  const read = async (c: Moment, side: number): Promise<Picture | null> => {
    const res = await pull(c, 1);
    try {
      const v = res.value as ImageValue | null;
      return v ? shrink({ rgba: await job.gpu.read(v, true), width: v.width, height: v.height }, side) : null;
    } finally {
      res.release();
    }
  };
  // first: which sources change with time (those are looked at every Frame step, the others once)
  const moving: { w: number; i: number; duration: number }[] = [];
  for (let k = 0; k < sources.length; k++) {
    await job.yield();
    const s = sources[k];
    const res = await pull({ w: s.w, i: s.i, t: 0 }, 0.1);
    moving.push({ w: s.w, i: s.i, duration: res.varies ? span(s.clip, job.duration) : 0 });
    res.release();
    job.progress(0, `checking ${k + 1} of ${sources.length}`);
  }
  const { list, total } = candidates(moving, p.frameStep);
  // Custom region: the box drawn on the reference picture is what is looked for
  let drawn: { picture: Picture; box: { x: number; y: number; w: number; h: number } } | undefined;
  let refAt = -1;
  if (p.pattern === 'region' && hasRegion(p)) {
    const refs = referenceList(sources, p.frameStep, job.duration);
    const r = refs[referenceIndex(p.refPicture, refs.length)];
    job.progress(0, 'reading the pattern');
    const picture = await read(r, REFERENCE_SIDE);
    if (!picture) throw new Error('The Reference picture is empty. Pick another one with Change pattern.');
    drawn = { picture, box: { x: p.regionPos[0] * picture.width, y: p.regionPos[1] * picture.height, w: p.regionSize[0] * picture.width, h: p.regionSize[1] * picture.height } };
    refAt = list.findIndex((c) => c.w === r.w && c.i === r.i && c.t === r.t);
    if (refAt < 0) {
      list.unshift(r);
      refAt = 0;
    }
  }
  const matcher = await MATCHERS[p.pattern]({ ...p, drawn, pause: () => job.yield() });
  const shots: FoundShot[] = [];
  const seen = new Set<string>();
  let looked = 0;
  for (let k = 0; k < list.length; k++) {
    await job.yield();
    const c = list[k];
    let m: Match | null = null;
    const f = await read(c, k === refAt ? REFERENCE_SIDE : matcher.side);
    const mark = f && `${c.w}.${c.i}.${fingerprint(f)}`;
    if (f && mark && !seen.has(mark)) {
      seen.add(mark);
      looked++;
      if (k === refAt && drawn) {
        // on the reference it is where it was drawn
        const { box, picture } = drawn;
        m = { cx: (box.x + box.w / 2) / picture.width, cy: (box.y + box.h / 2) / picture.height, size: Math.sqrt(box.w * box.h) / picture.height, angle: 0, score: 1 };
      } else m = await matcher.find(f.rgba, f.width, f.height);
    }
    if (m) shots.push({ ...m, look: lookOf(f!.rgba, f!.width, f!.height, m), w: c.w, i: c.i, t: c.t });
    job.progress((k + 1) / list.length, `${k + 1} of ${list.length}, ${shots.length} found`);
  }
  if (!looked) throw new Error('The wired pictures are empty. Add files to the Media In.');
  job.store.json('matches', { shots } satisfies Stored);
  return { meta: { looked, total: Math.max(total, looked), capped: total > MAX_CANDIDATES, found: shots.length, scores: shots.map((s) => Math.round(s.score * 1000) / 1000), pattern: p.pattern } };
}

/** One layer: `src` placed by `p` (in full-size source pixels `srcW` x `srcH`), over `under`. */
function place(gpu: NodeGpu, size: { width: number; height: number; unit: number }, src: { texture: GPUTexture; width: number; height: number }, srcW: number, p: Placement, under: ImageValue | null): ImageValue {
  const k = src.width / srcW;
  const zoom = p.scale / k;
  return gpu.pass({
    label: 'match-cut place',
    size,
    textures: { src: { texture: src.texture }, under },
    uniforms: { spot: p.spot, mid: [p.mid[0] * k, p.mid[1] * k], zoom, turn: p.turn },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = px - u.spot;
  let c = cos(u.turn);
  let s = sin(u.turn);
  let q = vec2f(c * d.x + s * d.y, -s * d.x + c * d.y) / u.zoom + u.mid;
  let ts = vec2f(textureDimensions(src));
  let edge = min(min(q.x, ts.x - q.x), min(q.y, ts.y - q.y)) * u.zoom;
  let col = sampleCrisp(src, clamp(q / ts, vec2f(0.0), vec2f(1.0)), vec2f(1.0 / u.zoom)) * clamp(edge + 0.5, 0.0, 1.0);
  ${under ? 'return col + textureSampleLevel(under, smpNearest, uv, 0.0) * (1.0 - col.a);' : 'return col;'}
}`,
  });
}

/** A whole picture in the frame: `cover` fills it, otherwise it fits inside. */
function fitted(gpu: NodeGpu, size: { width: number; height: number; unit: number }, src: { texture: GPUTexture; width: number; height: number }, cover: boolean): ImageValue {
  const k = (cover ? Math.max : Math.min)(size.width / src.width, size.height / src.height);
  return place(gpu, size, src, src.width, { scale: k, turn: 0, spot: [size.width / 2, size.height / 2], mid: [src.width / 2, src.height / 2] }, null);
}

const black = (gpu: NodeGpu, size: { width: number; height: number; unit: number }): ImageValue =>
  gpu.pass({ label: 'match-cut black', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }' });

/** The order of the cuts, kept between frames (a pure memo of a pure function). */
const ORDERS = new Map<string, number[]>();
function memoOrder(key: string, make: () => number[]): number[] {
  let v = ORDERS.get(key);
  if (!v) {
    v = make();
    if (ORDERS.size > 16) ORDERS.delete(ORDERS.keys().next().value as string);
    ORDERS.set(key, v);
  }
  return v;
}

interface Loaded {
  /** The picture's size; `picture` may hand out a smaller or larger copy of it. */
  w: number;
  h: number;
  /** The picture, at least good enough to be shown `scale` times its size. */
  picture(scale: number): { texture: GPUTexture; width: number; height: number };
}

interface Shot extends Match {
  id: string;
  look?: number[];
  /** Null: the wired chain gives nothing for it. */
  load(): Promise<Loaded | null>;
}

interface Settings {
  pattern: MatchPattern;
  curve: CurvePreset;
  cycles: number;
  custom: CurveValue;
  hold: number;
  holdUnit: HoldUnit;
  holdFrames: number;
  minMatch: number;
  position: [number, number];
  size: number;
  level: boolean;
  spin: number;
  first: string;
  target: string;
  fill: string;
  frameStep: number;
  refPicture: number;
  showRef: boolean;
}

export default defineNode({
  id: 'match-cut',
  title: 'Match Cut',
  category: 'time',
  description:
    'Cuts fast through many wired pictures and videos with one pattern held in the same place: a circle, a color, a face, an object, or anything you draw around. Process reads each wired picture once, and Set length in the settings then makes the project just long enough to show each match once; each picture is then moved, sized and leveled so the pattern lines up, and the cuts run from the strongest match to the weakest, or along a curve of your choice. With nothing wired it plays made-up circles.',
  keywords: ['custom region', 'find similar', 'match cut', 'shape cut', 'similarity', 'similarity cut', 'pattern', 'circles', 'montage', 'supercut', 'align', 'face cut', 'graphic match', 'slideshow', 'collage', 'stop motion'],
  guide: {
    does: 'Cuts through many pictures with one pattern, like a circle, held in the same place.',
    steps: [
      'Add it and press Play: made-up pictures of circles show the idea.',
      'Press Add pictures in the settings, or wire pictures into Pictures. Choose the Pattern. Custom region: press Draw pattern and drag a box around it.',
      'Press Process in the settings. It looks at every picture once.',
      'Pick a Match curve, then set Hold, Position and Size to taste. Wire Image into Output.',
    ],
    seeAlso: ['media-pick', 'detect-faces', 'find-objects', 'stabilize'],
  },
  inputs: { pictures: { type: 'image', multi: true, lazy: true, gathersItems: true, label: 'Pictures' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  // (it only takes pictures from elsewhere: there is no one input to blend its result with)
  limitable: false,
  defaultPins: ['pattern', 'curve'],
  params: {
    pattern: {
      type: 'enum',
      default: 'circle',
      label: 'Pattern',
      hint: 'What is looked for in every picture. Custom region: anything you draw a box around on one picture. Press Process again after changing it.',
      options: [
        { value: 'circle', label: 'Circle' },
        { value: 'color', label: 'Color' },
        { value: 'face', label: 'Face' },
        { value: 'object', label: 'Object' },
        { value: 'region', label: 'Custom region' },
      ],
    },
    refPicture: { type: 'number', default: 1, min: 1, max: MAX_CANDIDATES, softMax: 20, step: 1, integer: true, label: 'Reference', visibleIf: (p) => p.pattern === 'region', hint: 'The picture you draw the pattern on: 1 is the first one wired into Pictures.' },
    // the drawn box on the reference picture (fractions of it), written by drawing on the picture
    regionPos: { type: 'vec2', default: [0, 0], internal: true },
    regionSize: { type: 'vec2', default: [0, 0], internal: true },
    // only in the viewer's copy of the graph while drawing: show the reference picture as it is
    showRef: { type: 'bool', default: false, internal: true },
    first: { type: 'string', default: '', internal: true },
    target: { type: 'string', default: '', internal: true },
    color: { type: 'color', default: [0.9, 0.15, 0.15, 1], label: 'Color', visibleIf: (p) => p.pattern === 'color', hint: 'The largest patch of about this color in each picture.' },
    lookFor: { type: 'string', default: '', label: 'Look for', visibleIf: (p) => p.pattern === 'object', hint: 'Names of everyday things, separated by commas: "cup, clock". "cat face" or "dog face" lines up on the face. Empty takes the clearest thing of any kind.' },
    curve: {
      type: 'enum',
      default: 'strong-weak',
      visibleIf: (p) => !p.first && !p.target,
      label: 'Match curve',
      hint: 'Which pictures come when: how strong a match each moment of the video asks for.',
      options: [
        { value: 'strong-weak', label: 'Strong to weak' },
        { value: 'weak-strong', label: 'Weak to strong' },
        { value: 'peak', label: 'Peak in the middle' },
        { value: 'zigzag', label: 'Zigzag' },
        { value: 'custom', label: 'Custom curve' },
      ],
    },
    cycles: { type: 'number', default: 3, min: 1, max: 100, softMax: 12, step: 1, integer: true, label: 'Cycles', visibleIf: (p) => p.curve === 'zigzag' && !p.first && !p.target, hint: 'How many times it goes from strong to weak and back.' },
    custom: { type: 'curve', default: presetLinear(), min: 0, max: 1, label: 'Custom curve', visibleIf: (p) => p.curve === 'custom' && !p.first && !p.target, hint: 'Left to right is the length of the video. Top is the strongest match, bottom the weakest.' },
    hold: { type: 'number', default: 0.25, min: 0.04, max: 30, softMax: 2, step: 0.01, unit: 's', label: 'Hold', visibleIf: (p) => p.holdUnit !== 'frames', hint: 'How long each picture stays.' },
    holdFrames: { type: 'number', default: 6, min: 1, max: 900, softMax: 48, step: 1, integer: true, label: 'Hold frames', visibleIf: (p) => p.holdUnit === 'frames', hint: 'How many frames each picture stays.' },
    holdUnit: {
      type: 'enum',
      default: 'seconds',
      label: 'Hold in',
      hint: 'Count Hold in seconds, or in frames of the project.',
      options: [
        { value: 'seconds', label: 'Seconds' },
        { value: 'frames', label: 'Frames' },
      ],
    },
    position: { type: 'vec2', default: [0.5, 0.5], unit: 'norm', min: -0.5, max: 1.5, step: 0.005, label: 'Position', hint: 'Where the pattern sits in the frame. Drag it on the picture.' },
    size: { type: 'number', default: 0.4, min: 0.02, max: 3, softMax: 1, step: 0.01, unit: 'norm', label: 'Size', hint: 'How big the pattern is, compared with the height of the frame.' },
    level: { type: 'bool', default: true, label: 'Level', advanced: true, hint: 'Turns pictures so that tilted patterns sit straight. Faces are leveled by the eyes.' },
    spin: { type: 'number', default: 0, min: -720, max: 720, softMin: -90, softMax: 90, step: 1, unit: 'deg', label: 'Rotate per cut', hint: 'Each new picture lands turned this much further than the one before, about the center of the pattern. 90: upright, quarter, upside down, three quarters.' },
    fill: {
      type: 'enum',
      default: 'stack',
      label: 'Fill',
      advanced: true,
      hint: 'What shows where a moved picture does not cover the frame. Stack previous: the earlier pictures, over a blurred copy of the current one.',
      options: [
        { value: 'stack', label: 'Stack previous' },
        { value: 'blur', label: 'Blurred' },
        { value: 'black', label: 'Black' },
        { value: 'clear', label: 'Transparent' },
      ],
    },
    minMatch: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Min match', advanced: true, hint: 'Leaves out pictures whose match is weaker than this.' },
    frameStep: { type: 'number', default: 0.5, min: 0.04, max: 60, softMax: 5, step: 0.01, unit: 's', label: 'Frame step', advanced: true, hint: 'A moving picture is processed as one picture every this many seconds. Press Process again after changing it.' },
    tolerance: { type: 'number', default: 0.15, min: 0.02, max: 0.5, step: 0.01, label: 'Color range', advanced: true, visibleIf: (p) => p.pattern === 'color', hint: 'How far from the color still counts. Press Process again after changing it.' },
  },
  process: {
    title: 'Process',
    description: 'Look for the pattern in every picture once and store where it is.',
    standIn: 'last',
    required: 'always',
    needsWire: 'pictures',
    applies: (p) => p.pattern !== 'region' || hasRegion(p),
    signature: (p, sigs) => `match2|${sigs.pictures}|${p.frameStep}|${p.pattern}|${p.pattern === 'color' ? `${(p.color as number[]).join(',')}|${p.tolerance}` : ''}|${p.pattern === 'object' ? p.lookFor : ''}${p.pattern === 'region' ? `|${p.refPicture}|${String(p.regionPos)}|${String(p.regionSize)}|${REGION_MODEL.revision}` : ''}`,
    run: (job) => find(job as unknown as ProcessCtx),
  },
  cutFrames: (p, info) => {
    const out: number[] = [];
    const hold = holdSeconds(p as unknown as Settings, info.fps);
    for (let i = 1; i < cutCount(info.duration, hold); i++) out.push(Math.round(i * hold * info.fps));
    return out;
  },
  summary: (p, wired) => {
    if (wired && !wired.has('pictures')) return `made-up circles · ${holdText(p as unknown as Settings)} each`;
    if (p.pattern === 'region' && !hasRegion(p)) return 'draw the pattern';
    if (p.pattern === 'region' && regionReadyHint() === false) return 'needs the model';
    return `${holdText(p as unknown as Settings)} each`;
  },
  async render(ctx) {
    const p = ctx.params as unknown as Settings;
    const t = ctx.time;
    const size = { width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit };
    const duration = Math.max(1e-3, t.duration);
    const hold = holdSeconds(p, t.fps);
    const cuts = cutCount(duration, hold);
    const now = ((t.seconds % duration) + duration) % duration;
    const cut = Math.min(cuts - 1, Math.floor(now / hold + 1e-6));

    const wires = ctx.wires('pictures');
    const sources = () => pictureSources(wires, (w) => ctx.itemsOn('pictures', w), (w, i) => ctx.clipSeconds('pictures', w, i));
    const wired = (c: Moment) => ctx.pull('pictures', { wire: c.w, item: c.i, seconds: c.t });
    const emptyNote = 'The wired pictures are empty. Add files to the Media In.';

    // drawing the Custom region: the reference picture, whole and unmoved
    if (p.showRef && wires) {
      const list = referenceList(sources(), p.frameStep, duration);
      const src = await wired(list[referenceIndex(p.refPicture, list.length)]);
      if (!src) return { image: black(ctx.gpu, size) };
      const under = black(ctx.gpu, size);
      const k = Math.min(size.width / src.width, size.height / src.height);
      const out = place(ctx.gpu, size, src, src.width, { scale: k, turn: 0, spot: [size.width / 2, size.height / 2], mid: [src.width / 2, src.height / 2] }, under);
      ctx.gpu.recycle(under);
      return { image: out };
    }

    let shots: Shot[] = [];
    let key = '';
    if (!wires) {
      const demo = demoShots(Math.min(DEMO_MAX, Math.max(8, cuts)));
      key = `demo${demo.length}`;
      shots = demo.map((s) => ({
        ...s,
        id: '',
        load: async () => ({
          w: size.width,
          h: size.height,
          picture: (scale: number) => {
            const k = Math.min(2, Math.max(1, scale));
            return demoShotPicture(ctx.gpu, Math.round(size.width * k), Math.round(size.height * k), size.unit * k, s);
          },
        }),
      }));
      ctx.note('Wire pictures into Pictures');
    } else {
      const ps = ctx.process;
      const stored = ps?.servable ? await ps.json<Stored>('matches') : null;
      const items = Array.from({ length: wires }, (_, w) => ctx.itemsOn('pictures', w));
      // the first and the target picture stay in, however weak their match
      const found = (stored?.shots ?? []).filter((s) => s.i < (items[s.w] ?? 0) && (s.score >= p.minMatch || shotId(s) === p.first || shotId(s) === p.target));
      if (found.length) {
        key = `${ps!.result!.signature}|${ps!.result!.createdAt}|${p.minMatch}|${items.join(',')}`;
        shots = found.map((s) => ({
          ...s,
          id: shotId(s),
          load: async () => {
            const src = await wired(s);
            return src ? { w: src.width, h: src.height, picture: () => src } : null;
          },
        }));
        const pattern = String(ps!.result!.meta.pattern ?? p.pattern) as MatchPattern;
        const short = found.length < cuts ? ` for ${cuts} cuts: they come round again` : '';
        ctx.note(ps!.state === 'stale' ? 'Changed since Process · press Process again' : `${found.length} with a ${PATTERN_WORDS[pattern]}${short}`);
      } else {
        // not found yet: the wired pictures in order, as they are (a video plays)
        const list = sources();
        const c = list[cut % Math.max(1, list.length)];
        const src = c ? await wired({ w: c.w, i: c.i, t: t.seconds }) : null;
        ctx.note(
          !src
            ? emptyNote
            : p.pattern === 'region' && !hasRegion(p as unknown as Record<string, unknown>)
              ? 'Press Draw pattern in the settings'
              : stored
                ? `No ${PATTERN_WORDS[p.pattern]} matched · try another Pattern or a lower Min match`
                : 'Press Process in the settings to line them up',
        );
        return { image: src ? fitted(ctx.gpu, size, src, false) : black(ctx.gpu, size) };
      }
    }

    const first = p.first ? shots.findIndex((s) => s.id === p.first) : -1;
    const target = p.target ? shots.findIndex((s) => s.id === p.target) : -1;
    const order = memoOrder(`${key}|${cuts}|${p.curve}|${p.cycles}|${p.curve === 'custom' ? JSON.stringify(p.custom) : ''}|${first}|${target}`, () =>
      first >= 0 || target >= 0
        ? gradientOrder(shots, first, target, cuts)
        : orderCuts(shots.map((s) => s.score), cuts, (x) => wantedStrength(p.curve, x, p.cycles, p.custom)),
    );
    if (shots[order[cut]].id) SHOWN.set(ctx.nodeId, shots[order[cut]].id);
    const align: AlignOptions = {
      x: p.position[0],
      y: p.position[1],
      size: p.size,
      level: p.level,
      spin: 0,
    };
    const layer = async (index: number, under: ImageValue | null): Promise<ImageValue | null> => {
      const s = shots[order[index]];
      const l = await s.load();
      if (!l) return under;
      // every picture holds still, one step further round than the one before it
      const at = placement(s, l.w, l.h, size.width, size.height, { ...align, spin: (p.spin * index * Math.PI) / 180 });
      const out = place(ctx.gpu, size, l.picture(at.scale), l.w, at, under);
      if (under) ctx.gpu.recycle(under);
      return out;
    };

    /** The current picture, covering the frame, blurred. */
    const soft = async (): Promise<ImageValue> => {
      const l = await shots[order[cut]].load();
      if (!l) return black(ctx.gpu, size);
      const src = l.picture(Math.max(size.width / l.w, size.height / l.h) * 0.5);
      const whole = fitted(ctx.gpu, size, src, true);
      const out = gaussianBlur(ctx.gpu, whole, size.height * 0.05);
      if (out !== whole) ctx.gpu.recycle(whole);
      return out;
    };
    let under: ImageValue | null = null;
    if (p.fill === 'black') under = black(ctx.gpu, size);
    else if (p.fill === 'blur') under = await soft();
    else if (p.fill !== 'clear') {
      // earlier cuts lie on the blurred picture, so what none of them covers is not left black
      under = await soft();
      for (let back = STACK; back >= 1; back--) {
        const i = cut - back;
        if (i < 0 && !t.loop) continue;
        under = await layer(((i % cuts) + cuts) % cuts, under);
      }
    }
    return { image: (await layer(cut, under)) ?? black(ctx.gpu, size) };
  },
});
