/**
 * The evaluator. Pull-based and lazy: asking for one output evaluates only the
 * nodes upstream of it, and every node result is cached by a signature built
 * from its type, resolved params and the signatures of its inputs. A node is
 * re-rendered per frame only if it (or something upstream) actually read the clock.
 */
import { clearLiveDepth } from './lib/depth-live-gpu';
import { sameGeometry } from './lib/layers';
import { isCurve, normalizeCurve } from './lib/util-curve';
import { onlyAffectIsOff, onlyAffectUniforms, onlyAffectWgsl, readOnlyAffect } from './lib/only-affect';
import { drawDots } from './lib/points-rebuild';
import { conversionFor, conversionWay, type ConvertEnv, readsPerPixel } from './conversions';
import { conversionStats, isPendingColor, runConversion } from './convert-run';
import { mergeParts } from './lib/part-merge';
import { PARTS_PORT } from './lib/part-port';
import { Registry, canConnect, paramBundles, paramMotion, paramVisitor, paramSocketType, numberMapPort } from './define';
import { DeviceReplacedError, Gpu } from './gpu/gpu';
import { clockOf, frameDistance, phaseAt } from './lib/clock';
import { clampProxy, proxySize } from './lib/proxy-size';
import { clearPointsRuns, forgetPointsRuns, pruneRunsExcept } from './lib/points-sim/run';
import { stableStringify } from './lib/stable-json';
import { activeProcess, deriveProcessStatus, isBackgroundCaching, isServable, placeholderCard, PLACEHOLDER_STEPS, processDataPresent, processResultOf, type ProcessStatus } from './process';
import { effectiveWorkMode } from './lib/project-abilities';
import { illegalCycleNodes } from './cycles';
import { isPerSecond } from './lib/rate-clock';
import { clipSeconds, itemsUpstream, upstream } from './graph';
import { defOf, flattenGraph, groupData, groupDefOf, GROUP_TYPE, hasGroups, localId, nodeAtPath, PATH_SEP, resolveFlatTarget, storedCount, type FlatView } from './group';
import type {
  ColorParam,
  SocketType,
  AnyNodeDef,
  CanvasInfo,
  Edge,
  GraphDoc,
  ColdStore,
  Host,
  InputDef, ImageValue,
  MaskValue,
  MaterialValue, SurfaceMaskValue,
  SkyValue,
  ModelValue,
  MotionValue,
  VisitorValue,
  ProjectsValue,
  PartValue,
  SdfValue,
  NodeGpu,
  NodeInstance,
  ParamDef,
  PointsValue,
  RegionsValue,
  ProcessArray,
  ProcessView,
  TimeInfo,
  Value,
} from './types';

export interface EvalRequest {
  graph: GraphDoc;
  /** Node whose output is wanted. `port` defaults to its first output (or first input for output-category nodes). */
  node: string;
  port?: string;
  /** Seconds. Snapped to the project frame grid, unless `smooth`. */
  seconds?: number;
  /**
   * A live page: time is not snapped to the project's frames, so the picture moves at the screen's own rate. Nodes that
   * remember still step whole frames. A graph that reads its own earlier frames (previous picture, a delayed or feedback wire)
   * is snapped as ever.
   */
  smooth?: boolean;
  /** Batch item index. */
  item?: number;
  itemCount?: number;
  /** 1 = full resolution; 0.5 = half-resolution proxy for smooth playback. Effects scale automatically. */
  proxy?: number;
  quality?: 'preview' | 'final';
  /**
   * When the caller wants the picture back (`performance.now()` milliseconds). Only a render that could take very long reads it (the
   * raytraced 3D Scene stops adding samples and hands back what it has). Never set for app exports, so they are unchanged.
   */
  deadline?: number;
  /**
   * Render with this frame size instead of the project canvas (full-resolution texels). Lets one graph be
   * rendered as landscape, portrait, square… without editing it: generators lay out for the new frame and
   * unit-pixel lengths keep the same look.
   */
  canvas?: { width: number; height: number };
  /**
   * The viewer asks for a PICTURE of whatever it shows: a result that is only points (Jitter Points, Delete by Rule...) comes back drawn
   * the way Draw Points does with its default settings. A preview only; nothing is wired. Use `EvalGate.evaluateHeld`, which makes it.
   */
  asPicture?: boolean;
  /**
   * The player is PLAYING and this is a preview picture for the screen. A time-shifted pull ("the picture N frames ago") is then answered from
   * what the upstream node drew before (`liveRings`) when it holds that very frame; a frame it does not hold is drawn once and kept
   * (`Engine.playbackHistory`). Never set for paused, final or export renders.
   */
  playing?: boolean;
}

export interface EvalResult {
  value: Value | null;
  /** Node id → message for nodes that failed or are misconfigured. */
  errors: Map<string, string>;
  /** Milliseconds spent rendering per node in this call (cache hits absent). */
  timings: Map<string, number>;
  /** What was asked for changes with time (`ctx.inputVaries`, told to a process job by `ProcessPull.varies`). Absent when it is still. */
  varies?: boolean;
  /**
   * Node id → note, for nodes that returned a finished but not final picture this time (`RenderCtx.provisional`: a live simulation still
   * catching up). Absent when every node returned what was asked. The player shows the picture, does not store it, and asks again soon.
   */
  provisional?: Map<string, string>;
  /**
   * Node id → steady note (`RenderCtx.note`): what a node said about its last render ("Raytraced · done", "Raytraced pictures are made on a computer...").
   * Kept per node until that node renders again, so a node served from the cache still has its note. Absent when no node has one.
   */
  notes?: Map<string, string>;
  /** The value is a playback stand-in (`RenderCtx.playbackOnly`): ask again once playback stops, and do not show a stored copy then. */
  playbackOnly?: boolean;
  /** Something in this picture depends on what was drawn before (`RenderCtx.buildsOnPast`): only frames drawn in order belong together. */
  buildsOnPast?: boolean;
  /** One of those nodes started its history over in this evaluation. */
  startedOver?: boolean;
  /** True when this evaluation found the asked view static (nothing in it depends on time): every frame is the same picture. */
  still?: boolean;
}

interface Entry {
  key: string;
  /** Node that produced it. */
  node: string;
  /** Time-varying: the node (or something upstream) read the clock, so the entry belongs to one frame. */
  tv: boolean;
  outputs: Record<string, Value | null>;
  bytes: number;
  lastUsed: number;
  /** Milliseconds the render took (0 for restored entries): decides whether the result is worth keeping in the RAM tier. */
  renderMs: number;
}

/** What the RAM tier remembers about an entry whose pixels sit in the ColdStore. */
interface ColdMeta {
  node: string;
  renderMs: number;
  bytes: number;
  lastUsed: number;
  outputs: Record<string, { t: 'null' } | { t: 'value'; v: Value } | { t: 'tex'; kind: 'image' | 'mask'; unit: number; slot: number }>;
  slots: { width: number; height: number }[];
}

/** Counters of the RAM tier: does it pay off? `promoteMs` (restore time) against `savedMs` (the render time it avoided). */
export interface ColdStats {
  entries: number;
  demoted: number;
  skippedDemote: number;
  promoted: number;
  promoteMs: number;
  savedMs: number;
  misses: number;
  /** Demoted entries that were evicted from the store before they were needed again. */
  lost: number;
}

/**
 * The cheap CPU part (regions, numbers) of an expensive per-frame analysis node (`cpu: true`: detect, track...), kept for many frames.
 * The full entry holds the node's textures and is limited to a couple of frames per node; this one weighs nothing, so a Tracker node
 * that looks back over 100+ frames finds every earlier detection here instead of re-running the readback for each of them.
 * Keyed by structure + frame (see `liteKeyOf`), so it can be looked up WITHOUT evaluating the node's inputs.
 */
interface LiteEntry {
  node: string;
  outputs: Record<string, Value | null>;
  lastUsed: number;
}

interface NodeResult {
  key: string;
  /** Time-varying (see Entry.tv). */
  tv?: boolean;
  outputs: Record<string, Value | null>;
}

/** `ProcessDef.needsWire` with nothing on that input. */
const unwired = (def: AnyNodeDef, scope: Pick<Scope, 'inbound'>, id: string): boolean => {
  const port = def.process?.needsWire;
  return !!port && !(scope.inbound.get(id) ?? []).some((e) => e.to.port === port);
};

interface Scope {
  graph: GraphDoc;
  nodes: Map<string, NodeInstance>;
  inbound: Map<string, Edge[]>;
  seconds: number;
  frame: number;
  /**
   * Frames this scope's clock is ahead of the project's, from pulls that gave their own clock (Repeat, Loop Group, Loop Sync): a live source
   * is asked for `frame - clockShift`. Absent = 0. A plain time-shifted pull keeps it, so a held moment stays a held moment. In frames so
   * that one held moment is exactly the same number on every frame.
   */
  clockShift?: number;
  /** Below a `freshLive` input: a held live source answers with its newest picture here (see `Engine.heldResult`). */
  fresh?: boolean;
  item: number;
  itemCount: number;
  proxy: number;
  quality: 'preview' | 'final';
  deadline?: number;
  canvas: CanvasInfo;
  memo: Map<string, Promise<NodeResult | null>>;
  stack: Set<string>;
  errors: Map<string, string>;
  timings: Map<string, number>;
  /** Frame size at proxy 1 (what a baked sequence is made at). */
  fullCanvas: { width: number; height: number };
  /** structSig results for this evaluation (the graph does not change during one), shared with the sub-scopes of `pull`. */
  sigMemo: Map<string, string>;
  /** Same for the proxy-independent ("full") signatures process nodes compare their stored result with. */
  fullSigMemo: Map<string, string>;
  /** The frame at proxy 1 (unrounded; what `proxySize` scales). */
  frame0: { width: number; height: number };
  /** Scopes of one evaluation by proxy factor, so `ctx.pull(input, { proxy })` from two places shares one memo. Includes the root scope itself. */
  proxies: Map<number, Scope>;
  /** The node and output port this evaluation was asked for (feeds `ctx.wants`). */
  rootNode?: string;
  rootPort?: string;
  /** The document as the caller gave it (with groups); `graph` is its flattened form. */
  root?: GraphDoc;
  /** Static node results seen in this evaluation (memo key, cache key): kept for the per-node fast path once the evaluation ended without errors. Shared with sub-scopes. */
  staticNew?: [string, string, string][];
  /** Scopes made by `ctx.pull(input, { duration, loop })` (another project length / loop setting seen upstream), by `duration|loop`. Each such scope has its own. */
  clocks?: Map<string, Scope>;
  /** How many delayed wires (OutputDef.delayed) deep this evaluation is: a preview stops at `Engine.DELAY_CAP`. */
  delay?: number;
  /**
   * The picture format of this evaluation: 'rgba16float' for a High precision project on a device that can draw into it, absent = 8-bit
   * (everything as before). Decided once per evaluation from the ROOT project, carried on the scope (never on the shared Gpu: several
   * evaluations interleave on one Gpu) and handed to nodes through `ctx.gpu` (`Gpu.facade(format)`).
   */
  format?: 'rgba16float';
}

/** The format part of a key: empty for 8-bit, so every 8-bit key is exactly what it was before the switch existed. */
const formatKey = (format: Scope['format']): string => (format ? `^${format}` : '');

/** Does this node look at frames gone by (its previous picture, a delayed or feedback wire)? */
const readsFrames = (def: ReturnType<typeof defOf>): boolean => !!def && (!!def.usesPrevious || !!def.feedback || Object.values(def.outputs as Record<string, { delayed?: boolean }>).some((o) => o.delayed));

/** Node and inbound-wire maps of a graph, built once per graph object (the cache-hit path then does no O(nodes) work to start). */
/** Documents with another project length / loop setting, by original document then `duration|loop` (`scopeClock`). */
const clockGraphs = new WeakMap<GraphDoc, Map<string, GraphDoc>>();
type GraphIdx = { nodes: Map<string, NodeInstance>; inbound: Map<string, Edge[]>; feedbackIn: Map<string, Edge[]>; delayed: Set<Edge>; slot: Set<Edge>; afterIn: Set<Edge>; /** Nodes on an illegal loop (a hand-made file can hold one; the editor refuses them): reported, never evaluated. */ cycle: Set<string> };
const indexMemo = new WeakMap<GraphDoc, GraphIdx>();
function graphIndex(graph: GraphDoc, registry: Registry): GraphIdx {
  const hit = indexMemo.get(graph);
  if (hit) return hit;
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const inbound = new Map<string, Edge[]>();
  // A wire into a feedback node (NodeDef.feedback) is not a dependency of this frame: it is kept apart, so ordering, signatures and cycle
  // detection never see it. The engine reads it after the frame (see `captureFeedback`).
  const feedbackIn = new Map<string, Edge[]>();
  // Wires that leave a DELAYED output (OutputDef.delayed): they carry the source's value from the previous frame, so they are not
  // dependencies of this frame (structure signatures stop at them; the evaluator reads the source at frame - 1).
  const delayed = new Set<Edge>();
  // Slot wires (OutputDef.slot): `slot` = wires that leave a slot output (they carry the source's EARLY part, evaluated without its afterSlot
  // inputs, so the loop they close through an afterSlot input never shows); `afterIn` = wires into an afterSlot input (the early part ignores them).
  const slot = new Set<Edge>();
  const afterIn = new Set<Edge>();
  for (const e of graph.edges) {
    if (defOf(registry, nodes.get(e.from.node))?.outputs[e.from.port]?.delayed) delayed.add(e);
    if (defOf(registry, nodes.get(e.from.node))?.outputs[e.from.port]?.slot) slot.add(e);
    if ((defOf(registry, nodes.get(e.to.node))?.inputs[e.to.port] as { afterSlot?: true } | undefined)?.afterSlot) afterIn.add(e);
    const map = defOf(registry, nodes.get(e.to.node))?.feedback ? feedbackIn : inbound;
    const list = map.get(e.to.node);
    if (list) list.push(e);
    else map.set(e.to.node, [e]);
  }
  const idx = { nodes, inbound, feedbackIn, delayed, slot, afterIn, cycle: illegalCycleNodes(graph, registry) };
  indexMemo.set(graph, idx);
  return idx;
}

/** What, besides the frame, decides an evaluation's result (the fast path's key). */
function fastKeyOf(req: EvalRequest): string {
  return `${req.node}|${req.port ?? ''}|${req.item ?? 0}/${req.itemCount ?? 1}|${clampProxy(req.proxy ?? 1)}|${req.quality ?? 'preview'}|${req.canvas ? `${req.canvas.width}x${req.canvas.height}` : ''}`;
}

/** A graph with a process node may change its result without changing (process state, progress): no fast path for it. Memoised per graph. */
const processMemo = new WeakMap<GraphDoc, boolean>();
function hasProcessNodes(graph: GraphDoc, registry: Registry): boolean {
  let v = processMemo.get(graph);
  if (v === undefined) {
    v = graph.nodes.some((n) => !!activeProcess(defOf(registry, n), n.params));
    processMemo.set(graph, v);
  }
  return v;
}

/** Does the node declare slot outputs (OutputDef.slot): is it evaluated in two parts? */
function hasSlotOutputs(def: AnyNodeDef): boolean {
  return Object.values(def.outputs as Record<string, { slot?: true }>).some((o) => o.slot);
}

function hash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

/**
 * A node's settings as text for fingerprints, remembered per params object. A node's `params` is replaced (not edited) when the user
 * changes a setting, so identity says "unchanged"; each remembered entry also keeps the values it was made from and is re-checked by
 * identity, so an in-place edit of one setting still shows up. Saves turning every node's settings into text on every animated frame.
 */
interface SettingsMemo { keys: string[]; vals: unknown[]; text: Map<string, string> }
const settingsMemos = new WeakMap<object, SettingsMemo>();
/** Counts how many times settings were really turned into text (tests watch it). */
export const settingsStats = { built: 0 };
function settingsText(params: Record<string, unknown>, onlyParams?: string[], skipLive = false, resolved?: () => string): string {
  const keys = Object.keys(params);
  let m = settingsMemos.get(params);
  if (m && (m.keys.length !== keys.length || keys.some((k, i) => m!.keys[i] !== k || !Object.is(m!.vals[i], params[k])))) m = undefined;
  if (!m) {
    m = { keys, vals: keys.map((k) => params[k]), text: new Map() };
    settingsMemos.set(params, m);
  }
  const mode = resolved ? 'resolved' : onlyParams ? `o:${onlyParams.join(',')}` : skipLive && 'liveTick' in params ? 'l' : '';
  let t = m.text.get(mode);
  if (t === undefined) {
    settingsStats.built++;
    t = resolved ? resolved() : stableStringify(onlyParams ? Object.fromEntries(Object.entries(params).filter(([k]) => onlyParams.includes(k))) : mode === 'l' ? Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'liveTick')) : params);
    m.text.set(mode, t);
  }
  return t;
}

/** Fingerprint memos for the less common structSig variants (lazy inputs that freeze live nodes, loose previous keys), one set per scope memo. */
const variantMemos = new WeakMap<Map<string, string>, Map<string, Map<string, string>>>();
function variantMemo(scope: Scope, full: boolean, skipLive: boolean, loose: boolean): Map<string, string> {
  const base = full ? scope.fullSigMemo : scope.sigMemo;
  if (!skipLive && !loose) return base;
  let all = variantMemos.get(base);
  if (!all) variantMemos.set(base, (all = new Map()));
  const k = `${skipLive ? 1 : 0}${loose ? 1 : 0}`;
  let m = all.get(k);
  if (!m) all.set(k, (m = new Map()));
  return m;
}

function isTextured(v: unknown): v is ImageValue | MaskValue {
  // (a sky has a texture too, but lib/sky.ts owns it and makes it again on demand: asking for it here would only upload it)
  return !!v && typeof v === 'object' && 'texture' in (v as object) && (v as { kind?: string }).kind !== 'sky';
}

/** Sockets whose values are GPU textures; every other output (regions, numbers, colours...) is a small CPU value. */
const isTextureSocket = (type: string): boolean => type === 'image' || type === 'mask';

/**
 * A color that arrived on a picture input. The flat picture is made after the node's GPU scope opens (so its lifetime follows the normal
 * rules); until then this stands in for it. Never reaches a node's `render`.
 */

/** Signature of a value for cache keys: textures are identified by the key of the node that made them. */
/**
 * Every live picture a model part carries: any picture of its Material (colour, normal, roughness, emission, matcap, environment,
 * background maps) and any picture baked into its mesh materials (Image to 3D and Decal put the wired picture there).
 * stableStringify cannot see inside a GPUTexture, so a part with one of these must be identified by the node that made it.
 */
/** Every picture a material holds: its own maps, and those of the materials and painted masks laid over it. */
function materialPictures(m: MaterialValue): ImageValue[] {
  const out = Object.values(m.maps).filter((v): v is ImageValue => !!v);
  for (const l of m.layers ?? []) out.push(...materialPictures(l.material), ...maskPictures(l.mask));
  return out;
}
const maskPictures = (v: SurfaceMaskValue): ImageValue[] => v.terms.flatMap((t) => (t.picture ? [t.picture] : []));

function partPictures(part: ModelValue['parts'][number]): ImageValue[] {
  const out: ImageValue[] = part.material ? materialPictures(part.material) : [];
  for (const m of part.mesh.materials ?? []) if (m.texture?.image) out.push(m.texture.image);
  return out;
}

/** The layer textures of the outputs that are not also a picture's own texture (their bytes are counted once across cache entries). */
function layerTexturesOf(outputs: Record<string, unknown>): Set<GPUTexture> {
  const layers = new Set<GPUTexture>();
  const own = new Set<GPUTexture>();
  for (const v of Object.values(outputs)) {
    if (!isTextured(v)) continue;
    own.add(v.texture);
    for (const l of Object.values((v as ImageValue).layers ?? {})) if (l) layers.add(l.texture);
  }
  for (const t of own) layers.delete(t);
  return layers;
}

/** Bytes per texel by format (rgba8 = 4, rgba32float = 16, rg16float = 4, else 8). */
function texelBytes(format: GPUTextureFormat): number {
  return format === 'rgba8unorm' ? 4 : format === 'rgba32float' ? 16 : format === 'rg16float' ? 4 : 8;
}

/** The main picture input and output of a def: the first image-typed ones. */
function mainPicturePorts(def: AnyNodeDef): { input: string; output: string } | null {
  const input = Object.keys(def.inputs).find((n) => def.inputs[n].type === 'image');
  const output = Object.keys(def.outputs).find((n) => def.outputs[n].type === 'image');
  return input && output ? { input, output } : null;
}

/** GPU textures a value keeps alive: an image's own, or the pictures inside a material. */
function texturesOf(v: unknown): GPUTexture[] {
  if (isTextured(v)) {
    const l = (v as ImageValue).layers;
    if (!l) return [v.texture];
    const out = [v.texture];
    for (const layer of Object.values(l)) if (layer && !out.includes(layer.texture)) out.push(layer.texture);
    return out;
  }
  // Points that live on the graphics card (PointsValue.gpu): position, colour and velocity textures, kept like a picture
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'points') {
    const g = (v as PointsValue).gpu;
    if (!g) return [];
    const out = [g.pos];
    if (g.col !== g.pos) out.push(g.col);
    if (g.vel && !out.includes(g.vel)) out.push(g.vel);
    for (const t of g.extra?.tex ?? []) if (!out.includes(t)) out.push(t);
    return out;
  }
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'material') {
    const out: GPUTexture[] = [];
    for (const m of materialPictures(v as MaterialValue)) if (!out.includes(m.texture)) out.push(m.texture);
    return out;
  }
  // a Sky made of a wired picture (the built-in ones belong to lib/sky.ts)
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'sky') {
    const s = v as SkyValue;
    return s.light ? [s.texture, s.light] : [];
  }
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'surfaceMask') return maskPictures(v as SurfaceMaskValue).map((m) => m.texture);
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'sdf') {
    const pic = (v as SdfValue).picture;
    return pic ? [pic.texture] : [];
  }
  // a 3D Model whose parts carry a picture (a Flag with a wired picture or video): the picture lives as long as the model value
  if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'model') {
    const out: GPUTexture[] = [];
    for (const part of (v as ModelValue).parts) {
      for (const pic of partPictures(part)) if (!out.includes(pic.texture)) out.push(pic.texture);
      // a gas for a 3D Scene: its field as a picture of tiles lives as long as the model value
      const atlas = part.volume?.gas?.atlas;
      if (atlas && !out.includes(atlas.texture)) out.push(atlas.texture);
    }
    return out;
  }
  return [];
}

/** A mesh's identity for cache keys, worked out once per mesh object (meshes are never mutated; a Scatter's copies all share a few). */
const meshSigs = new WeakMap<object, string>();
function modelSig(m: ModelValue): string {
  return m.parts
    .map((q) => {
      let ms = meshSigs.get(q.mesh);
      if (ms === undefined) meshSigs.set(q.mesh, (ms = hash(stableStringify(q.mesh, true))));
      const { mesh: _mesh, ...rest } = q;
      return `${ms}${stableStringify(rest)}`;
    })
    .join(';');
}

export function valueSig(v: Value | Value[] | null, sourceKey: string): string {
  if (v === null) return 'null';
  // (who made it too: nodes with equal settings share a key, and what is built from each must keep its own `from`)
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'material') return `m:${sourceKey}|${(v as MaterialValue).from ?? ''}`;
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'surfaceMask' && maskPictures(v as SurfaceMaskValue).length) return `sm:${sourceKey}`;
  // a sky is its picture's name plus two plain numbers (the GPU texture and the harmonics follow from the name)
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'sky') {
    const k = v as SkyValue;
    return `k:${k.key}|${k.strength}|${k.turn}`;
  }
  // a model with a picture on a part: the picture changes (a video) without the numbers changing, so the producing node's key is the identity
  // (likewise a part whose mesh is rewritten every frame, `liveKey`: its numbers are not worth hashing, and the producing node's key changes whenever they do)
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'model' && (v as ModelValue).parts.some((q) => q.mesh.liveKey || q.liquid || q.volume || partPictures(q).length)) return `md:${sourceKey}`;
  // an SDF scene is plain numbers (resolved per frame) plus at most one picture: the numbers are the identity, the picture is the producing node's key
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'sdf') {
    const { picture, ...rest } = v as SdfValue;
    return `s:${stableStringify(rest, true)}${picture ? `|${sourceKey}` : ''}`;
  }
  // a room is big plain data, and a picture of it that got better leaves the data as it was: the producing node's key is the identity
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'room') return `r:${sourceKey}`;
  // a block world is a big grid: its key names it (the seed and the number of changes), no need to read the cells
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'blocks') return `b:${(v as { key?: string }).key}`;
  // a crowd is lists of numbers: its key names this exact list
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'crowd') return `c:${(v as { key?: string }).key}`;
  // points that live on the graphics card: their numbers are textures (pooled and reused, nothing to read), so like a picture the producing node's key is the identity
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'points' && (v as PointsValue).gpu) return `pg:${sourceKey}`;
  if (Array.isArray(v) && v.length && isTextured(v[0])) return sourceKey;
  if (isTextured(v)) return sourceKey;
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'model') return `M${modelSig(v as ModelValue)}`;
  // regions with outlines: the outline's key names its bits, so the bits are never read
  if (!Array.isArray(v) && (v as { kind?: string }).kind === 'regions' && (v as RegionsValue).items.some((r) => r.shape)) {
    return stableStringify({ ...(v as RegionsValue), items: (v as RegionsValue).items.map((r) => (r.shape ? { ...r, shape: r.shape.key } : r)) }, true);
  }
  // everything else is an output value: never edited once made, so its big arrays (points, paths, terrain, regions) are read once
  return stableStringify(v, true);
}

export function defaultParams(def: AnyNodeDef): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    out[key] = structuredClone(p.default);
  }
  return out;
}

/** `perSecond`: a speed counted per second takes any fraction (and may be slower than a positive `min` allows per loop). */
function coerceParam(p: ParamDef, value: unknown, perSecond = false): unknown {
  // A node saved before this param existed (see `ParamBase.absent`).
  let raw = value === undefined && p.absent !== undefined ? p.absent : value;
  if (p.legacy && raw !== undefined) raw = p.legacy(raw);
  switch (p.type) {
    case 'number': {
      let n = typeof raw === 'number' && Number.isFinite(raw) ? raw : p.default;
      if (p.min !== undefined) n = Math.max(perSecond && p.min > 0 ? Math.min(p.min, 0.01) : p.min, n);
      if (p.max !== undefined) n = Math.min(p.max, n);
      if (p.integer && !perSecond) n = Math.round(n);
      if (p.autoUnder !== undefined && n > 0 && n < p.autoUnder) n = n < p.autoUnder / 2 ? 0 : p.autoUnder;
      return n;
    }
    case 'bool':
      return typeof raw === 'boolean' ? raw : p.default;
    case 'enum':
      return p.options.some((o) => o.value === raw) ? raw : p.default;
    case 'color':
      return Array.isArray(raw) && raw.length === 4 ? raw : p.default;
    case 'vec2':
      return Array.isArray(raw) && raw.length === 2 ? raw : p.default;
    case 'string':
    case 'device':
      return typeof raw === 'string' ? raw : p.default;
    case 'palette':
    case 'assets':
      return Array.isArray(raw) ? raw : p.default;
    case 'curve':
      return raw && typeof raw === 'object' && Array.isArray((raw as { keys?: unknown }).keys) ? raw : p.default;
    default:
      return raw === undefined ? p.default : raw;
  }
}

/** Whether the speed `key` of these stored params is counted per second. */
const perSecondParam = (p: ParamDef, key: string, params: Record<string, unknown>): boolean => p.type === 'number' && p.unit === 'cycles' && isPerSecond(params, key);

/** Resolve one setting into `out`. A speed's "counted per loop" companion is left out, so cache keys and signatures are as before it existed. */
function putParam(out: Record<string, unknown>, key: string, p: ParamDef, value: unknown, params: Record<string, unknown>): void {
  if (p.type === 'enum' && p.rateOf !== undefined && value !== 'second') return;
  out[key] = coerceParam(p, value, perSecondParam(p, key, params));
}

/** A vector wire on a vec2 param: x and y, held to the param's min / max like a wired number. */
function vec2FromVector(p: Extract<ParamDef, { type: 'vec2' }>, wired: unknown): [number, number] {
  const pick = (i: number): number => {
    let n = Array.isArray(wired) && typeof wired[i] === 'number' && Number.isFinite(wired[i]) ? (wired[i] as number) : p.default[i];
    if (p.min !== undefined) n = Math.max(p.min, n);
    if (p.max !== undefined) n = Math.min(p.max, n);
    return n;
  };
  return [pick(0), pick(1)];
}

/** A node's params as `render` would see them before unit conversion: defaults applied, values clamped, unknown keys dropped. */
export function resolveNodeParams(def: AnyNodeDef, params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) putParam(out, key, p, params[key], params);
  return out;
}

/** True where a node really keeps state for this project: `keepsState`, narrowed by `keepsStateIf` when the node has one. */
export function statefulNow(def: AnyNodeDef, project: GraphDoc['project']): boolean {
  return def.keepsState === true && (def.keepsStateIf ? def.keepsStateIf(project) : true);
}

/** Per graph index: which nodes depend on sound (see `Engine.soundTag`). */
const soundMemos = new WeakMap<object, Map<string, boolean>>();

/** Per graph index: which nodes depend on a live source (see `Engine.dependsOnLive`). The graph does not change during one evaluation. */
const liveMemos = new WeakMap<object, Map<string, boolean>>();

/** Tells engines on one graphics device apart: what one has already drawn never counts for another. */
let engines = 0;

export class Engine {
  private readonly id = engines++;
  /** Measure mode (the Speed panel's "Include graphics card time"): each node waits for the graphics card after rendering so its timing includes its GPU work. Slows frames a little. */
  measureGpu = false;
  readonly gpu: Gpu;
  readonly registry: Registry;
  host: Host;
  /** Cache budget for node results, in bytes of texture memory. */
  cacheBudget = 384 * 1024 * 1024;

  private cache = new Map<string, Entry>();
  /** Results another one took the key of during this evaluation (see `replaceEntry`). */
  private replaced: Entry[] = [];
  private cacheBytes = 0;
  /** Cache entries (and live-history entries) that hold each layer texture; its bytes are in cacheBytes while this is above 0. */
  private layerRefs = new Map<GPUTexture, number>();
  /** What a node read last time under a given static signature: decides whether time/item enter its key. */
  private reads = new Map<string, { time: boolean; item: boolean; path?: boolean; delay?: boolean; live?: boolean }>();
  private lite = new Map<string, LiteEntry>();
  /** `usesPrevious` nodes: "<structure>@<frame>" -> cache key of that frame's result (see RenderCtx.previous). Bounded. */
  private selfIndex = new Map<string, string>();
  /** `keepsState` nodes: per node INSTANCE id, the last stored state and the one before it (see RenderCtx.lastState). Not evictable. */
  private stateRenders = 0;
  private nodeStates = new Map<string, { cur: { frame: number; state: unknown }; prev: { frame: number; state: unknown } | null; format: Scope['format'] }>();
  /**
   * Stateful nodes: per node INSTANCE id, the last results at the frames it really stepped (see `STATE_RING`). A pull for an EARLIER frame
   * (Region Trails asking Track for frame - k) is answered from here, so it neither re-runs the node nor overwrites its state. Plain-data outputs only.
   */
  private stateRing = new Map<string, { frame: number; sig: string; key: string; outputs: Record<string, Value | null> }[]>();
  /** How many stepped frames a stateful node keeps results for. */
  static readonly STATE_RING = 64;
  /**
   * Live history. A node whose result depends on a live source (camera, screen, phone...) cannot be asked for an earlier moment: evaluating
   * it "at frame - 3" only draws the camera's current picture again, after re-running everything between. So a time-shifted pull of such a
   * node is answered from this ring of its own recent results instead. Keyed by `liveKeyOf` (node + the evaluation's size / quality / item).
   */
  private liveRings = new Map<string, { key: string; frame: number; outputs: Record<string, Value | null>; tv: boolean; bytes: number; layerBytes: number; textures: GPUTexture[]; sk?: string; time: number; stamp?: string }[]>();
  /** Rings someone asked to look back into: how far (this evaluation and the one before) and when last. Forgotten after 60 ticks unasked. */
  private liveWanted = new Map<string, { depth: number; prevDepth: number; tick: number; span: number; prevSpan: number; loop: number }>();
  /** Project time (seconds) of the running evaluation: what a history entry records, for 'clock' look-backs. */
  private rootSeconds = 0;
  private liveBytes = 0;
  /** Most entries one live history keeps. */
  static readonly LIVE_HISTORY_MAX = 120;
  /** All live histories together may hold at most this share of the cache budget. */
  static readonly LIVE_HISTORY_SHARE = 0.5;
  /** Switch for tests and benchmarks: false answers time-shifted pulls the old way (evaluating the earlier frame). */
  liveHistory = true;
  /**
   * What a time-shifted look back at something that is NOT a live source gets while playing a preview. 'exact' (default): the picture of exactly the
   * wanted frame, kept when it was drawn (or drawn now, once, and kept), so playback shows what the export will. 'nearest': the old way, the kept picture at or
   * before it (cheaper when playback skips frames, but it shows other moments). For tests and benchmarks.
   */
  playbackHistory: 'exact' | 'nearest' = 'exact';
  /** A preview follows at most this many delayed wires back from a cold start. */
  static readonly DELAY_CAP = 3;
  static readonly SELF_INDEX_MAX = 512;
  /** Upper bound of CPU-only analysis results kept (see LiteEntry). */
  static readonly LITE_MAX = 6000;
  private tick = 0;
  /** How many time-varying entries a node may keep (default 2). Raised for nodes whose output a downstream node `pull`s at other times. */
  private pullAllow = new Map<string, { n: number; tick: number }>();
  /** Time-varying entries kept per node by default: the current frame and the one before (playback rarely revisits a frame). */
  static readonly TIMED_KEEP = 2;
  /** Upper bound for a node that is pulled over a span of frames (echo, trails, retime). */
  static readonly TIMED_KEEP_MAX = 16;

  /** System-RAM tier (injected by the IO layer). */
  private cold: ColdStore | null = null;
  private coldIndex = new Map<string, ColdMeta>();
  private coldMinMs = 4;
  private demoteInFlight = 0;
  /** Smoothed cost of restoring one MB (ms): an entry is only demoted when recomputing costs clearly more. */
  private promoteMsPerMB = 0.8;
  private coldCounters: ColdStats = { entries: 0, demoted: 0, skippedDemote: 0, promoted: 0, promoteMs: 0, savedMs: 0, misses: 0, lost: 0 };

  /** Install (or remove) the RAM tier. Expensive static results that the LRU would evict are read back into it and uploaded again on the next use. */
  setColdStore(store: ColdStore | null, opts: { minRenderMs?: number } = {}): void {
    this.cold = store;
    if (opts.minRenderMs !== undefined) this.coldMinMs = opts.minRenderMs;
    if (!store) this.coldIndex.clear();
  }

  coldStats(): ColdStats {
    return { ...this.coldCounters, entries: this.coldIndex.size };
  }

  constructor(gpu: Gpu, registry: Registry, host: Host) {
    this.gpu = gpu;
    this.registry = registry;
    this.host = host;
  }

  /** Set by the UI: when it returns true the evaluation stops at the next node ("Pause rendering"). Never aborts a 'final' (export) pass unless the hook says so. */
  shouldAbort: ((quality: 'preview' | 'final') => boolean) | null = null;

  private queue: Promise<unknown> = Promise.resolve();

  /** Evaluations never overlap: calls are queued, so callers need no locking of their own. */
  evaluate(req: EvalRequest): Promise<EvalResult> {
    const run = this.queue.then(async () => {
      // A render that ended after the device was replaced may have cached results of the old device: drop them before anything reads them.
      if (this.cacheGen !== this.gpuGen()) this.forgetAll();
      const gen = this.gpuGen();
      const res = await this.evaluateNow(req);
      if (this.gpuGen() !== gen) {
        this.forgetAll(); // everything this evaluation made belongs to the old device
        throw new DeviceReplacedError();
      }
      return res;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** The device generation the cache was filled under (see `Gpu.generation`). */
  private cacheGen = 0;

  /**
   * Points drawn as a picture for the viewer (Draw Points defaults, seen from the front) at the size `req` asks for. The picture is
   * RETAINED here (inside its own scope): the caller releases it when done (EvalGate.drop does).
   */
  async pointsPicture(points: PointsValue, req: EvalRequest): Promise<ImageValue> {
    const frame0 = req.canvas ?? req.graph.project;
    const proxy = clampProxy(req.proxy ?? 1);
    const { width, height } = proxySize(frame0, proxy);
    const unit = this.unitFor(req.graph, width, height, proxy);
    const gpu = this.gpu.facade();
    this.gpu.begin('points-preview');
    try {
      const img = await drawDots(gpu, points, { width, height, unit });
      this.gpu.retain(img.texture);
      return img;
    } finally {
      this.gpu.end();
    }
  }

  /** The GPU's device generation (0 for stand-in GPUs in tests that have none). */
  private gpuGen(): number {
    const g = (this.gpu as { generation?: unknown }).generation;
    return typeof g === 'number' ? g : 0;
  }

  /** Resolves when the evaluations queued so far are done, or after `ms` (a lost device may leave one hanging). Used before a device is replaced. */
  async idle(ms = 2000): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.queue, new Promise<void>((r) => (timer = setTimeout(r, ms)))]);
    clearTimeout(timer);
  }

  /**
   * True when the last clean evaluation of this document (and node, when given) found nothing that depends on time: every frame is the
   * same picture and later asks are answered from the cache. Read-only; false after an edit (a new document object) or a cache clear.
   */
  isStill(graph: GraphDoc, node?: string): boolean {
    const s = this.staticRoot;
    if (!s || s.graph !== graph) return false;
    if (node !== undefined && !s.req.startsWith(`${node}|`)) return false;
    return this.cache.has(s.entry);
  }

  private async evaluateNow(req: EvalRequest): Promise<EvalResult> {
    await this.gpu.throttle(); // never more than a couple of frames of GPU work in flight (export would otherwise queue unbounded)
    // (before anything looks in the cache: a picture that stands still is drawn properly)
    if (!(req.playing && (req.quality ?? 'preview') === 'preview') && this.playbackKeys.size) this.dropPlaybackResults();
    this.tick++;
    this.gpu.advance();
    this.freeReplaced();
    this.evictTimed();
    this.dueHolds(req.quality ?? 'preview', req.graph, req.node);
    this.trimLive();
    this.evict();
    this.frontier = new Set();
    // Structural fast path: the same document object asked for the same thing, and last time everything it depends on was static (no
    // clock, no item, no process state): the result is the same for every frame, so nothing upstream is walked at all.
    const fastReq = fastKeyOf(req);
    const fast = this.staticRoot;
    if (fast && fast.graph === req.graph && fast.req === fastReq) {
      const entry = this.cache.get(fast.entry);
      if (entry) {
        entry.lastUsed = this.tick;
        this.gpu.fence();
        return { value: this.stampedOutputs(fast.node, entry.outputs)[fast.port] ?? null, errors: new Map(), timings: new Map(), still: true, ...(this.steadyNotes.size ? { notes: new Map(this.steadyNotes) } : {}) };
      }
    }
    this.feedbackRan.clear();
    this.provisionalNotes = new Map();
    this.pastUsed = false;
    this.pastStartedOver = false;
    const root = req.graph;
    if (this.steadyNotes.size) {
      // a node that is gone takes its note with it (a group's inner nodes go with their group)
      const here = new Set(root.nodes.map((n) => n.id));
      for (const k of [...this.steadyNotes.keys()]) if (!here.has(k.split(PATH_SEP)[0])) this.steadyNotes.delete(k);
    }
    const project = root.project;
    this.workModeNow = effectiveWorkMode(root, this.registry); // once per evaluation, from the wiring (an explicit workMode still wins)
    // kept particle simulations of nodes that are gone are freed
    pruneRunsExcept(this.gpu.device, new Set(root.nodes.map((n) => n.id)), PATH_SEP);
    if (this.nodeStates.size) {
      // forget the state of nodes that are no longer in the document (a group's inner nodes go with their group)
      const here = new Set(root.nodes.map((n) => n.id));
      for (const k of this.nodeStates.keys()) if (!here.has(k.split(PATH_SEP)[0])) this.nodeStates.delete(k);
    }
    const proxy = clampProxy(req.proxy ?? 1);
    const exactFrame = (req.seconds ?? 0) * project.fps;
    // (to a thousandth of a frame: the same moment keeps the same number)
    let frame = Math.max(0, req.smooth ? Math.round(exactFrame * 1000) / 1000 : Math.round(exactFrame));
    const frame0 = req.canvas ?? project;
    const { width: cw, height: ch } = proxySize(frame0, proxy);
    const fullCanvas = { width: Math.max(1, Math.round(frame0.width)), height: Math.max(1, Math.round(frame0.height)) };
    this.rootFrame = Math.round(frame);
    this.rootSeconds = req.seconds ?? 0;
    this.moments = this.host.signalMoments?.() ?? null;
    this.playingNow = !!req.playing && (req.quality ?? 'preview') === 'preview';
    // The picture format of this evaluation (see Scope.format). Only a High precision project asks the device anything.
    const pictureFormat: Scope['format'] = project.precision === 'high' && (await this.gpu.floatTargets()) ? 'rgba16float' : undefined;
    const makeScope = (graph: GraphDoc): Scope => {
      const idx = graphIndex(graph, this.registry);
      const scope: Scope = {
        graph,
        nodes: idx.nodes,
        inbound: idx.inbound,
        seconds: frame / project.fps,
        frame,
        item: req.item ?? 0,
        itemCount: req.itemCount ?? 1,
        proxy,
        quality: req.quality ?? 'preview',
        ...(req.deadline !== undefined ? { deadline: req.deadline } : {}),
        canvas: { width: cw, height: ch, unit: this.unitFor(graph, cw, ch, proxy) },
        memo: new Map(),
        stack: new Set(),
        errors: new Map(),
        timings: new Map(),
        fullCanvas,
        sigMemo: new Map(),
        fullSigMemo: new Map(),
        frame0: { width: frame0.width, height: frame0.height },
        proxies: new Map(),
        root,
        staticNew: [],
        ...(pictureFormat ? { format: pictureFormat } : {}),
      };
      scope.proxies.set(proxy, scope);
      return scope;
    };

    // Groups: evaluate the flattened document (docs/ENGINE.md, "Group nodes"). A document without groups is used as it is (one lookup).
    let view: FlatView | null = null;
    let graph = root;
    let counted = false;
    const pre = { errors: new Map<string, string>(), timings: new Map<string, number>() };
    if (hasGroups(root)) {
      view = this.flatView(root, req.canvas, req.item ?? 0);
      const opaque = this.opaqueOf(view);
      // Repeat groups whose count is wired: evaluate the count, then unroll that many passes (bounded rounds: counts may depend on counts).
      const counts = new Map<string, number>();
      for (let round = 0; round < 8 && view.dynamic.length; round++) {
        const sc = makeScope(view.graph);
        for (const d of view.dynamic) {
          let n = storedCount(groupData(nodeAtPath(root, d.path) ?? { params: {} }));
          if (d.source) {
            const r = await this.evalNode(d.source.node, sc, true, this.partOfPort(sc, d.source.node, d.source.port));
            const v = r?.outputs[d.source.port];
            if (typeof v === 'number' && Number.isFinite(v)) n = Math.max(1, Math.round(v));
          }
          counts.set(d.path, n);
        }
        this.feedbackRan.clear(); // pre-rounds only measure counts: their feedback nodes are not part of the frame
        sc.errors.forEach((v, k) => pre.errors.set(k, v));
        sc.timings.forEach((v, k) => pre.timings.set(k, (pre.timings.get(k) ?? 0) + v));
        view = flattenGraph(root, { opaque, counts: new Map(counts) });
        counted = true;
      }
      graph = view.graph;
    }
    // earlier frames are looked up by their whole number: such a graph moves at the project's rate
    if (req.smooth && graph.nodes.some((n) => readsFrames(defOf(this.registry, n)))) {
      frame = Math.round(frame);
      this.rootFrame = frame;
    }
    const scope = makeScope(graph);
    pre.errors.forEach((v, k) => scope.errors.set(k, v));
    pre.timings.forEach((v, k) => scope.timings.set(k, v));

    let target: { node: string; port: string | undefined } | null = { node: req.node, port: req.port };
    if (view) target = resolveFlatTarget(view, req.node, req.port, () => undefined);
    const node = target && target.node ? scope.nodes.get(target.node) : undefined;
    let made: { result: NodeResult; port: string; node: string } | null = null;
    let varies = false;
    scope.rootNode = node?.id;
    scope.rootPort = target?.port ?? (node ? (defOf(this.registry, node)?.previewOutput ?? Object.keys(defOf(this.registry, node)?.outputs ?? {})[0]) : undefined);
    let value: Value | null = null;
    if (!node) {
      this.feedbackRan.clear();
      // A group output with nothing wired to it inside is simply empty.
      if (!target || target.node !== '') scope.errors.set(req.node, 'Node not found');
    } else {
      const def = defOf(this.registry, node);
      // Viewing a DELAYED output (Feedback's Last result) directly shows the node as it was one frame earlier, the same thing a wire out of it
      // carries (nothing at frame 0 unless the project loops: then the last frame).
      const viewPort = target?.port ?? def?.previewOutput ?? Object.keys(def?.outputs ?? {})[0];
      const viewDelayed = !!(viewPort && def?.outputs[viewPort]?.delayed);
      let result: NodeResult | null;
      if (viewDelayed) {
        const project = scope.graph.project;
        const total = clockOf(project).loopFrames;
        const here = Math.round(scope.frame);
        const back = here - 1 < 0 && project.loop && total > 1 ? total - 1 : here - 1;
        result = back < 0 ? null : await this.evalNode(node.id, { ...scope, frame: back, seconds: back / project.fps });
      } else result = await this.evalNode(node.id, scope, false, viewPort ? this.partOfPort(scope, node.id, viewPort) : undefined);
      await this.captureFeedback(scope);
      varies = viewDelayed || !!result?.tv;
      if (def && result) {
        const port = target?.port ?? def.previewOutput ?? Object.keys(def.outputs)[0];
        value = port ? (result.outputs[port] ?? null) : null;
        if (port && !viewDelayed) made = { result, port, node: node.id };
        // Output-category nodes have no outputs: hand back what arrives on their first input.
        if (!port) {
          const firstIn = Object.keys(def.inputs)[0];
          const edge = firstIn ? (scope.inbound.get(node.id) ?? []).find((e) => e.to.port === firstIn) : undefined;
          if (edge) {
            const up = await this.evalNode(edge.from.node, scope, false, this.partOfPort(scope, edge.from.node, edge.from.port));
            value = up?.outputs[edge.from.port] ?? null;
            if (up) made = { result: up, port: edge.from.port, node: edge.from.node };
          }
        }
      }
    }
    this.staticRoot = null;
    // (a wired Repeat count is evaluated outside the final scope: its time dependence is not in `tv`, so no fast path then)
    // (a picture that is only provisional is never remembered as static: asking again must render again; a still scene's Raytraced picture is that)
    if (made && !counted && !made.result.tv && !scope.errors.size && !this.provisionalNotes.size && this.cache.has(made.result.key) && !hasProcessNodes(graph, this.registry)) {
      this.staticRoot = { graph: req.graph, req: fastReq, entry: made.result.key, port: made.port, node: made.node };
    }
    // Per-node fast path: remember which node results were static in a clean evaluation of this document (see `staticNodes`).
    if (scope.staticNew?.length && !scope.errors.size && !this.provisionalNotes.size && !hasProcessNodes(graph, this.registry)) {
      let m = this.staticNodes.get(graph);
      if (!m) this.staticNodes.set(graph, (m = new Map()));
      for (const [k, v, structKey] of scope.staticNew) {
        m.set(k, v);
        if (!this.structMemo) continue;
        this.staticByStruct.delete(structKey);
        this.staticByStruct.set(structKey, v);
      }
      if (this.staticByStruct.size > Engine.STATIC_STRUCT_MAX) {
        let drop = Math.ceil(Engine.STATIC_STRUCT_MAX / 4);
        for (const k of this.staticByStruct.keys()) {
          if (drop-- <= 0) break;
          this.staticByStruct.delete(k);
        }
      }
    }
    if (view) this.liftGroupErrors(view, scope.errors);
    this.gpu.fence();
    return { value, errors: scope.errors, timings: scope.timings, ...(varies ? { varies } : {}), ...(this.staticRoot ? { still: true } : {}), ...(made && this.playbackKeys.has(made.result.key) ? { playbackOnly: true } : {}), ...(this.pastUsed ? { buildsOnPast: true } : {}), ...(this.pastStartedOver ? { startedOver: true } : {}), ...(this.provisionalNotes.size ? { provisional: this.provisionalNotes } : {}), ...(this.steadyNotes.size ? { notes: new Map(this.steadyNotes) } : {}) };
  }

  /** Steady notes (`RenderCtx.note`) by node path: set by the render that called it, removed by the next render that did not. */
  private steadyNotes = new Map<string, string>();

  /** Nodes of the running evaluation that returned a provisional result (see `RenderCtx.provisional`). */
  private provisionalNotes = new Map<string, string>();
  /** What `RenderCtx.buildsOnPast` said during this evaluation. */
  private pastUsed = false;
  private pastStartedOver = false;

  /* ------------------------------------------------------------------------------------------------------------------------------ */
  /* Groups                                                                                                                         */
  /* ------------------------------------------------------------------------------------------------------------------------------ */

  /**
   * The document as the engine evaluates it: flattened, with every baked group that may serve its stored outputs kept as one node
   * (Repeat counts that are wired stay unresolved here). The same view the export gate, the process runtime and `processStatus` use, so
   * they all agree with the render path. A document without groups is returned as it is.
   */
  flatView(graph: GraphDoc, canvas?: { width: number; height: number }, item = 0): FlatView {
    const full = flattenGraph(graph);
    if (!full.grouped || !full.baked.length) return full;
    const frame0 = canvas ?? graph.project;
    const opaque = new Set<string>();
    for (const path of full.baked) {
      if (path.split(PATH_SEP).some((p) => p.startsWith('~'))) continue; // a group inside a Repeat pass is never served from a bake
      const st = this.groupStatus(graph, path, canvas);
      if (!st || st.state !== 'done' || !st.result) continue;
      const meta = st.result.meta as { canvas?: string; item?: number | null };
      if (meta.canvas && meta.canvas !== `${Math.round(frame0.width)}x${Math.round(frame0.height)}`) continue; // another frame size: lay out again, live
      if (typeof meta.item === 'number' && meta.item !== item) continue; // baked for one batch item only
      opaque.add(path);
    }
    // Inside an opaque group nothing is evaluated: only the outermost opaque groups matter.
    for (const p of [...opaque]) for (const q of opaque) if (p !== q && p.startsWith(q + PATH_SEP)) opaque.delete(p);
    return opaque.size ? flattenGraph(graph, { opaque }) : full;
  }

  private opaqueOf(view: FlatView): Set<string> {
    return new Set(view.opaque);
  }

  /** Errors inside a group also show on the group (and on every group around it); passes of a Repeat show on the Repeat. */
  private liftGroupErrors(view: FlatView, errors: Map<string, string>): void {
    view.errors.forEach((msg, path) => errors.has(path) || errors.set(path, msg));
    const reverse = new Map<string, string>();
    view.alias.forEach((flat, logical) => reverse.set(flat, logical));
    for (const [id, msg] of [...errors]) {
      if (!id.includes(PATH_SEP)) continue;
      const logical = reverse.get(id);
      if (logical && !errors.has(logical)) errors.set(logical, msg);
      const parts = id.split(PATH_SEP);
      for (let i = parts.length - 1; i > 0; i--) {
        const anc = parts.slice(0, i).filter((p) => !p.startsWith('~')).join(PATH_SEP);
        if (!anc || anc === id) continue;
        if (!errors.has(anc)) errors.set(anc, `Inside: ${msg}`);
      }
    }
  }

  private sigScopes = new WeakMap<GraphDoc, Map<string, Scope>>();

  /** A signature-only scope of a graph at a frame size, kept per (graph object, size): its structural memo survives between calls. */
  private sigScope(graph: GraphDoc, canvas?: { width: number; height: number }): Scope {
    const frame0 = canvas ?? graph.project;
    const key = `${Math.round(frame0.width)}x${Math.round(frame0.height)}`;
    let m = this.sigScopes.get(graph);
    const hit = m?.get(key);
    if (hit) return hit;
    const s = this.miniScope(graph, canvas);
    if (!m) {
      m = new Map();
      this.sigScopes.set(graph, m);
    }
    m.set(key, s);
    return s;
  }

  /**
   * The signature of a group's bake: the structure of everything that feeds each of its outputs in the fully expanded document (inner
   * nodes, inner params, exposed values, outer inputs, project settings, frame size). Taken on the expanded document, so baking a group
   * before it does not make this one stale (the baked picture is the same).
   */
  groupSignature(graph: GraphDoc, path: string, canvas?: { width: number; height: number }): string {
    const full = flattenGraph(graph);
    const node = nodeAtPath(graph, path);
    if (!node || node.type !== GROUP_TYPE) return '';
    const scope = this.sigScope(full.graph, canvas);
    const parts = groupData(node).outputs.map((o) => {
      const ref = full.outputs.get(`${path}:${o.id}`);
      return `${o.id}=${ref ? `${ref.port}:${this.structSig(ref.node, scope, new Set(), true, scope.fullSigMemo)}` : ref === null ? 'none' : 'unexpanded'}`;
    });
    return hash(`group|${parts.join('|')}`);
  }

  /** Process status of a group (its bake), by path. */
  private groupStatus(graph: GraphDoc, path: string, canvas?: { width: number; height: number }): ProcessStatus | null {
    const node = nodeAtPath(graph, path);
    if (!node || node.type !== GROUP_TYPE) return null;
    const handle = processResultOf(node, groupDefOf(node));
    return deriveProcessStatus({
      handle,
      hasData: !handle || processDataPresent(handle, this.host),
      current: this.groupSignature(graph, path, canvas),
      live: this.host.processLive?.(path) ?? null,
      standIn: 'bypass',
    });
  }

  /**
   * The signature a Cache / Bake node sees for `ctx.inputSignature`, computed without evaluating anything: structure of everything
   * upstream of an output port (types, stored params, wiring, project settings, frame size). `canvas` = the frame size at proxy 1
   * (default: the project canvas). `node` may be a path inside groups, or a group (its output `port`).
   */
  signatureOf(graph: GraphDoc, node: string, port: string, canvas?: { width: number; height: number }): string {
    let g = graph;
    let id = node;
    let p = port;
    if (hasGroups(graph)) {
      const view = this.flatView(graph, canvas);
      g = view.graph;
      const t = resolveFlatTarget(view, node, port, () => undefined);
      if (!t || !t.node) return '';
      id = t.node;
      p = t.port ?? port;
    }
    const scope = this.miniScope(g, canvas);
    return `${p}:${this.structSig(id, scope, new Set(), true, scope.fullSigMemo)}`;
  }

  private miniScope(graph: GraphDoc, canvas?: { width: number; height: number }): Scope {
    const idx = graphIndex(graph, this.registry);
    const frame0 = canvas ?? graph.project;
    const fullCanvas = { width: Math.max(1, Math.round(frame0.width)), height: Math.max(1, Math.round(frame0.height)) };
    return { graph, nodes: idx.nodes, inbound: idx.inbound, canvas: fullCanvas, fullCanvas, sigMemo: new Map(), fullSigMemo: new Map(), root: graph } as unknown as Scope;
  }

  /**
   * Process mode: the state of a node's process for this graph (never evaluates anything). Null for a node without `process`.
   * Same function the render path uses for the cache key, so the UI, the export gate and the scheduler all agree with the engine.
   * `nodeId` may be a path inside groups; a group's own process is its bake.
   */
  processStatus(graph: GraphDoc, nodeId: string, canvas?: { width: number; height: number }): ProcessStatus | null {
    if (hasGroups(graph)) {
      const target = nodeAtPath(graph, nodeId);
      if (target?.type === GROUP_TYPE) return this.groupStatus(graph, nodeId, canvas);
      const view = this.flatView(graph, canvas);
      const scope = this.miniScope(view.graph, canvas);
      (scope as { root?: GraphDoc }).root = graph;
      const node = scope.nodes.get(view.alias.get(nodeId) ?? nodeId);
      const def = defOf(this.registry, node);
      if (!node || !activeProcess(def, node.params) || unwired(def!, scope, node.id)) return null;
      return this.processStatusFor(node, def!, scope);
    }
    const scope = this.miniScope(graph, canvas);
    const node = scope.nodes.get(nodeId);
    const def = node && this.registry.get(node.type);
    if (!node || !activeProcess(def, node.params) || unwired(def!, scope, node.id)) return null;
    return this.processStatusFor(node, def!, scope);
  }

  /** The signature a finished process of this node must carry (`ProcessDef.signature`), or null for a node without `process`. */
  processSignature(graph: GraphDoc, nodeId: string, canvas?: { width: number; height: number }): string | null {
    return this.processStatus(graph, nodeId, canvas)?.current ?? null;
  }

  private processStatusFor(node: NodeInstance, def: AnyNodeDef, scope: Scope): ProcessStatus {
    // A baked group kept as one node: its status is that of its bake (signature of the expanded document).
    if (node.type === GROUP_TYPE) return this.groupStatus(scope.root ?? scope.graph, node.id, scope.fullCanvas) ?? deriveProcessStatus({ handle: null, hasData: true, current: '', live: null, standIn: 'bypass' });
    const pdef = def.process!;
    const edges = scope.inbound.get(node.id) ?? [];
    const memo = scope.fullSigMemo;
    const sigs: Record<string, string> = {};
    // A gathering input takes each source at its own length, so the project length says nothing about it: setting the length to
    // what the job found (Match Cut) must not make that result stale.
    let timeless: { scope: Scope; memo: typeof memo } | null = null;
    for (const [name, input] of Object.entries(def.inputs as Record<string, { gathersItems?: true }>)) {
      if (input.gathersItems) timeless ??= { scope: { ...scope, graph: { ...scope.graph, project: { ...scope.graph.project, duration: 0, loopLength: undefined } } }, memo: new Map() };
      const at = input.gathersItems ? timeless! : { scope, memo };
      sigs[name] = edges
        .filter((e) => e.to.port === name)
        .map((e) => `${e.from.port}:${this.structSig(e.from.node, at.scope, new Set(), true, at.memo)}`)
        .join(',');
    }
    const params: Record<string, unknown> = {};
    for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) putParam(params, key, p, node.params[key], node.params);
    const handle = processResultOf(node, def);
    return deriveProcessStatus({
      handle,
      hasData: !handle || processDataPresent(handle, this.host),
      current: pdef.signature(params as never, sigs),
      live: this.host.processLive?.(node.id) ?? null,
      standIn: pdef.standIn,
    });
  }

  private processJson = new Map<string, unknown>();

  /** `ctx.process` of a node render. */
  private processView(
    def: AnyNodeDef,
    status: ProcessStatus,
    scope: Scope,
    inputs: Record<string, Value | Value[] | null>,
    ctx: { gpu: NodeGpu; pull(input: string, at?: { seconds: number; wire?: number }): Promise<Value | null> },
  ): ProcessView {
    const pdef = def.process!;
    const host = this.host;
    const fps = scope.graph.project.fps;
    const item = (name: string) => status.result?.items[name];
    const bytes = async (name: string): Promise<ArrayBuffer | null> => {
      const it = item(name);
      return it && it.kind !== 'sequence' ? ((await host.assetBytes?.(it.id)) ?? null) : null;
    };
    return {
      state: status.state,
      result: status.result,
      servable: isServable(status, pdef.standIn),
      background: isBackgroundCaching(status),
      frame: async (name, index, maxSide = 0) => {
        const it = item(name);
        if (!it || it.kind !== 'sequence') return null;
        return host.assetFrame(it.id, index / (it.fps || fps), maxSide);
      },
      bytes,
      json: async <T,>(name: string) => {
        const it = item(name);
        if (!it) return null;
        const k = `${it.id}@${status.result?.createdAt}:${it.bytes}`;
        if (this.processJson.has(k)) return this.processJson.get(k) as T;
        const b = await bytes(name);
        let v: unknown = null;
        if (b) {
          try {
            v = JSON.parse(new TextDecoder().decode(b));
          } catch {
            v = null;
          }
        }
        if (this.processJson.size > 64) this.processJson.delete(this.processJson.keys().next().value as string);
        this.processJson.set(k, v);
        return v as T | null;
      },
      array: async (name) => {
        const it = item(name);
        const b = it && it.kind === 'array' ? await bytes(name) : null;
        if (!it || !b) return null;
        const ctor = { f32: Float32Array, f64: Float64Array, i32: Int32Array, u32: Uint32Array, i16: Int16Array, u16: Uint16Array, i8: Int8Array, u8: Uint8Array }[it.dtype ?? 'u8'];
        return new ctor(b.slice(0)) as ProcessArray;
      },
      standIn: async () => {
        const out: Record<string, Value | null> = {};
        const outNames = Object.keys(def.outputs);
        const background = isBackgroundCaching(status);
        if (pdef.standIn === 'placeholder' || background) {
          const port = outNames.find((o) => def.outputs[o].type === 'image');
          if (port) {
            const fraction = status.state === 'running' ? Math.min(PLACEHOLDER_STEPS, Math.floor((status.live?.progress ?? 0) * PLACEHOLDER_STEPS)) / PLACEHOLDER_STEPS : null;
            out[port] = placeholderCard(ctx.gpu, host, scope.canvas, background ? 'Caching in the background' : pdef.title, fraction);
          }
          return out;
        }
        for (const [name, idef] of Object.entries(def.inputs as Record<string, { type: string; multi?: boolean; lazy?: boolean }>)) {
          const o = outNames.find((n) => def.outputs[n].type === idef.type && !(n in out));
          if (!o) continue;
          let v = inputs[name];
          if (idef.lazy || (v === null && !idef.multi)) v = await ctx.pull(name);
          out[o] = Array.isArray(v) ? (v[0] ?? null) : v;
        }
        return out;
      },
    };
  }

  /**
   * The scope of this evaluation at another proxy factor (`ctx.pull(input, { proxy })`). Own memo and signature memo (both depend on the
   * canvas), everything else shared; one scope per factor per evaluation. Cache keys already contain canvas size and unit, so a result made at
   * factor X is found by anyone who asks for X again, in this evaluation or a later one.
   */
  private scopeAt(scope: Scope, proxy: number): Scope {
    const p = clampProxy(proxy);
    const known = scope.proxies.get(p);
    if (known) return known;
    const { width, height } = proxySize(scope.frame0, p);
    const made: Scope = { ...scope, proxy: p, canvas: { width, height, unit: this.unitFor(scope.graph, width, height, p) }, memo: new Map(), sigMemo: new Map() };
    scope.proxies.set(p, made);
    return made;
  }

  /**
   * The scope of this evaluation as if the frame were `w` x `h` (`InputDef.sizedByFirst`): generators and colors upstream with nothing wired into
   * Size are made that big. Own memo; results are cached under that canvas size like any other. A pull at another proxy from inside it
   * falls back to the project frame (known limit).
   */
  private scopeSized(scope: Scope, w: number, h: number, unit: number): Scope {
    if (w === scope.canvas.width && h === scope.canvas.height) return scope;
    const p = scope.proxy;
    const made: Scope = {
      ...scope,
      canvas: { width: w, height: h, unit },
      fullCanvas: { width: Math.max(1, Math.round(w / p)), height: Math.max(1, Math.round(h / p)) },
      memo: new Map(),
      sigMemo: new Map(),
      fullSigMemo: new Map(),
      proxies: new Map(),
    };
    made.proxies.set(p, made);
    return made;
  }

  /**
   * The scope of this evaluation as if the project had another length / loop setting (`ctx.pull(input, { duration, loop })`): what a Repeat node
   * wants upstream to see. Own memo (results depend on it); the derived document is cached per (document, duration, loop) so it is one object.
   */
  private scopeClock(scope: Scope, duration: number, loop: boolean): Scope {
    const p = scope.graph.project;
    const d = Math.max(1 / Math.max(1, p.fps), duration);
    // The overridden length IS the loop length for everything upstream: the master loop (`loopLength`) is dropped inside such a scope.
    if (d === p.duration && loop === p.loop && p.loopLength === undefined) return scope;
    const key = `${d}|${loop}`;
    const known = scope.clocks?.get(key);
    if (known) return known;
    let byClock = clockGraphs.get(scope.graph);
    if (!byClock) clockGraphs.set(scope.graph, (byClock = new Map()));
    let graph = byClock.get(key);
    if (!graph) {
      graph = { ...scope.graph, project: { ...p, duration: d, loop, loopLength: undefined } };
      byClock.set(key, graph);
      indexMemo.set(graph, graphIndex(scope.graph, this.registry));
    }
    const made: Scope = { ...scope, graph, memo: new Map(), sigMemo: new Map(), fullSigMemo: new Map(), staticNew: undefined, clocks: new Map(), proxies: new Map() };
    made.proxies.set(made.proxy, made);
    if (!scope.clocks) scope.clocks = new Map();
    scope.clocks.set(key, made);
    return made;
  }

  /** Scopes of `ctx.pull(input, { item })`, per base scope (its memo stands for its graph, proxy and clock). */
  private itemScopes = new WeakMap<Scope['memo'], Map<string, Scope>>();

  /** The scope of this evaluation for another batch item (`gathersItems` inputs). Own memo; cache keys already carry the item. */
  private scopeItem(scope: Scope, item: number, count: number): Scope {
    const i = Math.min(count - 1, Math.max(0, Math.floor(item) || 0));
    if (i === scope.item && count === scope.itemCount) return scope;
    let byItem = this.itemScopes.get(scope.memo);
    if (!byItem) this.itemScopes.set(scope.memo, (byItem = new Map()));
    const key = `${i}/${count}`;
    let made = byItem.get(key);
    if (!made) {
      made = { ...scope, item: i, itemCount: count, memo: new Map(), staticNew: undefined, proxies: new Map(), clocks: undefined };
      made.proxies.set(made.proxy, made);
      byItem.set(key, made);
    }
    return made;
  }

  /** Texels per unit pixel for an image of this size. */
  unitFor(graph: GraphDoc, width: number, height: number, proxy: number): number {
    const p = graph.project;
    if (p.lengthMode === 'absolute') return proxy;
    return Math.min(width, height) / Math.max(1, p.referenceSide);
  }

  /** See the structural fast path in `evaluateNow`. Reset whenever the cache is (assets changed, device lost). */
  /** The work mode of the evaluation running now (`effectiveWorkMode`): nodes see only this value, never the graph. */
  private workModeNow: 'live' | 'render' | undefined;
  private readonly modeProjects = new WeakMap<object, GraphDoc['project']>();
  /** The project as nodes see it: its `workMode` is the effective one. */
  private projectNow(project: GraphDoc['project']): GraphDoc['project'] {
    if (project.workMode === this.workModeNow) return project;
    let p = this.modeProjects.get(project);
    if (!p || p.workMode !== this.workModeNow) this.modeProjects.set(project, (p = { ...project, workMode: this.workModeNow }));
    return p;
  }

  private staticRoot: { graph: GraphDoc; req: string; entry: string; port: string; node: string } | null = null;

  /**
   * Per-node form of the same idea, for ANIMATED graphs: per document object (immutable in the editor), the cache key of every node whose result
   * was static (no clock, no item beyond the key, no process state) the last time a whole evaluation of that document finished without errors,
   * by (node, item, quality, canvas, proxy, lite). A static node found here whose entry is still cached is returned as it is: nothing upstream of it
   * is walked, hashed or looked up, so a frame costs O(time-varying nodes + their direct static inputs) instead of O(every upstream node).
   * Never used with process nodes in the document (their state is part of every key), for nodes with optional outputs (what is wanted depends on
   * the evaluation's target) or for results that are not in the cache (bypass, empty). A different document object has no entries; `clear` and
   * `forgetAll` (assets changed, device lost) drop them all, like the cache itself.
   */
  private staticNodes = new WeakMap<GraphDoc, Map<string, string>>();
  /**
   * The same memory across document objects: every edit (and every frame of a graph with live sources, which the player stamps into a copy of the
   * document) is a NEW document object, so `staticNodes` alone is empty then and a big graph would be walked, hashed and (when its results do not all
   * fit the cache) re-rendered from its sources on every frame. Here the key is the node's structure (`structSig`: its type, settings and everything
   * upstream, see below) plus the same evaluation context, so after an edit every node that is not downstream of it is found again without walking
   * upstream, and only the nodes that really changed render. Bounded; oldest used dropped first; dropped with the cache.
   */
  private staticByStruct = new Map<string, string>();
  /** Switch for the memory above (benchmarks compare with and without it). */
  structMemo = true;
  static readonly STATIC_STRUCT_MAX = 24000;
  /** Cache keys the last evaluation was served by the memos above (the edge of what it had to look at): evicting one of these makes the next frame walk and render everything behind it. */
  private frontier = new Set<string>();
  /** Cache hits served by the per-node fast path (tests and the debug overlay). */
  staticNodeHits = 0;
  /** Converted wire values (wiring rulebook, conversions.ts) that hold no texture, e.g. a picture's average color; kept per (upstream result key, port, way id). */
  private convertCache = new Map<string, unknown>();
  static readonly COLOR_AVERAGES_MAX = 256;
  /** How many GPU reductions ran (diagnostic / tests: a still picture is reduced once). */
  get colorReductions(): number {
    return conversionStats.reductions;
  }

  /**
   * Convert a wired value for the way this edge uses (`edge.convert`, else the table's default) and keep the result per
   * (upstream result key + port, way id) so a still picture is not converted every frame. Results that hold a texture or wait for the
   * GPU scope (a flat picture) are not kept: they are made fresh.
   */
  private async convertWired(fromType: SocketType, toType: SocketType, convert: string | undefined, value: unknown, key: string, canvas?: ConvertEnv['canvas']): Promise<unknown> {
    const way = conversionWay(fromType, toType, convert);
    if (!way) return value;
    const ck = `${key}|${way.id}`;
    if (this.convertCache.has(ck)) {
      const hit = this.convertCache.get(ck);
      this.convertCache.delete(ck);
      this.convertCache.set(ck, hit);
      return hit;
    }
    const out = await runConversion(way.id, value, { gpu: this.gpu, key, canvas });
    if (out && typeof out === 'object' && !('texture' in out) && !isPendingColor(out)) {
      this.convertCache.set(ck, out);
      if (this.convertCache.size > Engine.COLOR_AVERAGES_MAX) this.convertCache.delete(this.convertCache.keys().next().value as string);
    }
    return out;
  }

  /** Names the live moment behind a time, for the running evaluation (`Host.signalMoments`). */
  private moments: ((seconds: number) => string) | null = null;

  /**
   * The part of a time-keyed cache key that tells live moments apart: the same frame hears other sound on the next loop. Only for a node
   * that has a sound side (it may read `Host.signal`) or is fed by one; empty with no play position.
   */
  private soundTag(id: string, scope: Scope): string {
    if (!this.moments) return '';
    let memo = soundMemos.get(scope.nodes);
    if (!memo) soundMemos.set(scope.nodes, (memo = new Map()));
    const delayed = graphIndex(scope.graph, this.registry).delayed;
    const walk = (nid: string): boolean => {
      let r = memo!.get(nid);
      if (r !== undefined) return r;
      memo!.set(nid, false); // a loop through a slot wire ends here
      r = !!defOf(this.registry, scope.nodes.get(nid))?.audio || (scope.inbound.get(nid) ?? []).some((e) => !delayed.has(e) && walk(e.from.node));
      memo!.set(nid, r);
      return r;
    };
    return walk(id) ? `$${this.moments(scope.seconds)}` : '';
  }

  /**
   * The loop came round while live sound plays: what is remembered by frame alone starts over (simulations, feedback, the previous
   * picture), as with `clear`. Pictures, analysis results and live histories stay: their sound-dependent keys name the moment, so the
   * older levels of an echo are not all drawn again.
   */
  newPass(): void {
    this.nodeStates.clear();
    this.selfIndex.clear();
    clearPointsRuns(this.gpu.device);
  }

  /** `Host.assetVersion` of what a node shows, as part of its cache key. Empty while nothing was ever replaced. */
  private assetVersions(def: AnyNodeDef, params: Record<string, unknown>, wants: (output: string) => boolean): string {
    if (!this.host.assetVersion) return '';
    let ids = def.shownAssets?.(params, wants);
    if (!ids) {
      ids = [];
      for (const [key, pd] of Object.entries(def.params as Record<string, ParamDef>)) {
        const v = params[key];
        if (pd.type === 'assets' && Array.isArray(v)) ids.push(...(v as string[]));
      }
    }
    const versions = ids.map((id) => this.host.assetVersion!(id));
    return versions.some((v) => v > 0) ? `|av${versions.join('.')}` : '';
  }

  /**
   * Some `Host.assetVersion` went up: forget which results stand for a whole still branch, so the next evaluation walks it again.
   * Nothing is thrown away; only the nodes showing a changed asset, and what hangs below them, get a new key.
   */
  assetsChanged(): void {
    this.staticRoot = null;
    this.staticNodes = new WeakMap();
    this.staticByStruct.clear();
  }

  /** Drop every cached result (e.g. after assets changed on disk). */
  clear(opts: { demote?: boolean } = {}): void {
    this.staticRoot = null;
    this.staticNodes = new WeakMap();
    this.staticByStruct.clear();
    // converted wire values (points, models, average colors) can be large: dropped with everything else
    this.convertCache.clear();
    this.dropAllLive(); // histories hold pictures too (and after a content change they are stale)
    this.freeReplaced();
    for (const entry of this.cache.values()) {
      if (opts.demote && this.demote(entry)) continue;
      this.releaseEntry(entry);
    }
    this.cache.clear();
    this.cacheBytes = 0;
    this.layerRefs.clear(); // already empty after the releases above; cleared with the byte count so the two cannot drift
    this.reads.clear();
    clearPointsRuns(this.gpu.device); // kept particle simulations hold the card's memory too
    clearLiveDepth(this.gpu); // and so do Live Depth's kept pictures
    if (!opts.demote) this.nodeStates.clear();
    // Pixels in the RAM tier (and the weightless analysis results) stay valid when the cache is only cleared to save memory, not when content changed.
    if (!opts.demote) {
      this.dropCold();
      this.lite.clear();
    }
  }

  private dropCold(): void {
    if (this.cold) for (const [key, meta] of this.coldIndex) meta.slots.forEach((_, i) => this.cold!.delete(`${key}#${i}`));
    this.coldIndex.clear();
  }

  /* ------------------------------ RAM tier (cold) ------------------------------ */

  private coldEligible(entry: Entry): { textures: GPUTexture[]; slots: { width: number; height: number }[] } | null {
    if (!this.cold || entry.tv || entry.renderMs < Math.max(this.coldMinMs, (entry.bytes / 1048576) * this.promoteMsPerMB * 1.5)) return null;
    const textures: GPUTexture[] = [];
    const slots: { width: number; height: number }[] = [];
    for (const v of Object.values(entry.outputs)) {
      if (v === null || !isTextured(v)) continue;
      if ((v as ImageValue).layers || (v as ImageValue).spots) return null; // layers do not go to the RAM tier: the same graph must give the same pictures under any memory pressure
      if (v.texture.format !== 'rgba8unorm') return null; // intermediates in rgba16float are not worth the readback
      if (!textures.includes(v.texture)) {
        textures.push(v.texture);
        slots.push({ width: v.texture.width, height: v.texture.height });
      }
    }
    return textures.length > 0 && textures.length <= 3 ? { textures, slots } : null;
  }

  /**
   * An entry that is about to be evicted but was expensive to make: read its pixels back into the RAM tier (asynchronously, off
   * the evaluation path) and release the GPU copy afterwards. Returns true when the readback now owns the entry's textures.
   */
  private demote(entry: Entry): boolean {
    const store = this.cold;
    const plan = this.coldEligible(entry);
    if (!store || !plan || this.playbackKeys.has(entry.key)) return false;
    const known = this.coldIndex.get(entry.key);
    if (known && store.has(`${entry.key}#0`)) {
      known.lastUsed = this.tick; // already in the RAM tier from an earlier demotion
      return false;
    }
    if (this.demoteInFlight >= 2) {
      this.coldCounters.skippedDemote++;
      return false;
    }
    this.demoteInFlight++;
    const key = entry.key;
    const outputs: ColdMeta['outputs'] = {};
    for (const [port, v] of Object.entries(entry.outputs)) {
      if (v === null) outputs[port] = { t: 'null' };
      else if (isTextured(v)) outputs[port] = { t: 'tex', kind: (v as { kind: 'image' | 'mask' }).kind, unit: (v as ImageValue).unit, slot: plan.textures.indexOf(v.texture) };
      else outputs[port] = { t: 'value', v };
    }
    for (const t of plan.textures) this.gpu.retain(t); // the readback owns them until it has finished
    this.releaseEntry(entry);
    void (async () => {
      try {
        let ok = true;
        for (let i = 0; i < plan.textures.length && ok; i++) {
          const t = plan.textures[i];
          const raw = await this.gpu.readRaw({ texture: t, width: t.width, height: t.height });
          ok = await store.put(`${key}#${i}`, { data: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), width: t.width, height: t.height });
        }
        if (ok) {
          this.coldIndex.set(key, { node: entry.node, renderMs: entry.renderMs, bytes: entry.bytes, lastUsed: this.tick, outputs, slots: plan.slots });
          this.coldCounters.demoted++;
          while (this.coldIndex.size > 2000) {
            const oldest = this.coldIndex.keys().next().value as string;
            this.coldIndex.get(oldest)!.slots.forEach((_, i) => store.delete(`${oldest}#${i}`));
            this.coldIndex.delete(oldest);
          }
        } else plan.textures.forEach((_, i) => store.delete(`${key}#${i}`));
      } catch {
        /* the readback is an optimisation only */
      } finally {
        for (const t of plan.textures) this.gpu.release(t);
        this.demoteInFlight--;
      }
    })();
    return true;
  }

  /** Bring a demoted result back onto the GPU. Null when it is not in the RAM tier (or was evicted from it). */
  private async promote(key: string, node: string): Promise<NodeResult | null> {
    const meta = this.coldIndex.get(key);
    const store = this.cold;
    if (!meta || !store) return null;
    const started = performance.now();
    const pixels: { data: Uint8Array; width: number; height: number }[] = [];
    for (let i = 0; i < meta.slots.length; i++) {
      const p = await store.get(`${key}#${i}`);
      if (!p) {
        this.coldIndex.delete(key);
        meta.slots.forEach((_, j) => store.delete(`${key}#${j}`));
        this.coldCounters.lost++;
        this.coldCounters.misses++;
        return null;
      }
      pixels.push(p);
    }
    const outputs: Record<string, Value | null> = {};
    const retained = new Set<GPUTexture>();
    this.gpu.begin('promote');
    try {
      const uploaded = pixels.map((p) => this.gpu.upload(p.data, p.width, p.height, 1, false).texture);
      for (const [port, o] of Object.entries(meta.outputs)) {
        if (o.t === 'null') outputs[port] = null;
        else if (o.t === 'value') outputs[port] = o.v;
        else {
          const slot = meta.slots[o.slot];
          outputs[port] = { kind: o.kind, texture: uploaded[o.slot], width: slot.width, height: slot.height, unit: o.unit } as ImageValue;
        }
      }
      for (const t of uploaded) {
        if (!retained.has(t)) {
          retained.add(t);
          this.gpu.retain(t);
        }
      }
    } finally {
      this.gpu.end();
    }
    this.replaceEntry(key);
    this.cache.set(key, { key, node: meta.node || node, tv: false, outputs, bytes: meta.bytes, lastUsed: this.tick, renderMs: meta.renderMs });
    this.cacheBytes += meta.bytes;
    meta.lastUsed = this.tick;
    const ms = performance.now() - started;
    this.promoteMsPerMB = this.promoteMsPerMB * 0.8 + (ms / Math.max(0.25, meta.bytes / 1048576)) * 0.2;
    this.coldCounters.promoted++;
    this.coldCounters.promoteMs += ms;
    this.coldCounters.savedMs += meta.renderMs;
    return { key, outputs, tv: false };
  }

  /** A color as a flat picture the size of the canvas: exactly what Solid Color draws with nothing wired into "Size from". Call inside a GPU scope. */
  private flatPicture(color: number[], scope: Scope): ImageValue {
    return this.gpu.pass({
      label: 'color-picture',
      format: scope.format, // follows the evaluation, like Solid Color does
      size: scope.canvas,
      uniforms: { c: [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0, color[3] ?? 1] },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f { return premul(u.c); }`,
    });
  }

  /**
   * `lite`: the caller only reads outputs that are not textures (regions, numbers), so a weightless LiteEntry is as good as a full
   * result and the node's inputs need not be evaluated at all.
   */
  private evalNode(id: string, scope: Scope, lite = false, part?: 'slot'): Promise<NodeResult | null> {
    const memoKey = `${id}@${scope.frame}${lite ? '~' : ''}${part ? '|slot' : ''}${this.shiftTag(id, scope, part)}`;
    const existing = scope.memo.get(memoKey);
    if (existing) return existing;
    const known = this.staticNodes.get(scope.graph);
    const sKey = scope.staticNew && !part ? `${id}|${scope.item}/${scope.itemCount}|${scope.quality}|${scope.canvas.width}x${scope.canvas.height}|${scope.fullCanvas.width}x${scope.fullCanvas.height}|${scope.proxy}|${lite ? 1 : 0}` : '';
    if (sKey) {
      let hitKey = known?.get(sKey) ?? '';
      let entry = hitKey ? this.cache.get(hitKey) : undefined;
      // another document object (an edit, a stamped live source): the same node structure found its result before
      if (entry === undefined && this.structMemo && this.staticByStruct.size && !this.staticOptional(scope, id) && !hasProcessNodes(scope.graph, this.registry)) {
        const structKey = `${this.structSig(id, scope, new Set(), false, scope.sigMemo)}|${sKey}`;
        hitKey = this.staticByStruct.get(structKey) ?? '';
        entry = hitKey ? this.cache.get(hitKey) : undefined;
        if (entry && !entry.tv) {
          this.staticByStruct.delete(structKey); // most recently used last
          this.staticByStruct.set(structKey, hitKey);
        }
      }
      if (entry && !entry.tv) {
        entry.lastUsed = this.tick;
        this.staticNodeHits++;
        this.frontier.add(entry.key);
        const res = this.stamped(id, this.heldResult(id, scope, { key: entry.key, outputs: entry.outputs, tv: false }, lite, part));
        if (this.liveWanted.size) this.liveRecord(this.liveKeyOf(id, scope, lite, part), scope, res, id, lite, part);
        const hit = Promise.resolve<NodeResult | null>(res);
        scope.memo.set(memoKey, hit);
        return hit;
      }
    }
    const promise = this.evalNodeInner(id, scope, lite, part).then(
      (made) => {
        const held = made && this.heldResult(id, scope, made, lite, part);
        const r = held && this.stamped(id, held);
        if (sKey && r && !r.tv && this.cache.has(r.key) && !this.staticOptional(scope, id)) scope.staticNew!.push([sKey, r.key, `${this.structSig(id, scope, new Set(), false, scope.sigMemo)}|${sKey}`]);
        // a node somebody looks back into: this frame's result goes into its history (rendered just now or found in the cache)
        if (r && this.liveWanted.size) this.liveRecord(this.liveKeyOf(id, scope, lite, part), scope, r, id, lite, part);
        return r;
      },
      (err) => {
        scope.errors.set(id, err instanceof Error ? err.message : String(err));
        return null;
      },
    );
    scope.memo.set(memoKey, promise);
    return promise;
  }

  /** Model values with `ModelPart.from` filled in, per node that hands them out (the same object again, so what is keyed on it holds). */
  private readonly fromStamps = new WeakMap<ModelValue | MaterialValue, Map<string, ModelValue | MaterialValue>>();

  /**
   * `outputs` with its materials and the parts of its models that no node has claimed yet marked as made by node `id` (ModelPart.from,
   * MaterialValue.from). Done on the way out
   * of the cache, not on the way in: two nodes with the same settings and inputs share one cache entry.
   */
  private stampedOutputs(id: string, outputs: Record<string, Value | null>): Record<string, Value | null> {
    let out = outputs;
    for (const port in outputs) {
      const v = outputs[port];
      const kind = v && typeof v === 'object' ? (v as { kind?: string }).kind : undefined;
      if (kind !== 'model' && kind !== 'material') continue;
      const value = v as ModelValue | MaterialValue;
      if (value.kind === 'model' ? value.parts.every((q) => q.from !== undefined) : value.from !== undefined) continue;
      let by = this.fromStamps.get(value);
      if (!by) this.fromStamps.set(value, (by = new Map()));
      let made = by.get(id);
      if (!made) by.set(id, (made = value.kind === 'model' ? { ...value, parts: value.parts.map((q) => (q.from !== undefined ? q : { ...q, from: id })) } : { ...value, from: id }));
      if (out === outputs) out = { ...outputs };
      out[port] = made;
    }
    return out;
  }

  private stamped(id: string, result: NodeResult): NodeResult {
    const outputs = this.stampedOutputs(id, result.outputs);
    return outputs === result.outputs ? result : { ...result, outputs };
  }

  /** Memo key part: one frame of a shared clock scope can stand for different live moments. Only for what depends on a live source. */
  private shiftTag(id: string, scope: Scope, part?: 'slot'): string {
    return (scope.clockShift || scope.fresh) && this.dependsOnLive(id, scope, part) ? `${scope.clockShift ? `^${scope.clockShift}` : ''}${scope.fresh ? '!' : ''}` : '';
  }

  /** True when the scope is at the present of its own clock (not a time-shifted look): only then is live history read and written. */
  private atPresent(scope: Scope): boolean {
    return Math.round(scope.frame - (scope.clockShift ?? 0)) === this.rootFrame;
  }

  /** Nodes with optional outputs (and process nodes) are never taken by the per-node fast path: what they produce depends on the evaluation's target / their process state. */
  private staticOptional(scope: Scope, id: string): boolean {
    const def = defOf(this.registry, scope.nodes.get(id));
    return !def || !!def.optionalOutputs?.length || !!def.skippableOutputs?.length || !!activeProcess(def, scope.nodes.get(id)?.params) || hasSlotOutputs(def);
  }

  /** Key of a node's CPU-only results: everything that decides them (structure upstream, frame and live moment, item, quality), no evaluation needed. */
  private liteKeyOf(id: string, scope: Scope): string {
    return `${this.structSig(id, scope, new Set(), false, scope.sigMemo)}|${scope.frame}|${scope.item}/${scope.itemCount}|${scope.quality}${this.soundTag(id, scope)}`;
  }

  private liteCapable(def: AnyNodeDef): boolean {
    return def.cpu === true && Object.values(def.outputs as Record<string, { type: string }>).some((o) => !isTextureSocket(o.type));
  }

  /** 'slot' when the port is a slot output (its value comes from the node's early part), else undefined. */
  private partOfPort(scope: Scope, node: string, port: string): 'slot' | undefined {
    return defOf(this.registry, scope.nodes.get(node))?.outputs[port]?.slot ? 'slot' : undefined;
  }

  private async evalNodeInner(id: string, scope: Scope, lite = false, part?: 'slot'): Promise<NodeResult | null> {
    const node = scope.nodes.get(id);
    if (!node) return null;
    const def = defOf(this.registry, node);
    if (!def) {
      scope.errors.set(id, `Unknown node type "${node.type}" (missing plugin?)`);
      return null;
    }
    if (!def.render) return null; // stream-domain only node: nothing to do per frame
    // A node on an illegal loop is not evaluated (it would wait for its own result): the error is its whole result, its consumers see "input failed".
    if (graphIndex(scope.graph, this.registry).cycle.has(id)) throw new Error('Cycle in graph');
    if (this.shouldAbort?.(scope.quality)) throw new Error('Rendering is paused');
    const stackKey = `${id}@${scope.frame}${part ? '|slot' : ''}`;
    if (scope.stack.has(stackKey)) throw new Error('Cycle in graph');
    scope.stack.add(stackKey);

    try {
      // Process mode: where this node's process stands is part of every key below. Nodes without `process` skip all of it.
      const pstat = activeProcess(def, node.params) && !node.bypass ? this.processStatusFor(node, def, scope) : null;
      const psig = pstat ? `|p:${pstat.key}` : '';

      // 0. Analysis nodes: a weightless result for this frame may exist already; then nothing upstream needs to run.
      let liteKey = '';
      if (!node.bypass && !part && this.liteCapable(def)) {
        liteKey = this.liteKeyOf(id, scope) + psig;
        const hit = lite ? this.lite.get(liteKey) : undefined;
        if (hit) {
          hit.lastUsed = this.tick;
          return { key: `lite:${liteKey}`, outputs: hit.outputs, tv: true };
        }
      }

      // 1. Gather inputs (sockets and param sockets) from upstream.
      const gidx = graphIndex(scope.graph, this.registry);
      // The early part (slot outputs) does not see the afterSlot inputs: their wires are not read, not keyed, not pulled.
      const edges = part ? (scope.inbound.get(id) ?? []).filter((e) => !gidx.afterIn.has(e)) : (scope.inbound.get(id) ?? []);
      const delayedIn = gidx.delayed;
      const inputs: Record<string, Value | Value[] | null> = {};
      const sigs: string[] = [];
      const wiredParams: Record<string, Value> = {};
      const colorMaps: Record<string, ImageValue> = {};
      const numberMaps: Record<string, ImageValue> = {};
      let tvIn = false;
      let playbackIn = false;
      const tvPorts = new Set<string>();
      const lazyWired = new Set<string>();
      const newest: Record<string, Value | null> = {};
      for (const [name, idef] of Object.entries(def.inputs as Record<string, { type: string; multi?: boolean }>)) {
        inputs[name] = idef.multi && !(part && (idef as { afterSlot?: true }).afterSlot) ? [] : null;
      }
      // `sizedBy`: the wire that gives the frame is read before the wires it sizes.
      const sizer = Object.values(def.inputs as Record<string, { sizedBy?: string }>).find((i) => i.sizedBy)?.sizedBy;
      for (const edge of sizer ? [...edges].sort((a, b) => Number(b.to.port === sizer) - Number(a.to.port === sizer)) : edges) {
        const lazyDef = def.inputs[edge.to.port] as { lazy?: boolean; freezeLive?: boolean | ((params: Record<string, unknown>) => boolean) } | undefined;
        if (lazyDef?.lazy) {
          // Not evaluated here. Identity = structure of everything upstream, so edits invalidate but frames do not.
          sigs.push(`${edge.to.port}=lazy:${this.structSig(edge.from.node, scope, new Set(), false, variantMemo(scope, false, typeof lazyDef.freezeLive === 'function' ? lazyDef.freezeLive(node.params) : lazyDef.freezeLive === true, false), undefined, typeof lazyDef.freezeLive === 'function' ? lazyDef.freezeLive(node.params) : lazyDef.freezeLive === true)}:${edge.from.port}:${scope.item}:${scope.proxy}`);
          lazyWired.add(edge.to.port);
          continue;
        }
        const upDef = defOf(this.registry, scope.nodes.get(edge.from.node));
        const fromType = upDef?.outputs[edge.from.port]?.type;
        // A SOUND wire carries nothing the picture side can read (sound is made in the audio engine; a picture node reads its numbers through
        // `Host.signal`, by time). So the node upstream is NOT rendered for it: a Media In whose Sound alone feeds a Scope must not decode a
        // video picture each time the Scope is drawn (once per past frame for a time-shifted pull: Infinite Zoom drew 17 per picture).
        // The wire still counts in the node's identity (structure and settings upstream), and it makes the node time-dependent like any
        // moving source (what it reads through `Host.signal` changes with time).
        if (fromType === 'audio' && (def.inputs as Record<string, { type?: string }>)[edge.to.port]?.type === 'audio') {
          sigs.push(`${edge.to.port}=sound:${this.structSig(edge.from.node, scope, new Set(), false, scope.sigMemo)}:${edge.from.port}:${scope.item}:${scope.proxy}`);
          tvIn = true;
          tvPorts.add(edge.to.port);
          continue;
        }
        // `sizedByFirst`: the wires after the first one see the first picture's size as the frame.
        const sizedIn = def.inputs[edge.to.port] as { multi?: boolean; sizedByFirst?: boolean; sizedBy?: string } | undefined;
        let evalScope = scope;
        if (sizedIn?.multi && sizedIn.sizedByFirst) {
          const first = ((sizedIn.sizedBy ? inputs[sizedIn.sizedBy] : null) ?? (inputs[edge.to.port] as Value[]).find((x) => x !== null)) as { width?: number; height?: number; unit?: number } | undefined;
          if (first && typeof first.width === 'number' && typeof first.height === 'number') evalScope = this.scopeSized(scope, first.width, first.height, first.unit ?? scope.canvas.unit);
        }
        // A wire out of a delayed output carries the source's value from frame - 1 (nothing at frame 0). A preview that is already
        // DELAY_CAP frames deep into such steps stops there (the node sees nothing and starts fresh), so a cold start never spirals;
        // an export ('final') goes back as far as needed, so it stays exact.
        let up: NodeResult | null;
        if (delayedIn.has(edge)) {
          // With the project's Loop on, frame 0 follows the LAST frame (the seam closes); the chain of steps is bounded by the node itself
          // (Feedback stops at its Memory, `RenderCtx.delayDepth`) and, as a safety net, by one trip round the loop.
          const project = scope.graph.project;
          const total = clockOf(project).loopFrames;
          const here = Math.round(evalScope.frame);
          const back = here - 1 < 0 && project.loop && total > 1 ? total - 1 : here - 1;
          const depth = (evalScope.delay ?? 0) + 1;
          if (back < 0 || depth > total + 1 || (evalScope.quality === 'preview' && depth > Engine.DELAY_CAP)) up = null;
          else {
            this.widenAllowance(edge.from.node, 3);
            up = await this.evalNode(edge.from.node, { ...evalScope, frame: back, seconds: back / scope.graph.project.fps, delay: depth }, !!fromType && !isTextureSocket(fromType), gidx.slot.has(edge) ? 'slot' : undefined);
          }
          tvIn = true;
          tvPorts.add(edge.to.port);
        } else up = await this.evalNode(edge.from.node, evalScope, !!fromType && !isTextureSocket(fromType), gidx.slot.has(edge) ? 'slot' : undefined);
        if (up?.tv) {
          tvIn = true;
          tvPorts.add(edge.to.port);
        }
        if (up && this.playbackKeys.has(up.key)) playbackIn = true;
        const value = up?.outputs[edge.from.port] ?? null;
        const port = edge.to.port;
        const idef = def.inputs[port];
        if (idef) {
          if (!fromType || !canConnect(fromType, idef.type)) continue;
          let v = value;
          // Different kinds: the wiring rulebook (conversions.ts) says what happens. A color into a picture input comes out as a pending
          // flat picture (made once the GPU scope is open).
          if (v && fromType !== idef.type) v = (await this.convertWired(fromType, idef.type, edge.convert, v, `${up?.key}:${edge.from.port}`, scope.canvas)) as never;
          if (idef.multi) {
            if (v !== null || (idef as { keepGaps?: true }).keepGaps) (inputs[port] as Value[]).push(v as Value);
          } else inputs[port] = v;
          sigs.push(`${port}=${valueSig(v, `${up?.key}:${edge.from.port}`)}${fromType !== idef.type ? `>${conversionWay(fromType, idef.type, edge.convert)?.id}` : ''}`);
          // A tracker's picture while its source is held back: the newest one too (`ctx.newest`), and part of the key, so it is looked at every frame.
          if ((idef as { freshLive?: true }).freshLive && this.holdNow.size && !evalScope.fresh && this.dependsOnLive(edge.from.node, scope)) {
            const nu = await this.evalNode(edge.from.node, { ...evalScope, fresh: true }, false, gidx.slot.has(edge) ? 'slot' : undefined);
            if (nu && nu.key !== up?.key) {
              let nv = nu.outputs[edge.from.port] ?? null;
              if (nv && fromType !== idef.type) nv = (await this.convertWired(fromType, idef.type, edge.convert, nv, `${nu.key}:${edge.from.port}`, scope.canvas)) as never;
              newest[port] = nv;
              sigs.push(`${port}~new=${valueSig(nv, `${nu.key}:${edge.from.port}`)}`);
            }
          }
        } else if (value !== null && (fromType === 'image' || fromType === 'mask') && numberMapPort(def, port)) {
          // a per-pixel number setting takes the picture itself; `ctx.params[port]` stays the node's own value
          numberMaps[port] = fromType === 'mask' ? ({ ...(value as MaskValue), kind: 'image' } as ImageValue) : (value as ImageValue);
          sigs.push(`${port}=num:${up?.key}:${edge.from.port}`);
        } else if (paramSocketType(def, port) && value !== null && fromType === paramSocketType(def, port)) {
          wiredParams[port] = value;
        } else if (paramSocketType(def, port) && value !== null && fromType && fromType !== paramSocketType(def, port) && conversionFor(fromType, paramSocketType(def, port)!)) {
          const ptype = paramSocketType(def, port)!;
          const way = conversionWay(fromType, ptype, edge.convert)!;
          // A per-pixel color param takes the picture itself (`readsPerPixel`); every other way, and every other param, takes the converted value.
          if (ptype === 'color' && readsPerPixel((def.params[port] as ColorParam).perPixel, way.id)) {
            colorMaps[port] = fromType === 'mask' ? ({ ...(value as MaskValue), kind: 'image' } as ImageValue) : (value as ImageValue);
            sigs.push(`${port}=map:${up?.key}:${edge.from.port}`);
          } else {
            const cv = await this.convertWired(fromType, ptype, edge.convert, value, `${up?.key}:${edge.from.port}`, scope.canvas);
            if (!isPendingColor(cv)) wiredParams[port] = cv as never;
          }
        }
      }
      // Bundled param sockets: a vector wire fills in its member params, except those that have a wire of their own (that wire wins,
      // even while it carries nothing). From here on the members are ordinary wired numbers: clamping, rounding and px follow below.
      for (const b of paramBundles(def)) {
        const vec = wiredParams[b.port];
        if (vec === undefined) continue;
        delete wiredParams[b.port];
        b.members.forEach((key, i) => {
          if (edges.some((e) => e.to.port === key)) return;
          const n = (vec as number[])[i];
          if (typeof n === 'number') wiredParams[key] = n;
          if (tvPorts.has(b.port)) tvPorts.add(key);
        });
      }

      // The Motion socket (one wire for position and rotation): fills in what no other wire decides. A wire on the single param or on a
      // vector bundle that holds the param wins over it, even while that wire carries nothing.
      const motion = paramMotion(def);
      if (motion) {
        const mv = wiredParams[motion.port] as unknown as MotionValue | undefined;
        delete wiredParams[motion.port];
        if (mv && typeof mv === 'object') {
          const taken = (key: string) => edges.some((e) => e.to.port === key || !!paramBundles(def).find((b) => b.port === e.to.port && b.members.includes(key)));
          const set = (key: string, n: unknown) => {
            if (typeof n !== 'number' || !Number.isFinite(n) || taken(key)) return;
            wiredParams[key] = n;
            if (tvPorts.has(motion.port)) tvPorts.add(key);
          };
          motion.pos.forEach((k, i) => set(k, mv.pos?.[i]));
          motion.rot.forEach((k, i) => set(k, mv.rot?.[i]));
          if (motion.scale) set(motion.scale, mv.scale);
          // A camera that travels on the Motion wire (Physics got it on its Camera input) stands in for an unwired Camera input: the node
          // renders exactly as if that camera were wired into it. The node's own Camera wire wins, even while it carries nothing.
          const cam = mv.camera;
          const camDef = (def.inputs as Record<string, { type: string; multi?: boolean }>).camera;
          if (cam && typeof cam === 'object' && cam.kind === 'camera' && camDef?.type === 'camera' && !camDef.multi && !edges.some((e) => e.to.port === 'camera')) {
            inputs.camera = cam;
            sigs.push(`camera=${valueSig(cam, '')}`);
            if (tvPorts.has(motion.port)) tvPorts.add('camera');
          }
          // The water travels the same way: a Physics node that got Water passes it on, with this body's splash, and a node that has a
          // Water input of its own (not wired) draws itself in it.
          const wat = mv.water;
          const watDef = (def.inputs as Record<string, { type: string; multi?: boolean }>).water;
          if (wat && typeof wat === 'object' && wat.kind === 'water' && watDef?.type === 'water' && !watDef.multi && !edges.some((e) => e.to.port === 'water')) {
            const v = mv.splash ? { ...wat, splash: mv.splash } : wat;
            inputs.water = v;
            sigs.push(`water=${valueSig(v, '')}`);
            if (tvPorts.has(motion.port)) tvPorts.add('water');
          }
        }
      }

      // The Visitor wire (`NodeDef.visitor`): fills in the settings and number inputs that no wire of their own decides.
      // `visitorFilled`: input port -> the number on the wire it takes, for `ctx.pull` and `ctx.inputSignature`.
      const visitorFilled = new Map<string, string>();
      const visitorEdge = def.visitor ? edges.find((e) => e.to.port === 'visitor') : undefined;
      if (def.visitor && paramVisitor(def)) {
        const vv = inputs.visitor as unknown as VisitorValue | null;
        inputs.visitor = null;
        // the wire itself is not part of the node's identity: the settings it gives are
        for (let i = sigs.length - 1; i >= 0; i--) if (sigs[i].startsWith('visitor=')) sigs.splice(i, 1);
        if (vv && vv.kind === 'visitor') {
          const taken = (key: string) => edges.some((e) => e.to.port === key || !!paramBundles(def).find((b) => b.port === e.to.port && b.members.includes(key)));
          for (const [key, from] of Object.entries(def.visitor)) {
            if (taken(key)) continue;
            const value = typeof from === 'string' ? vv.numbers[from] : from.is;
            if (value === undefined || (typeof from === 'string' && !Number.isFinite(value))) continue;
            if (key in def.inputs) {
              inputs[key] = value as never;
              sigs.push(`${key}=visitor:${String(value)}`);
              if (typeof from === 'string') visitorFilled.set(key, from);
            } else wiredParams[key] = value as Value;
            if (tvPorts.has('visitor')) tvPorts.add(key);
          }
        }
      }

      // The Projects wire (`NodeDef.projects`): the settings the list gives replace the node's own, except those with a wire of their own.
      if (def.projects) {
        const list = inputs.list as unknown as ProjectsValue | null;
        inputs.list = null;
        // like the Visitor wire: what it gives is part of the node's identity, the wire itself is not
        for (let i = sigs.length - 1; i >= 0; i--) if (sigs[i].startsWith('list=')) sigs.splice(i, 1);
        if (list && list.kind === 'projects') {
          const taken = (key: string) => edges.some((e) => e.to.port === key || !!paramBundles(def).find((b) => b.port === e.to.port && b.members.includes(key)));
          for (const [key, value] of Object.entries(def.projects(list.items))) if (value !== undefined && !taken(key)) wiredParams[key] = value as Value;
        }
      }

      // Parts (lib/part.ts): after the list, so a part wins over it; a setting's own wire still wins over both.
      let wrongPart: string | undefined;
      if ((def.inputs as Record<string, { type: string }>)[PARTS_PORT]?.type === 'part') {
        const got = (inputs[PARTS_PORT] ?? []) as unknown as PartValue[];
        inputs[PARTS_PORT] = [];
        for (let i = sigs.length - 1; i >= 0; i--) if (sigs[i].startsWith(`${PARTS_PORT}=`)) sigs.splice(i, 1);
        const merged = mergeParts(def, got);
        if (merged.wrong.length) {
          wrongPart = `A part for ${merged.wrong.map((t) => this.registry.get(t)?.title ?? t).join(' and ')} is wired into Parts: it does nothing here.`;
          sigs.push(`${PARTS_PORT}!=${merged.wrong.join()}`);
        }
        const taken = (key: string) => edges.some((e) => e.to.port === key || !!paramBundles(def).find((b) => b.port === e.to.port && b.members.includes(key)));
        for (const [key, value] of Object.entries(merged.params)) {
          if (value === undefined || taken(key)) continue;
          wiredParams[key] = value as Value;
          if (tvPorts.has(PARTS_PORT)) tvPorts.add(key);
        }
      }

      // 2. Bypass: pass the first input through to the first output of a compatible type.
      if (node.bypass) {
        const outputs: Record<string, Value | null> = {};
        // a node with slot outputs bypasses each part into its own outputs
        const outNames = Object.keys(def.outputs).filter((o) => !!def.outputs[o].slot === !!part);
        for (const [name, idef] of Object.entries(def.inputs as Record<string, { type: string; multi?: boolean }>)) {
          const out = outNames.find((o) => def.outputs[o].type === idef.type && !(o in outputs));
          const v = inputs[name];
          if (out) outputs[out] = Array.isArray(v) ? (v.find((x) => x !== null) ?? null) : v;
        }
        const bypassKey = hash(`bypass|${sortByPort(sigs).join('|')}|c${scope.canvas.width}x${scope.canvas.height}`) + (part ? '|slot' : '');
        if (!Object.values(outputs).some(isPendingColor)) return { key: bypassKey, outputs, tv: tvIn };
        // A color passed through a bypassed node as a picture: the flat picture belongs to a cache entry of its own.
        const kept = this.cache.get(bypassKey);
        if (kept) {
          kept.lastUsed = this.tick;
          return { key: bypassKey, outputs: kept.outputs, tv: kept.tv };
        }
        const held = new Set<GPUTexture>();
        this.gpu.begin(`bypass:${id}`);
        try {
          for (const [port, v] of Object.entries(outputs)) {
            if (!isPendingColor(v)) continue;
            const pic = this.flatPicture(v.pendingColor, scope);
            outputs[port] = pic;
            held.add(pic.texture);
            this.gpu.retain(pic.texture);
          }
        } finally {
          this.gpu.end();
        }
        let bypassBytes = 0;
        for (const tex of held) bypassBytes += tex.width * tex.height * (tex.format === 'rgba8unorm' ? 4 : 8);
        this.cache.set(bypassKey, { key: bypassKey, node: id, tv: tvIn, outputs, bytes: bypassBytes, lastUsed: this.tick, renderMs: 0 });
        this.cacheBytes += bypassBytes;
        // releaseEntry releases every texture of every output, so the passed-through pictures (and their layers) are retained here too
        for (const v of Object.values(outputs)) for (const tex of texturesOf(v)) if (!held.has(tex)) { held.add(tex); this.gpu.retain(tex); }
        this.holdLayers(outputs);
        return { key: bypassKey, outputs, tv: tvIn };
      }

      // 3. Required inputs missing → the node produces nothing.
      for (const [name, idef] of Object.entries(def.inputs as Record<string, { required?: boolean; multi?: boolean }>)) {
        const v = inputs[name];
        if (lazyWired.has(name) || (part && (idef as { afterSlot?: true }).afterSlot)) continue;
        if (idef.required && (v === null || (Array.isArray(v) && v.length === 0))) return { key: `empty:${id}`, outputs: {}, tv: tvIn };
      }

      // 4. Resolve params. 'px' lengths become texels of the reference image (first image/mask input, else the canvas).
      let ref: { unit: number } = scope.canvas;
      for (const name of Object.keys(def.inputs)) {
        const v = inputs[name];
        const first = Array.isArray(v) ? v.find((x) => x !== null) : v;
        if (isTextured(first)) {
          ref = first;
          break;
        }
      }
      const raw: Record<string, unknown> = {};
      const params: Record<string, unknown> = {};
      for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
        const wired = wiredParams[key];
        if (wired === undefined && p.type === 'enum' && p.rateOf !== undefined && node.params[key] !== 'second') continue;
        const perSecond = perSecondParam(p, key, node.params);
        let v: unknown;
        if (wired === undefined) v = coerceParam(p, node.params[key], perSecond);
        else if (p.type === 'palette') v = (wired as { colors: unknown }).colors;
        else if (p.type === 'vec2') v = vec2FromVector(p, wired);
        else if (p.type === 'curve') v = isCurve(wired) ? normalizeCurve(wired) : coerceParam(p, node.params[key]);
        else v = coerceParam(p, wired, perSecond);
        raw[key] = v;
        if (p.type === 'number' && p.unit === 'px') v = (v as number) * ref.unit;
        else if (p.type === 'vec2' && p.unit === 'px') v = [(v as number[])[0] * ref.unit, (v as number[])[1] * ref.unit];
        params[key] = v;
      }

      // 5. Cache lookup.
      // Outputs that are only produced when used (depth maps): which of them are wanted is part of the identity.
      const optional = def.skippableOutputs?.length ? [...(def.optionalOutputs ?? []), ...def.skippableOutputs] : (def.optionalOutputs ?? []);
      const wantedSet = new Set(optional.filter((o) => (scope.rootNode === id && scope.rootPort === o) || scope.graph.edges.some((e) => e.from.node === id && e.from.port === o)));
      const wantedSig = optional.length ? `|w${[...wantedSet].sort().join(',')}` : '';
      // `liveSlot`: the live tick belongs to the early part only (it is not a declared param, so `raw` and the main part's key never have it)
      const slotTick = part && def.liveSlot ? `|t${String(node.params.liveTick ?? '')}` : '';
      const versions = this.assetVersions(def, raw, (o) => wantedSet.has(o));
      const staticSig = hash(
        `${def.id}${versions}${slotTick}|${Object.keys(wiredParams).length ? stableStringify(def.keyParams ? def.keyParams(raw) : raw) : settingsText(node.params, undefined, false, () => stableStringify(def.keyParams ? def.keyParams(raw) : raw))}|${sortByPort(sigs).join('|')}|u${ref.unit}|c${scope.canvas.width}x${scope.canvas.height}${formatKey(scope.format)}|${scope.quality}${wantedSig}${psig}`,
      ) + (part ? '|slot' : '');
      const readsKey = `${id}|${staticSig}`;
      const known = this.reads.get(readsKey);
      const fullKey = (r: { time: boolean; item: boolean; path?: boolean; delay?: boolean; live?: boolean }) =>
        (r.live && scope.clockShift ? `%${scope.clockShift}` : '') + staticSig + (r.path ? `^${id}` : '') + (r.delay ? `~${scope.delay ?? 0}` : '') + (r.time ? `@${scope.frame}/${scope.graph.project.fps}/${scope.graph.project.duration}/${scope.graph.project.loop}${scope.graph.project.loopLength !== undefined ? `/${scope.graph.project.loopLength}` : ''}${this.soundTag(id, scope)}` : '') + (r.item ? `#${scope.item}/${scope.itemCount}` : '');
      const stateful = !part && statefulNow(def, this.projectNow(scope.graph.project));
      const ringSig = `${staticSig}#${scope.item}/${scope.itemCount}`;
      if (stateful) {
        const served = this.serveFromRing(id, ringSig, scope);
        if (served) return served;
      }
      if (known && !stateful) {
        // (a keepsState node is never served from the cache: its key has no history, so a replay would see last run's position)
        // Most recently used last: the pruning in evict() then drops what no frame asks for any more, never the static nodes in use.
        this.reads.delete(readsKey);
        this.reads.set(readsKey, known);
        const hit = this.cache.get(fullKey(known));
        if (hit) {
          hit.lastUsed = this.tick;
          return { key: hit.key, outputs: hit.outputs, tv: hit.tv };
        }
        const restored = await this.promote(fullKey(known), id);
        if (restored) return restored;
      }

      // 6. Render.
      const used = { time: false, item: false, path: false, delay: false, live: false };
      const project = scope.graph.project;
      const clock = clockOf(project);
      const totalFrames = clock.loopFrames;
      const time: TimeInfo = {
        get seconds() { used.time = true; return scope.seconds; },
        get liveSeconds() {
          used.time = true;
          if (!scope.clockShift) return scope.seconds;
          used.live = true;
          return (scope.frame - scope.clockShift) / project.fps;
        },
        get frame() { used.time = true; return Math.round(scope.frame); },
        get fps() { return project.fps; },
        get duration() { used.time = true; return project.duration; },
        get loopSeconds() { used.time = true; return clock.loopSeconds; },
        get loopFrames() { used.time = true; return clock.loopFrames; },
        // Position in the MASTER LOOP (lib/clock.ts `phaseAt`). Loop on: 0..1, wrapping. Loop off: the same, and it runs on past 1 when time
        // runs on past the end (the player's "run on" mode for live recording), so nothing jumps back and stepped randomness keeps finding new values.
        get phase() { used.time = true; return phaseAt(scope.frame, clock); },
        get loop() { used.time = true; return project.loop; },
      };
      const itemInfo = {
        get index() { used.item = true; return scope.item; },
        get count() { used.item = true; return scope.itemCount; },
      };
      const started = performance.now();
      // Time spent inside nested node renders (ctx.pull), counted once even when several pulls overlap: a node's time is its own, not its upstream's.
      let pullActive = 0;
      let pullFrom = 0;
      let pullMs = 0;
      const pulled: GPUTexture[] = [];
      let selfBase: string | null = null;
      const selfBaseOf = () =>
        (selfBase ??= `${this.structSig(id, scope, new Set(), false, variantMemo(scope, false, false, !!def.previousLoose?.(scope.nodes.get(id)?.params ?? {})), def.previousKey, false, !!def.previousLoose?.(scope.nodes.get(id)?.params ?? {}))}|u${ref.unit}|${scope.canvas.width}x${scope.canvas.height}${formatKey(scope.format)}|${scope.quality}|${scope.item}/${scope.itemCount}`);
      const self = this;
      const ctx = {
        doc: scope.root,
        inputVaries: (input: string) => tvPorts.has(input),
        part,
        previous: (opts?: { wrap?: boolean; carry?: boolean; back?: number }) => {
          if (part) throw new Error(`${def.id}: the early part (slot outputs) may not use ctx.previous: it must be a function of its inputs and time only`);
          if (!def.usesPrevious) return null;
          used.time = true;
          // frame 0 of a loop has a previous one only when the node asks (`wrap`): the last frame of the loop. `back` looks further back
          // (frame - back), wrapping around the loop the same way.
          const back = Math.max(1, Math.round(opts?.back ?? 1));
          const target = scope.frame - back;
          const before = target >= 0 ? target : opts?.wrap && project.loop && totalFrames > 1 ? ((target % totalFrames) + totalFrames) % totalFrames : -1;
          if (before < 0) return null;
          const hit = this.cache.get(this.selfIndex.get(`${selfBaseOf()}@${before}`) ?? '');
          const v = hit ? (opts?.carry ? hit.outputs.carry : Object.entries(hit.outputs).find(([k, x]) => k !== 'carry' && isTextured(x))?.[1]) : null;
          if (!hit || !v || !isTextured(v) || v.kind !== 'image') return null;
          hit.lastUsed = this.tick;
          this.gpu.retain(v.texture);
          pulled.push(v.texture);
          return v;
        },
        lastState: () => {
          if (part) throw new Error(`${def.id}: the early part (slot outputs) may not use ctx.lastState: it must be a function of its inputs and time only`);
          if (!statefulNow(def, this.projectNow(scope.graph.project))) return null;
          used.time = true;
          const e = this.stateOf(id, scope.format);
          const f = Math.round(scope.frame);
          if (!e) return null;
          if (f > e.cur.frame) return e.cur;
          if (f === e.cur.frame) return e.prev; // the same frame again: the snapshot from before it, so it is never stepped twice
          return def.keepsStateAcrossLoop && this.wrapsLoop(e.cur.frame, f, project) ? e.cur : null; // the loop came round: carry on
        },
        params,
        in: inputs,
        colorMaps,
        numberMaps,
        // A node with no picture output (masks, numbers, points...) keeps drawing in 8-bit: a mask must not silently become 16-bit and cost double.
        gpu: this.gpu.facade(scope.format && Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'image') ? scope.format : undefined),
        time,
        workMode: this.workModeNow,
        canvas: scope.canvas,
        item: itemInfo,
        host: this.host,
        quality: scope.quality,
        playing: this.playingNow,
        deadline: scope.deadline,
        // Seed base: the id the node has in its own level, so grouping a node never changes its look (docs/ENGINE.md, "Group nodes").
        nodeId: localId(id),
        get delayDepth() {
          used.delay = true;
          used.time = true;
          return scope.delay ?? 0;
        },
        get path() {
          used.path = true;
          return id;
        },
        proxy: scope.proxy,
        wants: (output: string) => (!!def.outputs[output]?.slot === !!part || !hasSlotOutputs(def)) && (!optional.includes(output) || wantedSet.has(output)),
        unitFor: (w: number, h: number) => this.unitFor(scope.graph, w, h, scope.proxy),
        canvasAt: (proxy: number) => this.scopeAt(scope, proxy).canvas,
        px: (unitPixels: number, r?: { unit: number }) => unitPixels * (r ?? ref).unit,
        wires: (input: string) => edges.filter((e) => e.to.port === input).length,
        itemsOn: (input: string, wire: number) => {
          const edge = edges.filter((e) => e.to.port === input)[wire];
          return edge ? itemsUpstream(scope.graph, this.registry, edge.from.node) : 0;
        },
        clipSeconds: (input: string, wire: number, item: number) => {
          const edge = edges.filter((e) => e.to.port === input)[wire];
          return edge ? clipSeconds(scope.graph, this.registry, edge.from.node, item, (a) => this.host.assetInfo(a)) : 0;
        },
        inputIsLive: (input: string) => {
          const edge = edges.find((e) => e.to.port === input);
          return !!edge && this.dependsOnLive(edge.from.node, scope, gidx.slot.has(edge) ? 'slot' : undefined);
        },
        inputsKey: () => (this.provisionalNotes.size ? null : `e${this.id}|${sortByPort(sigs).join('|')}|f${scope.frame}#${scope.item}`),
        inputKey: (input: string) => {
          const got = sigs.find((s) => s.startsWith(`${input}=`));
          return got ? `e${this.id}|${got}` : '';
        },
        inputSignature: (input: string, opts?: { ignoreLiveTick?: boolean }) => {
          const via = visitorFilled.has(input) ? `.${visitorFilled.get(input)}` : '';
          const edge = via ? visitorEdge : edges.find((e) => e.to.port === input);
          const skipLive = !!opts?.ignoreLiveTick;
          return edge ? `${edge.from.port}${via}:${this.structSig(edge.from.node, scope, new Set(), true, variantMemo(scope, true, skipLive, false), undefined, skipLive)}` : '';
        },
        newest: async (input: string) => {
          if (input in newest) return newest[input];
          const lazy = (def.inputs as Record<string, { lazy?: boolean }>)[input]?.lazy;
          return lazy ? (ctx.pull as (i: string, at?: { fresh: boolean }) => Promise<Value | null>)(input, this.holdNow.size ? { fresh: true } : undefined) : (inputs[input] as Value | null);
        },
        get pictureNumber() {
          return self.tick;
        },
        holdLive: (input: string, pictures: number) => {
          if (scope.quality !== 'final' && this.atPresent(scope)) this.askHold(scope, id, edges.filter((e) => e.to.port === input), pictures);
        },
        liveHeld: (input: string) => {
          if (scope.fresh || !this.heldBy.size) return 0;
          return Math.max(0, ...this.liveSourcesUp(scope, edges.filter((e) => e.to.port === input)).map((s) => this.heldBy.get(s) ?? 0));
        },
        liveStamps: (input: string) => this.liveStamps(scope, edges.filter((e) => e.to.port === input)),
        cutsUpstream: (input: string) => {
          const frames = new Set<number>();
          const seen = new Set<string>();
          const walk = (nid: string) => {
            if (seen.has(nid)) return;
            seen.add(nid);
            const n = scope.nodes.get(nid);
            const d = n && defOf(this.registry, n);
            if (!n || !d) return;
            const inbound = scope.inbound.get(nid) ?? [];
            if (d.cutFrames && !n.bypass) {
              const params = { ...Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, (s as { default?: unknown }).default])), ...n.params };
              const info = { wires: (name: string) => inbound.filter((e) => e.to.port === name).length, duration: scope.graph.project.duration, fps: scope.graph.project.fps };
              for (const f of d.cutFrames(params as never, info)) frames.add(f);
            }
            for (const e of inbound) walk(e.from.node);
          };
          for (const e of edges.filter((e) => e.to.port === input)) walk(e.from.node);
          return [...frames].sort((a, b) => a - b);
        },
        inputProcessKey: (input: string) => {
          const parts: string[] = [];
          const seen = new Set<string>();
          const walk = (nid: string) => {
            if (seen.has(nid)) return;
            seen.add(nid);
            const n = scope.nodes.get(nid);
            if (!n) return;
            const d = defOf(this.registry, n);
            if (activeProcess(d, n.params) && !n.bypass && n.type !== GROUP_TYPE) parts.push(`${nid}=${this.processStatusFor(n, d!, scope).key}`);
            for (const e of scope.inbound.get(nid) ?? []) walk(e.from.node);
          };
          for (const e of edges.filter((e) => e.to.port === input)) walk(e.from.node);
          return parts.sort().join(';');
        },
        pull: async (input: string, at?: { seconds?: number; wire?: number; item?: number; proxy?: number; fractional?: boolean; duration?: number; loop?: boolean; liveBy?: string; fresh?: boolean }) => {
          if (part && (def.inputs as Record<string, { afterSlot?: true }>)[input]?.afterSlot) throw new Error(`${def.id}: the early part (slot outputs) may not read the afterSlot input "${input}"`);
          const filled = visitorFilled.get(input);
          // this moment: the number read with the other inputs; another moment: asked of the Visitor wire itself
          if (filled && at?.seconds === undefined && at?.proxy === undefined && at?.duration === undefined && at?.loop === undefined && !at?.fresh) return inputs[input] as Value | null;
          const edge = filled ? visitorEdge : edges.filter((e) => e.to.port === input)[at?.wire ?? 0];
          if (!edge) return null;
          const upPart: 'slot' | undefined = gidx.slot.has(edge) ? 'slot' : undefined;
          // No `at` = current frame. That only makes this node time-dependent when what it pulled varies with time: a static
          // upstream gives the same picture on every frame, so a pass-through node (Cache / Bake) stays cacheable.
          // `at.proxy` = evaluate the input at another ABSOLUTE proxy factor (docs/ENGINE.md, Pending rules): same graph, canvas / unit / sources at that factor.
          const timed = at?.seconds !== undefined;
          const exact = (timed ? at!.seconds! : scope.seconds) * project.fps;
          // (no moment asked for = this one, also where it lies between two frames)
          const frame = !timed || at!.seconds === scope.seconds ? scope.frame : Math.max(0, at?.fractional ? Math.round(exact * 1000) / 1000 : Math.round(exact));
          let base = at?.proxy === undefined ? scope : this.scopeAt(scope, at.proxy);
          const ownClock = at?.duration !== undefined || at?.loop !== undefined;
          if (ownClock) {
            base = this.scopeClock(base, at!.duration ?? base.graph.project.duration, at!.loop ?? base.graph.project.loop);
            used.time = true;
          }
          // another batch item of the wired chain (`gathersItems` inputs only: everywhere else a render sees its own item)
          const otherItem = at?.item !== undefined;
          if (otherItem) {
            if (!(def.inputs as Record<string, { gathersItems?: true }>)[input]?.gathersItems) throw new Error(`${def.id}: input "${input}" does not gather batch items`);
            base = this.scopeItem(base, at!.item!, itemsUpstream(base.graph, this.registry, edge.from.node));
          }
          const fresh = !!(scope.fresh || at?.fresh);
          if (!!base.fresh !== fresh) base = { ...base, fresh };
          // `base` may be a cached proxy / clock scope made for another pull, so the shift is always set from `scope`
          const clockShift = (scope.clockShift ?? 0) + (ownClock && timed ? frame - scope.frame : 0);
          const sub: Scope = { ...base, frame, seconds: frame / project.fps, clockShift };
          const pulledType = defOf(this.registry, scope.nodes.get(edge.from.node))?.outputs[edge.from.port]?.type;
          const lite = !!pulledType && !isTextureSocket(pulledType);
          // Live history (see `liveRings`): a time-shifted pull of something that depends on a live source is answered from that node's own
          // recent results. Only while the evaluation is at its own frame (a pull made from inside another time-shifted evaluation is rare and
          // keeps the plain way), and never for a stateful node (its own ring, `serveFromRing`, answers those).
          const upDef = defOf(this.registry, scope.nodes.get(edge.from.node));
          const liveBase =
            timed &&
            !otherItem &&
            this.liveHistory &&
            !at?.fractional &&
            this.atPresent(scope) &&
            !!upDef &&
            !statefulNow(upDef, this.projectNow(base.graph.project)) &&
            !def.holdsLiveMoments;
          // a live source, or (while playing a preview) anything: what it drew a moment ago stands in for a past frame nobody drew
          const fromLive = liveBase && this.dependsOnLive(edge.from.node, scope, upPart);
          // A live source inside a clock of its own is the present, not "a moment ago": no history stands in for it
          const liveCapable = liveBase && (fromLive ? !ownClock : this.playingNow);
          const here = Math.round(scope.frame);
          const backNow = -this.frameOffset(here, frame, base.graph.project);
          const rkNow = liveCapable ? this.liveKeyOf(edge.from.node, base === scope ? scope : { ...base, frame: scope.frame, seconds: scope.seconds, clockShift: scope.clockShift }, lite, upPart) : '';
          // Not a live source, 'nearest' mode: the kept picture nearest at or before the wanted frame, if the history has one (else this pull draws it exactly)
          const keptFrame = liveCapable && !fromLive && backNow > 0 && this.playbackHistory === 'nearest' ? this.liveNearest(rkNow, frame, base.graph.project) : null;
          // 'exact' mode: the history answers only with the picture of this very frame for this very graph, else the frame is drawn and then kept
          const exactPast = !!liveCapable && !fromLive && this.playbackHistory === 'exact' && backNow > 0 && backNow < Engine.LIVE_HISTORY_MAX && frame !== scope.frame;
          // further back than a history reaches (a held moment of a node that is not flagged): the plain way, as before
          const live = liveCapable && frame !== here && frame !== scope.frame && backNow < Engine.LIVE_HISTORY_MAX && (fromLive || keptFrame !== null);
          // (a gathering node asks for a few moments of its own choosing: how far apart they are says nothing about what to keep)
          if (otherItem) this.widenAllowance(edge.from.node, 8);
          else if (frame !== scope.frame && !live && !exactPast && !(ownClock && fromLive)) this.widenAllowance(edge.from.node, Math.abs(scope.frame - frame) + 1);
          // A pull at ANOTHER frame is this node's own cost (it asked for the extra frames): evaluate it with throwaway timings so the
          // upstream nodes are not blamed for it in the Speed panel, and leave it in this node's own time. Same-frame pulls are upstream's.
          // (A history pull evaluates the node at the CURRENT frame, which is upstream's cost like any plain pull.)
          const otherFrame = timed && frame !== scope.frame && !live;
          const nowScope: Scope = base === scope ? scope : { ...base, frame: scope.frame, seconds: scope.seconds, clockShift: scope.clockShift };
          const subScope: Scope = live ? nowScope : otherFrame ? { ...sub, timings: new Map() } : sub;
          if (!otherFrame && pullActive++ === 0) pullFrom = performance.now();
          let up: NodeResult | null;
          try {
            // Playing, a node that is not a live source: its history starts from what this node was already given for the CURRENT frame
            // (found in the evaluation's memo: no extra drawing), so later pictures can be answered from it.
            if (liveCapable && !fromLive && !live && backNow > 0) {
              this.liveWant(rkNow, backNow);
              const given = nowScope.memo.get(`${edge.from.node}@${nowScope.frame}${lite ? '~' : ''}${upPart ? '|slot' : ''}${this.shiftTag(edge.from.node, nowScope, upPart)}`);
              const cur = given ? await given : null;
              if (cur) this.liveRecord(rkNow, nowScope, cur, edge.from.node, lite, upPart);
            }
            const sk = exactPast ? this.exactKey(edge.from.node, sub, upPart) : '';
            const kept = exactPast ? this.liveExact(rkNow, sk) : null;
            up = kept ?? (await this.evalNode(edge.from.node, subScope, lite, upPart));
            // only a finished, clean picture that changes with time is worth keeping (a still one is in the cache anyway)
            if (exactPast && !kept && up?.tv && !this.provisionalNotes.size && !scope.errors.size) this.liveInsert(rkNow, up, sub.frame, sk, scope.frame, base.graph.project);
            if (live && up) {
              const back = -this.frameOffset(here, frame, base.graph.project);
              // back <= 0: a pull into the future has no history to ask: it gets the current result, like a plain pull
              if (back > 0) {
                const rk = this.liveKeyOf(edge.from.node, nowScope, lite, upPart);
                const clockBy = fromLive && at?.liveBy === 'clock';
                const project = base.graph.project;
                const total = project.loop ? clockOf(project).loopSeconds : 0;
                const delay = back / project.fps;
                this.liveWant(rk, back, clockBy ? delay : 0, total);
                this.liveRecord(rk, nowScope, up, edge.from.node, lite, upPart); // it may have run before anybody asked for history
                const ring = this.liveRings.get(rk);
                // the oldest there is when the history is not that long yet: every echo shows the current picture and they part as it fills
                const e = !fromLive ? ring?.find((x) => x.frame === keptFrame) : clockBy && ring ? this.liveAtClock(ring, back, delay, total) : ring?.[Math.max(0, ring.length - 1 - back)];
                if (e) up = { key: e.key, outputs: e.outputs, tv: e.tv };
              }
            }
            // A time-shifted look at the current frame (the clamp at the start of the clip): not history yet, but it shows the node is being
            // looked into, so its pictures are kept from this very frame on and the first echoes are not missing one.
            if (liveCapable && (frame === here || frame === scope.frame) && up) {
              const rk = this.liveKeyOf(edge.from.node, nowScope, lite, upPart);
              this.liveWant(rk, 1);
              this.liveRecord(rk, nowScope, up, edge.from.node, lite, upPart);
            }
          } finally {
            if (!otherFrame && --pullActive === 0) pullMs += performance.now() - pullFrom;
            // still listed as rendered (timings' keys are "which nodes rendered"), but with none of that time
            if (otherFrame) for (const k of subScope.timings.keys()) if (!scope.timings.has(k)) scope.timings.set(k, 0);
          }
          if (up?.tv) tvPorts.add(input);
          if (!timed && up?.tv) used.time = true;
          const got = up?.outputs[edge.from.port] ?? null;
          if (filled) return ((got as unknown as VisitorValue | null)?.numbers[filled] ?? null) as never;
          const v = got;
          const wantType = (def.inputs[input as string] as { type?: SocketType } | undefined)?.type;
          if (v && pulledType && wantType && pulledType !== wantType && conversionFor(pulledType, wantType)) {
            const cv = await this.convertWired(pulledType, wantType, edge.convert, v, `${up?.key}:${edge.from.port}`, subScope.canvas);
            // A flat picture is made inside this render's GPU scope: recycled with it.
            if (isPendingColor(cv)) return this.flatPicture(cv.pendingColor, scope) as never;
            if (isTextured(cv as Value)) {
              for (const t of texturesOf(cv)) {
                this.gpu.retain(t);
                pulled.push(t);
              }
            } else {
              for (const t of texturesOf(cv)) {
                this.gpu.retain(t);
                pulled.push(t);
              }
            }
            return cv as never;
          }
          if (isTextured(v)) {
            for (const t of texturesOf(v)) {
              this.gpu.retain(t);
              pulled.push(t);
            }
          } else if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'points') {
            for (const t of texturesOf(v)) {
              this.gpu.retain(t);
              pulled.push(t);
            }
          }
          return v;
        },
      };
      let provisionalNote: string | undefined;
      (ctx as { provisional?: (note: string) => void }).provisional = (note: string) => {
        provisionalNote = note;
      };
      let playbackOnly = false;
      (ctx as { playbackOnly?: () => void }).playbackOnly = () => {
        playbackOnly = true;
      };
      let onPast = false;
      (ctx as { buildsOnPast?: (startedOver?: boolean) => void }).buildsOnPast = (startedOver) => {
        onPast = true;
        this.pastUsed = true;
        if (startedOver) this.pastStartedOver = true;
      };
      let steadyNote: string | undefined = wrongPart;
      (ctx as { note?: (text: string) => void }).note = (text: string) => {
        steadyNote = wrongPart ? `${wrongPart} ${text}` : text;
      };
      if (pstat) (ctx as { process?: ProcessView }).process = this.processView(def, pstat, scope, inputs, ctx as never);
      let outputs: Record<string, Value | null>;
      let ringPending: { sig: string; wrapped: boolean } | null = null;
      const retained = new Set<GPUTexture>();
      this.gpu.begin(`${def.id}:${id}`);
      try {
        // Colors wired into picture inputs become flat canvas-size pictures now, inside the node's own GPU scope.
        for (const name of Object.keys(inputs)) {
          const v = inputs[name];
          if (Array.isArray(v)) {
            if (v.some(isPendingColor)) inputs[name] = v.map((x) => (isPendingColor(x) ? this.flatPicture(x.pendingColor, scope) : x)) as never;
          } else if (isPendingColor(v)) inputs[name] = this.flatPicture(v.pendingColor, scope);
        }
        outputs = ((await def.render(ctx as never)) ?? {}) as Record<string, Value | null>;
        if (hasSlotOutputs(def)) {
          // each part gives only its own outputs (the early part the slot ones, the main part the others)
          outputs = Object.fromEntries(Object.entries(outputs).filter(([k]) => !!def.outputs[k]?.slot === !!part || !def.outputs[k]));
        }
        this.checkOutputs(def, outputs);
        if (stateful && outputs.state !== undefined) {
          const wrapped = !!def.keepsStateAcrossLoop && this.wrapsLoop(this.stateOf(id, scope.format)?.cur.frame ?? -1, Math.round(scope.frame), scope.graph.project);
          this.keepState(id, scope.frame, outputs.state, scope.format, wrapped);
          ringPending = { sig: ringSig, wrapped };
        }
        if (def.feedback && !part) this.feedbackRan.set(id, scope);
        if (def.onlyAffect && !part) this.applyOnlyAffect(def, inputs, outputs, params, scope.format);
        this.carryLayers(def, inputs, outputs);
        await this.gpu.checkErrors();
        if (this.measureGpu) await this.gpu.device.queue.onSubmittedWorkDone().catch(() => undefined);
        for (const v of Object.values(outputs)) {
          for (const tex of texturesOf(v)) {
            if (!retained.has(tex)) {
              retained.add(tex);
              this.gpu.retain(tex);
            }
          }
        }
      } finally {
        pulled.forEach((t) => this.gpu.release(t));
        this.gpu.end();
      }
      const renderMs = Math.max(0, performance.now() - started - pullMs);
      scope.timings.set(id, (scope.timings.get(id) ?? 0) + renderMs);

      // 7. Store.
      this.reads.set(readsKey, used);
      // a keepsState result is held under a key nothing can look up again (it also makes everything downstream miss rather than reuse old history)
      // a provisional result (see RenderCtx.provisional) is held the same way: nothing can ask for it again, and what is downstream of it misses too
      if (provisionalNote !== undefined) this.provisionalNotes.set(id, provisionalNote);
      if (steadyNote !== undefined) this.steadyNotes.set(id, steadyNote);
      else this.steadyNotes.delete(id);
      // (a picture built on what was drawn before is held the same way: the same frame drawn after other frames is another picture)
      const key = stateful ? `${fullKey(used)}!s${++this.stateRenders}` : onPast ? `${fullKey(used)}!h${++this.stateRenders}` : provisionalNote !== undefined ? `${fullKey(used)}!p${++this.stateRenders}` : fullKey(used);
      let bytes = 0;
      const layerTex = layerTexturesOf(outputs); // counted once across entries (holdLayers), not in the entry's own bytes
      for (const tex of retained) if (!layerTex.has(tex)) bytes += tex.width * tex.height * texelBytes(tex.format);
      this.replaceEntry(key);
      const tv = used.time || tvIn;
      this.cache.set(key, { key, node: id, tv, outputs, bytes, lastUsed: this.tick, renderMs });
      if (playbackOnly || playbackIn) this.playbackKeys.add(key);
      else this.playbackKeys.delete(key);
      this.cacheBytes += bytes;
      this.holdLayers(outputs);
      if (def.usesPrevious && used.time && !part) {
        const idx = `${selfBaseOf()}@${scope.frame}`;
        this.selfIndex.delete(idx);
        this.selfIndex.set(idx, key);
        if (this.selfIndex.size > Engine.SELF_INDEX_MAX) this.selfIndex.delete(this.selfIndex.keys().next().value as string);
      }
      if (liteKey && tv) {
        const cpuOnly: Record<string, Value | null> = {};
        for (const [port, v] of Object.entries(outputs)) if (!isTextured(v) && !(Array.isArray(v) && v.length && isTextured(v[0])) && texturesOf(v).length === 0) cpuOnly[port] = v;
        this.lite.set(liteKey, { node: id, outputs: cpuOnly, lastUsed: this.tick });
      }
      if (ringPending && retained.size === 0) this.ringPush(id, scope, ringPending.sig, key, outputs);
      return { key, outputs, tv };
    } finally {
      scope.stack.delete(stackKey);
    }
  }

  /** Hash of a node and everything upstream of it (types, stored params, wiring): changes only when the graph is edited. */
  private structSig(id: string, scope: Scope, seen: Set<string>, full = false, memo: Map<string, string> = new Map(), onlyParams?: string[], skipLive = false, loose = false, part?: 'slot'): string {
    // With `onlyParams` the root is a partial fingerprint: never read from or written to the shared memo (its upstream nodes are).
    // `part: 'slot'` = the node's early part (slot outputs): its own memo / `seen` entry, and the afterSlot inputs are left out of it.
    const mk = part ? `${id}|slot` : id;
    const done = onlyParams ? undefined : memo.get(mk);
    if (done) return done;
    if (seen.has(mk)) return 'cycle';
    seen.add(mk);
    const node = scope.nodes.get(id);
    if (!node) {
      seen.delete(mk);
      return 'missing';
    }
    // sorted by socket, but the order of the wires into one socket is kept (the layers of a Stack): a reordered wire is a different structure
    // a wire out of a delayed output ends the signature (the loop it closes would never end): it counts as "last frame's <that node's type>"
    // a wire out of a slot output takes the EARLY-part signature of its source (so the loop through an afterSlot input ends there)
    const sidx = graphIndex(scope.graph, this.registry);
    const delayedEdges = sidx.delayed;
    const def = defOf(this.registry, node);
    const ins = (scope.inbound.get(id) ?? [])
      .filter((e) => !part || !sidx.afterIn.has(e))
      // `onlyParams` = the key of the chain of previous frames: a wire that only changes how the kept picture is shown is not part of it
      .filter((e) => !onlyParams || !(def?.inputs as Record<string, InputDef> | undefined)?.[e.to.port]?.notInHistory)
      .map((e) => [e.to.port, `${e.to.port}<${e.from.port}${e.convert ? '>' + e.convert : ''}:${delayedEdges.has(e) ? `delayed:${scope.nodes.get(e.from.node)?.type}` : this.structSig(e.from.node, scope, seen, full, memo, undefined, skipLive, loose, sidx.slot.has(e) ? 'slot' : undefined)}`] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map((x) => x[1])
      .join(',');
    const p = scope.graph.project;
    // Media a node reads: a replaced file under the same id (different size or length) changes the signature too.
    let media = '';
    if (def && !loose) {
      for (const [key, pd] of Object.entries(def.params as Record<string, ParamDef>)) {
        const v = node.params[key];
        if (pd.type === 'assets' && Array.isArray(v)) {
          for (const a of v) {
            const info = typeof a === 'string' ? this.host.assetInfo(a) : null;
            media += info ? `|${info.width}x${info.height}x${info.duration}x${info.fps}` : '|?';
          }
        }
      }
    }
    // `full`: independent of the playback proxy, so a signature taken while playing equals one taken while paused.
    const c = full ? scope.fullCanvas : scope.canvas;
    const sig = hash(`${node.type}|${loose ? '' : settingsText(node.params, onlyParams, skipLive || (!part && !!def?.liveSlot))}${media}|${loose ? 'loose|' : ''}${node.bypass ? 1 : 0}|${ins}|${c.width}x${c.height}|${p.fps}|${p.duration}${p.loopLength !== undefined ? `~${p.loopLength}` : ''}|${p.loop}|${p.lengthMode}|${p.referenceSide}${formatKey(scope.format)}${part ? '|slot' : ''}`);
    seen.delete(mk);
    if (!onlyParams) memo.set(mk, sig);
    return sig;
  }

  /**
   * "Only affect" (lib/only-affect.ts): limit what the effect changed to some channels, a brightness range of the ORIGINAL picture and / or a
   * mask, and mix it with the original. No extra pass at all while nothing is limited.
   */
  private applyOnlyAffect(def: AnyNodeDef, inputs: Record<string, Value | Value[] | null>, outputs: Record<string, Value | null>, params: Record<string, unknown>, format?: Scope['format']): void {
    const o = readOnlyAffect(params);
    const mask = inputs.mask as MaskValue | null;
    if (onlyAffectIsOff(o, !!mask)) return;
    const outName = Object.keys(def.outputs).find((n) => def.outputs[n].type === 'image');
    const inName = def.inputs.image?.type === 'image' ? 'image' : Object.keys(def.inputs).find((i) => def.inputs[i].type === 'image');
    if (!outName || !inName) return;
    const out = outputs[outName] as ImageValue | null;
    const src = inputs[inName] as ImageValue | null;
    if (!out || !src) return;
    // An effect that returned a smaller image (Pixelate's art grid) is crisp-upscaled to the source size by the nearest
    // sampling below, and the result is stamped with the grid cell (art-grid rule, docs/ENGINE.md 28).
    const same = out.width === src.width && out.height === src.height;
    if (!same && (out.width > src.width || out.height > src.height)) return;
    const textures: Record<string, { texture: GPUTexture }> = { ta: src, tb: out };
    if (mask) textures.m = mask;
    const blended = this.gpu.pass({
      label: 'effect-mask',
      format, // the evaluation's picture format (absent = 8-bit, as before)
      size: same ? out : src,
      textures,
      uniforms: onlyAffectUniforms(o),
      wgsl: onlyAffectWgsl(!!mask),
    });
    const cell = same ? out.cell : src.height / out.height;
    outputs[outName] = cell !== undefined && cell > 1 ? { ...blended, cell } : blended;
  }

  private checkOutputs(def: AnyNodeDef, outputs: Record<string, Value | null>): void {
    for (const [name, v] of Object.entries(outputs)) {
      if (name === 'state' && def.keepsState) continue; // `state`: see NodeDef.keepsState (any plain value, never wired)
      const odef = def.outputs[name] ?? (name === 'carry' && def.usesPrevious ? { type: 'image' as const } : undefined); // `carry`: see NodeDef.usesPrevious
      if (!odef) throw new Error(`render() returned unknown output "${name}"`);
      if (v === null || v === undefined) continue;
      // plain arrays: a vector has three numbers, a colour four
      const kind = typeof v === 'number' ? 'number' : Array.isArray(v) ? (v.length === 3 ? 'vector' : 'color') : (v as { kind: string }).kind;
      // (the value of a `surface` socket is called surfaceMask)
      if (kind !== odef.type && !(kind === 'surfaceMask' && odef.type === 'surface')) throw new Error(`output "${name}" should be ${odef.type} but render() returned ${kind}`);
    }
  }

  /**
   * A new result is about to take this key. The old one may come from another node with the same settings and inputs (a duplicated layer)
   * and already be an input of a node further down, so its textures go back to the pool when the next evaluation starts, never now.
   */
  private replaceEntry(key: string): void {
    const old = this.cache.get(key);
    if (!old) return;
    this.cacheBytes -= old.bytes;
    this.replaced.push(old);
  }

  private freeReplaced(): void {
    for (const entry of this.replaced.splice(0)) this.releaseEntry(entry);
  }

  private releaseEntry(entry: Entry): void {
    const seen = new Set<GPUTexture>();
    for (const v of Object.values(entry.outputs)) {
      for (const tex of texturesOf(v)) {
        if (!seen.has(tex)) {
          seen.add(tex);
          this.gpu.release(tex);
        }
      }
    }
    this.dropLayers(entry.outputs);
  }

  /** A cache or history entry took these outputs: each layer texture's bytes join cacheBytes with the first entry that holds it. */
  private holdLayers(outputs: Record<string, unknown>): void {
    for (const t of layerTexturesOf(outputs)) {
      const n = this.layerRefs.get(t) ?? 0;
      this.layerRefs.set(t, n + 1);
      if (n === 0) this.cacheBytes += t.width * t.height * texelBytes(t.format);
    }
  }

  /** The matching release: the bytes leave cacheBytes with the last entry that held the texture. */
  private dropLayers(outputs: Record<string, unknown>): void {
    for (const t of layerTexturesOf(outputs)) {
      const n = this.layerRefs.get(t);
      if (n === undefined) continue;
      if (n <= 1) {
        this.layerRefs.delete(t);
        this.cacheBytes -= t.width * t.height * texelBytes(t.format);
      } else this.layerRefs.set(t, n - 1);
    }
  }

  /**
   * Layers travel on through a node that opted in (`layers: 'keep'`): when the main picture input has layers and the main picture output
   * has the same geometry and none of its own, the output becomes a NEW value with those layers. Never written onto what the node returned.
   * Everywhere else layers are simply absent from the output. Clickable spots (ImageValue.spots) travel the same way.
   */
  private carryLayers(def: AnyNodeDef, inputs: Record<string, Value | Value[] | null>, outputs: Record<string, Value | null>): void {
    if (def.layers !== 'keep') return;
    const ports = mainPicturePorts(def);
    if (!ports) return;
    const src = inputs[ports.input];
    const out = outputs[ports.output];
    if (!src || Array.isArray(src) || (src as { kind?: string }).kind !== 'image' || !out || (out as { kind?: string }).kind !== 'image') return;
    const { layers, spots } = src as ImageValue;
    const addLayers = !!layers && !(out as ImageValue).layers;
    const addSpots = !!spots && !(out as ImageValue).spots;
    if ((!addLayers && !addSpots) || !sameGeometry(src as ImageValue, out as ImageValue)) return;
    outputs[ports.output] = { ...(out as ImageValue), ...(addLayers ? { layers } : {}), ...(addSpots ? { spots } : {}) };
  }

  /**
   * Time-varying entries are keyed by frame and rarely used twice during playback (the player keeps the final frames itself).
   * Keep only the newest few per node, evicting the older ones at the start of the next evaluation (never mid-evaluation).
   */
  private evictTimed(): void {
    const groups = new Map<string, Entry[]>();
    for (const e of this.cache.values()) {
      if (!e.tv) continue;
      const list = groups.get(e.node);
      if (list) list.push(e);
      else groups.set(e.node, [e]);
    }
    for (const [node, list] of groups) {
      const allow = this.timedAllowance(node);
      if (list.length <= allow) continue;
      list.sort((a, b) => b.lastUsed - a.lastUsed);
      for (const e of list.slice(allow)) {
        this.cache.delete(e.key);
        this.cacheBytes -= e.bytes;
        this.releaseEntry(e);
      }
    }
  }

  private timedAllowance(node: string): number {
    const a = this.pullAllow.get(node);
    if (a && this.tick - a.tick <= 60) return a.n;
    return Engine.TIMED_KEEP;
  }

  /** A downstream node pulled `node` over `span` frames: keep that many of its recent frames. */
  private widenAllowance(node: string, span: number): void {
    const want = Math.min(Engine.TIMED_KEEP_MAX, Math.max(Engine.TIMED_KEEP, span + 1));
    const cur = this.pullAllow.get(node);
    const keep = cur && this.tick - cur.tick <= 60 ? Math.max(cur.n, want) : want;
    this.pullAllow.set(node, { n: keep, tick: this.tick });
  }

  /** Feedback nodes rendered during the running evaluation, with the scope they ran in. */
  private feedbackRan = new Map<string, Scope>();
  /** Cache keys of playback stand-ins (`RenderCtx.playbackOnly`) and of everything drawn from one: dropped by the next ask that is not playback. */
  private playbackKeys = new Set<string>();

  private dropPlaybackResults(): void {
    for (const key of this.playbackKeys) {
      const entry = this.cache.get(key);
      if (!entry) continue;
      this.releaseEntry(entry);
      this.cacheBytes -= entry.bytes;
      this.cache.delete(key);
    }
    this.playbackKeys.clear();
    this.staticRoot = null;
    this.staticNodes = new WeakMap();
    this.staticByStruct.clear();
  }

  /** The frame the running evaluation was asked for: feedback nodes rendered at any other frame (Echo, time offset) are not captured. */
  private rootFrame = 0;
  /** This evaluation is a preview picture of playback (`EvalRequest.playing`). */
  private playingNow = false;

  /**
   * After a frame: for each feedback node that rendered in it, read the value on its (otherwise ignored) input at this frame and keep it as the
   * node's state, tagged with the frame. The next frame's `lastState()` then hands it back; the same frame again replaces it, so nothing advances twice.
   */
  private async captureFeedback(scope: Scope): Promise<void> {
    const ran = [...this.feedbackRan];
    this.feedbackRan.clear();
    for (const [id, sc] of ran) {
      if (Math.round(sc.frame) !== this.rootFrame) continue; // a time-shifted sub-scope: keeping its state would reset the node
      let value: Value | null = null;
      const edge = (graphIndex(sc.graph, this.registry).feedbackIn.get(id) ?? [])[0];
      const def = defOf(this.registry, sc.nodes.get(id));
      if (edge) {
        const up = await this.evalNode(edge.from.node, sc, true, this.partOfPort(sc, edge.from.node, edge.from.port));
        if (!up) continue; // error / abort / paused: the previous value survives
        const fromType = defOf(this.registry, sc.nodes.get(edge.from.node))?.outputs[edge.from.port]?.type;
        const want = def?.inputs.value?.type;
        if (fromType && want && canConnect(fromType, want)) value = up?.outputs[edge.from.port] ?? null;
      }
      this.keepState(id, sc.frame, value, sc.format);
    }
  }

  /** What a node kept, if it kept it in this picture format. A state made in another format (High precision switched, or another project on this engine) counts as absent: only that node starts over. */
  private stateOf(id: string, format: Scope['format']) {
    const e = this.nodeStates.get(id);
    return e && e.format === format ? e : undefined;
  }

  /**
   * A read-only copy of what a `keepsState` node last kept (null when it has kept nothing, or is not stateful in this project). For saving
   * (`NodeDef.persistState`) and for plugin overlays that draw live positions. Never steps or evaluates anything.
   */
  lastStateOf(id: string): unknown {
    const e = this.nodeStates.get(id);
    if (!e || e.cur.state === undefined || e.cur.state === null) return null;
    try {
      return structuredClone(e.cur.state);
    } catch {
      return null;
    }
  }

  /** Store what a `keepsState` node's result at `frame` kept (see RenderCtx.lastState): later frame = new latest, same frame = replaced, earlier = start over. */
  private keepState(id: string, frame: number, state: unknown, format: Scope['format'], wrapped = false): void {
    const f = Math.round(frame);
    const e = this.stateOf(id, format);
    const next = { frame: f, state };
    if (e && f === e.cur.frame) e.cur = next;
    else if (e && (f > e.cur.frame || wrapped)) this.nodeStates.set(id, { cur: next, prev: e.cur, format });
    else {
      this.nodeStates.set(id, { cur: next, prev: null, format });
      this.stateRing.delete(id); // started over: the old results belong to a run that is gone
    }
  }

  /** The loop came round: `to` is a few frames past the seam after `from` (the last frame or so), not a scrub back. */
  private wrapsLoop(from: number, to: number, project: GraphDoc['project']): boolean {
    if (!project.loop || to >= from) return false;
    const total = clockOf(project).loopFrames;
    const forward = (((to - from) % total) + total) % total;
    return forward <= Math.max(3, Math.ceil(total * 0.1));
  }

  /** Signed distance from `from` to `to` in frames, the short way round when the project loops. */
  private frameOffset(from: number, to: number, project: GraphDoc['project']): number {
    return frameDistance(from, to, clockOf(project));
  }

  private ringPush(id: string, scope: Scope, sig: string, key: string, outputs: Record<string, Value | null>): void {
    const f = Math.round(scope.frame);
    const ring = this.stateRing.get(id) ?? [];
    const at = ring.findIndex((r) => r.frame === f);
    if (at >= 0) ring.splice(at, 1);
    ring.push({ frame: f, sig, key, outputs });
    while (ring.length > Engine.STATE_RING) ring.shift();
    this.stateRing.set(id, ring);
  }

  /**
   * A stateful node asked for a frame EARLIER than its latest stepped one by a time-shifted pull (not the frame being evaluated): answer with
   * the nearest kept result at or before it (the oldest if none is), and leave its state alone. The frame being evaluated itself always renders.
   */
  private serveFromRing(id: string, sig: string, scope: Scope): { key: string; outputs: Record<string, Value | null>; tv: boolean } | null {
    const ring = this.stateRing.get(id);
    const e = this.stateOf(id, scope.format);
    if (!ring?.length || !e || Math.round(scope.frame) === this.rootFrame) return null;
    const project = scope.graph.project;
    const f = Math.round(scope.frame);
    const off = this.frameOffset(e.cur.frame, f, project);
    if (off >= 0) return null;
    let best: (typeof ring)[number] | null = null;
    let bestOff = -Infinity;
    let oldest: (typeof ring)[number] | null = null;
    let oldestOff = Infinity;
    for (const r of ring) {
      if (r.sig !== sig) continue;
      const ro = this.frameOffset(e.cur.frame, r.frame, project);
      if (ro <= off && ro > bestOff) (best = r), (bestOff = ro);
      if (ro < oldestOff) (oldest = r), (oldestOff = ro);
    }
    const hit = best ?? oldest;
    return hit ? { key: hit.key, outputs: hit.outputs, tv: true } : null;
  }

  /* ------------------------------------------------------------------------------------------------------------------------------ */
  /* Live history                                                                                                                   */
  /* ------------------------------------------------------------------------------------------------------------------------------ */

  /** True when the node, or anything wired into it (not through a delayed wire: that one only looks at the past), has a live source's `liveTick`. */
  private dependsOnLive(id: string, scope: Scope, part?: 'slot'): boolean {
    let memo = liveMemos.get(scope.nodes);
    if (!memo) liveMemos.set(scope.nodes, (memo = new Map()));
    const gi = graphIndex(scope.graph, this.registry);
    const delayed = gi.delayed;
    const visiting = new Set<string>();
    // the early part of a node with slot outputs is its own entry (it does not read the afterSlot inputs)
    const walk = (nid: string, pt?: 'slot'): boolean => {
      const mk = pt ? `${nid}|slot` : nid;
      const known = memo!.get(mk);
      if (known !== undefined) return known;
      if (visiting.has(mk)) return false;
      const n = scope.nodes.get(nid);
      if (!n) return false;
      visiting.add(mk);
      let r: boolean = 'liveTick' in n.params && !(!pt && defOf(this.registry, n)?.liveSlot);
      if (!r) for (const e of scope.inbound.get(nid) ?? []) if (!delayed.has(e) && !(pt && gi.afterIn.has(e)) && walk(e.from.node, gi.slot.has(e) ? 'slot' : undefined)) { r = true; break; }
      visiting.delete(mk);
      memo!.set(mk, r);
      return r;
    };
    return walk(id, part);
  }

  /**
   * Which history a result belongs to: the node and everything that changes what it looks like (size, quality, batch item, project clock).
   * Not the document: every live frame is a new document object, and an edit simply ages the old pictures out.
   */
  private liveKeyOf(id: string, scope: Scope, lite: boolean, part?: 'slot'): string {
    const p = scope.graph.project;
    return `${id}${part ? '|slot' : ''}|${scope.item}/${scope.itemCount}|${scope.quality}|${scope.proxy}|${scope.canvas.width}x${scope.canvas.height}|${p.fps}/${p.duration}/${p.loop}${p.loopLength !== undefined ? `/${p.loopLength}` : ''}${formatKey(scope.format)}${lite ? '~' : ''}${scope.fresh && this.dependsOnLive(id, scope, part) ? '!' : ''}`;
  }

  /* ---- Holding a live source back for the trackers wired to it (docs/ENGINE.md, "Held live pictures") ---- */

  /** Per live source: who wants it how many pictures behind, and in which evaluation they last said so. */
  private holdAsks = new Map<string, Map<string, { n: number; tick: number }>>();
  /** Per live source: the hold of the running evaluation (asks take effect from the next one). */
  private holdNow = new Map<string, number>();
  /** Per live source: how far behind its answer really is in this evaluation (less than asked while the ring fills). */
  private heldBy = new Map<string, number>();
  /** Per held live source: the stamp of the picture it answered with in this evaluation. */
  private heldStamp = new Map<string, string>();
  /** Hold rings that took their picture of an evaluation already. */
  private holdSeen = new Map<string, number>();
  /** An ask not repeated for this many evaluations is forgotten. */
  static readonly HOLD_FORGET = 30;

  private dueHolds(quality: 'preview' | 'final', graph: GraphDoc, node: string): void {
    this.holdNow.clear();
    this.heldBy.clear();
    this.heldStamp.clear();
    // Only a drawing that runs one of the askers is held: a thumbnail of the camera alone shows the newest, and takes no place among the kept pictures.
    let drawn: Set<string> | undefined;
    const runs = (asker: string) => {
      drawn ??= upstream(graph, node.split(PATH_SEP)[0]).add(node.split(PATH_SEP)[0]);
      return drawn.has(asker.split(PATH_SEP)[0]);
    };
    for (const [source, asks] of this.holdAsks) {
      for (const [asker, a] of asks) {
        if (this.tick - a.tick > Engine.HOLD_FORGET) asks.delete(asker);
        else if (quality !== 'final' && runs(asker)) this.holdNow.set(source, Math.max(a.n, this.holdNow.get(source) ?? 0));
      }
      if (!asks.size) this.holdAsks.delete(source);
    }
  }

  /** The live source nodes wired (not through a delayed wire) into these wires. */
  private liveSourcesUp(scope: Scope, wires: Edge[]): string[] {
    const delayed = graphIndex(scope.graph, this.registry).delayed;
    const found: string[] = [];
    const seen = new Set<string>();
    const walk = (e: Edge) => {
      const id = e.from.node;
      if (delayed.has(e) || seen.has(id)) return;
      seen.add(id);
      const n = scope.nodes.get(id);
      if (!n) return;
      if ('liveTick' in n.params) found.push(id);
      for (const up of scope.inbound.get(id) ?? []) walk(up);
    };
    wires.forEach(walk);
    return found;
  }

  private askHold(scope: Scope, asker: string, wires: Edge[], pictures: number): void {
    for (const source of this.liveSourcesUp(scope, wires)) {
      let asks = this.holdAsks.get(source);
      if (pictures > 0) {
        if (!asks) this.holdAsks.set(source, (asks = new Map()));
        asks.set(asker, { n: Math.round(pictures), tick: this.tick });
      } else asks?.delete(asker);
    }
  }

  private liveStamps(scope: Scope, wires: Edge[]): { newest: string; shown: string; view: string } | undefined {
    // the source held furthest back says which picture is shown (all live sources of one evaluation carry the same stamp)
    const sources = this.liveSourcesUp(scope, wires).sort((a, b) => (this.heldBy.get(b) ?? 0) - (this.heldBy.get(a) ?? 0));
    const newest = sources.length ? String(scope.nodes.get(sources[0])!.params.liveTick ?? '') : '';
    if (!newest) return undefined;
    const shown = scope.fresh ? newest : (this.heldStamp.get(sources[0]) ?? newest);
    return { newest, shown, view: `${scope.quality}|${scope.proxy}|${scope.canvas.width}x${scope.canvas.height}|${scope.item}` };
  }

  /**
   * What a node answers with: a held live source hands out the picture of `holdNow` pictures ago (the oldest kept while the ring fills), the
   * newest one in a `fresh` scope. Everything else (and every source while nothing is asked) is answered as it is.
   */
  private heldResult(id: string, scope: Scope, r: NodeResult, lite: boolean, part?: 'slot'): NodeResult {
    if (!this.holdNow.size) return r;
    const hold = this.holdNow.get(id);
    if (!hold) {
      // a node between a held source and a tracker: keep its newest results long enough to be the held ones later (no second drawing;
      // twice the hold, since the held ones used meanwhile are younger by use than the one needed next)
      if (scope.fresh && this.dependsOnLive(id, scope, part)) this.widenAllowance(id, 2 * Math.max(...this.holdNow.values()));
      return r;
    }
    if (scope.quality === 'final' || !this.atPresent(scope)) return r;
    // (an unstamped drawing, e.g. a one-off look from a panel, is not a picture of the live playback)
    if (scope.nodes.get(id)?.params.liveTick === '') return r;
    const rk = `hold:${this.liveKeyOf(id, scope.fresh ? { ...scope, fresh: false } : scope, lite, part)}`;
    this.liveWant(rk, hold);
    if (this.holdSeen.get(rk) !== this.tick) {
      this.holdSeen.set(rk, this.tick);
      this.liveRecord(rk, scope, r, id, lite, part);
    }
    // (tv: a held answer is another one every frame, whatever the source read)
    if (scope.fresh) return { ...r, tv: true };
    const ring = this.liveRings.get(rk);
    if (!ring?.length) return r;
    const at = Math.max(0, ring.length - 1 - hold);
    this.heldBy.set(id, ring.length - 1 - at);
    this.heldStamp.set(id, ring[at].stamp ?? '');
    return { key: ring[at].key, outputs: ring[at].outputs, tv: true };
  }

  /** Frame of the kept result nearest at or before `frame` in this history (the short way round a loop), or null when none is kept. */
  private liveNearest(rk: string, frame: number, project: GraphDoc['project']): number | null {
    const ring = this.liveRings.get(rk);
    if (!ring?.length) return null;
    let best: number | null = null;
    let bestD = Infinity;
    for (const e of ring) {
      const d = this.frameOffset(e.frame, frame, project); // >= 0: the entry is at or before
      if (d >= 0 && d < bestD) (best = e.frame), (bestD = d);
    }
    return best;
  }

  /** Someone pulls `back` frames into the past of this history: keep that many (this evaluation and the one before decide). */
  private liveWant(rk: string, back: number, span = 0, loop = 0): void {
    const depth = Math.min(Engine.LIVE_HISTORY_MAX - 1, back);
    const w = this.liveWanted.get(rk);
    if (!w) this.liveWanted.set(rk, { depth, prevDepth: 0, tick: this.tick, span, prevSpan: 0, loop });
    else if (w.tick !== this.tick) {
      w.prevDepth = w.depth;
      w.depth = depth;
      w.prevSpan = w.span;
      w.span = span;
      w.loop = loop;
      w.tick = this.tick;
    } else {
      w.depth = Math.max(w.depth, depth);
      w.span = Math.max(w.span, span);
      if (span) w.loop = loop;
    }
  }

  /** Seconds from `then` to `now` of project time (the short way round: round the loop of `loop` seconds, 0 = no loop). */
  private static liveAge(now: number, then: number, loop: number): number {
    return loop ? (((now - then) % loop) + loop) % loop : now - then;
  }

  /**
   * The 'clock' way back: the newest kept picture recorded at least `delay` seconds ago, else the oldest there is. While the project clock stands
   * still (a paused player with a running camera) there are no seconds to measure, so pictures are counted instead.
   */
  private liveAtClock<T extends { time: number }>(ring: T[], back: number, delay: number, loop: number): T | undefined {
    if (ring.length > 1 && ring[ring.length - 1].time === ring[ring.length - 2].time) return ring[Math.max(0, ring.length - 1 - back)];
    for (let i = ring.length - 1; i >= 0; i--) if (Engine.liveAge(this.rootSeconds, ring[i].time, loop) >= delay - 1e-6) return ring[i];
    return ring[0];
  }

  /** Entries (counted from the newest) a 'clock' look-back of `span` seconds needs kept: every younger one, and the one at or before it. */
  private liveClockKeep(ring: { time: number }[], span: number, loop: number): number {
    const n = ring.length;
    if (!span || n < 2 || ring[n - 1].time === ring[n - 2].time) return 0;
    const now = ring[n - 1].time;
    let keep = 1;
    while (keep < n && Engine.liveAge(now, ring[n - keep].time, loop) < span) keep++;
    return keep;
  }

  /**
   * What a history entry of something that is not live must match to be served again in 'exact' mode: everything upstream as it is now
   * (types, settings, wiring, media), where the processes upstream stand, which outputs are wanted, and the frame. Computed without
   * evaluating anything. The history it is looked up in (`liveKeyOf`) already tells size, quality, batch item and project clock apart.
   */
  private exactKey(id: string, scope: Scope, part?: 'slot'): string {
    const def = defOf(this.registry, scope.nodes.get(id));
    const wanted = def?.optionalOutputs?.length || def?.skippableOutputs?.length ? scope.graph.edges.filter((e) => e.from.node === id).map((e) => e.from.port).sort().join(',') : '';
    let processes = '';
    if (hasProcessNodes(scope.graph, this.registry)) {
      const seen = new Set<string>();
      const walk = (nid: string) => {
        if (seen.has(nid)) return;
        seen.add(nid);
        const n = scope.nodes.get(nid);
        if (!n) return;
        const d = defOf(this.registry, n);
        if (activeProcess(d, n.params) && !n.bypass && n.type !== GROUP_TYPE) processes += `|${nid}=${this.processStatusFor(n, d!, scope).key}`;
        for (const e of scope.inbound.get(nid) ?? []) walk(e.from.node);
      };
      walk(id);
    }
    return `${this.structSig(id, scope, new Set(), false, scope.sigMemo, undefined, false, false, part)}@${Math.round(scope.frame)}${this.soundTag(id, scope)}|${wanted}${processes}`;
  }

  private liveExact(rk: string, sk: string): NodeResult | null {
    const ring = this.liveRings.get(rk);
    for (let i = (ring?.length ?? 0) - 1; i >= 0; i--) if (ring![i].sk === sk) return { key: ring![i].key, outputs: ring![i].outputs, tv: ring![i].tv };
    return null;
  }

  /** Add this evaluation's result to the node's history (only for histories somebody looks into, and only at the frame being evaluated). */
  private liveRecord(rk: string, scope: Scope, r: NodeResult, id: string, lite: boolean, part?: 'slot'): void {
    if (!this.liveWanted.has(rk) || !this.atPresent(scope)) return;
    const ring = this.liveRings.get(rk) ?? [];
    // the same frame again (a thumbnail, a second viewer in one tick): not a new moment
    if (ring.length && ring[ring.length - 1].key === r.key) return;
    // A jump back in time (not the loop coming round) starts the history over: what is kept came from later frames, and something between
    // the live source and the node asking may depend on project time, so those pictures would be wrong for this frame.
    const frame = Math.round(scope.frame);
    if (ring.length && ring[ring.length - 1].frame > frame && !this.wrapsLoop(ring[ring.length - 1].frame, frame, scope.graph.project)) {
      for (const e of ring) this.dropLiveEntry(e, true);
      ring.length = 0;
    }
    const sk = this.playbackHistory === 'exact' && !this.provisionalNotes.size && !scope.errors.size && !this.dependsOnLive(id, scope, part) ? this.exactKey(id, scope, part) : undefined;
    // the same frame drawn again after an edit: the old picture would only take a place in the history
    if (sk && ring.length && ring[ring.length - 1].frame === frame) this.dropLiveEntry(ring.pop()!, true);
    ring.push(this.holdLive(r, frame, sk, scope.nodes.get(id)?.params.liveTick));
    this.liveRings.set(rk, ring);
  }

  /** A picture of a PAST frame, drawn to be looked at ('exact' mode): put where its age belongs (the history is ordered oldest first). */
  private liveInsert(rk: string, r: NodeResult, at: number, sk: string, now: number, project: GraphDoc['project']): void {
    if (!this.liveWanted.has(rk)) return;
    const ring = this.liveRings.get(rk) ?? [];
    const total = project.loop ? clockOf(project).loopFrames : 0;
    const age = (f: number) => (total ? (((Math.round(now) - f) % total) + total) % total : Math.round(now) - f);
    const frame = Math.round(at);
    const same = ring.findIndex((e) => e.frame === frame);
    if (same >= 0) this.dropLiveEntry(ring.splice(same, 1)[0], true);
    const before = ring.findIndex((e) => age(e.frame) < age(frame));
    ring.splice(before < 0 ? ring.length : before, 0, this.holdLive(r, frame, sk));
    this.liveRings.set(rk, ring);
  }

  /** A history entry for this result: its textures retained and its bytes counted (`dropLiveEntry` undoes both). */
  private holdLive(r: NodeResult, frame: number, sk?: string, tick?: unknown) {
    const textures = new Set<GPUTexture>();
    for (const v of Object.values(r.outputs)) for (const tex of texturesOf(v)) textures.add(tex);
    let bytes = 0;
    const layerTex = layerTexturesOf(r.outputs);
    for (const tex of textures) {
      this.gpu.retain(tex);
      if (!layerTex.has(tex)) bytes += tex.width * tex.height * texelBytes(tex.format);
    }
    // layers count toward this history's share too (not toward cacheBytes here: holdLayers adds them once across all holders)
    let layerBytes = 0;
    for (const tex of layerTex) layerBytes += tex.width * tex.height * texelBytes(tex.format);
    this.liveBytes += bytes + layerBytes;
    this.cacheBytes += bytes;
    this.holdLayers(r.outputs);
    return { key: r.key, frame, outputs: r.outputs, tv: !!r.tv, bytes, layerBytes, textures: [...textures], sk, time: this.rootSeconds, stamp: tick === undefined ? undefined : String(tick) };
  }

  private dropLiveEntry(e: { bytes: number; layerBytes?: number; textures: GPUTexture[]; outputs?: Record<string, Value | null> }, release: boolean): void {
    this.liveBytes -= e.bytes + (e.layerBytes ?? 0);
    this.cacheBytes -= e.bytes;
    if (e.outputs) this.dropLayers(e.outputs);
    if (release) for (const tex of e.textures) this.gpu.release(tex);
  }

  /** Forget every live history. `release: false` after a device loss (the textures are gone with the device). */
  private dropAllLive(release = true): void {
    for (const ring of this.liveRings.values()) for (const e of ring) this.dropLiveEntry(e, release);
    this.liveRings.clear();
    this.liveWanted.clear();
    this.holdAsks.clear();
    this.holdNow.clear();
    this.heldBy.clear();
    this.holdSeen.clear();
    this.liveBytes = 0;
  }

  /** Between evaluations (nothing is being drawn from them): forget histories nobody looks into, cut the rest to the depth asked, keep within the memory share. */
  private trimLive(): void {
    if (!this.liveRings.size && !this.liveWanted.size) return;
    for (const [rk, w] of this.liveWanted) {
      const ring = this.liveRings.get(rk);
      if (this.tick - w.tick > 60) {
        for (const e of ring ?? []) this.dropLiveEntry(e, true);
        this.liveRings.delete(rk);
        this.liveWanted.delete(rk);
        this.holdSeen.delete(rk);
        continue;
      }
      const keep = Math.min(Engine.LIVE_HISTORY_MAX, Math.max(Math.max(w.depth, w.prevDepth) + 1, ring ? this.liveClockKeep(ring, Math.max(w.span, w.prevSpan), w.loop) : 0));
      while (ring && ring.length > keep) this.dropLiveEntry(ring.shift()!, true);
    }
    const limit = this.cacheBudget * Engine.LIVE_HISTORY_SHARE;
    while (this.liveBytes > limit) {
      let worst: { bytes: number; textures: GPUTexture[] }[] | null = null;
      let worstBytes = 0;
      for (const ring of this.liveRings.values()) {
        const b = ring.reduce((n, e) => n + e.bytes, 0);
        if (ring.length && b > worstBytes) (worst = ring), (worstBytes = b);
      }
      if (!worst) break;
      this.dropLiveEntry(worst.shift()!, true);
    }
  }

  /** Forget everything the `keepsState` nodes remember (the Game page's Stop button): every car starts from its start again. */
  resetState(): void {
    this.nodeStates.clear();
    this.stateRing.clear();
    this.dropAllLive();
  }

  /** Drop every cached result without touching the GPU: used after a device loss, when all textures are already invalid. */
  forgetAll(): void {
    this.cacheGen = this.gpuGen();
    this.staticRoot = null;
    this.staticNodes = new WeakMap();
    this.staticByStruct.clear();
    this.cache.clear();
    this.replaced = [];
    this.cacheBytes = 0;
    this.layerRefs.clear();
    this.reads.clear();
    this.lite.clear();
    this.selfIndex.clear();
    this.pullAllow.clear();
    this.nodeStates.clear();
    this.stateRing.clear();
    this.dropAllLive(false);
    this.cacheBytes = 0;
    this.layerRefs.clear();
    forgetPointsRuns(this.gpu.device);
    this.dropCold(); // the key space is gone with the cache
  }

  /** Results dropped for room although the last evaluation used them: they are drawn again (the memory governor watches this). */
  workingDrops = 0;

  /** Bytes of texture memory held by cached node results. */
  get cachedBytes(): number {
    return this.cacheBytes;
  }

  /**
   * Eviction, run only between evaluations so nothing in use is ever freed. What goes first is what is cheapest to get back per byte
   * it frees: value = render time x (a time-keyed entry is rarely asked for again, the player keeps the finished frames) / (1 + age),
   * divided by its size. An expensive static result (a heavy generator everything downstream uses) therefore outlives cheap or
   * per-frame ones. The entries the previous evaluation used (the picture on screen and everything it was made from) are not
   * candidates in the first pass; they are only touched when nothing else gets the cache under its hard budget.
   * RAM spill (`demote`) is tried before an expensive entry is dropped.
   */
  private evict(): void {
    if (this.lite.size > Engine.LITE_MAX) {
      const byAge = [...this.lite.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      for (const [k] of byAge.slice(0, Math.ceil(Engine.LITE_MAX * 0.25))) this.lite.delete(k);
    }
    if (this.reads.size > 20000) {
      // Oldest first (insertion order, refreshed on use): never forgets what static nodes in use need.
      let drop = 5000;
      for (const k of this.reads.keys()) {
        if (drop-- <= 0) break;
        this.reads.delete(k);
      }
    }
    if (this.cacheBytes <= this.cacheBudget && this.cache.size < 4000) return;
    const value = (e: Entry): number => ((e.renderMs + 0.5) * (e.tv ? 0.25 : 1)) / (1 + (this.tick - e.lastUsed) / 8) / (e.bytes / 1048576 + 0.1);
    const entries = [...this.cache.values()].sort((a, b) => value(a) - value(b) || a.lastUsed - b.lastUsed);
    const working = this.tick - 1;
    const drop = (entry: Entry) => {
      this.cache.delete(entry.key);
      this.cacheBytes -= entry.bytes;
      if (!this.demote(entry)) this.releaseEntry(entry);
    };
    const kept = (entry: Entry) => this.frontier.has(entry.key) || entry.key === this.staticRoot?.entry;
    for (const entry of entries) {
      if (this.cacheBytes <= this.cacheBudget * 0.7 && this.cache.size < 3000) break;
      if (entry.lastUsed >= working || kept(entry)) continue;
      drop(entry);
    }
    if (this.cacheBytes > this.cacheBudget || this.cache.size >= 4000) {
      // still too much: the edge of the last evaluation goes last (and only when even that alone is over the budget)
      for (const pass of [false, true]) {
        for (const entry of entries) {
          if (this.cacheBytes <= this.cacheBudget * 0.7 && this.cache.size < 3000) break;
          if (this.cache.get(entry.key) !== entry || (!pass && kept(entry))) continue;
          if (!entry.tv && (entry.lastUsed >= working || kept(entry))) this.workingDrops++;
          drop(entry);
        }
      }
    }
  }
}

/** Order input signatures by port name only, keeping wire order within a port (layer order of multi inputs matters). */
function sortByPort(sigs: string[]): string[] {
  const port = (s: string) => s.slice(0, s.indexOf('='));
  return [...sigs].sort((a, b) => (port(a) < port(b) ? -1 : port(a) > port(b) ? 1 : 0));
}
