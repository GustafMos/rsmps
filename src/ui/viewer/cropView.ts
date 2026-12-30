/**
 * Crop on the picture, the parts that are not drawing: which Crop node has its frame up, and the viewer-only copy of the graph that
 * lets the frame sit over the UNCROPPED picture.
 *
 *  - While the frame is up the viewer shows the Crop node's input, so you can see what you cut away. That is done with a COPY of the
 *    graph in which the node is bypassed (`withCropOpen`), exactly like Orbit view's work camera: only the viewer's player gets it. The
 *    document, the saved file, exports, Output window, streams and recordings keep the real graph.
 *  - While the picture is going out (Output window open, live stream, recording) the viewer shows the real cropped result and no frame is
 *    offered (same rule as Orbit view, goingOut.ts).
 */
import { GROUP_TYPE, PATH_SEP, groupData } from '../../engine/group';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import { createStore } from '../store/createStore';
import type { GoingOut } from './goingOut';

export const CROP_TYPE = 'crop';

/** The Crop nodes whose "Edit crop" the user switched off, by full path id. Viewer only: not saved, not undoable. */
export const cropEditStore = createStore<{ off: ReadonlySet<string> }>({ off: new Set() });

export const setCropEditing = (fullId: string, editing: boolean): void =>
  cropEditStore.set((s) => {
    if (s.off.has(fullId) === !editing) return s;
    const off = new Set(s.off);
    if (editing) off.delete(fullId);
    else off.add(fullId);
    return { off };
  });

/** What the viewer does about a selected Crop node. */
export type CropState = 'edit' | 'off' | 'notviewed' | 'noinput';
export interface CropSelection {
  /** the id on the shown level */
  id: string;
  /** the full path id the viewer knows it by */
  fullId: string;
  state: CropState;
}

interface LevelLike {
  nodes: readonly NodeInstance[];
  edges: readonly { from: { node: string }; to: { node: string; port: string } }[];
}

/**
 * The Crop node the on-picture frame belongs to, or null. Exactly one node is selected and it is a Crop that is not bypassed.
 * `edit` = it is also the viewed node, its Image is wired, and Edit crop is on: the viewer shows the uncropped picture with the frame.
 */
export function cropSelection(level: LevelLike, path: readonly string[], selection: readonly string[], viewed: string | null, off: ReadonlySet<string>): CropSelection | null {
  if (selection.length !== 1) return null;
  const n = level.nodes.find((x) => x.id === selection[0]);
  if (!n || n.type !== CROP_TYPE || n.bypass) return null;
  const fullId = [...path, n.id].join(PATH_SEP);
  const base = { id: n.id, fullId };
  if (viewed !== fullId) return { ...base, state: 'notviewed' };
  if (!level.edges.some((e) => e.to.node === n.id && e.to.port === 'image')) return { ...base, state: 'noinput' };
  return { ...base, state: off.has(fullId) ? 'off' : 'edit' };
}

/** Plain-words reason the frame is not offered while the picture goes out. */
export function cropBlockedReason(g: Exclude<GoingOut, null>): string {
  const what = g === 'output' ? 'the Output window is open' : g === 'stream' ? 'you are live' : 'a recording is running';
  return `The crop frame is off while ${what}, so what leaves the app is always the cropped result`;
}

/**
 * The graph the viewer's player gets while the crop frame is up: a copy in which the Crop node (full path id) is bypassed, so it hands
 * its input on and the picture shows whole. Pure: `graph` is not changed. Returns `graph` itself when the node is not found.
 */
export function withCropOpen(graph: GraphDoc, fullId: string): GraphDoc {
  return patchNode(graph, fullId, (n) => (n.bypass ? n : { ...n, bypass: true }));
}

/** A copy of the graph with `change` made to the node with this full path id. Returns `graph` itself when nothing changes. */
export function patchNode(graph: GraphDoc, fullId: string, change: (n: NodeInstance) => NodeInstance): GraphDoc {
  const parts = fullId.split(PATH_SEP).filter((p) => p && !p.startsWith('~'));
  if (!parts.length) return graph;
  const go = (nodes: NodeInstance[], depth: number): NodeInstance[] => {
    const id = parts[depth];
    const at = nodes.findIndex((n) => n.id === id);
    if (at < 0) return nodes;
    const n = nodes[at];
    let next: NodeInstance;
    if (depth === parts.length - 1) {
      next = change(n);
      if (next === n) return nodes;
    } else {
      if (n.type !== GROUP_TYPE) return nodes;
      const inner = go(groupData(n).nodes, depth + 1);
      if (inner === groupData(n).nodes) return nodes;
      next = { ...n, params: { ...n.params, nodes: inner } };
    }
    const out = [...nodes];
    out[at] = next;
    return out;
  };
  const nodes = go(graph.nodes, 0);
  return nodes === graph.nodes ? graph : { ...graph, nodes };
}
