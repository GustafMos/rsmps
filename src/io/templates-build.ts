/** Shared by the start-screen templates: the node spec, and `build`, which lays a graph out left to right by depth. */
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type NodeInstance, type ProjectSettings } from '../engine/types';

export interface Spec {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  label?: string;
  /** Fixed spot [x, y] instead of the automatic one (for graphs with tall nodes). */
  at?: [number, number];
}

export const PROJECT: ProjectSettings = { ...DEFAULT_PROJECT, width: 1280, height: 720, fps: 25, duration: 4, loop: true };

/** Build a graph: `wires` are "from>to" (image sockets) or "from.port>to.port". Nodes are laid out left to right by depth. */
export function build(name: string, specs: Spec[], wires: string[], project: Partial<ProjectSettings> = {}): GraphDoc {
  const edges: Edge[] = wires.map((w, i) => {
    const [a, b] = w.split('>');
    const [fn, fp = 'image'] = a.split('.');
    const [tn, tp = 'image'] = b.split('.');
    return { id: `e${i + 1}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
  });
  const depth = new Map<string, number>();
  const dep = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(-1, ...edges.filter((e) => e.to.node === id).map((e) => dep(e.from.node, seen))) + 1;
    depth.set(id, d);
    return d;
  };
  const lane = new Map<number, number>();
  const nodes: NodeInstance[] = specs.map((s) => {
    const d = dep(s.id);
    const l = lane.get(d) ?? 0;
    lane.set(d, l + 1);
    return { id: s.id, type: s.type, x: s.at ? s.at[0] : d * 260, y: s.at ? s.at[1] : l * 170, params: s.params ?? {}, ...(s.label ? { label: s.label } : {}) };
  });
  return { schema: 'rsmps/graph', version: 2, name, project: { ...PROJECT, ...project }, nodes, edges };
}

