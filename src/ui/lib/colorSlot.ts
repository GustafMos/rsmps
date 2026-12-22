/**
 * Color settings and pictures. Some settings can read a wired picture pixel by pixel (`ColorParam.perPixel`); every other color slot takes
 * one color, and the editor puts an Average Color node in front of it when a person wires a picture there (Editor.maskWay).
 */
import type { Registry } from '../../engine/define';
import { GROUP_IN, GROUP_TYPE, defOf, groupData } from '../../engine/group';
import type { Edge, GraphDoc } from '../../engine/types';

/** The node that turns a picture into one color. */
export const AVERAGE_COLOR = 'average-color';

/**
 * The per-pixel flag of the color slot `to` (false: it takes one color). A group's color input reads per pixel when every setting it
 * feeds inside does.
 */
export function slotPerPixel(graph: Pick<GraphDoc, 'nodes' | 'edges'>, registry: Registry, to: Edge['to']): boolean | 'new' {
  const node = graph.nodes.find((n) => n.id === to.node);
  const def = defOf(registry, node);
  if (!node || !def) return false;
  if (!(to.port in def.inputs)) {
    const p = def.params[to.port];
    return (p?.type === 'color' && p.perPixel) || false;
  }
  if (node.type !== GROUP_TYPE) return false;
  const data = groupData(node);
  const inner = { nodes: data.nodes, edges: data.edges };
  const fed = data.edges.filter((e) => e.from.node === GROUP_IN && e.from.port === to.port).map((e) => slotPerPixel(inner, registry, e.to));
  if (!fed.length || fed.includes(false)) return false;
  return fed.includes('new') ? 'new' : true;
}
