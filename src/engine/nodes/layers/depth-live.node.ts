import { defineNode } from '../../define';
import { getDepthAiService, type DepthAiService } from '../../lib/depth-ai-bridge';
import { depthMaskPass, depthPreviewPass } from '../../lib/depth-heuristic';
import { steadyDepth, type LiveDepthState } from '../../lib/depth-live-math';
import { enlargeDepth, quickDepth, remap } from '../../lib/depth-show';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { fitTo } from '../../lib/mask-util';

/**
 * Live Depth: the AI Depth model run the way Person Mask runs its model, for a camera or a playing video. Nothing to press.
 * One model job per node at a time; live frames show the newest finished depth, exports and scrubbing wait for their own
 * (lib/live-detect.ts). Without the model (or the runtime) the quick Depth from Image guess is shown. Steadying over time:
 * lib/depth-live-math.ts.
 */

/** How far Edge snap looks, in % of the long side (AI Depth's Edge reach default). */
const EDGE_REACH = 1;
/** How long a "not downloaded" answer is believed before asking again. */
const RECHECK_MS = 2000;

interface Runtime {
  tracker: LiveTracker<LiveDepthState>;
  /** Steadying state per node path. */
  past: Map<string, LiveDepthState>;
  ready: boolean;
  checkedAt: number;
}

const runtimes = new WeakMap<object, Runtime>();
/** For the summary (which cannot ask the service itself): the last answer a render got. */
let modelMissing = false;

function runtimeFor(service: DepthAiService): Runtime {
  let r = runtimes.get(service);
  if (!r) runtimes.set(service, (r = { tracker: createLiveTracker<LiveDepthState>(), past: new Map(), ready: false, checkedAt: -Infinity }));
  return r;
}

async function modelReady(service: DepthAiService, r: Runtime): Promise<boolean> {
  if (!r.ready && Date.now() - r.checkedAt >= RECHECK_MS) {
    r.ready = await service.modelReady();
    r.checkedAt = Date.now();
  }
  modelMissing = !r.ready;
  return r.ready;
}

const MISSING = 'Showing a quick guess. Download the AI depth model in Plugins, AI models';
const NO_RUNTIME = 'Showing a quick guess. AI depth runs only in the app';
const SPEEDS: Record<string, string> = { '252': 'Fast', '392': 'Balanced', '518': 'Detailed' };

export default defineNode({
  id: 'depth-live',
  title: 'Live Depth',
  category: 'composite',
  description:
    'A depth map of your live camera or a playing video (white = near) that keeps up live, with nothing to press. It runs a neural model on your own device, nothing is uploaded, and needs the same 50 MB download as AI Depth (Plugins, AI models). For a finished video file that you will export, AI Depth gives steadier depth: Live Depth is for cameras and playing live.',
  keywords: ['depth map', 'z depth', 'live', 'camera', 'webcam', 'real time', 'monocular', '3d', 'relief', 'distance'],
  guide: {
    does: 'Shows how near everything in your camera or playing video is, live: white is near, black is far.',
    steps: [
      'Wire a camera or a video into Video or camera. The depth appears right away.',
      'Pick Speed. Fast keeps up best on a phone, Detailed shows finer shapes.',
      'Wire Depth or Mask into the effect that should follow distance. Raise Steadiness if it shimmers.',
      'Exporting a finished video file? AI Depth gives steadier depth for that.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to measure.' }],
    seeAlso: ['depth-ai', 'depth-slice', 'person-mask'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Video or camera' } },
  outputs: { depth: { type: 'image', label: 'Depth' }, preview: { type: 'image', label: 'Preview' }, mask: { type: 'mask', label: 'Mask (near = white)' } },
  optionalOutputs: ['preview', 'mask'],
  params: {
    size: {
      type: 'enum',
      default: '392',
      label: 'Speed',
      hint: 'Fast follows movement most closely. Detailed finds finer shapes but updates less often.',
      options: [
        { value: '252', label: 'Fast' },
        { value: '392', label: 'Balanced' },
        { value: '518', label: 'Detailed' },
      ],
    },
    steady: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Steadiness', hint: 'Higher is calmer but trails behind fast movement.' },
    edge: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Edge snap', hint: 'Moves the soft edges of the depth onto the edges of the picture. 0 is off, and a little faster.' },
    nearLevel: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Near level', group: 'Output', hint: 'Output value of the nearest depth. Move both levels toward each other for a shallower scene.' },
    farLevel: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Far level', group: 'Output', hint: 'Output value of the farthest depth.' },
    invert: { advanced: true, type: 'bool', default: false, label: 'Invert', group: 'Output', hint: 'Black = near.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getDepthAiService()) return NO_RUNTIME;
    if (modelMissing) return MISSING;
    return `Live depth · ${SPEEDS[p.size] ?? 'Balanced'}`;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const img = ctx.in.image;
    const long = Number(p.size) || 392;
    const service = getDepthAiService();
    const run = service ? runtimeFor(service) : null;
    let found: LiveDepthState | null = null;
    if (service && run && (await modelReady(service, run))) {
      const timeMs = ctx.time.seconds * 1000;
      const signature = `${ctx.inputSignature('image', { ignoreLiveTick: true })}|${long}`;
      found = await run.tracker.run(ctx.path, {
        timeMs,
        exact: ctx.quality === 'final',
        signature,
        job: async (live) => {
          // Shrunk and its read-back started before anything is awaited: the frame may end while the model works.
          const small = fitTo(gpu, img, long);
          const readback = gpu.read(small, true);
          const [rgba, engine] = await Promise.all([readback, service.open()]); // a readable error here shows on the node
          const raw = await engine.infer(rgba, small.width, small.height, long);
          const next = steadyDepth(run.past.get(ctx.path) ?? null, raw, { timeMs, signature, fresh: !live, steady: p.steady });
          if (run.past.size > 64) run.past.clear();
          run.past.set(ctx.path, next);
          return next;
        },
      });
    }

    let up;
    if (found) {
      const n = found.width * found.height;
      const rgba = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = found.depth[i];
        rgba[i * 4 + 3] = 1;
      }
      const meta = { w: found.width, h: found.height };
      up = enlargeDepth(gpu, gpu.dataTexture(rgba, meta.w, meta.h), meta, img, { edge: p.edge, edgeReach: EDGE_REACH });
    } else {
      ctx.note(service ? MISSING : NO_RUNTIME);
      up = await quickDepth({ gpu, nodeId: ctx.nodeId, item: ctx.item, inputSignature: (i) => ctx.inputSignature(i as 'image'), inputVaries: (i) => ctx.inputVaries(i as 'image'), pull: (i, at) => ctx.pull(i as 'image', at) }, img);
    }
    const depth = remap(gpu, up, p);
    return { depth, preview: ctx.wants('preview') ? depthPreviewPass(gpu, img, depth) : null, mask: ctx.wants('mask') ? depthMaskPass(gpu, depth) : null };
  },
});
