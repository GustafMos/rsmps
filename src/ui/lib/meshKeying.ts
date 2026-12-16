/**
 * Keys for a Mesh Warp: the Key button, editing while keyed, and keeping the Mesh Keyframes node in step. Pure functions on a graph (no UI),
 * like keying.ts, so the editor, the overlay and the tests share them.
 *
 * The keys live on a Mesh Keyframes node (type keyframes-mesh) that is wired by a REAL wire into the Mesh Warp's `points` input.
 */
import { addNode, connect } from '../../engine/graph';
import type { Registry } from '../../engine/define';
import type { GraphDoc, NodeInstance } from '../../engine/types';
import { meshAt, meshKeyIndexAt, meshKeysToJson, resampleMeshKeys, validMeshKeys, withMeshKey, type MeshEase, type MeshKey } from '../../engine/lib/mesh-keys';
import { meshFor, regularMesh, type Mesh } from '../../engine/lib/warp';
import { keyTolerance, loopPosition, type Clock } from './keying';

export const MESH_KEY_TYPE = 'keyframes-mesh';
const dim = (v: unknown, fallback = 4) => Math.max(2, Math.min(12, Math.round(Number(v) || fallback)));

/** The Mesh Keyframes node wired straight into this Mesh Warp's Mesh input (any other wire, or none, gives null). */
export function findMeshKeying(g: GraphDoc, nodeId: string): NodeInstance | null {
  const e = g.edges.find((x) => x.to.node === nodeId && x.to.port === 'points');
  const src = e && g.nodes.find((n) => n.id === e.from.node);
  return src && src.type === MESH_KEY_TYPE && e.from.port === 'points' ? src : null;
}

/** Is anything (other than a Mesh Keyframes node) wired into the Mesh input? Then the points come from the wire. */
export function meshWiredFromElsewhere(g: GraphDoc, nodeId: string): boolean {
  return g.edges.some((x) => x.to.node === nodeId && x.to.port === 'points') && !findMeshKeying(g, nodeId);
}

export interface MeshKeyInfo {
  node: NodeInstance;
  cols: number;
  rows: number;
  keys: MeshKey[];
  ease: MeshEase;
  /** Does the last key flow back to the first? */
  wrap: boolean;
}
export function meshKeyInfo(g: GraphDoc, nodeId: string): MeshKeyInfo | null {
  const node = findMeshKeying(g, nodeId);
  if (!node) return null;
  const cols = dim(node.params.cols);
  const rows = dim(node.params.rows);
  const loop = node.params.loop;
  return {
    node,
    cols,
    rows,
    keys: validMeshKeys(node.params.keys, cols, rows),
    ease: (['smooth', 'linear', 'hold'].includes(String(node.params.ease)) ? node.params.ease : 'smooth') as MeshEase,
    wrap: loop === 'always' || (loop !== 'never' && g.project.loop),
  };
}

/** The mesh the keys give at the play head (what the picture shows now). */
export function meshShownAt(info: MeshKeyInfo, clock: Clock): Mesh {
  return meshAt(info.keys, info.cols, info.rows, loopPosition(clock), info.ease, info.wrap);
}

export interface MeshKeyPlace {
  count: number;
  /** Index of the key at the play head, or -1 */
  here: number;
  /** Time (seconds) of the previous / next key, or null; when looping, the first key comes after the last */
  prev: number | null;
  next: number | null;
}
/** Where the play head is among the keys. Times are in seconds of the loop (jump the play head there). */
export function meshKeyPlace(info: MeshKeyInfo, clock: Clock): MeshKeyPlace {
  const tol = keyTolerance(clock);
  const t = loopPosition(clock);
  const here = meshKeyIndexAt(info.keys, t, tol);
  const before = info.keys.filter((k) => k.t < t - tol);
  const after = info.keys.filter((k) => k.t > t + tol);
  const secs = (k: MeshKey | undefined) => (k ? k.t * clock.duration : null);
  const keys = info.keys;
  return {
    count: keys.length,
    here,
    prev: secs(before[before.length - 1]) ?? (info.wrap && keys.length > 1 ? secs(keys[keys.length - 1]) : null),
    next: secs(after[0]) ?? (info.wrap && keys.length > 1 ? secs(keys[0]) : null),
  };
}

const secondsText = (s: number) => `${Math.round(s * 100) / 100} s`;

export interface MeshKeyResult {
  graph: GraphDoc;
  keyNode: string;
  said: string;
  created: boolean;
}

/**
 * The Key button on a Mesh Warp: add a key holding `mesh` at the play-head time. The first time it adds a Mesh Keyframes node left of the
 * Mesh Warp, wired into its `points` input, with that one key (one undo step). `aspect` = picture height / width. Null when a wire from
 * something else already feeds the Mesh input.
 */
export function keyMesh(g: GraphDoc, registry: Registry, nodeId: string, mesh: Mesh, opts: { clock: Clock; aspect: number }): MeshKeyResult | null {
  const target = g.nodes.find((n) => n.id === nodeId);
  if (!target || meshWiredFromElsewhere(g, nodeId)) return null;
  const { clock } = opts;
  const when = secondsText(clock.seconds);
  const t = loopPosition(clock);
  const cols = mesh[0].length;
  const rows = mesh.length;
  const aspect = opts.aspect > 0 && Number.isFinite(opts.aspect) ? Number(opts.aspect.toFixed(4)) : 1;
  const info = meshKeyInfo(g, nodeId);
  if (info) {
    const keys = withMeshKey(info.keys, t, mesh, keyTolerance(clock));
    const replaced = keys.length === info.keys.length;
    const nodes = g.nodes.map((n) => (n.id === info.node.id ? { ...n, params: { ...n.params, cols, rows, aspect, keys: meshKeysToJson(keys) } } : n));
    return { graph: { ...g, nodes }, keyNode: info.node.id, said: replaced ? `Key saved at ${when}.` : `Added a key at ${when}.`, created: false };
  }
  const made = addNode(g, registry, MESH_KEY_TYPE, { x: target.x - 340, y: target.y }, { cols, rows, aspect, keys: meshKeysToJson([{ t, mesh }]) });
  const graph = connect(made.graph, registry, { node: made.node.id, port: 'points' }, { node: nodeId, port: 'points' });
  return { graph, keyNode: made.node.id, said: `Made a Mesh Keyframes node and wired it in, with the first key at ${when}. Move the play head, drag the points, and the new shape is saved as a key.`, created: true };
}

/** The mesh to start an edit from at the play head: what the keys show, or the Mesh Warp's own setting when it is not keyed. */
export function meshNow(g: GraphDoc, nodeId: string, clock: Clock): Mesh {
  const info = meshKeyInfo(g, nodeId);
  if (info) return meshShownAt(info, clock);
  const node = g.nodes.find((n) => n.id === nodeId);
  return meshFor(node?.params.mesh, dim(node?.params.cols), dim(node?.params.rows));
}

/** Delete the key at the play head (null when there is none). Deleting the last key leaves a regular grid. */
export function deleteMeshKeyHere(g: GraphDoc, nodeId: string, clock: Clock): GraphDoc | null {
  const info = meshKeyInfo(g, nodeId);
  if (!info) return null;
  const i = meshKeyIndexAt(info.keys, loopPosition(clock), keyTolerance(clock));
  if (i < 0) return null;
  const keys = info.keys.filter((_, j) => j !== i);
  return { ...g, nodes: g.nodes.map((n) => (n.id === info.node.id ? { ...n, params: { ...n.params, keys: meshKeysToJson(keys) } } : n)) };
}

/** Columns / Rows of a keyed Mesh Warp changed: every key is resampled and the Mesh Keyframes node follows, in the same step. */
export function resizeMeshKeys(g: GraphDoc, nodeId: string, cols: number, rows: number): GraphDoc {
  const info = meshKeyInfo(g, nodeId);
  if (!info || (info.cols === cols && info.rows === rows)) return g;
  const keys = resampleMeshKeys(info.keys, cols, rows);
  return { ...g, nodes: g.nodes.map((n) => (n.id === info.node.id ? { ...n, params: { ...n.params, cols, rows, keys: meshKeysToJson(keys) } } : n)) };
}

export { regularMesh };
