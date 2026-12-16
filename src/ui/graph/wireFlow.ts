/**
 * Wire states for the Floating cards look: the wires show what the graph is doing.
 *
 *   off        a node at one end is switched off (bypassed)          grey dashes
 *   computing  the node the wire comes from has a running job        round dots marching, faint glow
 *   cached     the node it comes from is frozen behind a bake, or is the bake (its bake is current)   solid + steady glow
 *   live       playing, and the node it comes from ran just now      solid + glow + small dots drifting
 *   still      everything else                                       plain (one short pulse when an edit made the node run again)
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

export type WireState = 'off' | 'computing' | 'cached' | 'live' | 'still';

export const MAX_MOVING = 48;
export const MAX_GLOW_WIRES = 300;
export const MAX_PULSES = 24;
export const UPDATE_MS = 250;
/** A node counts as "ran recently" for this long after it last showed up in the player's timings (they are published 4 times a second). */
export const RAN_MS = 1200;
const PULSE_GAP_MS = 1000;
const PULSE_MS = 1100;
/** After an edit, a node that runs again pulses its wires for this long. */
const EDIT_WINDOW_MS = 2000;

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
  /** Full ids that ran in the recent frames. */
  ran: ReadonlySet<string>;
}

/** The state of every wire (see the table above). The state of a wire is the state of the node it comes from. */
export function wireStates(i: WireStateInput): Map<string, WireState> {
  const out = new Map<string, WireState>();
  for (const e of i.edges) {
    const a = e.from.node;
    const fa = i.fullId(a);
    let s: WireState;
    if (i.bypassed.has(a) || i.bypassed.has(e.to.node)) s = 'off';
    else if (i.active.has(fa)) s = 'computing';
    else if (i.frozen.has(a) || i.baked?.has(a)) s = 'cached';
    else if (i.playing && i.ran.has(fa)) s = 'live';
    else s = 'still';
    out.set(e.id, s);
  }
  return out;
}

/**
 * Which wires may move: at most `cap`, the ones upstream of the viewed node first, then the others in the order given.
 * Only wires in a moving state (computing / live) are candidates.
 */
export function pickMoving(order: readonly string[], states: ReadonlyMap<string, WireState>, upstream: ReadonlySet<string>, cap = MAX_MOVING): Set<string> {
  const moves = (id: string) => {
    const s = states.get(id);
    return s === 'live' || s === 'computing';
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
  const lastPulse = new Map<string, number>();
  const lastRanAt = new Map<string, number>(); // full id -> time it was last in the timings
  let lastTimings: unknown = null;
  let freshRan: ReadonlySet<string> = new Set();
  let lastGraph = ed.state.graph;
  let lastEdit = 0;
  let states = new Map<string, WireState>();
  let moving = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRun = 0;
  let motion = '';
  let nog = false;
  let pulseUntil = 0;
  let stopped = false;

  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let onScreen = true;

  const gOf = (id: string): SVGGElement | null => graphCtl.edgeFx.get(id) ?? null;
  // `fx` is the wire's group of extra paths; the attributes go on its parent, the wire's own <g>
  const write = (id: string, fx: SVGGElement) => {
    const g = fx.parentElement;
    const s = states.get(id);
    if (!s || !g) return;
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
      freshRan = fresh;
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
    states = wireStates({ edges, fullId: (id) => prefix + id, bypassed, active, frozen, baked, playing: pl.playing, ran });

    const anyMoving = pl.playing || active.size > 0;
    const allowed = appSettingsStore.get().wireMotion && !reduce?.matches && !document.hidden && onScreen;
    const order = [...graphCtl.edgeFx.keys()];
    const upstream = upstreamWires(edges, st.viewedNodeId ? (st.viewedNodeId.startsWith(prefix) ? st.viewedNodeId.slice(prefix.length) : null) : null);
    moving = allowed && anyMoving ? pickMoving(order, states, upstream) : new Set();

    // a wire's value changed while not playing: one pulse along the wires of the nodes that ran again
    const pulses: string[] = [];
    if (allowed && !pl.playing && now - lastEdit < EDIT_WINDOW_MS) {
      for (const e of edges) {
        const id = e.id;
        if (!graphCtl.edgeFx.has(id) || !freshRan.has(prefix + e.from.node)) continue;
        const s = states.get(id);
        if (s === 'off' || s === 'computing') continue;
        if (now - (lastPulse.get(id) ?? -1e9) < PULSE_GAP_MS) continue;
        pulses.push(id);
      }
      freshRan = new Set(); // one pulse per run, not one per update
      if (pulses.length > MAX_PULSES) pulses.length = 0;
    }

    for (const [id, g] of graphCtl.edgeFx) write(id, g);
    if (pulses.length) {
      pulseUntil = now + PULSE_MS;
      setTimeout(schedule, PULSE_MS + 50); // one more pass to switch the motion off again
    }
    for (const id of pulses) {
      const g = gOf(id)?.parentElement;
      if (!g) continue;
      lastPulse.set(id, now);
      g.removeAttribute('data-pulse');
      requestAnimationFrame(() => g.setAttribute('data-pulse', '')); // removed first, set a frame later: restarts the animation
    }
    // root switches: motion allowed at all, and no glow on a graph with very many wires
    const nextMotion = allowed && (anyMoving || pulses.length > 0 || now < pulseUntil) ? 'on' : '';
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
  const onEnd = (ev: AnimationEvent) => {
    if (ev.animationName !== 'wfx-pulse') return;
    (ev.target as Element | null)?.closest('.rs-wire-g')?.removeAttribute('data-pulse');
  };
  root.addEventListener('animationend', onEnd);

  const unsubs = [
    playerStore.subscribe(schedule),
    processStore.subscribe(schedule),
    ed.store.subscribe(() => {
      const g = ed.state.graph;
      if (g !== lastGraph) {
        lastGraph = g;
        lastEdit = performance.now();
      }
      schedule();
    }),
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
    root.removeEventListener('animationend', onEnd);
    root.removeAttribute('data-wm');
    root.removeAttribute('data-wnog');
    graphCtl.onFxMount = null;
  };
}
