/**
 * 3D workspace, the pure parts: which nodes belong to the scene being edited, how the picture is made at the workspace's own size,
 * and which object a click in the picture hits.
 */
import type { Registry } from '../../engine/define';
import { defOf } from '../../engine/group';
import { stretchOf } from '../../engine/lib/gen-3d';
import type { CameraValue, GraphDoc, NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { OBJECT_RADIUS, transformOf } from '../lib/xform3d';
import { rayAt, type Lens, type V3 } from '../viewer/gizmoMath';
import { DEFAULT_WORK_CAMERA, withWorkCamera } from '../viewer/orbitView';
import { orbitPosition } from '../../engine/lib/gen-camera';

type Reg = Pick<Registry, 'get'>;

/** The 3D nodes that open a workspace. */
export const WORKSPACE_TYPES: readonly string[] = ['scene-3d', 'object-3d', 'model-3d', 'modeler-3d'];
export const opensWorkspace = (node: Pick<NodeInstance, 'type'> | undefined | null): boolean => !!node && WORKSPACE_TYPES.includes(node.type);

export interface Member {
  id: string;
  /** What the user calls it (its name, else its title). */
  name: string;
  type: string;
  /** Has Position / Rotation / Size, so the handles can move it. */
  placeable: boolean;
  /** Every wire of this node into the scene: which output it is and the wire's id (for "Pop out"). A single object has none. */
  wires: { port: string; edgeId: string }[];
}

/**
 * "In this scene": the nodes wired into a 3D Scene's 3D Models, in the order of the wires. For a single object (or model) it is the node
 * itself. Only what is wired in counts: nothing is found by looking around the graph.
 */
export function workspaceMembers(level: GraphDoc, rootId: string, registry: Reg): Member[] {
  const root = level.nodes.find((n) => n.id === rootId);
  if (!root) return [];
  const make = (n: NodeInstance): Member => ({ id: n.id, name: nodeDisplayName(n, defOf(registry, n)), type: n.type, placeable: transformOf(defOf(registry, n))?.kind === 'object', wires: [] });
  if (root.type !== 'scene-3d') return [make(root)];
  const out: Member[] = [];
  for (const e of level.edges) {
    if (e.to.node !== rootId || !(e.to.port === 'models' || e.to.port.startsWith('models'))) continue;
    const n = level.nodes.find((x) => x.id === e.from.node);
    if (!n) continue;
    let m = out.find((x) => x.id === n.id);
    if (!m) out.push((m = make(n)));
    m.wires.push({ port: e.from.port, edgeId: e.id });
  }
  return out;
}

/** The graph the workspace draws: a COPY at the workspace's size, looking through the work camera. The project and its saved file keep their own size and camera. */
export function workspaceGraph(graph: GraphDoc, fullId: string, cam: CameraValue, width: number, height: number, registry: Reg): GraphDoc {
  const sized: GraphDoc = { ...graph, project: { ...graph.project, width: Math.max(16, Math.round(width)), height: Math.max(16, Math.round(height)) } };
  return withWorkCamera(sized, fullId, cam, registry as Registry);
}

/** A first view that frames the objects: looks at their middle from a little above and in front. */
export function frameCamera(points: readonly V3[]): CameraValue {
  if (!points.length) return DEFAULT_WORK_CAMERA;
  const mid: V3 = [0, 1, 2].map((i) => (Math.min(...points.map((p) => p[i])) + Math.max(...points.map((p) => p[i]))) / 2) as V3;
  const reach = Math.max(1, ...points.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2])));
  const dist = Math.max(4.5, (reach + OBJECT_RADIUS) * 4);
  return { ...DEFAULT_WORK_CAMERA, target: mid, position: orbitPosition(mid, dist, 25, 18) };
}

export interface PickTarget {
  id: string;
  pos: V3;
  /** Scene units: Size times the object's own radius. */
  radius: number;
}

/** Ray against bounding spheres: the nearest object the ray goes through, else null. `fx` / `fy` are frame coordinates (0..1, y down). */
export function pickObject(lens: Lens, targets: readonly PickTarget[], fx: number, fy: number): string | null {
  const ray = rayAt(lens, fx, fy);
  if (!ray) return null;
  let best: { id: string; t: number } | null = null;
  for (const t of targets) {
    const oc: V3 = [ray.ro[0] - t.pos[0], ray.ro[1] - t.pos[1], ray.ro[2] - t.pos[2]];
    const b = oc[0] * ray.rd[0] + oc[1] * ray.rd[1] + oc[2] * ray.rd[2];
    const c = oc[0] * oc[0] + oc[1] * oc[1] + oc[2] * oc[2] - t.radius * t.radius;
    const disc = b * b - c;
    if (disc < 0) continue;
    const near = -b - Math.sqrt(disc);
    const hit = near > 0 ? near : -b + Math.sqrt(disc);
    if (hit > 0 && (!best || hit < best.t)) best = { id: t.id, t: hit };
  }
  return best?.id ?? null;
}

export const targetOf = (id: string, params: Record<string, unknown>): PickTarget => {
  const n = (k: string, d = 0): number => (typeof params[k] === 'number' ? (params[k] as number) : d);
  return { id, pos: [n('posX'), n('posY'), n('posZ')], radius: OBJECT_RADIUS * Math.max(0.05, n('objectScale', 1)) * Math.max(...stretchOf(params)) };
};
