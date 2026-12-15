/**
 * "Color the land" on a Terrain 3D: a one-step setup that makes REAL wires, in one undo step (the editor runs it as one edit):
 *   the terrain Terrain 3D reads -> Terrain Colors -> Terrain 3D's Colors from above. Pure function on one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc } from '../types';

export const LAND_COLORS_TYPE = 'land-colors';

/** The Terrain Colors that already feeds this Terrain 3D's Colors from above (null when none). */
export function landColorsOf(g: GraphDoc, landId: string): string | null {
  const e = g.edges.find((x) => x.to.node === landId && x.to.port === 'colors' && g.nodes.find((n) => n.id === x.from.node)?.type === LAND_COLORS_TYPE);
  return e ? e.from.node : null;
}

export function colorLand(g: GraphDoc, registry: Registry, landId: string): { graph: GraphDoc; colorsId: string; created: boolean } {
  const land = g.nodes.find((n) => n.id === landId);
  if (!land || land.type !== 'terrain-3d') throw new Error('Select a Terrain 3D to color.');
  const already = landColorsOf(g, landId);
  if (already) return { graph: g, colorsId: already, created: false };
  if (g.edges.some((e) => e.to.node === landId && e.to.port === 'colors')) throw new Error('Colors from above already has a picture wired in. Unwire it first.');
  const feed = g.edges.find((e) => e.to.node === landId && e.to.port === 'terrain');
  if (!feed) throw new Error('Wire a terrain into Terrain 3D first, then color it.');
  if (!registry.get(LAND_COLORS_TYPE)) throw new Error('Terrain Colors is not available.');
  const colors = addNode(g, registry, LAND_COLORS_TYPE, { x: land.x - 340, y: land.y - 280 });
  const id = colors.node.id;
  let next = connect(colors.graph, registry, feed.from, { node: id, port: 'terrain' });
  next = connect(next, registry, { node: id, port: 'image' }, { node: landId, port: 'colors' });
  return { graph: next, colorsId: id, created: true };
}
