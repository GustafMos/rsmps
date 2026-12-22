import { defineNode } from '../../define';
import { DeviceReplacedError } from '../../gpu/gpu';
import { DEPTH_AI_INPUT, getDepthAiService, type DepthAiService, type DepthEngine } from '../../lib/depth-ai-bridge';
import { modelDims } from '../../lib/depth-ai-math';
import { depthMaskPass, depthPreviewPass } from '../../lib/depth-heuristic';
import { LiveDepthSurface } from '../../lib/depth-live-gpu';
import { depthLine, fitLive, steadyDepth, type LiveDepthState, type LivePast, type SteadyOptions } from '../../lib/depth-live-math';
import { enlargeDepth, quickDepth, remap } from '../../lib/depth-show';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { fitTo } from '../../lib/mask-util';
import type { ImageValue, NodeGpu } from '../../types';

/**
 * Live Depth: the AI Depth model run the way Person Mask runs its model, for a camera or a playing video. Nothing to press.
 * One model job per node at a time; live frames show the newest finished depth, exports and scrubbing wait for their own
 * (lib/live-detect.ts). Without the model (or the runtime) the quick Depth from Image guess is shown. Steadying over time:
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
/** Nodes per device that keep their textures; the least recently used beyond this is freed. */
const MAX_NODES = 32;

/** One finished depth: a texture of the node's surface. */
interface Found {
  texture: GPUTexture;
  width: number;
  height: number;
}

interface NodeState {
  surface: LiveDepthSurface;
  /** Steadying state: from the zero-copy path (a grid of samples) or from the other (the whole output and depth). */
  past: (LivePast & { depth?: Float32Array }) | null;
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

function runtimeFor(service: DepthAiService, device: GPUDevice): Runtime {
  let byDevice = runtimes.get(service);
  if (!byDevice) runtimes.set(service, (byDevice = new WeakMap()));
  let r = byDevice.get(device);
  if (!r) byDevice.set(device, (r = { tracker: createLiveTracker<Found>(), nodes: new Map(), ready: false, checkedAt: -Infinity, onCpu: false }));
  return r;
}

function nodeFor(gpu: NodeGpu, r: Runtime, path: string): NodeState {
  const n = r.nodes.get(path) ?? { surface: new LiveDepthSurface(), past: null };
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
  if (!r.ready && Date.now() - r.checkedAt >= RECHECK_MS) {
    r.ready = await service.modelReady();
    r.checkedAt = Date.now();
  }
  modelMissing = !r.ready;
  return r.ready;
}

/**
 * One run of the model for one node. Everything that reads the picture is started before anything is awaited: the frame may end while the
 * model works.
 */
async function findDepth(gpu: NodeGpu, r: Runtime, node: NodeState, service: DepthAiService, img: ImageValue, long: number, o: SteadyOptions): Promise<Found> {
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
  const readback = r.zeroCopy === true ? null : gpu.read(small, true);
  const [rgba, engine] = await Promise.all([readback, service.open()]); // a readable error here shows on the node
  r.onCpu = modelOnCpu = engine.provider === 'wasm';

  if (input && engine.inferGpu) {
    try {
      const found = await onCard(gpu, node, engine, input, dims, o);
      if (found) {
        r.zeroCopy = modelOnCard = true;
        return found;
      }
    } catch (e) {
      if (e instanceof DeviceReplacedError) throw e;
      console.warn('Live Depth: the zero-copy path failed, reading back instead', e);
    }
  }
  r.zeroCopy = modelOnCard = false;
  const raw = rgba
    ? await engine.infer(rgba, small.width, small.height, long)
    : await engine.infer(await node.surface.inputPixels(gpu, dims), dims.width, dims.height, long);
  const prev = node.past?.depth ? (node.past as LiveDepthState) : null;
  const next = steadyDepth(prev, raw, o);
  node.past = next;
  return { texture: node.surface.upload(gpu, next.depth, next.width, next.height), width: next.width, height: next.height };
}

/** The run that stays on the graphics card. Null when the engine says it cannot. */
async function onCard(gpu: NodeGpu, node: NodeState, engine: DepthEngine, input: GPUBuffer, dims: { width: number; height: number }, o: SteadyOptions): Promise<Found | null> {
  const out = await engine.inferGpu!(gpu.device, input, dims.width, dims.height);
  if (!out) return null;
  try {
    const samples = await node.surface.sample(gpu, out);
    const past = node.past && !node.past.depth ? node.past : null;
    const fit = fitLive(past, samples, out, o);
    const texture = node.surface.apply(gpu, out, { ...depthLine(fit), keep: fit.keep });
    node.past = { ref: fit.ref, width: out.width, height: out.height, signature: o.signature, timeMs: o.timeMs };
    return { texture, width: out.width, height: out.height };
  } finally {
    out.dispose();
  }
}

const MISSING = 'Showing a quick guess. Download the AI depth model in Plugins, AI models';
const NO_RUNTIME = 'Showing a quick guess. AI depth runs only in the app';
const ON_CPU = 'The model is running on the CPU here, so depth updates slowly';
const SPEEDS: Record<string, string> = { '252': 'Fast', '392': 'Medium', '518': 'Detailed' };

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
        { value: '392', label: 'Medium' },
        { value: '518', label: 'Detailed' },
      ],
    },
    steady: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Steadiness', hint: 'Calms flicker where nothing moves. Higher is calmer; slow, small changes then settle a little later.' },
    edge: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Edge snap', hint: 'Moves the soft edges of the depth onto the edges of the picture. 0 is off, and a little faster.' },
    nearLevel: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Near level', group: 'Output', hint: 'Output value of the nearest depth. Move both levels toward each other for a shallower scene.' },
    farLevel: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Far level', group: 'Output', hint: 'Output value of the farthest depth.' },
    invert: { advanced: true, type: 'bool', default: false, label: 'Invert', group: 'Output', hint: 'Black = near.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    // the node face is narrow: short words here, the whole sentence is the note
    if (!getDepthAiService()) return 'Quick guess · app only';
    if (modelMissing) return 'Quick guess · no model yet';
    if (modelOnCpu) return 'On the CPU, slow';
    const speed = SPEEDS[p.size] ?? 'Medium';
    if (modelOnCard === undefined) return `Live depth · ${speed}`;
    // short enough for the node face: the slow one leaves out "Live depth", which the title already says
    return modelOnCard ? `Live depth · ${speed} · on the GPU` : `${speed} · via the processor, slower`;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const img = ctx.in.image;
    const long = Number(p.size) || 392;
    const service = getDepthAiService();
    const run = service ? runtimeFor(service, gpu.device) : null;
    let found: Found | null = null;
    if (service && run && (await modelReady(service, run))) {
      const timeMs = ctx.time.seconds * 1000;
      const signature = `${ctx.inputSignature('image', { ignoreLiveTick: true })}|${long}`;
      const node = nodeFor(gpu, run, ctx.path);
      found = await run.tracker.run(ctx.path, {
        timeMs,
        exact: ctx.quality === 'final',
        signature,
        job: (live) => findDepth(gpu, run, node, service, img, long, { timeMs, signature, fresh: !live, steady: p.steady }),
      });
    }

    let up;
    if (found) {
      if (run!.onCpu) ctx.note(ON_CPU);
      up = enlargeDepth(gpu, found, { w: found.width, h: found.height }, img, { edge: p.edge, edgeReach: EDGE_REACH, snapLong: SNAP_LONG });
    } else {
      ctx.note(service ? MISSING : NO_RUNTIME);
      up = await quickDepth({ gpu, nodeId: ctx.nodeId, item: ctx.item, inputSignature: (i) => ctx.inputSignature(i as 'image'), inputVaries: (i) => ctx.inputVaries(i as 'image'), pull: (i, at) => ctx.pull(i as 'image', at) }, img);
    }
    const depth = remap(gpu, up, p);
    if (!found) depth.quickGuess = true;
    return { depth, preview: ctx.wants('preview') ? depthPreviewPass(gpu, img, depth) : null, mask: ctx.wants('mask') ? depthMaskPass(gpu, depth) : null };
  },
});
