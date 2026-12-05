/**
 * Orbit view, the pure parts: the viewer's own "work camera" that lets you turn around a 3D picture without touching the project.
 *
 *  - `withWorkCamera` makes the graph the viewer shows: a COPY in which every 3D node upstream of the viewed node looks through the work
 *    camera. It does it with real wires: a hidden Work Camera node (engine/nodes/generate/work-camera.node.ts) is put in front of each
 *    camera input, so a node still knows only what is wired into it. Nothing else (export, Render queue, saved file) ever sees the copy.
 *  - `orbitBy` / `panBy` / `zoomBy` move a CameraValue the way a mouse or fingers ask.
 *  - `viewAsSceneCamera` turns the work camera into real nodes (a 3D Camera) in one edit.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect } from '../../engine/graph';
import { GROUP_IN, GROUP_OUT, GROUP_TYPE, PATH_SEP, defOf, groupData } from '../../engine/group';
import { cameraBasis, orbitPosition, type V3 } from '../../engine/lib/gen-camera';
import { VIEW_FIELDS } from '../../engine/nodes/generate/work-camera.node';
import type { CameraValue, Edge, GraphDoc, NodeInstance } from '../../engine/types';

export const WORK_CAMERA_TYPE = 'work-camera';
const ID_PREFIX = '__wc';

type Reg = Pick<Registry, 'get'>;

/** The camera a fresh Orbit view starts from when there is no scene camera to copy. */
export const DEFAULT_WORK_CAMERA: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 2.8, position: orbitPosition([0, 0, 0], 4.5, 0, 15), target: [0, 0, 0], roll: 0, shift: [0, 0] };

/** Only the fields that say where the camera looks from and how: what the Work Camera node takes. */
export function viewFields(cam: CameraValue): Partial<CameraValue> {
  const out: Record<string, unknown> = {};
  for (const k of VIEW_FIELDS) out[k] = cam[k];
  return out as Partial<CameraValue>;
}

/** Can this node type take a camera? (a 3D node: an input named camera that carries a camera, and it does not pass a camera on itself) */
function takesCamera(registry: Reg, node: NodeInstance): boolean {
  const def = defOf(registry, node);
  if (!def) return false;
  const inp = (def.inputs as Record<string, { type: string }>).camera;
  if (!inp || inp.type !== 'camera') return false;
  return !Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'camera');
}

const segs = (id: string): string[] => id.split(PATH_SEP).filter((p) => p && !p.startsWith('~'));

export interface Overridden {
  /** Group ids from the top down to the level the node lives on. */
  path: string[];
  id: string;
}

interface Level {
  nodes: NodeInstance[];
  edges: Edge[];
}

/** Ids of the nodes upstream of `seeds` (the seeds included) on one level. */
function upstreamOf(edges: readonly Edge[], seeds: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...seeds];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) if (e.to.node === id && e.from.node !== GROUP_IN) todo.push(e.from.node);
  }
  return seen;
}

/** Rewrite one level: the nodes in `up` get the work camera. Returns the same objects when nothing changed. */
function rewriteLevel(level: Level, up: ReadonlySet<string>, cam: Partial<CameraValue>, registry: Reg, path: string[], found: Overridden[], idOf: (n: NodeInstance) => string): Level {
  let nodes = level.nodes;
  let edges = level.edges;
  const taken = new Set(nodes.map((n) => n.id));
  const fresh = (): string => {
    let i = 0;
    while (taken.has(`${ID_PREFIX}${i}`)) i++;
    const id = `${ID_PREFIX}${i}`;
    taken.add(id);
    return id;
  };
  const add: NodeInstance[] = [];
  let shared: string | null = null;
  const work = (id: string, at: NodeInstance): NodeInstance => ({ id, type: WORK_CAMERA_TYPE, x: at.x - 120, y: at.y, params: { view: cam } });
  for (const n of level.nodes) {
    if (!up.has(n.id)) continue;
    if (n.type === GROUP_TYPE && !takesCamera(registry, n)) {
      // a group that takes no camera of its own: the 3D nodes inside it that feed its outputs get the work camera
      const d = groupData(n);
      const inner = { nodes: d.nodes, edges: d.edges };
      const feeding = d.edges.filter((e) => e.to.node === GROUP_OUT).map((e) => e.from.node);
      const next = rewriteLevel(inner, upstreamOf(d.edges, feeding), cam, registry, [...path, n.id], found, idOf);
      if (next.nodes !== inner.nodes || next.edges !== inner.edges) {
        if (nodes === level.nodes) nodes = [...nodes];
        nodes[nodes.indexOf(n)] = { ...n, params: { ...n.params, nodes: next.nodes, edges: next.edges } };
      }
      continue;
    }
    if (!takesCamera(registry, n)) continue;
    found.push({ path, id: n.id });
    const wired = edges.find((e) => e.to.node === n.id && e.to.port === 'camera');
    if (wired) {
      // between the source and this node: the source keeps its light and floor, the work camera only replaces where it looks from
      const id = fresh();
      add.push(work(id, n));
      edges = edges.map((e) => (e === wired ? { ...e, to: { node: id, port: 'camera' } } : e));
      edges = [...edges, { id: `${wired.id}~wc`, from: { node: id, port: 'camera' }, to: { ...wired.to } }];
    } else {
      if (!shared) {
        shared = fresh();
        add.push(work(shared, n));
      }
      edges = [...edges, { id: `${ID_PREFIX}e~${idOf(n)}`, from: { node: shared, port: 'camera' }, to: { node: n.id, port: 'camera' } }];
    }
  }
  void idOf;
  return add.length || nodes !== level.nodes || edges !== level.edges ? { nodes: add.length ? [...nodes, ...add] : nodes, edges } : level;
}

/**
 * The graph the viewer shows while Orbit view is on: a copy in which every 3D node upstream of `viewed` looks through `cam`.
 * `viewed` may be a path into a group (`g1/n3`): the level it lives on is covered, and so are the groups upstream of it on that level.
 * Pure: `graph` is not changed. Returns `graph` itself when nothing is overridden.
 */
export function withWorkCamera(graph: GraphDoc, viewed: string | null, cam: CameraValue, registry: Reg, found: Overridden[] = []): GraphDoc {
  if (!viewed) return graph;
  const parts = segs(viewed);
  const view = viewFields(cam);
  const seq = (n: NodeInstance): string => n.id.replace(/[^\w]/g, '_');
  const go = (level: Level, depth: number, path: string[]): Level => {
    if (depth === parts.length - 1) {
      if (!level.nodes.some((n) => n.id === parts[depth])) return level;
      return rewriteLevel(level, upstreamOf(level.edges, [parts[depth]]), view, registry, path, found, seq);
    }
    const g = level.nodes.find((n) => n.id === parts[depth] && n.type === GROUP_TYPE);
    if (!g) return level;
    const d = groupData(g);
    const inner = go({ nodes: d.nodes, edges: d.edges }, depth + 1, [...path, g.id]);
    if (inner.nodes === d.nodes && inner.edges === d.edges) return level;
    return { nodes: level.nodes.map((n) => (n === g ? { ...g, params: { ...g.params, nodes: inner.nodes, edges: inner.edges } } : n)), edges: level.edges };
  };
  const out = go({ nodes: graph.nodes, edges: graph.edges }, 0, []);
  return out.nodes === graph.nodes && out.edges === graph.edges ? graph : { ...graph, nodes: out.nodes, edges: out.edges };
}

/** Which nodes the Orbit view overrides for this viewed node (all levels). */
export function overriddenNodes(graph: GraphDoc, viewed: string | null, registry: Reg): Overridden[] {
  const found: Overridden[] = [];
  withWorkCamera(graph, viewed, DEFAULT_WORK_CAMERA, registry, found);
  return found;
}

/** True when the picture of `viewed` is 3D: something upstream of it takes a camera, so there is something to orbit. */
export const isOrbitable = (graph: GraphDoc, viewed: string | null, registry: Reg): boolean => overriddenNodes(graph, viewed, registry).length > 0;

/* ------------------------------------------------ moving the view ------------------------------------------------ */

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const MIN_DISTANCE = 0.05;
const clampEl = (e: number): number => Math.max(-89, Math.min(89, e));

/** Where the camera is, as turn around / height angle / distance from its target (degrees). */
export function orbitOf(cam: Pick<CameraValue, 'position' | 'target'>): { azimuth: number; elevation: number; distance: number } {
  const off = sub(cam.position, cam.target);
  const distance = len(off) || 1e-6;
  return { azimuth: (Math.atan2(off[0], -off[2]) * 180) / Math.PI, elevation: (Math.asin(Math.max(-1, Math.min(1, off[1] / distance))) * 180) / Math.PI, distance };
}

/** Turn around the target: `dAz` degrees to the right, `dEl` degrees up. The height angle stays within +-89 degrees. */
export function orbitBy(cam: CameraValue, dAz: number, dEl: number): CameraValue {
  const o = orbitOf(cam);
  return { ...cam, position: orbitPosition(cam.target, o.distance, o.azimuth + dAz, clampEl(o.elevation + dEl)) };
}

/** Scene units per screen pixel at the target, for a frame whose shorter side is `short` pixels. */
function unitsPerPixel(cam: CameraValue, short: number): number {
  const { distance } = orbitOf(cam);
  const across = cam.projection === 'orthographic' ? cam.orthoSize : 2 * distance * Math.tan((Math.min(170, Math.max(1, cam.fov)) * Math.PI) / 360);
  return across / Math.max(1, short);
}

/** Slide camera and target together in the view plane. dx / dy are the drag in screen pixels (right / down); the scene follows the finger. */
export function panBy(cam: CameraValue, dx: number, dy: number, shortSidePx: number): CameraValue {
  const b = cameraBasis(cam);
  const s = unitsPerPixel(cam, shortSidePx);
  const d: V3 = [(-b.right[0] * dx + b.up[0] * dy) * s, (-b.right[1] * dx + b.up[1] * dy) * s, (-b.right[2] * dx + b.up[2] * dy) * s];
  const move = (p: V3): V3 => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
  return { ...cam, position: move(cam.position), target: move(cam.target) };
}

/** Zoom: factor above 1 comes closer (or, flat, shows less). Never closer than MIN_DISTANCE to the target. */
export function zoomBy(cam: CameraValue, factor: number): CameraValue {
  const f = Math.max(0.05, Math.min(20, factor));
  if (cam.projection === 'orthographic') return { ...cam, orthoSize: Math.max(0.01, Math.min(400, cam.orthoSize / f)) };
  const o = orbitOf(cam);
  return { ...cam, position: orbitPosition(cam.target, Math.max(MIN_DISTANCE, o.distance / f), o.azimuth, o.elevation) };
}

/* ------------------------------------------------ keeping the view ------------------------------------------------ */

const r4 = (n: number): number => Math.round(n * 10000) / 10000;
const lim = (n: number, lo: number, hi: number): number => r4(Math.max(lo, Math.min(hi, n)));

/** The 3D Camera settings (free viewpoint) that reproduce a camera. */
export function cameraParams(cam: CameraValue): Record<string, unknown> {
  return {
    rig: 'free',
    projection: cam.projection,
    fov: lim(cam.fov, 5, 360),
    orthoSize: lim(cam.orthoSize, 0.1, 40),
    posX: lim(cam.position[0], -60, 60),
    posY: lim(cam.position[1], -60, 60),
    posZ: lim(cam.position[2], -60, 60),
    targetX: lim(cam.target[0], -60, 60),
    targetY: lim(cam.target[1], -60, 60),
    targetZ: lim(cam.target[2], -60, 60),
    roll: lim(cam.roll, -360, 360),
    shiftX: lim(cam.shift[0], -2, 2),
    shiftY: lim(cam.shift[1], -2, 2),
  };
}

export interface ViewAsCameraResult {
  graph: GraphDoc;
  /** Plain-words line for the toast. */
  message: string;
  changed: boolean;
}

/**
 * "Use as scene camera": make the work camera real, on one graph level, in one edit (the caller wraps it in `editLevel`).
 *  - a 3D node whose camera comes from a 3D Camera node: that node is set to this view (its light and motion stay);
 *  - a 3D node with no camera wired: ONE new 3D Camera node (left of them) is wired into all of those;
 *  - a 3D node fed by another kind of camera: left alone, and said so.
 */
export function viewAsSceneCamera(level: GraphDoc, registry: Registry, targets: readonly string[], cam: CameraValue): ViewAsCameraResult {
  let g = level;
  const params = cameraParams(cam);
  const move = new Set<string>();
  const bare: NodeInstance[] = [];
  let other = 0;
  for (const id of targets) {
    const n = g.nodes.find((x) => x.id === id);
    if (!n) continue;
    const wire = g.edges.find((e) => e.to.node === id && e.to.port === 'camera');
    if (!wire) bare.push(n);
    else if (g.nodes.find((x) => x.id === wire.from.node)?.type === 'camera') move.add(wire.from.node);
    else other++;
  }
  if (move.size) g = { ...g, nodes: g.nodes.map((n) => (move.has(n.id) ? { ...n, params: { ...n.params, ...params } } : n)) };
  let added = false;
  if (bare.length) {
    const at = { x: Math.min(...bare.map((n) => n.x)) - 260, y: Math.round(bare.reduce((s, n) => s + n.y, 0) / bare.length) };
    const made = addNode(g, registry as never, 'camera', at, params);
    g = made.graph;
    for (const n of bare) g = connect(g, registry as never, { node: made.node.id, port: 'camera' }, { node: n.id, port: 'camera' });
    added = true;
  }
  const parts: string[] = [];
  if (added) parts.push(`Added a 3D Camera wired into ${bare.length} ${bare.length === 1 ? 'object' : 'objects'}`);
  if (move.size) parts.push(move.size === 1 ? 'Moved the 3D Camera to this view' : `Moved ${move.size} 3D Cameras to this view`);
  if (other) parts.push(`${other} ${other === 1 ? 'object uses' : 'objects use'} another kind of camera and ${other === 1 ? 'was' : 'were'} left as is`);
  if (!parts.length) parts.push('There was no 3D object here to give this view to');
  return { graph: g, message: parts.join('. '), changed: added || move.size > 0 };
}
