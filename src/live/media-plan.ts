/**
 * Which pictures of a graph are lists (a Media Switcher), which of them are read as depth maps, and which items come next.
 * Pure: the runtime uses it to fetch ahead and to keep a tiny depth map from ever being drawn.
 */
import type { GraphDoc } from '../engine/types';
import { SIDES } from '../engine/lib/rooms/sides';

export interface MediaList {
  node: string;
  assets: string[];
  fullRes: boolean;
  /** A picture of this list goes into a depth socket: it must never be shown from the tiny version. */
  depth: boolean;
  /** The pictures of each room of a Nested Rooms node: an item of this list is all of one room's, asked at these sizes. */
  rooms?: { id: string; side: number }[][];
  /** The longest side the node asks for, when it is not that of the picture. */
  side?: number;
  /** Only the one asked for last is fetched in full (a TV Wall: small pictures on all sets, the large one of the set you open). */
  openOnly?: boolean;
  /** 'section' = the number follows the page's section; a number = fixed; null = some other wire (take what was last asked). */
  index: 'section' | number | null;
}

const DEPTH_SOCKET = /depth/i;

export function mediaLists(graph: GraphDoc): MediaList[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const picks: MediaList[] = graph.nodes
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
  return [...picks, ...roomLists(graph), ...wallLists(graph), ...netLists(graph)];
}

/** The longest side a TV Wall asks of the set you open (TV_SIDES.large). */
const WALL_SIDE = 1280;

function wallLists(graph: GraphDoc): MediaList[] {
  return graph.nodes
    .filter((n) => n.type === 'tv-wall' && Array.isArray(n.params.pictures) && (n.params.pictures as string[]).length > 0)
    .map((n) => ({ node: n.id, assets: n.params.pictures as string[], fullRes: false, depth: false, side: WALL_SIDE, openOnly: true, index: null }));
}

/** A Flower Net shows small pictures everywhere and only the open project's face in full. */
function netLists(graph: GraphDoc): MediaList[] {
  return graph.nodes
    .filter((n) => n.type === 'flower-net' && Array.isArray(n.params.pictures) && (n.params.pictures as string[]).length > 0)
    .map((n) => ({ node: n.id, assets: n.params.pictures as string[], fullRes: false, depth: false, side: 1600, openOnly: true, index: null }));
}

/** What each room wired into a Nested Rooms node shows, in wire order: wall pictures, figures and the face, with the sizes asked. Pure. */
export function roomAssets(graph: GraphDoc, node: string): { id: string; side: number }[][] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const of = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
  return graph.edges
    .filter((e) => e.to.node === node && e.to.port === 'rooms')
    .map((e) => {
      // (a part that stays live in the page holds its pictures itself)
      const parts = graph.edges.filter((x) => x.to.node === e.from.node && x.to.port === 'parts').map((x) => byId.get(x.from.node)?.params);
      const p: Record<string, unknown> = Object.assign({}, byId.get(e.from.node)?.params, ...parts);
      const walls = of(p.pictures);
      // only the pictures that hang on a wall: the screen's others come when someone sits down
      const spots = typeof p.pictureSpots === 'string' && p.pictureSpots.trim() ? p.pictureSpots.split('\n').filter((l) => /^\s*(left|right|back)\b/.test(l)).length : 2;
      const first = Math.round(Number(p.pictureFirst ?? 0)) || 0;
      const shown = walls.length ? Array.from({ length: Math.min(5, spots) }, (_, i) => walls[wrap(first + i, walls.length)]) : [];
      return [...shown.map((id) => ({ id, side: SIDES.wall })), ...of(p.figures).map((id) => ({ id, side: SIDES.figure })), ...of(p.face).slice(0, 1).map((id) => ({ id, side: SIDES.face }))];
    });
}

/** The room lists of a graph: the page's section says which room the visitor is in. */
function roomLists(graph: GraphDoc): MediaList[] {
  return graph.nodes
    .filter((n) => n.type === 'nested-rooms')
    .flatMap((n) => {
      const rooms = roomAssets(graph, n.id);
      const assets = [...new Set(rooms.flat().map((a) => a.id))];
      return assets.length ? [{ node: n.id, assets, rooms, fullRes: false, depth: false, index: 'section' as const }] : [];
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
      if (list.openOnly && step !== 0) continue;
      const n = list.rooms?.length ?? list.assets.length;
      const at = list.openOnly ? asked(list) : list.index === 'section' ? section : (list.index ?? asked(list));
      const i = wrap(at + step, n);
      const items = list.rooms ? list.rooms[i].map((a) => ({ id: a.id, list: { ...list, side: a.side } })) : [{ id: list.assets[i], list }];
      for (const item of items) {
        const key = `${item.id}|${item.list.fullRes}|${item.list.side ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
      }
    }
  }
  return out;
}
