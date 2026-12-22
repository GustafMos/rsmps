import { defineNode } from '../../define';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { AI_MASK_MESSAGES, AI_MASK_MODEL, getAiMaskService, aiMaskReadyHint, type PromptPoint } from '../../lib/ai-mask-bridge';
import { buildPrompts, countText, frameOf, isGone, maskStats, parsePoints, planTracking, toRanges, type UserPoint } from '../../lib/ai-mask-math';
import { asImage, blurMask, fitTo, guidedSmooth } from '../../lib/mask-util';
import { stableStringify } from '../../lib/stable-json';
import type { ImageValue, MaskValue, NodeGpu, ProcessView } from '../../types';

/**
 * AI Mask: tap the thing you want to cut out and get its mask. ONE job: a mask from taps.
 *
 * The taps are the `points` param ([{ x, y, keep, frame? }], normalised 0..1 like Roto Paint's strokes), written by the viewer while the
 * node is selected (src/ui/viewer/AiMaskOverlay.tsx). The model is SlimSAM-77 (Segment Anything, Apache-2.0), two optional downloads
 * behind `lib/ai-mask-bridge.ts`: the engine itself has no model. A still picture is LIVE: the picture is read once into an embedding
 * (the slow part, kept by the runtime for the next tap) and each tap only runs the small decoder.
 *
 * A clip is a PROCESS node (docs/ENGINE.md, "Process mode"), like AI Depth: "Track subject through clip" walks forwards and backwards
 * from the frames that have taps; every next frame is asked with hints built from the previous frame's cutout (`buildPrompts`). The masks
 * are stored as bytes at a work size and enlarged on the GPU when shown. Until tracked (and while stale) the node shows the live decoder
 * result on the current frame with ALL taps, whatever frame they were placed on.
 *
 * With the model missing the node says so (an error on the node and in the viewer): it never falls back to another algorithm.
 */

const frameMemo = new Map<string, Promise<Uint8Array | null>>();

interface Meta {
  w: number;
  h: number;
  frames: number;
  still: boolean;
  item: number | null;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function metaOf(m: Record<string, unknown>): Meta {
  return { w: num(m.w, 0), h: num(m.h, 0), frames: Math.max(1, num(m.frames, 1)), still: m.still === true, item: m.item === null || m.item === undefined ? null : num(m.item, 0) };
}

async function loadMasks(ps: ProcessView): Promise<Uint8Array | null> {
  const it = ps.result?.items.masks;
  if (!it) return null;
  const key = `${it.id}@${ps.result?.createdAt}:${it.bytes}`;
  let p = frameMemo.get(key);
  if (!p) {
    frameMemo.clear();
    p = ps.array('masks').then((a) => (a instanceof Uint8Array ? a : null));
    frameMemo.set(key, p);
  }
  return p;
}

const zero = (gpu: NodeGpu, size: { width: number; height: number; unit: number }): MaskValue =>
  gpu.passMask({ label: 'ai-mask-empty', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }' });

/** A work-size cutout (bytes) to the picture's size: edge snapped to the picture, inverted, softened. */
function finish(gpu: NodeGpu, bytes: Uint8Array | null, w: number, h: number, img: ImageValue, p: { edgeSnap: number; softness: number; invert: boolean }): MaskValue {
  let mask: MaskValue;
  if (!bytes) {
    mask = zero(gpu, img);
  } else {
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = bytes[i];
      rgba[i * 4 + 3] = 255;
    }
    const small = gpu.upload(rgba, w, h, Math.max(1e-6, (img.unit * w) / img.width), false);
    const factor = Math.max(img.width / w, 1);
    if (p.edgeSnap > 0.001) {
      mask = guidedSmooth(gpu, small, asImage(img), { radius: Math.max(3, (factor * 1.5 + 1.5) * (0.5 + p.edgeSnap)), iterations: p.edgeSnap > 0.5 ? 3 : 2, colorSigma: 0.14 });
    } else {
      mask = { ...gpu.pass({ label: 'ai-mask-up', size: img, textures: { src: small }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' }), kind: 'mask' };
    }
    mask = gpu.passMask({
      label: 'ai-mask-sharpen',
      size: mask,
      textures: { src: mask },
      uniforms: { soft: p.edgeSnap > 0.001 ? 1 : 0 },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var v = textureSampleLevel(src, smpNearest, uv, 0.0).r;
  if (u.soft > 0.5) { v = smoothstep(0.3, 0.7, v); }
  return vec4f(vec3f(v), 1.0);
}`,
    });
  }
  if (p.invert) {
    mask = gpu.passMask({ label: 'ai-mask-invert', size: mask, textures: { src: mask }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(1.0 - textureSampleLevel(src, smpNearest, uv, 0.0).r), 1.0); }' });
  }
  return blurMask(gpu, mask, p.softness);
}

/** The picture with the chosen subject tinted and outlined: what the viewer shows while the user taps. */
function previewOf(gpu: NodeGpu, img: ImageValue, mask: MaskValue): ImageValue {
  return gpu.pass({
    label: 'ai-mask-preview',
    size: img,
    format: 'rgba16float',
    textures: { src: img, m: mask },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, uv, 0.0);
  let m = clamp(textureSampleLevel(m, smp, uv, 0.0).r, 0.0, 1.0);
  let tint = vec3f(0.22, 0.52, 1.0) * c.a;
  let ring = 1.0 - abs(2.0 * m - 1.0);
  var rgb = mix(c.rgb, tint, 0.42 * m);
  rgb = mix(rgb, vec3f(1.0) * c.a, 0.85 * smoothstep(0.15, 0.9, ring));
  return vec4f(rgb, c.a);
}`,
  });
}

/** Points on one frame, for a leg of the tracking job (frames above the clip's end count as the last). */
const onFrame = (pts: readonly UserPoint[], f: number, total: number): PromptPoint[] =>
  pts.filter((p) => Math.min(total - 1, frameOf(p)) === f).map(({ x, y, keep }) => ({ x, y, keep }));

/** One model job at a time per node: a live frame never waits for it (lib/live-detect.ts); exports, scrubbing and any change of taps stay exact. */
const liveTrackers = new WeakMap<object, LiveTracker<{ mask: Uint8Array; width: number; height: number }>>();
const liveTracker = (service: object) => {
  let t = liveTrackers.get(service);
  if (!t) liveTrackers.set(service, (t = createLiveTracker()));
  return t;
};

export default defineNode({
  id: 'ai-mask',
  title: 'AI Mask',
  category: 'mask',
  description:
    'Tap the thing you want to cut out and get its mask (1 = what you chose). Select the node, then tap the picture in the viewer: a green dot adds, switch to Remove to take parts away. A neural model (SlimSAM, Apache-2.0) runs on your own GPU, nothing is uploaded; it is a 21 MB download you start yourself. On a clip, press Track subject through clip so the cutout follows the subject.',
  keywords: ['AI mask', 'select subject', 'roto', 'rotoscope', 'cutout', 'cut out', 'segment anything', 'sam', 'object select', 'remove background', 'feature extraction', 'extract', 'tap', 'click', 'subject', 'matte'],
  guide: {
    does: 'Cuts out the thing you tap in the picture and gives you its mask, which you can wire into Mix, Layer or any mask input.',
    steps: [
      'Wire a picture or a clip into Picture. Download the AI Mask model once: press the button in the panel (21 MB, nothing is uploaded).',
      'Select the node and tap the thing you want in the viewer. A green dot marks it and the cutout is tinted blue.',
      'Missed a part or took too much? Switch Include points to Remove (or hold Alt) and tap what should not be included. Tap a dot to delete it. On a clip, press Track subject through clip: it follows the subject forwards and backwards from the frame you tapped on.',
      'Wire Mask into Mix, Layer or Cutout to use it.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture or a clip into Picture.' }],
    seeAlso: ['subject-mask', 'paint-mask'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Picture' } },
  outputs: { mask: { type: 'mask', label: 'Mask' }, preview: { type: 'image', label: 'Picture with mask' } },
  optionalOutputs: ['preview'],
  previewOutput: 'preview',
  defaultPins: ['tapMode'],
  params: {
    points: { type: 'json', default: [], label: 'Points', hint: '[{ x, y (0..1), keep: boolean, frame? }]. Set by tapping the picture in the viewer.', visibleIf: () => false },
    tapMode: {
      type: 'enum',
      default: 'keep',
      label: 'Include points',
      aka: ['Tap adds'],
      hint: 'What a tap on the picture does. Keep adds the tapped thing to the cutout, Remove takes the tapped thing out. Hold Alt (or right-click) to use the other one for a single tap.',
      options: [
        { value: 'keep', label: 'Keep' },
        { value: 'remove', label: 'Remove' },
      ],
    },
    edgeSnap: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Edge snap', group: 'Edge', hint: 'How strongly the edge follows colour edges in the full-size picture.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Edge softness', group: 'Edge' },
    invert: { type: 'bool', default: false, label: 'Invert', group: 'Edge', hint: 'Everything except the chosen thing.' },
    holdPicture: HOLD_PARAM,
  },
  process: {
    title: 'Track subject through clip',
    description: 'Follow the chosen subject through every frame of the clip, forwards and backwards from the frames you tapped on, and store the result.',
    standIn: 'preview',
    // A still never needs it and a clip's cutout is the user's choice to pay for.
    auto: false,
    required: 'never',
    signature: (p, sigs) => `${stableStringify({ points: parsePoints(p.points), model: AI_MASK_MODEL.encoder, rev: AI_MASK_MODEL.revision })}|${sigs.image}`,
    estimate: (_p, project) => {
      const frames = Math.max(1, Math.round(project.duration * project.fps));
      return { frames, bytes: Math.round(frames * 512 * 288), note: 'about 0.3 to 1 s per frame on a modern GPU, many seconds per frame without WebGPU' };
    },
    async run(job) {
      const svc = getAiMaskService();
      if (!svc) throw new Error(AI_MASK_MESSAGES.noRuntime);
      if (!(await svc.modelReady())) throw new Error(AI_MASK_MESSAGES.needsModel);
      const all = parsePoints(job.params.points);
      if (!all.some((p) => p.keep)) throw new Error('Tap the thing you want to follow first (a green Keep dot), then press Track subject through clip.');
      const total = job.frames;
      const engine = await svc.open(job.signal);
      const proxy = Math.min(1, AI_MASK_MODEL.size / Math.max(job.canvas.width, job.canvas.height));
      const grab = async (f: number) => {
        const pulled = await job.pull('image', { frame: f, proxy, quality: 'final' });
        try {
          const v = pulled.value;
          if (!(v && typeof v === 'object' && 'texture' in v)) throw new Error([...pulled.errors.values()][0] ?? 'The picture before the AI Mask node is empty.');
          const img = v as ImageValue;
          return { rgba: await job.gpu.read(img, true), width: img.width, height: img.height };
        } finally {
          pulled.release();
        }
      };

      // A still picture needs one frame: three frames spread over the clip that are identical mean there is nothing to follow.
      let still = false;
      if (total > 1) {
        const first = await grab(0);
        still = true;
        for (const f of [...new Set([Math.floor(total / 2), total - 1])]) {
          await job.yield();
          const o = await grab(f);
          if (o.width !== first.width || o.height !== first.height || !o.rgba.every((v, i) => v === first.rgba[i])) {
            still = false;
            break;
          }
        }
      }

      const noKeep = (f: number) => !onFrame(all, f, total).some((p) => p.keep);
      const plan = still ? { seeds: [0], legs: [] } : planTracking(all.filter((p) => p.keep).map(frameOf), total);
      const t0 = Date.now();
      let masks: Uint8Array | null = null;
      let size = { w: 0, h: 0 };
      const have = new Set<number>();
      const lost: number[] = [];
      let done = 0;
      const units = still ? 1 : total;
      const store = (f: number, m: Uint8Array, w: number, h: number) => {
        if (!masks) {
          size = { w, h };
          masks = new Uint8Array(total * w * h);
        } else if (w !== size.w || h !== size.h) {
          throw new Error(`Frame ${f + 1} has another size than the first; AI Mask needs one picture size over the clip.`);
        }
        masks.set(m, f * w * h);
        have.add(f);
      };
      const tick = (f: number) => {
        done++;
        const left = ((Date.now() - t0) / done) * Math.max(0, units - done);
        job.progress(Math.min(0.98, done / (units + 1)), `Frame ${f + 1} of ${total}${left > 1500 ? `, about ${Math.round(left / 1000)} s left` : ''}${engine.note ? `, ${engine.note}` : ''}`, { frame: f + 1, frames: total });
      };

      for (const s of plan.seeds) {
        await job.yield();
        const g = await grab(s);
        // a still uses every tap whatever frame it was placed on; a clip uses the taps of this frame
        const mine = still ? all.map(({ x, y, keep }) => ({ x, y, keep })) : onFrame(all, s, total);
        if (!mine.some((p) => p.keep)) continue;
        const r = await engine.segment(g.rgba, g.width, g.height, mine, job.signal);
        store(s, r.mask, r.width, r.height);
        tick(s);
        for (const leg of plan.legs.filter((l) => l.seed === s)) {
          let prev = r.mask;
          for (let i = 0; i < leg.frames.length; i++) {
            await job.yield();
            const f = leg.frames[i];
            const prompts = buildPrompts(prev, r.width, r.height, mine);
            if (!prompts) {
              lost.push(...leg.frames.slice(i));
              break;
            }
            const gf = await grab(f);
            const rf = await engine.segment(gf.rgba, gf.width, gf.height, prompts, job.signal);
            if (isGone(maskStats(rf.mask, rf.width, rf.height).area, rf.width, rf.height)) {
              lost.push(...leg.frames.slice(i));
              break;
            }
            store(f, rf.mask, rf.width, rf.height);
            prev = rf.mask;
            tick(f);
          }
        }
      }
      if (!masks) throw new Error('The model found nothing at the tapped places. Tap again on the thing you want.');
      // frames no leg reached (a seed without keep points) count as empty too
      if (!still) for (let f = 0; f < total; f++) if (!have.has(f) && !lost.includes(f) && noKeep(f)) lost.push(f);
      job.store.array('masks', masks);
      const gone = toRanges(lost.filter((f) => !have.has(f)));
      return {
        meta: {
          w: size.w,
          h: size.h,
          frames: total,
          still,
          tracked: have.size,
          seeds: plan.seeds,
          lost: gone,
          item: job.item.dependent ? job.item.index : null,
          model: AI_MASK_MODEL.encoder,
          revision: AI_MASK_MODEL.revision,
          provider: engine.provider,
          note: gone.length ? `The subject was lost on ${gone.map(([a, b]) => (a === b ? `frame ${a + 1}` : `frames ${a + 1} to ${b + 1}`)).join(', ')}; those frames are left empty. Tap on the subject on a frame near them and track again.` : null,
        },
      };
    },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a picture or clip into Picture';
    if (aiMaskReadyHint() === false) return 'Needs the AI Mask model (21 MB, downloaded once)';
    const pts = parsePoints(p.points);
    return pts.length ? countText(pts) : 'Tap the thing you want to cut out';
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const img = ctx.in.image;
    const svc = getAiMaskService();
    if (!svc) throw new Error(AI_MASK_MESSAGES.noRuntime);
    if (!(await svc.modelReady())) throw new Error(AI_MASK_MESSAGES.needsModel);
    const points = parsePoints(p.points);
    const ps = ctx.process!;
    const meta = ps.servable && ps.result ? metaOf(ps.result.meta) : null;
    let bytes: Uint8Array | null = null;
    let w = 0;
    let h = 0;
    if (meta && meta.w > 0 && ctx.inputVaries('image') && (meta.item === null || meta.item === ctx.item.index)) {
      // tracked: the stored cutout of this frame
      const all = await loadMasks(ps);
      const n = meta.w * meta.h;
      if (all && all.length >= n * meta.frames) {
        const f = meta.still ? 0 : Math.min(meta.frames - 1, Math.max(0, ctx.time.frame));
        const slice = all.subarray(f * n, (f + 1) * n);
        if (slice.some((v) => v > 0)) {
          bytes = slice;
          w = meta.w;
          h = meta.h;
        }
      }
    } else if (points.some((q) => q.keep)) {
      // live: the decoder on this picture with every tap (the picture's embedding is kept by the runtime for the next tap)
      const taps = points.map(({ x, y, keep }) => ({ x, y, keep }));
      const r = await runHeld(ctx, p.holdPicture, liveTracker(svc), ctx.path, img, (pic) => ({
        timeMs: ctx.time.seconds * 1000,
        exact: ctx.quality === 'final',
        signature: `${JSON.stringify(taps)}|${ctx.inputSignature('image', { ignoreLiveTick: true })}`,
        job: async () => {
          // Shrunk and read back right here, before anything is awaited: a playing frame carries on without waiting for the model.
          const work = fitTo(gpu, pic, AI_MASK_MODEL.size);
          const readback = gpu.read(work, true);
          const [rgba, engine] = await Promise.all([readback, svc.open()]);
          return engine.segment(rgba, work.width, work.height, taps);
        },
      }));
      bytes = r.mask;
      w = r.width;
      h = r.height;
    }
    const mask = finish(gpu, bytes, w, h, img, p);
    return ctx.wants('preview') ? { mask, preview: previewOf(gpu, img, mask) } : { mask };
  },
});
