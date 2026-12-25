/**
 * Where a page's caption finds the most room on each section's picture. Worked out when the page is exported (export-core.ts),
 * from the depth of the picture where a node gives one (near is bright), else from how much detail there is. Pure.
 */
import { upstream } from '../engine/graph';
import type { Registry } from '../engine/define';
import type { GraphDoc } from '../engine/types';

/** Parts of the window as x0, x1, y0, y1, and a handicap so that the usual places win a near tie. */
type Spot = readonly [number, number, number, number, number];
const WIDE: Record<string, Spot> = { l: [0.03, 0.4, 0.66, 0.94, 0], r: [0.6, 0.97, 0.66, 0.94, 0.03], t: [0.03, 0.4, 0.14, 0.42, 0.1] };
const TALL: Record<string, Spot> = { b: [0, 1, 0.74, 0.95, 0], t: [0, 0.9, 0.11, 0.26, 0.2] };

/**
 * The letter of the emptiest place: wide windows l (bottom left), r (bottom right), t (top left); tall ones b (bottom), t (top).
 * `rgba` is the picture or its depth, `width` x `height` pixels, the whole window.
 */
export function emptiestPlace(rgba: ArrayLike<number>, width: number, height: number, depth: boolean, tall: boolean): string {
  const luma = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return (rgba[i] * 0.2126 + rgba[i + 1] * 0.7152 + rgba[i + 2] * 0.0722) / 255;
  };
  const spots = Object.entries(tall ? TALL : WIDE);
  const full = spots.map(([, [x0, x1, y0, y1]]) => {
    let sum = 0;
    let n = 0;
    for (let y = Math.floor(y0 * height); y < Math.min(height - 1, y1 * height); y++) {
      for (let x = Math.floor(x0 * width); x < Math.min(width - 1, x1 * width); x++) {
        const v = luma(x, y);
        sum += depth ? v : Math.abs(luma(x + 1, y) - v) + Math.abs(luma(x, y + 1) - v);
        n++;
      }
    }
    return n ? sum / n : 0;
  });
  // detail has no scale of its own: the busiest place counts as 0.6
  const scale = depth ? 1 : 0.6 / Math.max(0.02, ...full);
  let best = 0;
  for (let k = 1; k < spots.length; k++) if (full[k] * scale + spots[k][1][4] < full[best] * scale + spots[best][1][4]) best = k;
  return spots[best][0];
}

/**
 * The node whose `depth` output shows the depth of the picture on screen: it takes a depth map and gives one, and no other such
 * node comes after it. Null when the picture has none.
 */
export function depthSource(graph: GraphDoc, registry: Registry): string | null {
  const all = graph.nodes.filter((n) => (registry.get(n.type)?.outputs as Record<string, unknown> | undefined)?.depth && graph.edges.some((e) => e.to.node === n.id && e.to.port === 'depth'));
  const before = new Set(all.flatMap((n) => [...upstream(graph, n.id)].filter((id) => id !== n.id)));
  return all.find((n) => !before.has(n.id))?.id ?? null;
}
