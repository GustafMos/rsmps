import { defineNode } from '../../define';
import { PERSON_MASK_MESSAGES, PERSON_MASK_MODELS, getPersonMaskService, type PersonMaskQuality } from '../../lib/person-mask-bridge';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { steadyMask, type SteadyOptions, type SteadyState } from '../../lib/mask-steady';
import { asImage, blurMask, fitTo, guidedSmooth } from '../../lib/mask-util';
import type { ImageValue, MaskValue, NodeGpu } from '../../types';

/**
 * Person Mask: a fast, live mask of the people in a video or camera (the kind of cut-out video calls use). ONE job: a mask of the person.
 *
 * The picture is shrunk on the GPU to the model's size (256 px), read back, run through one of Google's selfie segmenters (Apache-2.0;
 * Quality picks the small 250 KB one or the 16 MB multiclass one, behind `lib/person-mask-bridge.ts`: the engine itself has no model),
 * enlarged to the picture's size and snapped to its real edges with `guidedSmooth`, like AI Mask. The model judges every picture on its own,
 * so its small mask is steadied first (`lib/mask-steady.ts`), result by result in the order of the pictures: live playback carries on from
 * the previous one, an export walks the frames in order and starts over after any jump, so the same range exports the same. While Better
 * loads for the first time a preview frame shows Fast and is provisional (the engine asks again); an export waits for Better.
 * DOCUMENTED EXCEPTION to rule 9, like Body Pose: the segmenter runs in VIDEO mode and the runtime keeps rising timestamps. No service
 * (command line) = an empty mask, and the summary says so.
 */

type Found = { data: Float32Array; width: number; height: number };
/** One segmenter job at a time per node: live frames never wait for it (lib/live-detect.ts); exports and scrubbing stay exact. */
const trackers = new WeakMap<object, LiveTracker<Found>>();
const trackerFor = (service: object): LiveTracker<Found> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<Found>()));
  return t;
};

/** What the steadying remembers per node and drawing of it (viewer, feed, export), and the order its results are worked in. */
interface Memory {
  chain: Promise<unknown>;
  state: SteadyState | null;
  timeMs: number;
}
const memories = new WeakMap<object, Map<string, Memory>>();
function memoryFor(service: object, key: string): Memory {
  let all = memories.get(service);
  if (!all) memories.set(service, (all = new Map()));
  let m = all.get(key);
  if (!m) {
    if (all.size > 32) all.delete(all.keys().next().value as string);
    all.set(key, (m = { chain: Promise.resolve(), state: null, timeMs: NaN }));
  }
  return m;
}

/** `found` steadied after the previous result. An exact frame carries on only from the frame before it, a live one from anything recent. */
function steady(m: Memory, found: Found, o: SteadyOptions, timeMs: number, exact: boolean, fps: number): Found {
  if (o.steady <= 0 && o.fillHoles <= 0) return found;
  const dt = timeMs - m.timeMs;
  const follows = exact ? dt > 0 && dt <= 1500 / fps : dt >= 0 && dt < 500;
  m.state = steadyMask(follows ? m.state : null, found.data, found.width, found.height, o);
  m.timeMs = timeMs;
  return { data: m.state.out, width: found.width, height: found.height };
}

const zero = (gpu: NodeGpu, size: { width: number; height: number; unit: number }): MaskValue =>
  gpu.passMask({ label: 'person-mask-empty', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }' });

/** The small float mask to the picture's size: edge snapped to the picture, inverted, softened. */
function finish(gpu: NodeGpu, m: { data: Float32Array; width: number; height: number } | null, img: ImageValue, p: { edges: number; softness: number; invert: boolean }): MaskValue {
  let mask: MaskValue;
  if (!m) {
    mask = zero(gpu, img);
  } else {
    const { width: w, height: h } = m;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = Math.round(Math.min(1, Math.max(0, m.data[i] || 0)) * 255);
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    const small = gpu.upload(rgba, w, h, Math.max(1e-6, (img.unit * w) / img.width), false);
    const factor = Math.max(img.width / w, 1);
    if (p.edges > 0.001) {
      mask = guidedSmooth(gpu, small, asImage(img), { radius: Math.max(3, (factor * 1.5 + 1.5) * (0.5 + p.edges)), iterations: p.edges > 0.5 ? 3 : 2, colorSigma: 0.14 });
    } else {
      mask = { ...gpu.pass({ label: 'person-mask-up', size: img, textures: { src: small }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' }), kind: 'mask' };
    }
  }
  mask = gpu.passMask({
    label: 'person-mask-final',
    size: mask,
    textures: { src: mask },
    uniforms: { inv: p.invert ? 1 : 0 },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var v = smoothstep(0.3, 0.7, textureSampleLevel(src, smpNearest, uv, 0.0).r);
  if (u.inv > 0.5) { v = 1.0 - v; }
  return vec4f(vec3f(v), 1.0);
}`,
  });
  return blurMask(gpu, mask, p.softness);
}

/** The picture with everything but the person gone (the picture is premultiplied, so every channel is scaled). */
function cutOut(gpu: NodeGpu, img: ImageValue, mask: MaskValue): ImageValue {
  return gpu.pass({
    label: 'person-mask-cutout',
    size: img,
    format: 'rgba16float',
    textures: { src: img, m: mask },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, uv, 0.0);
  return c * clamp(textureSampleLevel(m, smp, uv, 0.0).r, 0.0, 1.0);
}`,
  });
}

export default defineNode({
  id: 'person-mask',
  title: 'Person Mask',
  category: 'mask',
  description:
    'Finds the people in a video or live camera and gives you a mask of them (1 = person), fast enough to follow you live. Wire the camera in and the person is cut out right away. It runs on your own device (nothing is uploaded). For anything that is not a person, or a finer cut on a still picture, use AI Mask.',
  keywords: ['person', 'people', 'human', 'body', 'background', 'remove background', 'cutout', 'cut out', 'segment', 'live', 'camera', 'webcam', 'selfie', 'matte', 'green screen', 'greenscreen', 'blur background', 'video call', 'fast', 'real time', 'mask'],
  guide: {
    does: 'Cuts the people out of a video or your live camera and gives you a mask of them. On Quality Fast it keeps up with a live camera on a computer or a phone; Better is cleaner but slower.',
    steps: [
      'Wire a video or a camera into Video or camera. The viewer shows the person cut out on a see-through background.',
      'Gaps in an arm or bits of background showing? Set Quality to Better. If the edge is too rough or too soft, change Edge snap and Edge softness.',
      'Wire Person (the mask) into Mix, Layer or any mask input to put something behind or only on the person. Wire Person cut out to use the cut-out picture itself.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to find people in.' }],
    seeAlso: ['ai-mask', 'subject-mask', 'camera-in'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Video or camera' } },
  outputs: { mask: { type: 'mask', label: 'Person' }, cutout: { type: 'image', label: 'Person cut out' } },
  optionalOutputs: ['cutout'],
  previewOutput: 'cutout',
  params: {
    quality: {
      type: 'enum',
      default: 'fast',
      options: [{ value: 'fast', label: 'Fast' }, { value: 'better', label: 'Better' }],
      label: 'Quality',
      hint: 'Fast is a tiny model (250 KB) that keeps up with almost anything. Better is a bigger one (16 MB, loaded the first time you pick it) that should leave fewer gaps and stray patches, but works harder, so live video can run slower.',
    },
    edges: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Edge snap', hint: 'How closely the edge follows the real edge of the person in the picture. Higher is sharper; 0 is the model as it is.' },
    softness: { type: 'number', default: 1, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Edge softness', hint: 'Blurs the edge of the cut-out a little.' },
    invert: { type: 'bool', default: false, label: 'Invert', hint: 'Everything except the person.' },
    holdPicture: HOLD_PARAM,
    steady: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, advanced: true, label: 'Steady', hint: 'Calms flickering edges and bridges brief holes in the person. Movement is followed at once. 0 is the model as it is.' },
    fillHoles: { type: 'number', default: 0.03, min: 0, max: 1, step: 0.01, advanced: true, label: 'Fill holes', hint: 'Fills gaps inside the person up to this share of their size. Keep it small so a real gap, like an arm on a hip, stays open. 0 is off.' },
  },
  heavy: { best: () => ({ quality: 'better' }) },
  summary: (_p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getPersonMaskService()) return PERSON_MASK_MESSAGES.noRuntime;
    return 'Finds people live';
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const img = ctx.in.image;
    let found: { data: Float32Array; width: number; height: number } | null = null;
    const service = getPersonMaskService();
    if (service) {
      let use: PersonMaskQuality = p.quality === 'better' ? 'better' : 'fast';
      // Better still loading: a preview frame does not wait for it. It shows Fast and asks to be drawn again. An export waits.
      if (use === 'better' && ctx.quality !== 'final') {
        const status = service.status?.('better') ?? { state: 'ready' };
        if (status.state !== 'ready') {
          use = 'fast';
          if (status.state === 'failed') ctx.note(`${PERSON_MASK_MESSAGES.betterFailed}: ${status.error} ${PERSON_MASK_MESSAGES.showingFast}`);
          else {
            void service.open('better').catch(() => undefined); // the failure shows from the status
            ctx.provisional(PERSON_MASK_MESSAGES.loading);
          }
        }
      }
      const timeMs = ctx.time.seconds * 1000;
      const settings = { steady: p.steady, fillHoles: p.fillHoles };
      const memory = memoryFor(service, `${ctx.path}|${use}|${ctx.quality}|${ctx.canvas.width}x${ctx.canvas.height}|${ctx.proxy}|${ctx.item.index}`);
      const exact = ctx.quality === 'final';
      const fps = ctx.time.fps;
      found = await runHeld(ctx, p.holdPicture, trackerFor(service), ctx.path, img, (pic) => ({
        timeMs,
        exact,
        signature: `${use}|${p.steady}|${p.fillHoles}|${ctx.inputSignature('image', { ignoreLiveTick: true })}`,
        job: () => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the segmenter works.
          const small = fitTo(gpu, pic, PERSON_MASK_MODELS[use].long);
          const readback = gpu.read(small, true);
          const seen = Promise.all([readback, service.open(use)]).then(([rgba, engine]) => engine.segment(rgba, small.width, small.height, timeMs, ctx.path)); // a readable error here shows on the node
          // one result after the other, in the order the pictures were taken
          const made = memory.chain.then(() => seen).then((r) => steady(memory, r, settings, timeMs, exact, fps));
          memory.chain = made.catch(() => undefined);
          return made;
        },
      }));
    }
    const mask = finish(gpu, found, img, p);
    return ctx.wants('cutout') ? { mask, cutout: cutOut(gpu, img, mask) } : { mask };
  },
});
