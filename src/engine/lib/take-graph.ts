/**
 * "Record the source, apply the effects afterwards": the graph side of it, pure.
 *
 * A phone cannot run a heavy effect chain at the full frame rate, so a recording of what the viewer shows stutters. Recording the
 * camera itself costs almost nothing, so the Recorder can record every live picture that feeds it as a raw clip, and when the user
 * stops, the same graph is rendered again offline with each live input replaced by a Media In that plays its raw clip. Every frame
 * is then rendered at the project time it was seen at, however long a frame takes.
 *
 *  - `findLiveInputs`: the live picture nodes (Camera In, Phone Camera, Stream In) that feed a Recorder, inside groups too.
 *  - `findMotionInputs`: the motion nodes (Phone Motion, AR Camera) that feed it and read live sensors.
 *  - `buildTakeGraph`: the copy to render. The user's document is never changed.
 *  - `buildForkGraph`: a copy to go on working in, with the raw clips in place of the live inputs.
 *  - `recorderFeeds`: the nodes that feed a Recorder's picture.
 *  - `takeFrameTime`: project time of a frame of the take (the clock the player used while recording).
 *  - `soundPlan`: which sound goes into the clip.
 */
import { upstream } from '../graph';
import { validLoopLength } from './clock';
import { flattenGraph, GROUP_TYPE, nodeAtPath, PATH_SEP } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { isLivePictureType, type LivePictureType } from './live-source';

type Params = Record<string, unknown>;

/** Name of the Output a take is rendered through: what the exporter calls the job in its messages. */
export const TAKE_OUTPUT_LABEL = 'Recorder take';

/** More live pictures than this are not recorded side by side: every one is a video encoder running at once. */
export const MAX_TAKE_SOURCES = 4;

export interface LiveInput {
  /** Path id of the node as the user sees it (`group/node`; a node inside a Repeat is one node, whatever the pass). */
  id: string;
  type: LivePictureType;
  /** Its params as the engine sees them (values shown on a group already written in), without the definition's defaults. */
  params: Params;
}

/** A path id without the pass markers of Repeat groups: the node as the user sees it. */
const logicalId = (flatId: string): string =>
  flatId
    .split(PATH_SEP)
    .filter((p) => !p.startsWith('~'))
    .join(PATH_SEP);

/** The plain graph and the id the Recorder has in it, or null when the Recorder is not there. */
function flatRecorder(graph: GraphDoc, recorderId: string): { flat: GraphDoc; id: string } | null {
  const view = flattenGraph(graph);
  const id = view.alias.get(recorderId) ?? recorderId;
  return view.graph.nodes.some((n) => n.id === id) ? { flat: view.graph, id } : null;
}

/** Ids of everything that feeds the PICTURE input of the Recorder (a camera that only gives it sound is not a picture source). */
function pictureUpstream(flat: GraphDoc, recorderId: string): Set<string> {
  const seen = new Set<string>();
  for (const e of flat.edges) if (e.to.node === recorderId && e.to.port === 'image') for (const id of upstream(flat, e.from.node)) seen.add(id);
  return seen;
}

/** Path ids, as the user sees them, of everything that feeds the picture of Recorder `recorderId`. */
export function recorderFeeds(graph: GraphDoc, recorderId: string): Set<string> {
  const at = flatRecorder(graph, recorderId);
  return new Set(at ? [...pictureUpstream(at.flat, at.id)].map(logicalId) : []);
}

/** The live picture nodes that feed Recorder `recorderId` (a path id), in document order. Bypassed ones give no picture and are left out. */
export function findLiveInputs(graph: GraphDoc, recorderId: string): LiveInput[] {
  const at = flatRecorder(graph, recorderId);
  if (!at) return [];
  const up = pictureUpstream(at.flat, at.id);
  const out = new Map<string, LiveInput>();
  for (const n of at.flat.nodes) {
    if (!up.has(n.id) || n.bypass || !isLivePictureType(n.type)) continue;
    const id = logicalId(n.id);
    if (!out.has(id)) out.set(id, { id, type: n.type, params: n.params });
  }
  return [...out.values()];
}

export interface MotionInput {
  id: string;
  type: 'phone-motion' | 'ar-camera';
  params: Params;
}

/** Motion nodes that feed the Recorder and follow live sensors (one that already plays a recorded take needs nothing). */
export function findMotionInputs(graph: GraphDoc, recorderId: string): MotionInput[] {
  const at = flatRecorder(graph, recorderId);
  if (!at) return [];
  const up = pictureUpstream(at.flat, at.id);
  const out = new Map<string, MotionInput>();
  for (const n of at.flat.nodes) {
    if (!up.has(n.id) || n.bypass || (n.type !== 'phone-motion' && n.type !== 'ar-camera')) continue;
    if (n.params.source === 'recorded' && n.params.take) continue;
    const id = logicalId(n.id);
    if (!out.has(id)) out.set(id, { id, type: n.type, params: n.params });
  }
  return [...out.values()];
}

/** Which sound a recording carries: the one wired into the Recorder, else the mix that is playing, or none. */
export function soundPlan(wanted: boolean, wired: boolean): 'none' | 'wired' | 'mix' {
  return !wanted ? 'none' : wired ? 'wired' : 'mix';
}

/* ----------------------------------------------- the clock ----------------------------------------------- */

/**
 * Project time of frame `frame` of a take, the way the player counted while it was recorded. `loopFrames` = the project length in
 * frames when the project was looping (the clock wraps there), null when time ran on. `pass` counts the wraps.
 */
export function takeFrameTime(frame: number, fps: number, loopFrames: number | null): { seconds: number; pass: number } {
  const f = Math.max(0, Math.floor(frame));
  if (!loopFrames || loopFrames < 1) return { seconds: f / fps, pass: 0 };
  return { seconds: (f % loopFrames) / fps, pass: Math.floor(f / loopFrames) };
}

/* ----------------------------------------------- the copy ------------------------------------------------ */

export interface TakeClip {
  /** The live node it replaces (`LiveInput.id`). */
  id: string;
  /** The raw clip in Media. */
  assetId: string;
  /** Take time (seconds since the clock started) at which the clip's first frame was taken; a clip that started late is positive. */
  startsAt: number;
}

export interface TakeGraphOptions {
  /** 'run': time ran on, so the copy has Loop off like the player had. 'loop': the project settings stay. */
  time: 'run' | 'loop';
  /** Seconds of take time already behind the start of this pass of a looping project (pass * project length); 0 otherwise. */
  passStart?: number;
  /** Params of the Output node that is added to render from (frame, codec...). */
  output: Params;
  /** Motion takes recorded with the picture, by motion node id. */
  motion?: ReadonlyMap<string, unknown>;
}

/** Params of the Media In that stands in for a live node: the whole clip once, at its own size and speed, silent. */
export function clipParams(clip: TakeClip, passStart = 0): Params {
  return {
    assets: [clip.assetId],
    trim: [0, 1],
    fps: 0,
    // the live node gives the camera's own size, so effects measured in pixels see the same picture
    fullRes: true,
    loopVideo: false,
    // Media In shows clip time = project time + offset. The clip's frame 0 belongs at take time `startsAt`.
    offset: passStart - clip.startsAt,
    volume: 0,
    mute: true,
  };
}

/** Change the node with path id `id` (at any depth of groups) and the wires of its level. Returns the same document when it is not there. */
function editAtPath(graph: GraphDoc, id: string, fn: (node: NodeInstance, edges: Edge[]) => { node: NodeInstance; edges: Edge[] }): GraphDoc {
  const parts = id.split(PATH_SEP);
  const level = (nodes: NodeInstance[], edges: Edge[], depth: number): { nodes: NodeInstance[]; edges: Edge[] } | null => {
    const i = nodes.findIndex((n) => n.id === parts[depth]);
    if (i < 0) return null;
    if (depth === parts.length - 1) {
      const r = fn(nodes[i], edges);
      return { nodes: nodes.map((n, k) => (k === i ? r.node : n)), edges: r.edges };
    }
    const g = nodes[i];
    if (g.type !== GROUP_TYPE || !Array.isArray(g.params.nodes)) return null;
    const inner = level(g.params.nodes as NodeInstance[], Array.isArray(g.params.edges) ? (g.params.edges as Edge[]) : [], depth + 1);
    if (!inner) return null;
    return { nodes: nodes.map((n, k) => (k === i ? { ...g, params: { ...g.params, nodes: inner.nodes, edges: inner.edges } } : n)), edges };
  };
  const top = level(graph.nodes, graph.edges, 0);
  return top ? { ...graph, nodes: top.nodes, edges: top.edges } : graph;
}

/** The Media In that takes the place of a live node: same id, place and frame, so what is wired to its picture stays wired. */
function clipNode(node: NodeInstance, clip: TakeClip, passStart: number, label: string | undefined = node.label): NodeInstance {
  return { id: node.id, type: 'media-in', x: node.x, y: node.y, params: clipParams(clip, passStart), ...(label ? { label } : {}), ...(node.frame ? { frame: node.frame } : {}) };
}

/** Motion nodes play the take recorded with the picture. */
function withMotion(graph: GraphDoc, motion: ReadonlyMap<string, unknown> | undefined): GraphDoc {
  let g = graph;
  for (const [id, take] of motion ?? []) {
    g = editAtPath(g, id, (node, edges) => ({ node: { ...node, params: { ...node.params, take, source: 'recorded', takeSmoothing: 0, loopTake: false } }, edges }));
  }
  return g;
}

/** `base`, or `base-2`, `base-3`... : the first that is not taken. */
function freeId(taken: readonly { id: string }[], base: string): string {
  let id = base;
  for (let i = 2; taken.some((x) => x.id === id); i++) id = `${base}-${i}`;
  return id;
}

/**
 * The copy of `graph` to render a take from: every recorded live node is a Media In playing its raw clip (same id, so everything
 * wired to its picture stays wired; wires from its other sockets go, the recorded sound is the sound), motion nodes play the take
 * recorded with it, and an Output node renders the picture that flows through the Recorder. Null when the Recorder is gone.
 *
 * The project length is NOT changed to the take's length: effects that count in "times per project" (anything animated from the
 * loop position) would stretch. The exporter is told how many frames to render and the time of each instead (`takeFrameTime`).
 */
export function buildTakeGraph(graph: GraphDoc, recorderId: string, clips: readonly TakeClip[], o: TakeGraphOptions): { graph: GraphDoc; outputId: string } | null {
  let g = graph;
  for (const clip of clips) {
    g = editAtPath(g, clip.id, (node, edges) => ({
      node: clipNode(node, clip, o.passStart ?? 0),
      edges: edges.filter((e) => e.from.node !== node.id || e.from.port === 'image'),
    }));
  }
  g = withMotion(g, o.motion);
  if (o.time === 'run' && g.project.loop) g = { ...g, project: { ...g.project, loop: false } };
  // The exporter renders Output nodes of the top level. A Recorder inside a group is reached by rendering the plain (ungrouped) form.
  let recorder = recorderId;
  if (recorderId.includes(PATH_SEP)) {
    const at = flatRecorder(g, recorderId);
    if (!at) return null;
    g = at.flat;
    recorder = at.id;
  }
  const node = g.nodes.find((n) => n.id === recorder);
  if (!node) return null;
  const outputId = freeId(g.nodes, 'take-out');
  return {
    graph: {
      ...g,
      nodes: [...g.nodes, { id: outputId, type: 'image-out', x: node.x + 260, y: node.y, label: TAKE_OUTPUT_LABEL, params: { ...o.output, enabled: true, kind: 'video' } }],
      edges: [...g.edges, { id: `${outputId}-wire`, from: { node: recorder, port: 'image' }, to: { node: outputId, port: 'image' } }],
    },
    outputId,
  };
}

/* --------------------------------------------- the copy to work in --------------------------------------- */

export interface ForkOptions {
  /** How time went while recording (see `TakeGraphOptions.time`). */
  time: 'run' | 'loop';
  /** Length of the take in seconds: the length of the new project. */
  seconds: number;
  /** The live node (`TakeClip.id`) whose raw clip carries the recorded sound, or null when the take has none. */
  soundId: string | null;
  motion?: ReadonlyMap<string, unknown>;
  /** Params of a picture Output, added after the Recorder when the project has none, so that Export has something to make. */
  output?: Params;
}

/** The settings of a new Audio Output (the node's defaults). */
const AUDIO_OUT_PARAMS: Params = { enabled: true, gain: 0, soundFormat: 'wav32f', limiter: true, ceiling: -1 };

/**
 * A copy of the project to go on working in after a recording: every recorded live node is a Media In with its raw clip, and the
 * project is as long as the take. The loop length stays what it was, so effects that count per loop do not stretch.
 *
 * The first raw clip holds the sound as it was heard, so that is the one sound of the copy: the Audio Output (and the Recorder's
 * Sound input, when it was wired) get exactly one wire from it, and what listened to a microphone or to the camera listens to it
 * (a microphone nothing listens to any more is left out).
 * Anything else stays as it was, wired or not. Null when the Recorder or every recorded node is gone.
 */
export function buildForkGraph(graph: GraphDoc, recorderId: string, clips: readonly TakeClip[], o: ForkOptions): GraphDoc | null {
  const present = clips.filter((c) => nodeAtPath(graph, c.id));
  if (!nodeAtPath(graph, recorderId) || !present.length) return null;
  const soundClip = clips.find((c) => c.id === o.soundId) ?? null;
  const inPlace = !!soundClip && !soundClip.id.includes(PATH_SEP) && present.includes(soundClip);
  const soundId = soundClip ? (inPlace ? soundClip.id : freeId(graph.nodes, 'take-sound')) : null;
  const fromSound = soundId ? { node: soundId, port: 'audio' } : null;
  const isSoundPort = (port: string) => port === 'audio' || port === 'tap';

  let g = graph;
  for (const clip of present) {
    const nested = clip.id.includes(PATH_SEP);
    g = editAtPath(g, clip.id, (node, edges) => {
      let heard = false;
      const kept = edges.flatMap((e): Edge[] => {
        if (e.to.node === node.id) return [];
        if (e.from.node !== node.id || !isSoundPort(e.from.port)) return [e];
        if (!fromSound) return [];
        if (!nested) return [{ ...e, from: fromSound }];
        // inside a group a wire cannot come from the top level: it can only stay on the clip that has the sound
        if (clip !== soundClip) return [];
        heard = true;
        return [{ ...e, from: { node: node.id, port: 'audio' } }];
      });
      const made = clipNode(node, clip, 0, node.label || 'Recorded camera');
      return { node: heard ? { ...made, params: { ...made.params, mute: false } } : made, edges: kept };
    });
  }
  g = withMotion(g, o.motion);

  const project = { ...g.project, duration: o.seconds, loopLength: validLoopLength(g.project.loopLength) ?? g.project.duration };
  if (Math.abs(project.loopLength - o.seconds) < 1e-9) delete (project as { loopLength?: number }).loopLength; // absent = the same as the length
  delete project.loops; // the take plays once
  if (o.time === 'run') project.loop = false;

  let nodes = g.nodes;
  let edges = g.edges;
  const recorder = nodes.find((n) => n.id === recorderId);
  const at = recorder ?? nodes[0];
  const wire = (from: { node: string; port: string }, to: { node: string; port: string }) => {
    edges = [...edges, { id: freeId(edges, `take-${to.node}-${to.port}`), from, to }];
  };

  if (soundClip && soundId && fromSound) {
    if (inPlace) nodes = nodes.map((n) => (n.id === soundId ? { ...n, params: { ...n.params, mute: false } } : n));
    else nodes = [...nodes, { id: soundId, type: 'media-in', x: at.x - 300, y: at.y + 220, label: 'Recorded sound', params: { ...clipParams(soundClip), mute: false } }];
    const mics = new Set(nodes.filter((n) => n.type === 'microphone').map((n) => n.id));
    edges = edges.map((e) => (mics.has(e.from.node) && isSoundPort(e.from.port) ? { ...e, from: fromSound } : e));

    // One Audio Output plays it: with two, the same sound would be added to itself.
    const outputs = nodes.filter((n) => n.type === 'audio-out');
    const wired = (id: string) => graph.edges.some((e) => e.to.node === id && e.to.port === 'audio');
    const usable = outputs.filter((n) => !n.bypass && n.params.enabled !== false);
    let main = usable.find((n) => wired(n.id)) ?? usable[0] ?? outputs[0];
    if (!main) {
      main = { id: freeId(nodes, 'take-audio-out'), type: 'audio-out', x: at.x + 260, y: at.y + 220, params: { ...AUDIO_OUT_PARAMS } };
      nodes = [...nodes, main];
    }
    const recorderWired = !!recorder && wired(recorder.id);
    const replaced = new Set([...outputs.map((n) => n.id), ...(recorderWired ? [recorder!.id] : [])]);
    edges = edges.filter((e) => !(e.to.port === 'audio' && replaced.has(e.to.node)));
    wire(fromSound, { node: main.id, port: 'audio' });
    if (recorderWired) wire(fromSound, { node: recorder!.id, port: 'audio' });
    // two sources that are now the same clip must not feed one input twice
    const seen = new Set<string>();
    edges = edges.filter((e) => {
      const key = JSON.stringify([e.from.node, e.from.port, e.to.node, e.to.port]);
      return !seen.has(key) && !!seen.add(key);
    });
    // a microphone whose wires all went to the clip would only ask for permission again
    const used = new Set(edges.flatMap((e) => [e.from.node, e.to.node]));
    const had = new Set(graph.edges.map((e) => e.from.node));
    nodes = nodes.filter((n) => !mics.has(n.id) || used.has(n.id) || !had.has(n.id));
  }

  if (o.output && recorder && !nodes.some((n) => n.type === 'image-out')) {
    const id = freeId(nodes, 'take-out');
    nodes = [...nodes, { id, type: 'image-out', x: recorder.x + 260, y: recorder.y, params: { ...o.output, enabled: true } }];
    wire({ node: recorder.id, port: 'image' }, { node: id, port: 'image' });
  }
  const { whatsNew: _list, ...rest } = g; // a copy of the test project is the user's own project: its list of things to try stays behind
  return { ...rest, project, nodes, edges };
}
