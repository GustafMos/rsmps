/**
 * Match Cut: many pictures and videos, one pattern. Find locates the pattern in every picture (process mode: once, saved with the
 * project); the render then moves, sizes and turns each picture so the pattern lands in one spot and cuts between them in the order
 * the Match curve asks for. Everything but what Find looks for is applied at render, so it changes at once.
 * With no files it plays made-up pictures of circles whose places are known.
 */
import { defineNode } from '../../define';
import { cutCount, orderCuts, placement, wantedStrength, type AlignOptions, type CurvePreset, type Placement } from '../../lib/match-cut';
import { demoShotPicture, demoShots } from '../../lib/match-demo';
import type { Match } from '../../lib/match-find';
import { MATCHERS, type MatchPattern } from '../../lib/match-matchers';
import { REGION_MODEL, regionReadyHint } from '../../lib/match-region-bridge';
import { presetLinear } from '../../lib/util-curve';
import { gaussianBlur } from '../filter/blur.node';
import type { CurveValue, ImageValue, NodeGpu, ProcessCtx } from '../../types';

/** Most pictures and video frames Find looks at. */
export const MAX_CANDIDATES = 2000;
/** Earlier cuts left lying under the current one with "Stack previous". */
const STACK = 3;
/** Most made-up pictures (more cuts than this and they come round again). */
const DEMO_MAX = 48;

const PATTERN_WORDS: Record<MatchPattern, string> = { circle: 'circle', color: 'color patch', face: 'face', object: 'object', region: 'similar pattern' };
/** Longest side the reference picture of a Custom region is read at. */
const REFERENCE_SIDE = 1600;

/** One picture (or video frame) with its pattern found. `w` x `h`: the file's own size. */
export interface FoundShot extends Match {
  a: string;
  t: number;
  w: number;
  h: number;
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

/** Which moments of which files to look at. Over the cap they are thinned evenly, so every file stays represented. */
export function candidates(files: readonly { id: string; duration: number }[], step: number): { list: { a: string; t: number }[]; total: number } {
  const all: { a: string; t: number }[] = [];
  const s = Math.max(0.04, step);
  for (const f of files) {
    const n = f.duration > 0 ? Math.max(1, Math.ceil(f.duration / s - 1e-6)) : 1;
    for (let i = 0; i < n; i++) all.push({ a: f.id, t: i * s });
  }
  if (all.length <= MAX_CANDIDATES) return { list: all, total: all.length };
  return { list: Array.from({ length: MAX_CANDIDATES }, (_, i) => all[Math.floor((i * all.length) / MAX_CANDIDATES)]), total: all.length };
}

async function find(job: ProcessCtx): Promise<{ meta: Record<string, unknown> }> {
  const p = job.params as unknown as { assets: string[]; frameStep: number; pattern: MatchPattern; color: number[]; tolerance: number; lookFor: string; refPicture: number; regionPos: number[]; regionSize: number[] };
  const files = p.assets.map((id) => {
    const info = job.host.assetInfo(id);
    if (!info) throw new Error('A media file is missing. Remove it or add it again.');
    return { id, info, duration: info.kind === 'video' ? info.duration : 0 };
  });
  const { list, total } = candidates(files, p.frameStep);
  if (!list.length) throw new Error('Add pictures or videos to Files first.');
  const byId = new Map(files.map((f) => [f.id, f.info]));
  const read = async (c: { a: string; t: number }, side: number) => {
    const f = await job.host.assetFrame(c.a, c.t, side);
    if (!f) throw new Error(`Could not decode "${byId.get(c.a)!.name}".`);
    // a small file comes at its own size; a matcher must not get a picture far larger than it asked for
    return { rgba: await job.gpu.read({ kind: 'image', texture: f.texture, width: f.width, height: f.height, unit: 1 }, true), width: f.width, height: f.height };
  };
  // Custom region: the box drawn on the reference picture is what is looked for
  const ref = p.pattern === 'region' && hasRegion(p) ? referenceIndex(p.refPicture, list.length) : -1;
  let drawn: { picture: Awaited<ReturnType<typeof read>>; box: { x: number; y: number; w: number; h: number } } | undefined;
  if (ref >= 0) {
    job.progress(0, 'reading the pattern');
    const picture = await read(list[ref], REFERENCE_SIDE);
    drawn = { picture, box: { x: p.regionPos[0] * picture.width, y: p.regionPos[1] * picture.height, w: p.regionSize[0] * picture.width, h: p.regionSize[1] * picture.height } };
  }
  const matcher = await MATCHERS[p.pattern]({ ...p, drawn, pause: () => job.yield() });
  const shots: FoundShot[] = [];
  for (let i = 0; i < list.length; i++) {
    await job.yield();
    const c = list[i];
    const info = byId.get(c.a)!;
    let m: Match | null;
    let width = info.width;
    let height = info.height;
    if (i === ref && drawn) {
      // on the reference it is where it was drawn
      const { box, picture } = drawn;
      m = { cx: (box.x + box.w / 2) / picture.width, cy: (box.y + box.h / 2) / picture.height, size: Math.sqrt(box.w * box.h) / picture.height, angle: 0, score: 1 };
      width ||= picture.width;
      height ||= picture.height;
    } else {
      const f = await read(c, matcher.side);
      m = await matcher.find(f.rgba, f.width, f.height);
      width ||= f.width;
      height ||= f.height;
    }
    if (m) shots.push({ ...m, a: c.a, t: c.t, w: width, h: height });
    job.progress((i + 1) / list.length, `${i + 1} of ${list.length}, ${shots.length} found`);
  }
  job.store.json('matches', { shots } satisfies Stored);
  return { meta: { looked: list.length, total, found: shots.length, pattern: p.pattern } };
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

interface Shot extends Match {
  w: number;
  h: number;
  /** The picture, at least good enough to be shown `scale` times its full size. */
  load(scale: number): Promise<{ texture: GPUTexture; width: number; height: number }>;
}

interface Settings {
  pattern: MatchPattern;
  curve: CurvePreset;
  cycles: number;
  custom: CurveValue;
  hold: number;
  minMatch: number;
  position: [number, number];
  size: number;
  level: boolean;
  spin: number;
  fill: string;
  assets: string[];
  frameStep: number;
  refPicture: number;
  showRef: boolean;
}

export default defineNode({
  id: 'match-cut',
  title: 'Match Cut',
  category: 'time',
  description:
    'Cuts fast through many pictures and videos with one pattern held in the same place: a circle, a color, a face, an object, or anything you draw around. Find looks for the pattern in every picture once; each picture is then moved, sized and leveled so the pattern lines up, and the cuts run from the strongest match to the weakest, or along a curve of your choice. With no files it plays made-up circles.',
  keywords: ['custom region', 'find similar', 'match cut', 'shape cut', 'similarity', 'similarity cut', 'pattern', 'circles', 'montage', 'supercut', 'align', 'face cut', 'graphic match', 'slideshow', 'collage', 'stop motion'],
  guide: {
    does: 'Cuts through many pictures with one pattern, like a circle, held in the same place.',
    steps: [
      'Add it and press Play: made-up pictures of circles show the idea.',
      'Add your pictures and videos to Files and choose the Pattern. Custom region: press Draw pattern and drag a box around it.',
      'Press Find in the settings. It looks at every picture once.',
      'Pick a Match curve, then set Hold, Position and Size to taste. Wire Image into Output.',
    ],
    seeAlso: ['media-pick', 'detect-faces', 'find-objects', 'stabilize'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['assets', 'pattern', 'curve'],
  params: {
    assets: { type: 'assets', default: [], accept: 'image-video', label: 'Files', batch: false, hint: 'Pictures and videos to cut between. A video gives one picture every Frame step.' },
    pattern: {
      type: 'enum',
      default: 'circle',
      label: 'Pattern',
      hint: 'What Find looks for in every picture. Custom region: anything you draw a box around on one picture. Press Find again after changing it.',
      options: [
        { value: 'circle', label: 'Circle' },
        { value: 'color', label: 'Color' },
        { value: 'face', label: 'Face' },
        { value: 'object', label: 'Object' },
        { value: 'region', label: 'Custom region' },
      ],
    },
    refPicture: { type: 'number', default: 1, min: 1, max: MAX_CANDIDATES, softMax: 20, step: 1, integer: true, label: 'Reference', visibleIf: (p) => p.pattern === 'region', hint: 'The picture you draw the pattern on: 1 is the first of Files.' },
    // the drawn box on the reference picture (fractions of it), written by drawing on the picture
    regionPos: { type: 'vec2', default: [0, 0], internal: true },
    regionSize: { type: 'vec2', default: [0, 0], internal: true },
    // only in the viewer's copy of the graph while drawing: show the reference picture as it is
    showRef: { type: 'bool', default: false, internal: true },
    color: { type: 'color', default: [0.9, 0.15, 0.15, 1], label: 'Color', visibleIf: (p) => p.pattern === 'color', hint: 'The largest patch of about this color in each picture.' },
    lookFor: { type: 'string', default: '', label: 'Look for', visibleIf: (p) => p.pattern === 'object', hint: 'Names of everyday things, separated by commas: "cup, clock". Empty takes the clearest thing of any kind.' },
    curve: {
      type: 'enum',
      default: 'strong-weak',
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
    cycles: { type: 'number', default: 3, min: 1, max: 100, softMax: 12, step: 1, integer: true, label: 'Cycles', visibleIf: (p) => p.curve === 'zigzag', hint: 'How many times it goes from strong to weak and back.' },
    custom: { type: 'curve', default: presetLinear(), min: 0, max: 1, label: 'Custom curve', visibleIf: (p) => p.curve === 'custom', hint: 'Left to right is the length of the video. Top is the strongest match, bottom the weakest.' },
    hold: { type: 'number', default: 0.25, min: 0.04, max: 30, softMax: 2, step: 0.01, unit: 's', label: 'Hold', hint: 'How long each picture stays.' },
    position: { type: 'vec2', default: [0.5, 0.5], unit: 'norm', min: -0.5, max: 1.5, step: 0.005, label: 'Position', hint: 'Where the pattern sits in the frame. Drag it on the picture.' },
    size: { type: 'number', default: 0.4, min: 0.02, max: 3, softMax: 1, step: 0.01, unit: 'norm', label: 'Size', hint: 'How big the pattern is, compared with the height of the frame.' },
    level: { type: 'bool', default: true, label: 'Level', advanced: true, hint: 'Turns pictures so that tilted patterns sit straight. Faces are leveled by the eyes.' },
    spin: { type: 'number', default: 0, min: -720, max: 720, softMin: -90, softMax: 90, step: 1, unit: 'deg', label: 'Spin', advanced: true, hint: 'Degrees per second the pattern slowly turns about Position.' },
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
    frameStep: { type: 'number', default: 0.5, min: 0.04, max: 60, softMax: 5, step: 0.01, unit: 's', label: 'Frame step', advanced: true, hint: 'A video gives Find one picture every this many seconds. Press Find again after changing it.' },
    tolerance: { type: 'number', default: 0.15, min: 0.02, max: 0.5, step: 0.01, label: 'Color range', advanced: true, visibleIf: (p) => p.pattern === 'color', hint: 'How far from the color still counts. Press Find again after changing it.' },
  },
  process: {
    title: 'Find',
    description: 'Look for the pattern in every picture once and store where it is.',
    standIn: 'last',
    required: 'always',
    applies: (p) => Array.isArray(p.assets) && p.assets.length > 0 && (p.pattern !== 'region' || hasRegion(p)),
    signature: (p) => `match1|${(p.assets as string[]).join(',')}|${p.frameStep}|${p.pattern}|${p.pattern === 'color' ? `${(p.color as number[]).join(',')}|${p.tolerance}` : ''}|${p.pattern === 'object' ? p.lookFor : ''}${p.pattern === 'region' ? `|${p.refPicture}|${String(p.regionPos)}|${String(p.regionSize)}|${REGION_MODEL.revision}` : ''}`,
    run: (job) => find(job as unknown as ProcessCtx),
  },
  cutFrames: (p, info) => {
    const out: number[] = [];
    for (let i = 1; i < cutCount(info.duration, p.hold); i++) out.push(Math.round(i * p.hold * info.fps));
    return out;
  },
  summary: (p) => {
    if (!p.assets.length) return `made-up circles · ${p.hold} s each`;
    if (p.pattern === 'region' && !hasRegion(p)) return 'draw the pattern';
    if (p.pattern === 'region' && regionReadyHint() === false) return 'needs the model';
    return `${p.hold} s each`;
  },
  async render(ctx) {
    const p = ctx.params as unknown as Settings;
    const t = ctx.time;
    const size = { width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit };
    const duration = Math.max(1e-3, t.duration);
    const cuts = cutCount(duration, p.hold);
    const now = ((t.seconds % duration) + duration) % duration;
    const cut = Math.min(cuts - 1, Math.floor(now / p.hold + 1e-6));

    // drawing the Custom region: the reference picture, whole and unmoved
    if (p.showRef && p.assets.length) {
      const files = p.assets.map((id) => ({ id, duration: ctx.host.assetInfo(id)?.kind === 'video' ? ctx.host.assetInfo(id)!.duration : 0 }));
      const { list } = candidates(files, p.frameStep);
      const c = list[referenceIndex(p.refPicture, list.length)];
      const f = c && (await ctx.host.assetFrame(c.a, c.t, 0));
      if (!f) throw new Error('A media file could not be read. Remove it or add it again.');
      const under = black(ctx.gpu, size);
      const k = Math.min(size.width / f.width, size.height / f.height);
      const out = place(ctx.gpu, size, f, f.width, { scale: k, turn: 0, spot: [size.width / 2, size.height / 2], mid: [f.width / 2, f.height / 2] }, under);
      ctx.gpu.recycle(under);
      return { image: out };
    }

    let shots: Shot[] = [];
    let key = '';
    if (!p.assets.length) {
      const demo = demoShots(Math.min(DEMO_MAX, Math.max(8, cuts)));
      key = `demo${demo.length}`;
      shots = demo.map((s) => ({
        ...s,
        w: size.width,
        h: size.height,
        load: async (scale: number) => {
          const k = Math.min(2, Math.max(1, scale));
          return demoShotPicture(ctx.gpu, Math.round(size.width * k), Math.round(size.height * k), size.unit * k, s);
        },
      }));
      ctx.note('Add your own pictures to Files');
    } else {
      const ps = ctx.process;
      const stored = ps?.servable ? await ps.json<Stored>('matches') : null;
      const have = new Set(p.assets);
      const found = (stored?.shots ?? []).filter((s) => have.has(s.a) && s.score >= p.minMatch);
      const load = (a: string, at: number, w: number, h: number) => async (scale: number) => {
        // decode no larger than the picture is shown
        const long = Math.max(w, h);
        const side = long * scale;
        const f = await ctx.host.assetFrame(a, at, side > 0 && side < long - 0.5 ? Math.max(16, Math.ceil(side)) : 0);
        if (!f) throw new Error('A media file could not be read. Remove it or add it again.');
        return f;
      };
      if (found.length) {
        key = `${ps!.result!.signature}|${ps!.result!.createdAt}|${p.minMatch}|${p.assets.join(',')}`;
        shots = found.map((s) => ({ ...s, load: load(s.a, s.t, s.w, s.h) }));
        const pattern = String(ps!.result!.meta.pattern ?? p.pattern) as MatchPattern;
        const short = found.length < cuts ? ` for ${cuts} cuts: they come round again` : '';
        ctx.note(ps!.state === 'stale' ? 'Changed since Find · press Find again' : `${found.length} with a ${PATTERN_WORDS[pattern]}${short}`);
      } else {
        // not found yet: the files in order, as they are
        ctx.note(
          p.pattern === 'region' && !hasRegion(p as unknown as Record<string, unknown>)
            ? 'Press Draw pattern in the settings'
            : stored
              ? `No ${PATTERN_WORDS[p.pattern]} matched · try another Pattern or a lower Min match`
              : 'Press Find in the settings to line them up',
        );
        const id = p.assets[cut % p.assets.length];
        const info = ctx.host.assetInfo(id);
        if (!info) throw new Error('Media file is missing. Re-add it to this node.');
        const scale = Math.min(size.width / Math.max(1, info.width), size.height / Math.max(1, info.height));
        const src = await load(id, 0, info.width, info.height)(scale);
        const top = fitted(ctx.gpu, size, src, false);
        return { image: top };
      }
    }

    const order = memoOrder(`${key}|${cuts}|${p.curve}|${p.cycles}|${p.curve === 'custom' ? JSON.stringify(p.custom) : ''}`, () =>
      orderCuts(shots.map((s) => s.score), cuts, (x) => wantedStrength(p.curve, x, p.cycles, p.custom)),
    );
    const align: AlignOptions = {
      x: p.position[0],
      y: p.position[1],
      size: p.size,
      level: p.level,
      // one turn of the clock per loop: whole frames of the loop repeat exactly
      spin: p.spin ? (p.spin * Math.PI * t.phase * t.loopSeconds) / 180 : 0,
    };
    const layer = async (index: number, under: ImageValue | null): Promise<ImageValue> => {
      const s = shots[order[index]];
      const at = placement(s, s.w, s.h, size.width, size.height, align);
      const src = await s.load(at.scale);
      const out = place(ctx.gpu, size, src, s.w, at, under);
      if (under) ctx.gpu.recycle(under);
      return out;
    };

    /** The current picture, covering the frame, blurred. */
    const soft = async (): Promise<ImageValue> => {
      const s = shots[order[cut]];
      const src = await s.load(Math.max(size.width / s.w, size.height / s.h) * 0.5);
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
    return { image: await layer(cut, under) };
  },
});
