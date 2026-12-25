/**
 * Orbit view, the pure parts: the viewer's own "work camera" that lets you turn around a 3D picture without touching the project.
 *
 *  - `withWorkCamera` makes the graph the viewer shows: a COPY in which every 3D node upstream of the viewed node looks through the work
 *    camera. It does it with real wires: a hidden Viewport Camera node (engine/nodes/generate/work-camera.node.ts) is put in front of each
 *    camera input, so a node still knows only what is wired into it. Nothing else (export, Render queue, saved file) ever sees the copy.
 *  - `orbitBy` / `panBy` / `zoomBy` move a CameraValue the way a mouse or fingers ask.
 *  - `viewAsSceneCamera` turns the work camera into real nodes (a 3D Camera) in one edit.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect } from '../../engine/graph';
import { GROUP_IN, GROUP_OUT, GROUP_TYPE, PATH_SEP, defOf, groupData } from '../../engine/group';
import { cameraBasis, orbitPosition, type V3 } from '../../engine/lib/gen-camera';
import { VIEW_FIELDS } from '../../engine/nodes/generate/work-camera.node';
import { nodeDisplayName } from '../lib/nodeTitle';
import type { CameraValue, Edge, GraphDoc, NodeInstance } from '../../engine/types';

export const WORK_CAMERA_TYPE = 'work-camera';
const ID_PREFIX = '__wc';

type Reg = Pick<Registry, 'get'>;

/** The camera a fresh Orbit view starts from when there is no scene camera to copy. */
export const DEFAULT_WORK_CAMERA: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 2.8, position: orbitPosition([0, 0, 0], 4.5, 0, 15), target: [0, 0, 0], roll: 0, shift: [0, 0] };

/** Only the fields that say where the camera looks from and how: what the Viewport Camera node takes. */
export function viewFields(cam: CameraValue): Partial<CameraValue> {
  const out: Record<string, unknown> = {};
  for (const k of VIEW_FIELDS) out[k] = cam[k];
  return out as Partial<CameraValue>;
}

/**
 * The input that says where a node is looked at from: `view` when it has one (Freeze into Points, whose `camera` is the camera that filmed
 * the picture and must not move), else `camera`, else none.
 */
export function cameraPortOf(def: { inputs: unknown } | null | undefined): 'view' | 'camera' | null {
  const inputs = def?.inputs as Record<string, { type: string }> | undefined;
  if (inputs?.view?.type === 'camera') return 'view';
  return inputs?.camera?.type === 'camera' ? 'camera' : null;
}

/** Nodes whose only view is a camera INSIDE a sphere, and only with Output: Look around. */
const PANO_NODES: ReadonlySet<string> = new Set(['fake-360', 'sweep-360']);

/**
 * Nodes that show a wired picture as CONTENT of their own 3D thing (painted on a bulb, a cube or panes, poured as smoke). Once one of these
 * takes the work camera, what is wired into it keeps its own camera: otherwise one drag would turn the thing and what is painted on it.
 */
const CONTENT_NODES: ReadonlySet<string> = new Set(['mandelbulb', 'hypercube', 'frame-array', 'fake-360', 'sweep-360', 'smoke-from-depth', 'depth-fire-smoke']);

/** Is this a node that keeps its inputs' cameras when it is turned? (Only meaningful for a node that takes a camera.) */
export function showsContent(node: NodeInstance): boolean {
  if (!CONTENT_NODES.has(node.type)) return false;
  // a picture behind the lines is a backdrop, part of the same view
  return !(node.type === 'hypercube' && node.params.picture === 'behind');
}

/** Can this node type take a camera? (a 3D node: an input that carries a camera, and it does not pass a camera on itself) */
function takesCamera(registry: Reg, node: NodeInstance): boolean {
  const def = defOf(registry, node);
  if (!def) return false;
  // Relight's camera is the one the picture was made with: moving it would slide the lights off the picture.
  if (node.type === 'relight') return false;
  // the panorama views are flat maps (and Follow phone is steered by the phone): only Look around has a view to turn
  if (PANO_NODES.has(node.type) && node.params.output !== 'look') return false;
  if (!cameraPortOf(def)) return false;
  return !Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'camera');
}

const segs = (id: string): string[] => id.split(PATH_SEP).filter((p) => p && !p.startsWith('~'));

/** Output types that mean "this node is part of a 3D scene" (it takes part in a 3D chain even though it is not a picture yet). */
const SCENE_TYPES = new Set(['camera', 'sdf', 'model', 'terrain', 'sky', 'body', 'ragdoll', 'motion']);

function makesScene(registry: Reg, node: NodeInstance): boolean {
  const def = defOf(registry, node);
  return !!def && Object.values(def.outputs as Record<string, { type: string }>).some((o) => SCENE_TYPES.has(o.type));
}

/** Does this node, or something inside it (a group), take a camera? */
function holds3d(registry: Reg, node: NodeInstance): boolean {
  if (takesCamera(registry, node)) return true;
  if (node.type !== GROUP_TYPE) return false;
  return groupData(node).nodes.some((n) => holds3d(registry, n));
}

/**
 * Which 3D nodes Orbit view is limited to, when some are selected. Keys are `path/id`; a group in `groups` has everything inside it.
 * `null` scope = no limit (everything 3D upstream of the viewed picture).
 */
export interface OrbitScope {
  keys: ReadonlySet<string>;
  groups: readonly string[];
  /** Selected nodes that made it in (for the plain-words line). */
  picked: readonly NodeInstance[];
}

const keyOf = (path: readonly string[], id: string): string => [...path, id].join('/');

/** Is this camera input in scope? */
export const inScope = (scope: OrbitScope | null | undefined, path: readonly string[], id: string): boolean => {
  if (!scope) return true;
  const k = keyOf(path, id);
  return scope.keys.has(k) || scope.groups.some((g) => k.startsWith(g + '/'));
};

/**
 * The scope for a selection on the level at `path`: for each selected 3D node, its own camera input and the camera inputs of the 3D nodes
 * downstream of it, up to where the chain becomes a picture. `null` when no selected node is 3D (then Orbit view takes everything).
 */
export function orbitScope(graph: GraphDoc, path: readonly string[], selection: readonly string[], registry: Reg): OrbitScope | null {
  if (!selection.length) return null;
  let level: Level = { nodes: graph.nodes, edges: graph.edges };
  let outside = nothingOutside;
  for (const id of path) {
    const g = level.nodes.find((n) => n.id === id && n.type === GROUP_TYPE);
    if (!g) return null;
    outside = outsideOf(registry, level, g, outside);
    const d = groupData(g);
    level = { nodes: d.nodes, edges: d.edges };
  }
  const keys = new Set<string>();
  const groups: string[] = [];
  const picked: NodeInstance[] = [];
  for (const id of selection) {
    const n = level.nodes.find((x) => x.id === id);
    if (!n) continue;
    if (n.type === GROUP_TYPE && !takesCamera(registry, n)) {
      if (!holds3d(registry, n)) continue;
      groups.push(keyOf(path, n.id));
      picked.push(n);
      continue;
    }
    if (!takesCamera(registry, n) && !makesScene(registry, n)) continue;
    // Rain over a 3D picture is not the 3D thing: selecting it moves what it rains on
    if (leftToUpstream(registry, level, n, outside)) continue;
    picked.push(n);
    // follow the chain downstream: scene parts are passed through, a node that takes a camera is where it ends
    const seen = new Set<string>();
    const todo = [n.id];
    while (todo.length) {
      const cur = todo.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const node = level.nodes.find((x) => x.id === cur);
      if (!node) continue;
      if (takesCamera(registry, node)) {
        keys.add(keyOf(path, cur));
        continue;
      }
      if (cur !== n.id && !makesScene(registry, node) && node.type !== GROUP_TYPE) continue;
      for (const e of level.edges) if (e.from.node === cur && e.to.node !== GROUP_OUT) todo.push(e.to.node);
    }
  }
  return keys.size || groups.length ? { keys, groups, picked } : null;
}

export interface Overridden {
  /** Group ids from the top down to the level the node lives on. */
  path: string[];
  id: string;
}

interface Level {
  nodes: NodeInstance[];
  edges: Edge[];
}

/** Output types that are not a picture: a part that reaches the view only through these draws nothing the view shows (a 3D Scene draws its parts with its own camera). */
const NOT_PICTURE = new Set([...SCENE_TYPES, 'points']);

/**
 * Rain stands its picture up as a relief in its own 3D, but only when that picture and its depth are flat. When either is drawn by a node that
 * is itself turned (a 3D Scene), that node gets the camera and Rain does not, or the scene would turn twice.
 */
const RELIEF_NODES: ReadonlySet<string> = new Set(['rain-on-depth']);

/** Is the group input `port` (of the level a node lives on) drawn by a 3D node outside? */
type Outside = (port: string) => boolean;
const nothingOutside: Outside = () => false;

/** Is any of these wires drawn, however far up, by a node that takes a camera? */
function drawnIn3d(registry: Reg, level: Level, wires: readonly Edge[], outside: Outside, seen = new Set<string>()): boolean {
  return wires.some((e) => {
    if (e.from.node === GROUP_IN) return outside(e.from.port);
    const src = level.nodes.find((n) => n.id === e.from.node);
    if (!src) return false;
    const out = (defOf(registry, src)?.outputs as Record<string, { type: string }> | undefined)?.[e.from.port];
    if (out && NOT_PICTURE.has(out.type)) return false;
    if (takesCamera(registry, src)) return true;
    const key = `${src.id}:${e.from.port}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const into = level.edges.filter((x) => x.to.node === src.id);
    if (src.type !== GROUP_TYPE) return drawnIn3d(registry, level, into, outside, seen);
    const d = groupData(src);
    const inner = d.edges.filter((x) => x.to.node === GROUP_OUT && x.to.port === e.from.port);
    return drawnIn3d(registry, { nodes: d.nodes, edges: d.edges }, inner, outsideOf(registry, level, src, outside));
  });
}

/** `Outside` for the inside of `group`, which lives on `level`. */
const outsideOf = (registry: Reg, level: Level, group: NodeInstance, outside: Outside): Outside => (port) =>
  drawnIn3d(registry, level, level.edges.filter((e) => e.to.node === group.id && e.to.port === port), outside);

/** A relief node whose picture is already 3D: Orbit view leaves it alone. */
const leftToUpstream = (registry: Reg, level: Level, node: NodeInstance, outside: Outside): boolean =>
  RELIEF_NODES.has(node.type) && drawnIn3d(registry, level, level.edges.filter((e) => e.to.node === node.id), outside);

/** How the upstream walk treats content nodes: where it is (for the scope) and whether to stop at them at all. */
interface Walk {
  registry: Reg;
  path: readonly string[];
  scope: OrbitScope | null;
  stop: boolean;
}

/** The sources of a group's picture outputs, inside it (a group that hands on a 3D Model keeps its parts' own cameras). */
function pictureFeed(node: NodeInstance): Edge[] {
  const d = groupData(node);
  const picture = new Set(d.outputs.filter((o) => !NOT_PICTURE.has(o.type)).map((o) => o.id));
  return d.edges.filter((e) => e.to.node === GROUP_OUT && picture.has(e.to.port));
}

/** The inputs of a group that only lead to a content node inside it that is turned: what is wired into them keeps its own camera. */
function blockedPorts(group: NodeInstance, walk: Walk): Set<string> {
  const d = groupData(group);
  const feed = pictureFeed(group);
  const at = { ...walk, path: [...walk.path, group.id] };
  const reach = (stop: boolean): Set<string> => {
    const ports = new Set(feed.filter((e) => e.from.node === GROUP_IN).map((e) => e.from.port));
    upstreamOf(d.edges, feed.map((e) => e.from.node), d.nodes, { ...at, stop }, ports);
    return ports;
  };
  const open = reach(true);
  return new Set([...reach(false)].filter((p) => !open.has(p)));
}

/**
 * Ids of the nodes whose PICTURE reaches `seeds` (the seeds included) on one level: upstream, but only along wires that carry a picture.
 * A 3D part wired into a 3D Scene by its `3D Model` is not in the set, so Orbit view leaves its camera alone and it is served from cache.
 * The walk does not go past a content node that is turned (`showsContent`). `ports` collects the group inputs that were reached.
 */
function upstreamOf(edges: readonly Edge[], seeds: readonly string[], nodes: readonly NodeInstance[], walk: Walk, ports?: Set<string>): Set<string> {
  const { registry } = walk;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const todo = [...seeds];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (walk.stop && node && showsContent(node) && takesCamera(registry, node) && inScope(walk.scope, walk.path, id)) continue;
    const blocked = walk.stop && node?.type === GROUP_TYPE && !takesCamera(registry, node) ? blockedPorts(node, walk) : null;
    for (const e of edges) {
      if (e.to.node !== id || blocked?.has(e.to.port)) continue;
      if (e.from.node === GROUP_IN) {
        ports?.add(e.from.port);
        continue;
      }
      const out = (defOf(registry, byId.get(e.from.node))?.outputs as Record<string, { type: string }> | undefined)?.[e.from.port];
      if (out && NOT_PICTURE.has(out.type)) continue;
      todo.push(e.from.node);
    }
  }
  return seen;
}

/** Rewrite one level: the nodes in `up` get the work camera. Returns the same objects when nothing changed. */
function rewriteLevel(level: Level, up: ReadonlySet<string>, cam: Partial<CameraValue>, registry: Reg, path: string[], found: Overridden[], idOf: (n: NodeInstance) => string, scope: OrbitScope | null = null, outside: Outside = nothingOutside): Level {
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
      const feeding = pictureFeed(n).map((e) => e.from.node);
      const next = rewriteLevel(inner, upstreamOf(d.edges, feeding, d.nodes, { registry, path: [...path, n.id], scope, stop: true }), cam, registry, [...path, n.id], found, idOf, scope, outsideOf(registry, level, n, outside));
      if (next.nodes !== inner.nodes || next.edges !== inner.edges) {
        if (nodes === level.nodes) nodes = [...nodes];
        nodes[nodes.indexOf(n)] = { ...n, params: { ...n.params, nodes: next.nodes, edges: next.edges } };
      }
      continue;
    }
    if (!takesCamera(registry, n) || !inScope(scope, path, n.id) || leftToUpstream(registry, level, n, outside)) continue;
    found.push({ path, id: n.id });
    const port = cameraPortOf(defOf(registry, n))!;
    const wired = edges.find((e) => e.to.node === n.id && e.to.port === port);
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
      edges = [...edges, { id: `${ID_PREFIX}e~${idOf(n)}`, from: { node: shared, port: 'camera' }, to: { node: n.id, port } }];
    }
  }
  void idOf;
  return add.length || nodes !== level.nodes || edges !== level.edges ? { nodes: add.length ? [...nodes, ...add] : nodes, edges } : level;
}

/**
 * The graph the viewer shows while Orbit view is on: a copy in which every 3D node whose picture reaches `viewed` looks through `cam`
 * (a part that only hands its 3D Model to a 3D Scene keeps its own camera: the scene draws it; and so does whatever is wired into a content
 * node that is turned, see `showsContent`).
 * `viewed` may be a path into a group (`g1/n3`): the level it lives on is covered, and so are the groups upstream of it on that level.
 * Pure: `graph` is not changed. Returns `graph` itself when nothing is overridden.
 */
export function withWorkCamera(graph: GraphDoc, viewed: string | null, cam: CameraValue, registry: Reg, found: Overridden[] = [], scope: OrbitScope | null = null): GraphDoc {
  if (!viewed) return graph;
  const parts = segs(viewed);
  const view = viewFields(cam);
  const seq = (n: NodeInstance): string => n.id.replace(/[^\w]/g, '_');
  const go = (level: Level, depth: number, path: string[], outside: Outside): Level => {
    if (depth === parts.length - 1) {
      if (!level.nodes.some((n) => n.id === parts[depth])) return level;
      return rewriteLevel(level, upstreamOf(level.edges, [parts[depth]], level.nodes, { registry, path, scope, stop: true }), view, registry, path, found, seq, scope, outside);
    }
    const g = level.nodes.find((n) => n.id === parts[depth] && n.type === GROUP_TYPE);
    if (!g) return level;
    const d = groupData(g);
    const inner = go({ nodes: d.nodes, edges: d.edges }, depth + 1, [...path, g.id], outsideOf(registry, level, g, outside));
    if (inner.nodes === d.nodes && inner.edges === d.edges) return level;
    return { nodes: level.nodes.map((n) => (n === g ? { ...g, params: { ...g.params, nodes: inner.nodes, edges: inner.edges } } : n)), edges: level.edges };
  };
  const out = go({ nodes: graph.nodes, edges: graph.edges }, 0, [], nothingOutside);
  return out.nodes === graph.nodes && out.edges === graph.edges ? graph : { ...graph, nodes: out.nodes, edges: out.edges };
}

/** Which nodes the Orbit view overrides for this viewed node (all levels). */
export function overriddenNodes(graph: GraphDoc, viewed: string | null, registry: Reg, scope: OrbitScope | null = null): Overridden[] {
  const found: Overridden[] = [];
  withWorkCamera(graph, viewed, DEFAULT_WORK_CAMERA, registry, found, scope);
  return found;
}

/** The orbit bar's line when nothing 3D is selected: Orbit view moves everything. */
export const ORBIT_ALL = 'Orbiting: all 3D';

/** The plain-words line for the orbit bar: what the work camera is moving. */
export function orbitLine(graph: GraphDoc, viewed: string | null, scope: OrbitScope | null, registry: Reg): string {
  if (!scope) return ORBIT_ALL;
  const names = scope.picked.map((n) => nodeDisplayName(n, defOf(registry, n)));
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
  if (!overriddenNodes(graph, viewed, registry, scope).length) return `Not in this picture: ${shown}. Select a 3D object that is, or nothing, to orbit`;
  return `Orbiting: ${shown} (selected)`;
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

/** Widest and narrowest field of view looking around gives (degrees). */
const LOOK_FOV: [number, number] = [5, 150];

/**
 * Turn the camera about its own position (looking around from inside): `dAz` degrees to the right, `dEl` degrees up. The height angle stays
 * within +-87 degrees (past that the picture would roll: see cameraBasis).
 */
export function lookBy(cam: CameraValue, dAz: number, dEl: number): CameraValue {
  const off = sub(cam.target, cam.position);
  const distance = len(off) || 1;
  let az = (Math.atan2(off[0], off[2]) * 180) / Math.PI;
  let el = (Math.asin(Math.max(-1, Math.min(1, off[1] / distance))) * 180) / Math.PI;
  let { roll } = cam;
  const at = (azDeg: number, elDeg: number, rollDeg: number): CameraValue => {
    const a = (azDeg * Math.PI) / 180;
    const e = (elDeg * Math.PI) / 180;
    const p = cam.position;
    return { ...cam, roll: rollDeg, target: [p[0] + distance * Math.cos(e) * Math.sin(a), p[1] + distance * Math.sin(e), p[2] + distance * Math.cos(e) * Math.cos(a)] };
  };
  // looking (almost) straight up or down the camera basis keeps one way up, so turning is a roll, and the way forward is read off the picture
  if (Math.abs(off[1] / distance) > 0.999) {
    const s = Math.sign(off[1]);
    if (dEl * s >= 0) return at(az + dAz, el, roll + s * dAz);
    const { up } = cameraBasis(cam);
    az = (Math.atan2(-s * up[0], -s * up[2]) * 180) / Math.PI;
    el = s * 87;
    roll = 0;
  }
  return at(az + dAz, Math.max(-87, Math.min(87, el + dEl)), roll);
}

/** Zoom without moving: factor above 1 narrows the field of view (things get larger). */
export function zoomLens(cam: CameraValue, factor: number): CameraValue {
  const f = Math.max(0.05, Math.min(20, factor));
  const t = Math.tan((Math.min(LOOK_FOV[1], Math.max(LOOK_FOV[0], cam.fov)) * Math.PI) / 360) / f;
  return { ...cam, fov: Math.max(LOOK_FOV[0], Math.min(LOOK_FOV[1], (2 * Math.atan(t) * 180) / Math.PI)) };
}

/** True when everything Orbit view moves here is a look-around view: then it turns the head instead of walking round. */
export function looksAround(graph: GraphDoc, viewed: string | null, registry: Reg, scope: OrbitScope | null = null): boolean {
  const found = overriddenNodes(graph, viewed, registry, scope);
  return found.length > 0 && found.every((o) => {
    let nodes = graph.nodes;
    for (const id of o.path) {
      const g = nodes.find((n) => n.id === id);
      nodes = g ? groupData(g).nodes : [];
    }
    return PANO_NODES.has(nodes.find((n) => n.id === o.id)?.type ?? '');
  });
}

export interface ViewControls {
  /** A mouse or finger drag by dx / dy screen pixels (right / down); `pan` = Shift or two fingers. `shortSidePx` = the picture on screen. */
  drag(cam: CameraValue, dx: number, dy: number, pan: boolean, shortSidePx: number): CameraValue;
  /** The wheel or a pinch: factor above 1 = closer. */
  zoom(cam: CameraValue, factor: number): CameraValue;
}

/** How drags and the wheel move the work camera: round the thing, or (looking around from inside) turning the head and the lens. */
export function viewControls(inside: boolean): ViewControls {
  if (!inside) {
    return { drag: (cam, dx, dy, pan, short) => (pan ? panBy(cam, dx, dy, short) : orbitBy(cam, -dx * 0.35, dy * 0.35)), zoom: zoomBy };
  }
  return {
    // the picture follows the pointer: what is under it moves about as far as it does
    drag: (cam, dx, dy, _pan, short) => {
      const perPixel = (Math.atan(Math.tan((Math.min(LOOK_FOV[1], Math.max(1, cam.fov)) * Math.PI) / 360) / Math.max(1, short / 2))) * (180 / Math.PI);
      return lookBy(cam, -dx * perPixel, dy * perPixel);
    },
    zoom: zoomLens,
  };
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
    const wire = g.edges.find((e) => e.to.node === id && e.to.port === (cameraPortOf(defOf(registry, n)) ?? 'camera'));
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
    for (const n of bare) g = connect(g, registry as never, { node: made.node.id, port: 'camera' }, { node: n.id, port: cameraPortOf(defOf(registry, n)) ?? 'camera' });
    added = true;
  }
  const parts: string[] = [];
  if (added) parts.push(`Added a 3D Camera wired into ${bare.length} ${bare.length === 1 ? 'object' : 'objects'}`);
  if (move.size) parts.push(move.size === 1 ? 'Moved the 3D Camera to this view' : `Moved ${move.size} 3D Cameras to this view`);
  if (other) parts.push(`${other} ${other === 1 ? 'object uses' : 'objects use'} another kind of camera and ${other === 1 ? 'was' : 'were'} left as is`);
  if (!parts.length) parts.push('There was no 3D object here to give this view to');
  return { graph: g, message: parts.join('. '), changed: added || move.size > 0 };
}
