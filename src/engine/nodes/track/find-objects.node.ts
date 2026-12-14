import { defineNode } from '../../define';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { gridLong, readGrid } from '../../lib/track-grid';
import {
  FIND_OBJECTS_MESSAGES,
  findObjectsLast,
  getFindObjectsService,
  setFindObjectsLast,
  shapesModelPublished,
  shapesReadyHint,
  type FindObjectsAnswer,
} from '../../lib/find-objects-bridge';
import { parseLookFor } from '../../lib/find-objects-math';
import { SHAPE_WGSL, regionShapeTable } from '../../lib/region-shape';
import { areaOf, HUD_PALETTE, paletteColor, validRegions } from '../../lib/track-core';
import { MAX_REGIONS, REGION_WGSL, regionTable } from '../../lib/track-gpu';
import type { Region } from '../../types';

/** Longest side of the picture the finder looks at. Live frames use a smaller one: the answer is shown a few frames late anyway. */
const LONG = 768;
const MAX_LABELS = 32;

/** One finder job at a time per node: live frames never wait for it (see lib/live-detect.ts). */
const trackers = new WeakMap<object, LiveTracker<FindObjectsAnswer>>();
const trackerFor = (service: object): LiveTracker<FindObjectsAnswer> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<FindObjectsAnswer>()));
  return t;
};

/** The drawn names of each node, kept while its set of names stays the same. */
const atlasCache = new Map<string, { key: string; data: Uint8ClampedArray | null; cw: number; ch: number; slots: number; slotOf: Map<string, { slot: number; w: number; h: number }> }>();

/** The same name always gets the same colour. */
function colorOf(label: string): [number, number, number] {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (Math.imul(h, 31) + label.charCodeAt(i)) | 0;
  return paletteColor(HUD_PALETTE, Math.abs(h));
}

/** Coverage of one thing at a pixel: its outline when it has one, else its box. `p` is the pixel relative to the box centre. */
const COVER_WGSL = (shapes: boolean) => /* wgsl */ `
${REGION_WGSL}
${shapes ? SHAPE_WGSL : ''}
fn covAt(i: i32, p: vec2f, hs: vec2f) -> f32 {
  if (abs(p.x) > hs.x || abs(p.y) > hs.y) { return 0.0; }
  ${
    shapes
      ? `let si = regExtra(i, 2);
  if (si.x > 0.5) { return regShape(i, i32(si.y), i32(si.z), p / (2.0 * hs) + vec2f(0.5), vec3f(0.3, 0.0, 1.0)); }`
      : ''
  }
  return 1.0;
}
`;

export default defineNode({
  id: 'find-objects',
  title: 'Find Objects',
  category: 'track',
  description:
    'Finds the everyday things in a video or live camera (people, cups, bowls, food, animals...) and gives each one a box, a name and, with the shapes model, its real outline. Wire Objects into Track, Effects On Regions or Region Overlay.',
  keywords: ['objects', 'detect', 'find', 'things', 'person', 'cup', 'bowl', 'segment', 'outline', 'shape', 'names', 'labels', 'yolo', 'coco', 'ai', 'camera', 'tracking', 'track'],
  previewOutput: 'image',
  optionalOutputs: ['mask'],
  defaultPins: ['sure', 'lookFor'],
  guide: {
    does: shapesModelPublished()
      ? 'Finds the everyday things in a video or live camera (people, cups, bowls, food, animals...) and gives each one a box, a name and its outline.'
      : 'Finds the everyday things in a video or live camera (people, cups, bowls, food, animals...) and gives each one a box and a name.',
    steps: shapesModelPublished()
      ? [
          'Wire a video or camera into Video or camera. Found things are tinted and named.',
          'For real outlines instead of boxes press Get shapes model (once).',
          'Wire Objects into Track, then Effects On Regions, to give each thing its own look.',
        ]
      : [
          'Wire a video or camera into Video or camera. Found things are boxed and named.',
          'Wire Objects into Track, then Effects On Regions, to give each thing its own look.',
        ],
    needs: [{ input: 'image', hint: 'The video or live camera to look for things in.' }],
    seeAlso: ['track', 'region-fx', 'region-overlay', 'regions-to-mask', 'detect-blobs', 'animal-pose'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Video or camera' } },
  outputs: {
    regions: { type: 'regions', label: 'Objects' },
    mask: { type: 'mask', label: 'All shapes' },
    image: { type: 'image', label: 'Picture' },
  },
  params: {
    sure: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'How sure', hint: 'How sure the finder must be about a thing. Raise it if it finds things that are not there; lower it if it misses real ones.' },
    lookFor: { type: 'string', default: '', label: 'Look for', hint: 'Names to keep, separated by commas: "person, bowl". Empty finds everything it knows (80 everyday kinds of things).' },
    atMost: { advanced: true, type: 'number', default: 20, min: 1, max: MAX_REGIONS, step: 1, integer: true, label: 'At most', hint: 'The most things to follow at once.' },
    minSize: { advanced: true, type: 'number', default: 2, min: 0, max: 50, step: 0.5, unit: '%', label: 'Smallest size', hint: 'Ignore things smaller than this share of the picture.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return FIND_OBJECTS_MESSAGES.needWire;
    if (!getFindObjectsService()) return FIND_OBJECTS_MESSAGES.noRuntime;
    const l = findObjectsLast();
    const look = String(p.lookFor ?? '').trim();
    if (!l) return look ? `Looks for ${look}` : 'Finds everyday things';
    if (l.count === 0) return FIND_OBJECTS_MESSAGES.nothing;
    if (l.withShapes) return FIND_OBJECTS_MESSAGES.shapes(l.count);
    if (l.failed) return FIND_OBJECTS_MESSAGES.boxesOnlyFailed(l.count);
    return shapesModelPublished() ? FIND_OBJECTS_MESSAGES.boxesOnly(l.count) : FIND_OBJECTS_MESSAGES.boxesOnlySoon(l.count);
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const key = ctx.path;
    let answer: FindObjectsAnswer = { objects: [], withShapes: false };
    const service = getFindObjectsService();
    if (service) {
      const timeMs = ctx.time.seconds * 1000;
      const lookFor = parseLookFor(p.lookFor);
      const shapes = shapesReadyHint() === true;
      const o = { sure: p.sure, max: p.atMost, minArea: p.minSize / 100, lookFor, shapes };
      answer = await trackerFor(service).run(key, {
        timeMs,
        exact: ctx.quality === 'final',
        signature: `${o.sure}|${o.max}|${o.minArea}|${lookFor.join(',')}|${shapes}`,
        job: async (live) => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the finder works.
          const grid = readGrid({ gpu: ctx.gpu, src: img, long: gridLong(LONG, live), label: 'find-objects-grid', user: key, seconds: ctx.time.seconds });
          const [rgba, engine] = await Promise.all([grid.rgba, service.open()]); // a readable error here shows on the node
          return engine.detect(rgba, grid.width, grid.height, timeMs, key, o);
        },
      });
      setFindObjectsLast(key, { count: answer.objects.length, withShapes: answer.withShapes, provider: '', failed: !!answer.shapesFailed });
    }
    const items: Region[] = answer.objects.map((f, i) => ({ id: i, label: f.label, score: f.score, box: f.box, ...(f.shape ? { shape: f.shape } : {}) }));
    const regions = { kind: 'regions' as const, items };
    const all = validRegions(items).slice(0, MAX_REGIONS);
    const wantMask = ctx.wants('mask');
    if (!all.length) {
      if (wantMask) return { regions, image: img, mask: ctx.gpu.passMask({ label: 'find-objects-mask', size: img, textures: {}, uniforms: {}, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }' }) };
      return { regions, image: img };
    }

    // Biggest first, so a small thing drawn later stays visible on top of a big one.
    const order = all.map((_, i) => i).sort((a, b) => areaOf(all[b].box) - areaOf(all[a].box) || a - b);
    const sorted = order.map((i) => all[i]);
    const table = regionShapeTable(ctx.gpu, sorted.map((r) => r.shape));
    const shapeTex = table ? { shp: table } : {};

    // Names (needs a text rasteriser from the host; absent in headless runs).
    const wantsImage = ctx.wants('image');
    const raster = wantsImage && ctx.host.rasterizeText ? ctx.host.rasterizeText.bind(ctx.host) : undefined;
    const labelSize = Math.max(11, Math.round(Math.min(img.width, img.height) * 0.028));
    const pad = Math.max(2, Math.round(labelSize * 0.25));
    const labelInfo: number[][] = sorted.map(() => [0, 0, 0, 0]);
    let atlas: { texture: GPUTexture } | null = null;
    let cellH = 1;
    if (raster) {
      // The names drawn depend only on the set of names and the size: keep the drawn atlas until either changes.
      const labels = [...new Set(sorted.map((r) => r.label))].slice(0, MAX_LABELS);
      const cacheKey = `${labelSize}|${labels.join(',')}`;
      let made = atlasCache.get(key);
      if (!made || made.key !== cacheKey) {
        const bitmaps: ({ data: Uint8ClampedArray; width: number; height: number } | null)[] = labels.map((text) => {
          const bmp = raster({ text, font: 'sans-serif', sizePx: labelSize, weight: 600, italic: false, align: 'left', lineHeight: 1.2, maxWidthPx: 0 });
          return bmp && bmp.width >= 1 && bmp.height >= 1 ? bmp : null;
        });
        const ok = bitmaps.filter((b): b is NonNullable<typeof b> => !!b);
        let data: Uint8ClampedArray | null = null;
        let cw = 1;
        let ch = 1;
        const slotOf = new Map<string, { slot: number; w: number; h: number }>();
        if (ok.length) {
          cw = Math.max(...ok.map((b) => b.width)) + pad * 2;
          ch = Math.max(...ok.map((b) => b.height)) + pad * 2;
          data = new Uint8ClampedArray(cw * ch * ok.length * 4);
          let s2 = 0;
          bitmaps.forEach((b, i) => {
            if (!b) return;
            for (let y = 0; y < b.height; y++) data!.set(b.data.subarray(y * b.width * 4, (y + 1) * b.width * 4), ((s2 * ch + y + pad) * cw + pad) * 4);
            slotOf.set(labels[i], { slot: s2, w: Math.min(2000, b.width + pad * 2), h: Math.min(2000, b.height + pad * 2) });
            s2++;
          });
        }
        made = { key: cacheKey, data, cw, ch, slots: ok.length, slotOf };
        atlasCache.set(key, made);
      }
      sorted.forEach((r, i) => {
        const e = made!.slotOf.get(r.label);
        if (e) labelInfo[i] = [e.w, e.h, e.slot, 1];
      });
      if (made.data) {
        cellH = made.ch;
        atlas = ctx.gpu.upload(made.data, made.cw, made.ch * made.slots, 1, true);
      }
    }

    const colors = sorted.map((r) => {
      const c = colorOf(r.label);
      return [c[0], c[1], c[2], 1];
    });
    const regs = regionTable(ctx.gpu, sorted.map((r) => r.box), [colors, labelInfo, ...(table ? [table.info] : [])]);
    const m = Math.min(img.width, img.height);
    const uniforms = { n: sorted.length, lw: Math.max(2, m * 0.005), cellH, gap: Math.max(2, labelSize * 0.25) };

    const wantImage = ctx.wants('image');
    const drawPreview = () => ctx.gpu.pass({
      label: 'find-objects-preview',
      size: img,
      textures: { base: img, regs, atlas, ...shapeTex },
      uniforms,
      wgsl: /* wgsl */ `
${COVER_WGSL(!!table)}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var ov = vec4f(0.0);
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let b = regBox(i) * vec4f(u.size, u.size);
    let c = (b.xy + b.zw) * 0.5;
    let hs = max((b.zw - b.xy) * 0.5, vec2f(0.5));
    let p = px - c;
    let col = regExtra(i, 0).rgb;
    if (all(abs(p) <= hs + vec2f(u.lw + 2.0))) {
      let a = covAt(i, p, hs);
      let e = min(min(covAt(i, p + vec2f(u.lw, 0.0), hs), covAt(i, p - vec2f(u.lw, 0.0), hs)), min(covAt(i, p + vec2f(0.0, u.lw), hs), covAt(i, p - vec2f(0.0, u.lw), hs)));
      let ring = a * (1.0 - e);
      ov = over(vec4f(col, 1.0) * ring, over(vec4f(col, 1.0) * (a * 0.3), ov));
    }
  }
  ${
    atlas
      ? /* wgsl */ `
  for (var i = 0; i < count; i++) {
    let info = regExtra(i, 1);
    if (info.w < 0.5) { continue; }
    let b = regBox(i) * vec4f(u.size, u.size);
    var o = vec2f(b.x, b.y - info.y - u.gap);
    if (o.y < 0.0) { o.y = b.y + u.gap; }
    o = floor(o + vec2f(0.5));
    let l = vec2i(floor(px - o));
    if (l.x >= 0 && l.y >= 0 && l.x < i32(info.x) && l.y < i32(info.y)) {
      let t = textureLoad(atlas, vec2i(l.x, l.y + i32(info.z) * i32(u.cellH)), 0);
      ov = over(over(vec4f(regExtra(i, 0).rgb * t.a, t.a), vec4f(0.0, 0.0, 0.0, 0.6)), ov);
    }
  }`
      : ''
  }
  return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0));
}`,
    });
    const image = wantImage ? drawPreview() : img;
    if (!wantMask) return { regions, image };
    const mask = ctx.gpu.passMask({
      label: 'find-objects-mask',
      size: img,
      textures: { regs, ...shapeTex },
      uniforms,
      wgsl: /* wgsl */ `
${COVER_WGSL(!!table)}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var cov = 0.0;
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let b = regBox(i) * vec4f(u.size, u.size);
    let c = (b.xy + b.zw) * 0.5;
    let hs = max((b.zw - b.xy) * 0.5, vec2f(0.5));
    cov = max(cov, covAt(i, px - c, hs));
  }
  return vec4f(cov, cov, cov, 1.0);
}`,
    });
    return { regions, image, mask };
  },
});
