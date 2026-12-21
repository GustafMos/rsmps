/**
 * "Add transition" on a cut of a Media Timeline: one-step setup with REAL wires. It adds a transition to the edit and builds, next to the
 * timeline, a frame called "Transition" holding one Morph / Transition node wired Outgoing -> A, Incoming -> B, Progress -> Progress, and
 * its Image -> the timeline's Transitions input. A second cut can reuse the same frame ("Use transition": no new nodes, same wire).
 * Pure functions on one graph level; the editor runs each as one undo step.
 *
 * The editor keeps the edit in step with the wires (media-edit-graph.ts), so it runs the setup in two commits inside one undo step:
 * `addTransitionWires` is the wiring, `placeTransition` the edit. `addTransition` is both in one go, for callers without that bookkeeping
 * (tests, scripts).
 */
import type { Registry } from '../define';
import { addNode, connect, uid, wiresInto } from '../graph';
import type { FrameBox, GraphDoc, NodeInstance } from '../types';
import { MEDIA_TIMELINE_ID, MAX_TRANSITION_SECONDS, normalizeEdit, outgoingOf, type EditTransition, type MediaEdit } from './media-edit';

export const TRANSITION_NODE = 'transition';
export const TRANSITION_FRAME_LABEL = 'Transition';
export const DEFAULT_TRANSITION_SECONDS = 0.5;
export const MIN_TRANSITION_SECONDS = 0.1;
const FRAME_COLORS = ['#5b8def', '#c77dff', '#4dd6a8', '#f2c14e', '#ef6f9c', '#58c4dd'];
/** Space a new frame needs on the canvas (a node face and some air), and how far it sits from the timeline. */
const BOX_W = 340;
const BOX_H = 300;
const GAP_X = 340;
const STEP_Y = 120;

const timelineOf = (g: GraphDoc, id: string): NodeInstance => {
  const n = g.nodes.find((x) => x.id === id && x.type === MEDIA_TIMELINE_ID);
  if (!n) throw new Error('That is not a Media Timeline.');
  return n;
};

/** Can a transition be put on the cut before this clip? A video clip with a clip before it on its track and no transition there yet. */
export function canAddTransition(edit: MediaEdit, clipId: string): boolean {
  const incoming = edit.clips.find((c) => c.id === clipId && c.kind === 'video' && !c.mute);
  if (!incoming) return false;
  if (edit.transitions?.some((t) => t.at === clipId)) return false;
  return !!outgoingOf(edit, incoming);
}

/** The longest a transition at this cut may be: its window must stay inside both clips (min of both lengths, twice, as it is centred). */
export function maxTransitionSeconds(edit: MediaEdit, trId: string): number {
  const tr = edit.transitions?.find((t) => t.id === trId);
  const incoming = tr && edit.clips.find((c) => c.id === tr.at);
  const outgoing = incoming && outgoingOf(edit, incoming);
  if (!incoming || !outgoing) return MAX_TRANSITION_SECONDS;
  return Math.max(MIN_TRANSITION_SECONDS, Math.min(MAX_TRANSITION_SECONDS, 2 * Math.min(incoming.duration, outgoing.duration)));
}

/** The length held between the minimum and what both clips allow. */
export function clampTransitionSeconds(edit: MediaEdit, trId: string, seconds: number): number {
  const v = Number.isFinite(seconds) ? seconds : DEFAULT_TRANSITION_SECONDS;
  return Math.min(maxTransitionSeconds(edit, trId), Math.max(MIN_TRANSITION_SECONDS, v));
}

/** One frame that already feeds the timeline's Transitions input: the wire's position, and the name to show for it. */
export interface TransitionSource {
  wire: number;
  edgeId: string;
  /** The frame's title, else the node's. */
  label: string;
  nodeId: string;
}

/** The wires of the Transitions input, named by the frame (or node) they come from. */
export function transitionSources(g: GraphDoc, registry: Registry, timelineId: string): TransitionSource[] {
  return wiresInto(g, timelineId, 'transitions').map((e, wire) => {
    const n = g.nodes.find((x) => x.id === e.from.node);
    const frame = n?.frame ? (g.frames ?? []).find((f) => f.id === n.frame) : undefined;
    const def = n ? registry.get(n.type) : undefined;
    return { wire, edgeId: e.id, nodeId: e.from.node, label: frame?.label || n?.label || def?.title || 'Transition' };
  });
}

const nextFrameLabel = (g: GraphDoc): string => {
  const used = new Set((g.frames ?? []).map((f) => f.label));
  if (!used.has(TRANSITION_FRAME_LABEL)) return TRANSITION_FRAME_LABEL;
  for (let i = 2; ; i++) if (!used.has(`${TRANSITION_FRAME_LABEL} ${i}`)) return `${TRANSITION_FRAME_LABEL} ${i}`;
};

/** A spot to the right of the timeline where a frame of BOX_W x BOX_H touches no other node, moving down until it does. */
function freeSpot(g: GraphDoc, tl: NodeInstance): { x: number; y: number } {
  const x = tl.x + GAP_X;
  const hits = (y: number) => g.nodes.some((n) => n.id !== tl.id && n.x < x + BOX_W && n.x + BOX_W > x && n.y < y + BOX_H && n.y + BOX_H > y);
  let y = tl.y + 160;
  for (let i = 0; i < 200 && hits(y); i++) y += STEP_Y;
  return { x, y };
}

export interface TransitionWires {
  graph: GraphDoc;
  /** Position of the new wire in the timeline's Transitions input (the transition's `source`). */
  wire: number;
  nodeId: string;
  frameId: string;
}

/** The nodes, the frame and the four wires of a new transition frame. The edit is not touched (see `placeTransition`). */
export function addTransitionWires(g: GraphDoc, registry: Registry, timelineId: string): TransitionWires {
  const tl = timelineOf(g, timelineId);
  const wire = wiresInto(g, timelineId, 'transitions').length;
  const at = freeSpot(g, tl);
  const made = addNode(g, registry, TRANSITION_NODE, at);
  const id = made.node.id;
  let next = made.graph;
  next = connect(next, registry, { node: timelineId, port: 'outgoing' }, { node: id, port: 'a' });
  next = connect(next, registry, { node: timelineId, port: 'incoming' }, { node: id, port: 'b' });
  next = connect(next, registry, { node: timelineId, port: 'progress' }, { node: id, port: 'progress' });
  next = connect(next, registry, { node: id, port: 'image' }, { node: timelineId, port: 'transitions' });
  const frames = next.frames ?? [];
  const frame: FrameBox = { id: uid('f'), label: nextFrameLabel(g), color: FRAME_COLORS[frames.length % FRAME_COLORS.length] };
  next = { ...next, frames: [...frames, frame], nodes: next.nodes.map((n) => (n.id === id ? { ...n, frame: frame.id } : n)) };
  return { graph: next, wire, nodeId: id, frameId: frame.id };
}

const nextTransitionId = (edit: MediaEdit): string => {
  const used = new Set((edit.transitions ?? []).map((t) => t.id));
  for (let i = (edit.transitions?.length ?? 0) + 1; ; i++) if (!used.has(`t${i}`)) return `t${i}`;
};

/** Put a transition of `duration` seconds on the cut before `incomingClipId`, drawn by wire `wire` of Transitions. Throws when there is no cut. */
export function placeTransition(g: GraphDoc, timelineId: string, incomingClipId: string, wire: number, duration = DEFAULT_TRANSITION_SECONDS): GraphDoc {
  const tl = timelineOf(g, timelineId);
  const edit = normalizeEdit(tl.params.edit);
  if (!canAddTransition(edit, incomingClipId)) throw new Error('A transition needs a clip before this one on the same track.');
  if (wire < 0 || wire >= wiresInto(g, timelineId, 'transitions').length) throw new Error('That transition does not exist.');
  const tr: EditTransition = { id: nextTransitionId(edit), at: incomingClipId, source: wire, duration: Math.max(MIN_TRANSITION_SECONDS, duration) };
  const out: MediaEdit = { ...edit, transitions: [...(edit.transitions ?? []), tr] };
  tr.duration = clampTransitionSeconds(out, tr.id, tr.duration);
  return { ...g, nodes: g.nodes.map((n) => (n.id === timelineId ? { ...n, params: { ...n.params, edit: out } } : n)) };
}

export interface AddedTransition {
  graph: GraphDoc;
  wire: number;
  nodeId: string;
  frameId: string;
}

/** Everything at once: the edit change, the Morph / Transition node, its frame and wires. */
export function addTransition(g: GraphDoc, registry: Registry, timelineId: string, incomingClipId: string, opts: { duration?: number } = {}): AddedTransition {
  const edit = normalizeEdit(timelineOf(g, timelineId).params.edit);
  if (!canAddTransition(edit, incomingClipId)) throw new Error('A transition needs a clip before this one on the same track.');
  const w = addTransitionWires(g, registry, timelineId);
  return { ...w, graph: placeTransition(w.graph, timelineId, incomingClipId, w.wire, opts.duration) };
}

/** "Use transition": the cut gets a transition drawn by a frame that is already wired (wire `wire` of Transitions). No new nodes. */
export function useTransition(g: GraphDoc, timelineId: string, incomingClipId: string, wire: number, duration = DEFAULT_TRANSITION_SECONDS): GraphDoc {
  return placeTransition(g, timelineId, incomingClipId, wire, duration);
}

/** The edit with the transition's length changed (clamped to what both clips allow). */
export function withTransitionLength(edit: MediaEdit, trId: string, seconds: number): MediaEdit {
  if (!edit.transitions?.some((t) => t.id === trId)) return edit;
  const d = clampTransitionSeconds(edit, trId, seconds);
  return { ...edit, transitions: edit.transitions.map((t) => (t.id === trId ? { ...t, duration: d } : t)) };
}

/** The edit without the transition (the frame and its wires stay on the graph). */
export function withoutTransition(edit: MediaEdit, trId: string): MediaEdit {
  if (!edit.transitions?.some((t) => t.id === trId)) return edit;
  const rest = edit.transitions.filter((t) => t.id !== trId);
  return rest.length ? { ...edit, transitions: rest } : { clips: edit.clips };
}

/** The nodes to show for wire `wire` of Transitions: every node of the frame its picture comes from (else just that node). Empty when there is no such wire. */
export function transitionNodeIds(g: GraphDoc, timelineId: string, wire: number): string[] {
  const e = wiresInto(g, timelineId, 'transitions')[wire];
  const n = e && g.nodes.find((x) => x.id === e.from.node);
  if (!n) return [];
  return n.frame ? g.nodes.filter((x) => x.frame === n.frame).map((x) => x.id) : [n.id];
}
