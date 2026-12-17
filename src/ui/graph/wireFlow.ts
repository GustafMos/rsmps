/**
 * Wire states for the Floating cards look: the wires show what the graph is doing.
 *
 *   off        a switched-off (bypassed) node at one end, and the wire does not pass through it   grey dashes
 *   skip       a wire through a switched-off node that passes its picture on (its pass-through input, and its outputs): "skipped,
 *              the picture still flows"                              family colour, dimmer, short dashes; dots drift while the node
 *                                                                    upstream of the switched-off node is live (it is see-through)
 *   computing  the node the wire comes from has a running job        round dots marching, faint glow
 *   cached     the node it comes from is frozen behind a bake, or is the bake (its bake is current)   solid + steady glow
 *   live       playing, and the node it comes from is part of what is being drawn and the view is not a still (or it ran just now)
 *                                                                    solid + glow + small dots drifting
 *   still      everything else                                       a plain wire
 *
 * "Live" does NOT depend on the Speed panel's measuring: the player only publishes per-node timings while that is on (and not at all
 * while frames replay from the cache), so timings are only an extra signal. The main one: playing, the node is upstream of the viewed
 * node, and the engine did not find the viewed picture still (`PlayerState.viewStill`). The engine answers that for the whole view only,
 * so a still picture inside a moving graph is drawn live too.
 *
 * A bypassed node passes inputs through by the engine's rule (see `bypassPasses`): each input goes to the first free output of the same
 * type. For deciding live / cached / computing, a passing bypassed node is see-through: its wires follow the real source behind it.
 *
 * Cheapness (the picture must never pay for the wires): React is not involved. Each wire's <g> gets a `data-ws` attribute from here
 * (only when it changed), the graph root gets `data-wm` while anything may move, and the drawing is CSS in look-float.css: wider faint
 * copies of the path for the glow (no filters), `stroke-dashoffset` with `steps()` for the motion. States are worked out at most
 * 4 times a second by the pure `wireStates`; at most MAX_MOVING wires move at once; above MAX_GLOW_WIRES wires there is no glow at all.
 * Motion stops when nothing plays or runs, the tab is hidden, the graph is off screen, the user asked for no motion, or
 * `prefers-reduced-motion` is on; during a pan / drag the CSS pauses it.
 */
import { PATH_SEP } from '../../engine/group';
import type { Edge } from '../../engine/types';
import { frozenIds, servingBakeIds } from '../store/bake';
import type { AppCtx } from '../store/context';
import { processStore } from '../store/processes';
import { isActiveJob } from '../lib/process';
import { appSettingsStore } from '../settings/prefs';

export type WireState = 'off' | 'skip' | 'computing' | 'cached' | 'live' | 'still';

const NO_IDS: ReadonlySet<string> = new Set();

export const MAX_MOVING = 48;
export const MAX_GLOW_WIRES = 300;
export const UPDATE_MS = 250;
/** A node counts as "ran recently" for this long after it last showed up in the player's timings (they are published 4 times a second). */
export const RAN_MS = 1200;

export interface WireStateInput {
  edges: readonly Pick<Edge, 'id' | 'from' | 'to'>[];
  /** Level node id -> id in the whole project (they differ inside a group). */
  fullId: (id: string) => string;
  bypassed: ReadonlySet<string>;
  /** Full ids with a running / queued / paused job. */
  active: ReadonlySet<string>;
  frozen: ReadonlySet<string>;
  /** Bake / Cache nodes whose bake is current: their own outgoing wires are cached too. */
  baked?: ReadonlySet<string>;
  playing: boolean;
  /** Full ids that ran in the recent frames (an extra signal; only fresh while the player measures). */
  ran: ReadonlySet<string>;
  /** Level node ids that are part of the picture being played (upstream of the viewed node) while the view is not a still. */
  drawn?: ReadonlySet<string>;
  /** Bypassed node id -> input name -> the output it is passed to (`bypassPasses`). A bypassed node missing here passes nothing. */
  passes?: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export interface WireResolved {
  states: Map<string, WireState>;
  /** `skip` wires whose real source is live or computing: these may move like a live wire. */
  skipLive: Set<string>;
}

interface PassDef {
  inputs: Record<string, { type: string }>;
  outputs: Record<string, { type: string; slot?: boolean }>;
}

/** The engine's bypass rule: every input is passed to the first not yet used (non-slot) output of the same type. Input name -> output name. */
export function bypassPasses(def: PassDef): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  const outNames = Object.keys(def.outputs).filter((o) => !def.outputs[o].slot);
  for (const [name, idef] of Object.entries(def.inputs)) {
    const o = outNames.find((n) => def.outputs[n].type === idef.type && !used.has(n));
    if (o) {
      used.add(o);
      out.set(name, o);
    }
  }
  return out;
}

/** The state of every wire (see the table above). The state of a wire is the state of the node it comes from. */
export function wireStates(i: WireStateInput): Map<string, WireState> {
  return resolveWires(i).states;
}

export function resolveWires(i: WireStateInput): WireResolved {
  const states = new Map<string, WireState>();
  const skipLive = new Set<string>();
  const into = new Map<string, Pick<Edge, 'id' | 'from' | 'to'>>();
  if (i.bypassed.size) for (const e of i.edges) if (!into.has(`${e.to.node}|${e.to.port}`)) into.set(`${e.to.node}|${e.to.port}`, e);
  /** The real node a wire's picture comes from: through bypassed nodes that pass it on. Null when it stops at one that does not. */
  const sourceOf = (e: Pick<Edge, 'from'>): string | null => {
    let node = e.from.node;
    let port = e.from.port;
    for (let n = 0; n < 64; n++) {
      if (!i.bypassed.has(node)) return node;
      const m = i.passes?.get(node);
      let input: string | null = null;
      if (m) for (const [inp, out] of m) if (out === port) input = inp;
      const up = input === null ? undefined : into.get(`${node}|${input}`);
      if (!up) return null;
      node = up.from.node;
      port = up.from.port;
    }
    return null;
  };
  const liveNode = (id: string) => !!i.playing && (i.drawn?.has(id) === true || i.ran.has(i.fullId(id)));
  for (const e of i.edges) {
    const a = e.from.node;
    let s: WireState;
    if (i.bypassed.has(a) || i.bypassed.has(e.to.node)) {
      const real = sourceOf(e);
      const intoPasses = !i.bypassed.has(e.to.node) || i.passes?.get(e.to.node)?.has(e.to.port) === true;
      if (real !== null && intoPasses) {
        s = 'skip';
        if (i.active.has(i.fullId(real)) || liveNode(real)) skipLive.add(e.id);
      } else s = 'off';
    } else if (i.active.has(i.fullId(a))) s = 'computing';
    else if (i.frozen.has(a) || i.baked?.has(a)) s = 'cached';
    else if (liveNode(a)) s = 'live';
    else s = 'still';
    states.set(e.id, s);
  }
  return { states, skipLive };
}

/**
 * Which wires may move: at most `cap`, the ones upstream of the viewed node first, then the others in the order given.
 * Only wires in a moving state (computing / live, and skip wires whose real source is live: `skipLive`) are candidates.
 */
export function pickMoving(order: readonly string[], states: ReadonlyMap<string, WireState>, upstream: ReadonlySet<string>, cap = MAX_MOVING, skipLive?: ReadonlySet<string>): Set<string> {
  const moves = (id: string) => {
    const s = states.get(id);
    return s === 'live' || s === 'computing' || (s === 'skip' && skipLive?.has(id) === true);
  };
  const out = new Set<string>();
  for (const id of order) if (out.size < cap && upstream.has(id) && moves(id)) out.add(id);
  for (const id of order) if (out.size < cap && moves(id)) out.add(id);
  return out;
}

/** The wires that lead into `node` (through any number of nodes). */
export function upstreamWires(edges: readonly Pick<Edge, 'id' | 'from' | 'to'>[], node: string | null): Set<string> {
  const out = new Set<string>();
  if (!node) return out;
  const into = new Map<string, Pick<Edge, 'id' | 'from' | 'to'>[]>();
  for (const e of edges) (into.get(e.to.node) ?? into.set(e.to.node, []).get(e.to.node)!).push(e);
  const seen = new Set<string>([node]);
  const todo = [node];
  while (todo.length) {
    for (const e of into.get(todo.pop()!) ?? []) {
      out.add(e.id);
      if (!seen.has(e.from.node)) {
        seen.add(e.from.node);
        todo.push(e.from.node);
      }
    }
  }
  return out;
}

/** The nodes that lead into `node` (through any number of nodes), not `node` itself unless it is in a loop. */
export function upstreamNodes(edges: readonly Pick<Edge, 'id' | 'from' | 'to'>[], node: string | null): Set<string> {
  const out = new Set<string>();
  if (!node) return out;
  const into = new Map<string, string[]>();
  for (const e of edges) (into.get(e.to.node) ?? into.set(e.to.node, []).get(e.to.node)!).push(e.from.node);
  const todo = [node];
  while (todo.length) {
    for (const f of into.get(todo.pop()!) ?? []) {
      if (!out.has(f)) {
        out.add(f);
        todo.push(f);
      }
    }
  }
  return out;
}

/** The node of this level that the viewed node (a full path id) is, or sits inside (a group). Null when the view is elsewhere. */
export function viewedAtLevel(viewed: string | null, prefix: string): string | null {
  if (!viewed || !viewed.startsWith(prefix)) return null;
  const rest = viewed.slice(prefix.length);
  const k = rest.indexOf(PATH_SEP);
  return k < 0 ? rest : rest.slice(0, k);
}

/** A path id and each of its parents ("a/b/c" -> a, a/b, a/b/c): a group "ran" when something inside it did. */
function addWithParents(into: Set<string>, id: string): void {
  let at = 0;
  for (;;) {
    const k = id.indexOf(PATH_SEP, at);
    if (k < 0) break;
    into.add(id.slice(0, k));
    at = k + PATH_SEP.length;
  }
  into.add(id);
}

/**
 * Start driving the wire states of the graph in `app` (float look). Returns the stop function. Safe to call in the classic look:
 * it then does nothing (the wires have no extra paths).
 */
export function installWireFlow(app: AppCtx, root: HTMLElement): () => void {
  const { ed, playerStore, graphCtl } = app;
  const written = new Map<string, string>(); // edge id -> "state|moving" as last written
  const lastRanAt = new Map<string, number>(); // full id -> time it was last in the timings
  let lastTimings: unknown = null;
  let states = new Map<string, WireState>();
  let moving = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRun = 0;
  let upKey: { edges: unknown; view: string | null } = { edges: null, view: null };
  let upNodes: ReadonlySet<string> = NO_IDS;
  let upWires: ReadonlySet<string> = NO_IDS;
  let motion = '';
  let nog = false;
  let stopped = false;

  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let onScreen = true;

  // `fx` is the wire's group of extra paths; the attributes go on its parent, the wire's own <g>
  const write = (id: string, fx: SVGGElement) => {
    const g = fx.parentElement;
    const s = states.get(id);
    if (!s || !g) return;
    // the copy drawn above the nodes (a wire with no clean route) follows the state too, so it does not look solid next to a switched-off node
    const over = graphCtl.edgeEls.get(id)?.[2];
    if (over && over.getAttribute('data-ws') !== s) over.setAttribute('data-ws', s);
    const v = `${s}|${moving.has(id) ? 1 : 0}`;
    if (written.get(id) === v) return;
    written.set(id, v);
    g.setAttribute('data-ws', s);
    if (moving.has(id)) g.setAttribute('data-mv', '');
    else g.removeAttribute('data-mv');
  };

  const run = () => {
    timer = null;
    if (stopped) return;
    lastRun = performance.now();
    const now = lastRun;
    if (appSettingsStore.get().look !== 'float') {
      // classic look: the wires have no extra paths; nothing to do
      if (motion) root.removeAttribute('data-wm');
      motion = '';
      return;
    }
    const st = ed.state;
    const level = st.level;
    const pl = playerStore.get();
    const jobs = processStore.get().jobs;
    const project = st.activeProject ?? 'project';
    const active = new Set<string>();
    for (const j of jobs) if (j.project === project && isActiveJob(j)) active.add(j.node);
    // who ran: remembered for RAN_MS because the player publishes only some frames
    if (pl.timings !== lastTimings) {
      lastTimings = pl.timings;
      const fresh = new Set<string>();
      for (const id of pl.timings.keys()) addWithParents(fresh, id);
      for (const id of fresh) lastRanAt.set(id, now);
      if (lastRanAt.size > 4000) for (const [k, t] of lastRanAt) if (now - t > RAN_MS) lastRanAt.delete(k);
    }
    const ran = new Set<string>();
    if (pl.playing) for (const [id, t] of lastRanAt) if (now - t < RAN_MS) ran.add(id);
    const prefix = st.path.length ? st.path.join(PATH_SEP) + PATH_SEP : '';
    const bypassed = new Set<string>();
    for (const n of level.nodes) if (n.bypass) bypassed.add(n.id);
    const frozen = st.path.length ? new Set<string>() : frozenIds(app, st.graph);
    const baked = st.path.length ? new Set<string>() : servingBakeIds(app, st.graph);
    const edges = level.edges;
    // what is being drawn: everything upstream of the viewed node, unless the engine found the view still (cached by graph + view)
    const viewedHere = viewedAtLevel(st.viewedNodeId, prefix);
    if (upKey.edges !== edges || upKey.view !== viewedHere) {
      upKey = { edges, view: viewedHere };
      upNodes = upstreamNodes(edges, viewedHere);
      upWires = upstreamWires(edges, viewedHere);
    }
    const drawn = pl.playing && !pl.viewStill ? upNodes : NO_IDS;
    const passes = new Map<string, ReadonlyMap<string, string>>();
    for (const n of level.nodes) {
      if (!n.bypass) continue;
      const def = ed.registry.get(n.type);
      if (def) passes.set(n.id, bypassPasses(def as unknown as PassDef));
    }
    const res = resolveWires({ edges, fullId: (id) => prefix + id, bypassed, active, frozen, baked, playing: pl.playing, ran, drawn, passes });
    states = res.states;

    const anyMoving = pl.playing || active.size > 0;
    const allowed = appSettingsStore.get().wireMotion && !reduce?.matches && !document.hidden && onScreen;
    const order = [...graphCtl.edgeFx.keys()];
    moving = allowed && anyMoving ? pickMoving(order, states, upWires, MAX_MOVING, res.skipLive) : new Set();

    for (const [id, g] of graphCtl.edgeFx) write(id, g);
    // root switches: motion allowed at all, and no glow on a graph with very many wires
    const nextMotion = allowed && anyMoving ? 'on' : '';
    if (nextMotion !== motion) {
      motion = nextMotion;
      if (motion) root.setAttribute('data-wm', 'on');
      else root.removeAttribute('data-wm');
    }
    const tooMany = edges.length > MAX_GLOW_WIRES;
    if (tooMany !== nog) {
      nog = tooMany;
      if (nog) root.setAttribute('data-wnog', '');
      else root.removeAttribute('data-wnog');
    }
  };

  const schedule = () => {
    if (stopped || timer !== null) return;
    const wait = Math.max(0, UPDATE_MS - (performance.now() - lastRun));
    timer = setTimeout(run, wait);
  };

  // a freshly mounted wire (scrolled into view) gets its state at once from the last pass, and a pass is asked for
  graphCtl.onFxMount = (id, g) => {
    written.delete(id);
    write(id, g);
    schedule();
  };
  const unsubs = [
    playerStore.subscribe(schedule),
    processStore.subscribe(schedule),
    ed.store.subscribe(schedule),
    appSettingsStore.subscribe(schedule),
  ];
  const onVis = () => schedule();
  document.addEventListener('visibilitychange', onVis);
  reduce?.addEventListener?.('change', onVis);
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => {
        onScreen = es[es.length - 1]?.isIntersecting ?? true;
        schedule();
      })
    : null;
  io?.observe(root);
  schedule();

  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    unsubs.forEach((u) => u());
    document.removeEventListener('visibilitychange', onVis);
    reduce?.removeEventListener?.('change', onVis);
    io?.disconnect();
    root.removeAttribute('data-wm');
    root.removeAttribute('data-wnog');
    graphCtl.onFxMount = null;
  };
}
