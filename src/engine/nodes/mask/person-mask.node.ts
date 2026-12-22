import { defineNode } from '../../define';
import { PERSON_MASK_MESSAGES, PERSON_MASK_MODEL, getPersonMaskService } from '../../lib/person-mask-bridge';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { asImage, blurMask, fitTo, guidedSmooth } from '../../lib/mask-util';
import type { ImageValue, MaskValue, NodeGpu } from '../../types';

/**
 * Person Mask: a fast, live mask of the people in a video or camera (the kind of cut-out video calls use). ONE job: a mask of the person.
 *
 * The picture is shrunk on the GPU to the model's size (256 px), read back, run through Google's selfie segmenter (Apache-2.0, 250 KB,
 * behind `lib/person-mask-bridge.ts`: the engine itself has no model), enlarged to the picture's size and snapped to its real edges with
 * `guidedSmooth`, like AI Mask. DOCUMENTED EXCEPTION to rule 9, like Body Pose: the segmenter runs in VIDEO mode and the runtime keeps rising
 * timestamps. No service (command line) = an empty mask, and the summary says so.
 */

type Found = { data: Float32Array; width: number; height: number };
/** One segmenter job at a time per node: live frames never wait for it (lib/live-detect.ts); exports and scrubbing stay exact. */
const trackers = new WeakMap<object, LiveTracker<Found>>();
const trackerFor = (service: object): LiveTracker<Found> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<Found>()));
  return t;
};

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
    'Finds the people in a video or live camera and gives you a mask of them (1 = person), fast enough to follow you live. Wire the camera in and the person is cut out right away. It is a small model that runs on your own device (nothing is uploaded). For anything that is not a person, or a finer cut on a still picture, use AI Mask.',
  keywords: ['person', 'people', 'human', 'body', 'background', 'remove background', 'cutout', 'cut out', 'segment', 'live', 'camera', 'webcam', 'selfie', 'matte', 'green screen', 'greenscreen', 'blur background', 'video call', 'fast', 'real time', 'mask'],
  guide: {
    does: 'Cuts the people out of a video or your live camera and gives you a mask of them. It is fast, so it keeps up with a live camera on a computer or a phone.',
    steps: [
      'Wire a video or a camera into Video or camera. The viewer shows the person cut out on a see-through background.',
      'If the edge is too rough or too soft, change Edge snap and Edge softness.',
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
    edges: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Edge snap', hint: 'How closely the edge follows the real edge of the person in the picture. Higher is sharper; 0 is the model as it is.' },
    softness: { type: 'number', default: 1, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Edge softness', hint: 'Blurs the edge of the cut-out a little.' },
    invert: { type: 'bool', default: false, label: 'Invert', hint: 'Everything except the person.' },
    holdPicture: HOLD_PARAM,
  },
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
      const timeMs = ctx.time.seconds * 1000;
      found = await runHeld(ctx, p.holdPicture, trackerFor(service), ctx.path, img, (pic) => ({
        timeMs,
        exact: ctx.quality === 'final',
        signature: ctx.inputSignature('image', { ignoreLiveTick: true }),
        job: async () => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the segmenter works.
          const small = fitTo(gpu, pic, PERSON_MASK_MODEL.long);
          const readback = gpu.read(small, true);
          const [rgba, engine] = await Promise.all([readback, service.open()]); // a readable error here shows on the node
          return engine.segment(rgba, small.width, small.height, timeMs, ctx.path);
        },
      }));
    }
    const mask = finish(gpu, found, img, p);
    return ctx.wants('cutout') ? { mask, cutout: cutOut(gpu, img, mask) } : { mask };
  },
});
