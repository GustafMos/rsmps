/**
 * Which pictures of a graph are lists (a Media Switcher), which of them are read as depth maps, and which items come next.
 * Pure: the runtime uses it to fetch ahead and to keep a tiny depth map from ever being drawn.
 */
import type { GraphDoc } from '../engine/types';

export interface MediaList {
  node: string;
  assets: string[];
  fullRes: boolean;
  /** A picture of this list goes into a depth socket: it must never be shown from the tiny version. */
  depth: boolean;
  /** 'section' = the number follows the page's section; a number = fixed; null = some other wire (take what was last asked). */
  index: 'section' | number | null;
}

const DEPTH_SOCKET = /depth/i;

export function mediaLists(graph: GraphDoc): MediaList[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.nodes
    .filter((n) => n.type === 'media-pick' && Array.isArray(n.params.assets) && (n.params.assets as string[]).length > 0)
    .map((n) => {
      const wire = graph.edges.find((e) => e.to.node === n.id && e.to.port === 'index');
      const from = wire && byId.get(wire.from.node);
      const index = !wire ? Number(n.params.index ?? 0) || 0 : from?.type === 'page-input' && (wire.from.port === 'section' || wire.from.port === 'position') ? 'section' : null;
      return {
        node: n.id,
        assets: n.params.assets as string[],
        fullRes: n.params.fullRes === true,
        depth: graph.edges.some((e) => e.from.node === n.id && DEPTH_SOCKET.test(e.to.port)),
        index,
      };
    });
}

const wrap = (i: number, n: number) => ((Math.floor(i) % n) + n) % n;

/**
 * What to fetch, nearest first: for every list the current item, then every list's next one, then the one after (and the one
 * before while the visitor goes back up). `reach` cuts the plan after that many items on either side. `asked` is the last item asked of a list whose number the plan cannot work out.
 */
export function preloadPlan(lists: MediaList[], section: number, speed: number, asked: (list: MediaList) => number, reach = 2): { id: string; list: MediaList }[] {
  const out: { id: string; list: MediaList }[] = [];
  const seen = new Set<string>();
  const steps = speed < -0.05 ? [0, -1, 1, -2] : [0, 1, 2];
  for (const step of steps.filter((s) => Math.abs(s) <= reach)) {
    for (const list of lists) {
      const n = list.assets.length;
      const at = list.index === 'section' ? section : (list.index ?? asked(list));
      const id = list.assets[wrap(at + step, n)];
      const key = `${id}|${list.fullRes}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id, list });
    }
  }
  return out;
}
