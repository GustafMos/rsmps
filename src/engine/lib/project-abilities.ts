/**
 * "The graph decides": what a project can do, read from the graph alone (no setting to choose up front).
 * Pure (no UI, no GPU, no io). `ProjectSettings.workMode` and `GraphDoc.kind` stay in files, readable and writable, so older betas still open them.
 *
 * - file: an Output with a "Save a file" row or an extra file row switched on, a Recorder node or a Page node.
 * - live: an Output with a Go live or Virtual camera row switched on (a row is a plan: it never starts anything). An old
 *   project's explicit `workMode` still wins (see `effectiveWorkMode`).
 * - game: the project was made as a game (`kind: 'game'`), or a play node (Game Gamepad, Drive, Platformer, Arena Walker) is on the graph.
 */
import type { GraphDoc, NodeInstance } from '../types';
import type { Registry } from '../define';
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../group';

export interface ProjectAbilities {
  live: boolean;
  file: boolean;
  game: boolean;
}

export type MadeFor = 'live' | 'file' | 'game';
export const MADE_FOR_VALUES: readonly MadeFor[] = ['live', 'file', 'game'];

/** Send to rows of these kinds go out live (Go live, the Virtual camera, a Display window). Read from the raw list. */
export const LIVE_ROW_KINDS: readonly string[] = ['stream', 'camera', 'display'];

const OUTPUT_TYPE = 'image-out';
const RECORDER_TYPE = 'recorder';
/** A web page is a file the project makes (Export website). */
const PAGE_TYPE = 'page';
/** Nodes that are played: they only mean something with a Play button (the Game Gamepad, and the hero / car / platformer movers). */
const PLAY_TYPES: readonly string[] = ['game-controller', 'platformer', 'drive', 'arena-walker'];

function eachNode(nodes: readonly NodeInstance[], depth: number, fn: (n: NodeInstance) => void): void {
  for (const n of nodes) {
    fn(n);
    if (n.type === GROUP_TYPE && depth < GROUP_MAX_DEPTH) eachNode(groupData(n).nodes, depth + 1, fn);
  }
}

const cache = new WeakMap<object, WeakMap<object, ProjectAbilities>>();

/** What the graph can do. Cached per document object (documents are replaced, not edited in place). */
export function abilitiesOf(doc: Pick<GraphDoc, 'nodes'> & { kind?: string }, registry: object): ProjectAbilities {
  let perRegistry = cache.get(doc);
  if (!perRegistry) cache.set(doc, (perRegistry = new WeakMap()));
  const hit = perRegistry.get(registry);
  if (hit) return hit;
  let live = false;
  let file = false;
  let game = doc.kind === 'game';
  eachNode(doc.nodes, 0, (n) => {
    if (n.type === OUTPUT_TYPE) {
      const p = n.params ?? {};
      if (p.enabled !== false) file = true;
      const rows = Array.isArray(p.sendTo) ? (p.sendTo as unknown[]) : [];
      for (const r of rows) {
        if (!r || typeof r !== 'object') continue;
        const row = r as { kind?: unknown; on?: unknown };
        if (row.on === false) continue;
        if (typeof row.kind === 'string' && LIVE_ROW_KINDS.includes(row.kind)) live = true;
        else file = true;
      }
    } else if (n.type === RECORDER_TYPE || n.type === PAGE_TYPE) {
      file = true;
    } else if (PLAY_TYPES.includes(n.type)) {
      game = true;
    }
  });
  const out = { live, file, game };
  perRegistry.set(registry, out);
  return out;
}

/**
 * What the project can do for the "Made for" note: its outputs plus the choice made by hand. An explicit 'live' counts as live and an
 * explicit 'render' as making a file; otherwise the graph decides (a project whose Output only saves a file is not live).
 */
export function abilitiesWithChoice(doc: Pick<GraphDoc, 'nodes' | 'project'> & { kind?: string }, registry: Pick<Registry, 'get'>): ProjectAbilities {
  const a = abilitiesOf(doc, registry);
  const m = doc.project.workMode;
  if (m === 'live' && !a.live) return { ...a, live: true };
  if (m === 'render' && !a.file) return { ...a, file: true };
  return a;
}

/** True when some Output has a Go live / Virtual camera row that is switched OFF (the user planned it, then turned it off). */
export function hasLiveRowOff(doc: Pick<GraphDoc, 'nodes'>): boolean {
  let off = false;
  eachNode(doc.nodes, 0, (n) => {
    if (n.type !== OUTPUT_TYPE || !Array.isArray(n.params?.sendTo)) return;
    for (const r of n.params.sendTo as unknown[]) {
      const row = r as { kind?: unknown; on?: unknown } | null;
      if (row && typeof row === 'object' && typeof row.kind === 'string' && LIVE_ROW_KINDS.includes(row.kind) && row.on === false) off = true;
    }
  });
  return off;
}

/**
 * Should a node made for live shows warn in a project that is not live? Only when the project was set by hand to making a file, or an
 * Output has a live row switched off. Otherwise (the common case: a new Output saves a file by default) no note, so a Camera In does not nag.
 */
export const liveNoteApplies = (doc: Pick<GraphDoc, 'nodes' | 'project'>): boolean => doc.project.workMode === 'render' || hasLiveRowOff(doc);

/** True when the project can do at least one thing (an empty new project cannot yet). */
export const hasAnyAbility = (a: ProjectAbilities): boolean => a.live || a.file || a.game;

/**
 * The work mode the project behaves with. An explicit `project.workMode` (older files, or "Set it by hand") always wins, so old
 * projects behave exactly as before. Without one: 'live' when it only goes live, else undefined.
 */
export function effectiveWorkMode(doc: Pick<GraphDoc, 'nodes' | 'project'> & { kind?: string }, registry: Pick<Registry, 'get'>): 'live' | 'render' | undefined {
  const explicit = doc.project.workMode;
  if (explicit === 'live' || explicit === 'render') return explicit;
  const a = abilitiesOf(doc, registry);
  // Only "live" is derived. A project that just has an Output stays undefined ("both"), exactly as before this change: nearly every
  // project has an Output, and going live does not show on the graph yet, so "file only" cannot be told from "not sure".
  if (a.live && !a.file) return 'live';
  return undefined;
}

/** One plain line for Project settings: what the graph makes right now. */
export function abilitiesLine(a: ProjectAbilities): string {
  if (a.live && a.file) return 'This project goes live and makes a file.';
  if (a.live) return 'This project goes live.';
  if (a.file) return 'This project makes a file.';
  return 'Nothing yet: add an Output.';
}

/**
 * The "Made for" note for a node: null when the project already has one of the node's `madeFor` abilities, when the node has no
 * `madeFor`, or when the project cannot do anything yet (an empty new project shows no note).
 */
export function madeForNote(madeFor: readonly MadeFor[] | undefined, a: ProjectAbilities): string | null {
  if (!madeFor || madeFor.length === 0 || !hasAnyAbility(a)) return null;
  if (madeFor.some((m) => a[m])) return null;
  const wants = madeFor.length === 1 ? madeFor[0] : null;
  if (wants === 'game') return 'Made for games. Add a game controller to play.';
  const what = madeFor.map((m) => (m === 'live' ? 'live shows' : m === 'file' ? 'making a file' : 'games')).join(' and ');
  const has = a.live && a.file ? 'This project goes live and makes a file' : a.live ? 'This project only goes live' : a.file ? 'This project only makes a file' : 'This project is a game';
  return `Made for ${what}. ${has}.`;
}
