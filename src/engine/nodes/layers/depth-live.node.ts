import { defineNode } from '../../define';
import { DeviceReplacedError } from '../../gpu/gpu';
import { lightDevice } from '../../lib/device-class';
import { DEPTH_AI_INPUT, depthAiReadyHint, getDepthAiService, type DepthAiService, type DepthEngine, type DepthGpuOutput } from '../../lib/depth-ai-bridge';
import { modelDims } from '../../lib/depth-ai-math';
import { depthMaskPass, depthPreviewPass } from '../../lib/depth-heuristic';
import { faceChanged } from '../../lib/face-signal';
import { LiveDepthSurface, onLiveDepthClear } from '../../lib/depth-live-gpu';
import { depthLine, fitLive, steadyDepth, type LiveDepthState, type LivePast, type SteadyOptions } from '../../lib/depth-live-math';
import { enlargeDepth, quickDepth, remap } from '../../lib/depth-show';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { fitTo } from '../../lib/mask-util';
import type { ImageValue, NodeGpu } from '../../types';

/**
 * Live Depth: the AI Depth model run the way Person Mask runs its model, for a camera or a playing video. Nothing to press.
 * Live frames do not wait for the model, exports and scrubbing wait for their own depth (lib/live-detect.ts). With Hold picture on
 * (lib/live-hold.ts) the live source is shown as late as the model is, every picture gets a job of its own (they queue on the one model)
 * and each frame takes the depth of exactly the picture shown; off, one job at a time and the newest depth. Without the model (or the runtime) the quick Depth from Image guess is shown. Steadying over time:
 * lib/depth-live-math.ts.
 *
 * Where the model runs on the app's graphics device, the picture and the depth never leave it (lib/depth-live-gpu.ts): only a 32 x 32
 * grid of the output is read back for the steadying maths. Otherwise the picture is read back, and the finished depth uploaded once.
 */

/** How far Edge snap looks, in % of the long side (AI Depth's Edge reach default). */
const EDGE_REACH = 1;
/** How long a "not downloaded" answer is believed before asking again. */
const RECHECK_MS = 2000;

/** Edge snap runs at most at this long side; beyond it the snapped depth is stretched. */
const SNAP_LONG = 960;
/** The same with Speed on Automatic on a phone: a quarter of the pixels, and it runs for every picture (81 taps each). */
const SNAP_LONG_PHONE = 480;
/** Nodes per device that keep their textures; the least recently used beyond this is freed. */
const MAX_NODES = 32;

/** Most depth textures a node keeps (a long hold, drawn at two sizes). */
const MAX_KEPT = 24;

/** One finished depth: a texture of the node's surface, still holding it while `serial` matches. */
interface Found {
  texture: GPUTexture;
  width: number;
  height: number;
  serial: number;
}

interface NodeState {
  surface: LiveDepthSurface;
  /** Steadying state: from the zero-copy path (a grid of samples) or from the other (the whole output and depth). */
  past: (LivePast & { depth?: Float32Array; seq: number }) | null;
  /** Jobs started, and the order their results are worked in (the steadying carries on from the one before). */
  seq: number;
  chain: Promise<unknown>;
  /** The newest finished depth, and the jobs of the latest pictures (a second drawing of a picture does not run the model again). */
  latest: Found | null;
  jobs: Map<string, Promise<Found>>;
  /** Sizes the node is being drawn at (-> picture number), and how many textures its results may take. */
  views: Map<string, number>;
  need: number;
}

/** Everything belongs to one service on one graphics device: a replaced device starts from nothing. */
interface Runtime {
  tracker: LiveTracker<Found>;
  nodes: Map<string, NodeState>;
  ready: boolean;
  checkedAt: number;
  /** Does the zero-copy path work? Undefined until the first run. */
  zeroCopy?: boolean;
  onCpu: boolean;
}

const runtimes = new WeakMap<object, WeakMap<GPUDevice, Runtime>>();
/** For the summary (which cannot ask the service itself): the last answers a render got. */
let modelMissing = false;
let modelOnCpu = false;
/** Did the last run stay on the graphics card? Undefined until one has run. */
let modelOnCard: boolean | undefined;

/** Keeps the three above, and has the node faces drawn again when one of them changes. */
function heard(now: { missing?: boolean; cpu?: boolean; card?: boolean }): void {
  const was = `${modelMissing}|${modelOnCpu}|${modelOnCard}`;
  modelMissing = now.missing ?? modelMissing;
  modelOnCpu = now.cpu ?? modelOnCpu;
  modelOnCard = now.card ?? modelOnCard;
  if (`${modelMissing}|${modelOnCpu}|${modelOnCard}` !== was) faceChanged();
}

function runtimeFor(service: DepthAiService, device: GPUDevice): Runtime {
  let byDevice = runtimes.get(service);
  if (!byDevice) runtimes.set(service, (byDevice = new WeakMap()));
  let r = byDevice.get(device);
  if (!r) {
    const made: Runtime = { tracker: createLiveTracker<Found>(), nodes: new Map(), ready: false, checkedAt: -Infinity, onCpu: false };
    byDevice.set(device, (r = made));
    onLiveDepthClear(device, (gpu) => {
      for (const [path, n] of made.nodes) {
        made.tracker.reset(path);
        n.surface.release(gpu);
        n.past = n.latest = null;
        n.jobs.clear();
      }
    });
  }
  return r;
}

function nodeFor(gpu: NodeGpu, r: Runtime, path: string): NodeState {
  const n: NodeState = r.nodes.get(path) ?? { surface: new LiveDepthSurface(), past: null, seq: 0, chain: Promise.resolve(), latest: null, jobs: new Map(), views: new Map(), need: 2 };
  r.nodes.delete(path);
  r.nodes.set(path, n);
  for (const [key, old] of r.nodes) {
    if (r.nodes.size <= MAX_NODES) break;
    r.tracker.reset(key);
    old.surface.destroy(gpu);
    r.nodes.delete(key);
  }
  return n;
}

async function modelReady(service: DepthAiService, r: Runtime): Promise<boolean> {
  // the app heard that the model arrived or went: ask now
  const hint = depthAiReadyHint();
  if (hint !== null && hint !== r.ready) {
    r.ready = false;
    r.checkedAt = -Infinity;
  }
  if (!r.ready && Date.now() - r.checkedAt >= RECHECK_MS) {
    r.ready = await service.modelReady();
    r.checkedAt = Date.now();
  }
  heard({ missing: !r.ready });
  return r.ready;
}

type Raw = { data: Float32Array; width: number; height: number };

/**
 * One run of the model for one node. Everything that reads the picture is started before anything is awaited: the frame may end while the
 * model works. Runs may queue on the model; their results are worked into the depth one after the other, in the order of the pictures.
 */
function findDepth(gpu: NodeGpu, r: Runtime, node: NodeState, service: DepthAiService, img: ImageValue, long: number, o: SteadyOptions): Promise<Found> {
  const small = fitTo(gpu, img, long);
  const dims = modelDims(small.width, small.height, long, DEPTH_AI_INPUT.multiple);
  let input: GPUBuffer | null = null;
  if (r.zeroCopy !== false) {
    try {
      input = node.surface.prepare(gpu, small, dims);
    } catch (e) {
      if (e instanceof DeviceReplacedError) throw e;
      r.zeroCopy = false;
    }
  }
  // until the zero-copy path has worked once, the read-back is started too
  const readback = r.zeroCopy === true && input ? null : gpu.read(small, true);
  const seq = ++node.seq;

  const onProcessor = async (engine: DepthEngine, rgba: Uint8ClampedArray | null): Promise<Raw> =>
    rgba ? engine.infer(rgba, small.width, small.height, long) : engine.infer(await node.surface.inputPixels(gpu, input!, dims), dims.width, dims.height, long);
  const seen = (async () => {
    const [rgba, engine] = await Promise.all([readback, service.open()]); // a readable error here shows on the node
    r.onCpu = engine.provider === 'wasm';
    heard({ cpu: r.onCpu });
    if (input && engine.inferGpu) {
      try {
        const out = await engine.inferGpu(gpu.device, input, dims.width, dims.height);
        if (out) return { engine, rgba, out };
      } catch (e) {
        if (e instanceof DeviceReplacedError) throw e;
        console.warn('Live Depth: the zero-copy path failed, reading back instead', e);
      }
    }
    return { engine, rgba, raw: await onProcessor(engine, rgba) };
  })();
  seen.catch(() => undefined); // reported through `made`

  const work = async (): Promise<Found> => {
    const job = await seen;
    // the steadying carries on from the picture before only: after a job that gave nothing it starts over
    const before = node.past?.seq === seq - 1 ? node.past : null;
    let raw = job.raw;
    if (job.out) {
      try {
        const found = await onCard(gpu, node, job.out, before, seq, o);
        r.zeroCopy = true;
        heard({ card: true });
        return found;
      } catch (e) {
        if (e instanceof DeviceReplacedError) throw e;
        console.warn('Live Depth: the zero-copy path failed, reading back instead', e);
      }
      raw = await onProcessor(job.engine, job.rgba);
    }
    r.zeroCopy = false;
    heard({ card: false });
    const next = steadyDepth(before?.depth ? (before as LiveDepthState) : null, raw!, o);
    node.past = { ...next, seq };
    return found(node, node.surface.upload(gpu, next.depth, next.width, next.height, node.need), next);
  };
  const made = node.chain.then(work);
  node.chain = made.catch(() => undefined);
  return made.finally(() => input && node.surface.done(gpu, input));
}

function found(node: NodeState, texture: GPUTexture, size: { width: number; height: number }): Found {
  return (node.latest = { texture, width: size.width, height: size.height, serial: node.surface.serialOf(texture) });
}

/** The rest of a run that stayed on the graphics card. */
async function onCard(gpu: NodeGpu, node: NodeState, out: DepthGpuOutput, before: NodeState['past'], seq: number, o: SteadyOptions): Promise<Found> {
  try {
    const samples = await node.surface.sample(gpu, out);
    const fit = fitLive(before && !before.depth ? before : null, samples, out, o);
    const texture = node.surface.apply(gpu, out, { ...depthLine(fit), keep: fit.keep }, node.need);
    node.past = { ref: fit.ref, width: out.width, height: out.height, signature: o.signature, timeMs: o.timeMs, seq };
    return found(node, texture, out);
  } finally {
    out.dispose();
  }
}

const MISSING = 'Showing a quick guess. Download the AI depth model in Plugins, AI models';
const NO_RUNTIME = 'Showing a quick guess. AI depth runs only in the app';
const ON_CPU = 'On the CPU: depth updates slowly';
/** The model runs on the graphics card or elsewhere, but the pictures go to it and back through the processor. */
const COPIED = 'Pictures are copied: slower';
const SPEEDS: Record<string, string> = { '252': 'Fast', '392': 'Medium', '518': 'Detailed' };
const HEAVY = 'Heavy for a phone';
/** On a phone the model rests this long after a run, so pictures get the graphics processor to themselves (lib/live-detect.ts). */
const PHONE_REST_MS = 50;

/** Speed as a model size: Automatic is Fast on a phone or weak device, else Medium. */
const sizeOf = (size: unknown): string => (size === 'auto' ? (lightDevice() ? '252' : '392') : String(size));
const heavyChoice = (size: unknown, light: boolean): boolean => light && (size === '392' || size === '518');
/** As far as this computer has told: without the model the quick guess runs, and Speed changes nothing. */
const modelThere = (): boolean => !!getDepthAiService() && (depthAiReadyHint() ?? !modelMissing);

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
      'Speed is Automatic: Fast on a phone, Medium on a computer. Detailed shows finer shapes.',
      'Wire Depth or Mask into the effect that should follow distance. Raise Steadiness if it shimmers.',
      'Exporting a finished video file? AI Depth gives steadier depth for that.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to measure.' }],
    seeAlso: ['depth-ai', 'depth-slice', 'person-mask'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Video or camera' } },
  outputs: { depth: { type: 'image', label: 'Depth' }, preview: { type: 'image', label: 'Preview' }, mask: { type: 'mask', label: 'Mask (near = white)' } },
  optionalOutputs: ['preview', 'mask'],
  params: {
    size: {
      type: 'enum',
      default: 'auto',
      // a node saved before Automatic without the setting stays as it was
      absent: '392',
      label: 'Speed',
      hint: 'Automatic picks Fast on a phone and Medium on a computer. Fast follows movement most closely; Detailed finds finer shapes but updates less often.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: '252', label: 'Fast' },
        { value: '392', label: 'Medium' },
        { value: '518', label: 'Detailed' },
      ],
    },
    steady: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Steadiness', hint: 'Calms flicker where nothing moves. Higher is calmer; slow, small changes then settle a little later.' },
    edge: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Edge snap', hint: 'Moves the soft edges of the depth onto the edges of the picture. 0 is off, and a little faster.' },
    holdPicture: HOLD_PARAM,
    nearLevel: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Near level', group: 'Output', hint: 'Output value of the nearest depth. Move both levels toward each other for a shallower scene.' },
    farLevel: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Far level', group: 'Output', hint: 'Output value of the farthest depth.' },
    invert: { advanced: true, type: 'bool', default: false, label: 'Invert', group: 'Output', hint: 'Black = near.' },
  },
  heavy: { best: () => ({ size: '518' }) },
  noteFix: (p, device) => (heavyChoice(p.size, device.light) && modelThere() ? { note: HEAVY, label: 'Use Automatic', set: { size: 'auto' } } : null),
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    // the node face is narrow: short words here, the whole sentence is the note
    if (!getDepthAiService()) return 'Quick guess · app only';
    if (depthAiReadyHint() === null ? modelMissing : !depthAiReadyHint()) return 'Quick guess · no model yet';
    if (modelOnCpu) return 'On the CPU, slow';
    const speed = SPEEDS[sizeOf(p.size)] ?? 'Medium';
    if (modelOnCard === undefined) return `Live depth · ${speed}`;
    // short enough for the node face: the slow one leaves out "Live depth", which the title already says
    return modelOnCard ? `Live depth · ${speed} · on the GPU` : `${speed} · via the processor, slower`;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const img = ctx.in.image;
    const long = Number(sizeOf(p.size)) || 392;
    const light = lightDevice();
    const heavy = heavyChoice(p.size, light) ? HEAVY : null;
    const service = getDepthAiService();
    const run = service ? runtimeFor(service, gpu.device) : null;
    let found: Found | null = null;
    if (service && run && (await modelReady(service, run))) {
      const timeMs = ctx.time.seconds * 1000;
      const signature = `${ctx.inputSignature('image', { ignoreLiveTick: true })}|${long}`;
      const node = nodeFor(gpu, run, ctx.path);
      const now = ctx.pictureNumber;
      node.views.set(`${ctx.quality}|${ctx.proxy}|${ctx.canvas.width}x${ctx.canvas.height}|${ctx.item.index}`, now);
      for (const [view, at] of node.views) if (now - at > 30) node.views.delete(view);
      found = await runHeld(ctx, p.holdPicture, run.tracker, ctx.path, img, (pic) => {
        const stamp = ctx.liveStamps('image')?.newest;
        return {
          timeMs,
          ...(light ? { rest: PHONE_REST_MS } : {}),
          exact: ctx.quality === 'final',
          signature,
          job: (live) => {
            const o = { timeMs, signature, fresh: !live, steady: p.steady };
            if (!live || !stamp) return findDepth(gpu, run, node, service, pic, long, o);
            const key = `${stamp}|${signature}|${p.steady}`;
            let job = node.jobs.get(key);
            if (!job) {
              node.jobs.set(key, (job = findDepth(gpu, run, node, service, pic, long, o)));
              job.catch(() => node.jobs.delete(key));
              if (node.jobs.size > 16) node.jobs.delete(node.jobs.keys().next().value as string);
            }
            return job;
          },
        };
      });
      const held = ctx.liveHeld('image');
      // the shown picture's result, those newer than it, the one being written and the one it blends with
      node.need = p.holdPicture || held > 0 ? Math.min(MAX_KEPT, (Math.max(held, run.tracker.lag(ctx.path)) + 3) * Math.max(1, node.views.size)) : 2;
      // written over since (should not happen): the newest one instead
      if (node.surface.serialOf(found.texture) !== found.serial) found = node.latest;
      if (found) node.surface.touch(found.texture);
    }

    let up;
    if (found) {
      const note = [run!.onCpu ? ON_CPU : run!.zeroCopy === false ? COPIED : null, heavy].filter(Boolean).join('. ');
      if (note) ctx.note(note);
      up = enlargeDepth(gpu, found, { w: found.width, h: found.height }, img, { edge: p.edge, edgeReach: EDGE_REACH, snapLong: light && p.size === 'auto' ? SNAP_LONG_PHONE : SNAP_LONG });
    } else {
      ctx.note(service ? MISSING : NO_RUNTIME);
      up = await quickDepth({ gpu, nodeId: ctx.nodeId, item: ctx.item, inputSignature: (i) => ctx.inputSignature(i as 'image'), inputVaries: (i) => ctx.inputVaries(i as 'image'), pull: (i, at) => ctx.pull(i as 'image', at) }, img);
    }
    const depth = remap(gpu, up, p);
    if (!found) depth.quickGuess = true;
    return { depth, preview: ctx.wants('preview') ? depthPreviewPass(gpu, img, depth) : null, mask: ctx.wants('mask') ? depthMaskPass(gpu, depth) : null };
  },
});
