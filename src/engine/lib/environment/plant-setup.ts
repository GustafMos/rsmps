/**
 * "Plant trees" on a Terrain 3D: a one-step setup that makes REAL wires, in one undo step (the editor runs it as one edit):
 *   Tree (Variants 5) -> Scatter on Terrain -> Terrain 3D's 3D Models, with the terrain Terrain 3D reads also wired into the Scatter, and the
 *   Scatter given the same Width / Height / Move as Terrain 3D so the trees stand on the land.
 * When the Tree node does not exist the Scatter plants its stand-in trees. Pure function on one graph level.
 */
import type { Registry } from '../../define';
import { addNode, connect, setParam } from '../../graph';
import type { GraphDoc, NodeInstance } from '../../types';

export const LAND_TYPE = 'terrain-3d';
export const SCATTER_TYPE = 'scatter-terrain';
const LAND_KEYS = ['width', 'height', 'moveX', 'moveY', 'moveZ'] as const;

/** Can this node get trees? */
export const canPlantTrees = (node: NodeInstance | undefined): boolean => node?.type === LAND_TYPE;

/** The Scatter on Terrain that already feeds this Terrain 3D's 3D Models (null when none). */
export function scatterOf(g: GraphDoc, landId: string): string | null {
  const e = g.edges.find((x) => x.to.node === landId && x.to.port === 'models' && g.nodes.find((n) => n.id === x.from.node)?.type === SCATTER_TYPE);
  return e ? e.from.node : null;
}

export function plantTrees(g: GraphDoc, registry: Registry, landId: string): { graph: GraphDoc; scatterId: string; created: boolean } {
  const land = g.nodes.find((n) => n.id === landId);
  if (!land || !canPlantTrees(land)) throw new Error('Select a Terrain 3D to plant trees on.');
  const already = scatterOf(g, landId);
  if (already) return { graph: g, scatterId: already, created: false };
  const feed = g.edges.find((e) => e.to.node === landId && e.to.port === 'terrain');
  if (!feed) throw new Error('Wire a terrain into Terrain 3D first, then plant trees on it.');
  if (!registry.get(SCATTER_TYPE)) throw new Error('Scatter on Terrain is not available.');
  let next = g;
  const scatter = addNode(next, registry, SCATTER_TYPE, { x: land.x - 340, y: land.y + 280 });
  next = scatter.graph;
  const id = scatter.node.id;
  for (const k of LAND_KEYS) if (k in land.params) next = setParam(next, id, k, land.params[k]);
  next = connect(next, registry, feed.from, { node: id, port: 'terrain' });
  if (registry.get('tree')) {
    const tree = addNode(next, registry, 'tree', { x: land.x - 680, y: land.y + 280 }, { variants: 5 });
    next = connect(tree.graph, registry, { node: tree.node.id, port: 'model' }, { node: id, port: 'models' });
  }
  next = connect(next, registry, { node: id, port: 'model' }, { node: landId, port: 'models' });
  return { graph: next, scatterId: id, created: true };
}
