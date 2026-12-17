/**
 * Screen Wall forwarding tree: screens pass the picture on, so the computer does not send it to every screen.
 *
 * Pure (no network, no clock of its own): `planTree` decides each screen's parent, `pathDelays` and `syncDelays` work out how long each screen
 * should wait so the whole wall shows the same moment. src/io/wall.ts feeds it the measurements and sends the answer as `tree` / `delay` messages.
 * Rules: the operator feeds at most `directMax` screens; a screen forwards to at most `childMax` (2); depth at most `maxDepth` (3, the operator's
 * own screens are depth 1); parents with low delay on the same network are preferred; a forwarded screen whose link is bad is moved (once per
 * `moveCooldownMs`) to another parent or, failing that, straight to the operator even above `directMax`.
 */
import { isBad, type LinkHealth } from './link-health';

export type Routing = 'auto' | 'direct' | 'tree';
export const ROUTING_VALUES: readonly Routing[] = ['auto', 'direct', 'tree'];
export const DIRECT_MAX_DEFAULT = 4;

export interface TreeOptions {
  directMax: number;
  childMax: number;
  maxDepth: number;
  moveCooldownMs: number;
}
export const TREE_DEFAULTS: TreeOptions = { directMax: DIRECT_MAX_DEFAULT, childMax: 2, maxDepth: 3, moveCooldownMs: 20_000 };

/** What the planner knows about one screen (in the order they joined). */
export interface TreeScreen {
  id: string;
  /** delay of this screen's own incoming hop in ms (half its round trip), null = not measured yet */
  hopMs: number | null;
  /** it is on the operator's own network (its link to the operator or to its parent is Wi-Fi/LAN) */
  lan: boolean;
  /** its incoming link is bad (the delay manager's rules) */
  bad: boolean;
}

export interface TreePlan {
  /** screen id -> parent screen id, null = fed by the operator */
  parent: Map<string, string | null>;
  /** when each screen was last given a new parent (ms, the caller's clock) */
  movedAt: Map<string, number>;
  /** screens that were sent to the operator because nothing else worked: they stay there */
  forced: Set<string>;
}
export const emptyPlan = (): TreePlan => ({ parent: new Map(), movedAt: new Map(), forced: new Set() });

/** Clamp the setting: 1-16 screens fed directly. */
export function directMaxOf(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : DIRECT_MAX_DEFAULT;
  return Math.min(16, Math.max(1, n));
}
export function routingOf(v: unknown): Routing {
  return v === 'direct' || v === 'tree' || v === 'auto' ? v : 'auto';
}

/** Does this setting pass pictures on for this many screens? 'direct' never; the others only above `directMax` (up to that, nothing is forwarded). */
export function forwarding(routing: Routing, screens: number, directMax: number): boolean {
  return routing !== 'direct' && screens > directMax;
}

const UNKNOWN_HOP_MS = 60;
/** The cost of a hop through a screen that is not on the same network as the one being placed. */
const NETWORK_PENALTY_MS = 150;

/** Delay from the operator to each screen: the sum of the hops up the tree plus a re-encode cost per forwarding screen. Cycle-safe. */
export const FORWARD_COST_MS = 40;
export function pathDelays(parent: ReadonlyMap<string, string | null>, hopMs: (id: string) => number | null): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (id: string, seen: Set<string>): number => {
    const have = out.get(id);
    if (have !== undefined) return have;
    if (seen.has(id)) return 0;
    seen.add(id);
    const p = parent.get(id) ?? null;
    const own = hopMs(id) ?? UNKNOWN_HOP_MS;
    const v = p === null || !parent.has(p) ? own : walk(p, seen) + FORWARD_COST_MS + own;
    out.set(id, v);
    return v;
  };
  for (const id of parent.keys()) walk(id, new Set());
  return out;
}

/** How long each screen should hold the picture back so that all show the same moment: the slowest total (at most `cap`) minus its own. */
export const DELAY_CAP_MS = 400;
export function syncDelays(path: ReadonlyMap<string, number>, cap = DELAY_CAP_MS): Map<string, number> {
  let slowest = 0;
  for (const v of path.values()) slowest = Math.max(slowest, v);
  const target = Math.min(cap, slowest);
  const out = new Map<string, number>();
  for (const [id, v] of path) out.set(id, Math.max(0, Math.min(cap, Math.round(target - v))));
  return out;
}

/** Only tell a screen again when its delay moved by this much (ms), so the wall does not shimmer. */
export const DELAY_STEP_MS = 25;
export const delayChanged = (sent: number | undefined, next: number): boolean => sent === undefined ? next > 0 : Math.abs(sent - next) >= DELAY_STEP_MS;

/**
 * One planning round. `prev` is the plan in force (the caller keeps it and passes the result back next time).
 * With `forward` false every screen is fed directly. Otherwise earlier assignments are kept while they stay valid.
 */
export function planTree(screens: readonly TreeScreen[], prev: TreePlan, now: number, forward: boolean, opts: TreeOptions = TREE_DEFAULTS): TreePlan {
  const by = new Map(screens.map((s) => [s.id, s]));
  const parent = new Map<string, string | null>();
  const movedAt = new Map<string, number>();
  const forced = new Set<string>();
  for (const s of screens) if (prev.movedAt.has(s.id)) movedAt.set(s.id, prev.movedAt.get(s.id)!);
  if (!forward) {
    for (const s of screens) parent.set(s.id, null);
    return { parent, movedAt, forced };
  }
  for (const id of prev.forced) if (by.has(id)) forced.add(id);

  // 1. keep what still holds
  const avoid = new Map<string, string>(); // a bad screen must not get the same parent again
  for (const s of screens) {
    const p = prev.parent.get(s.id);
    if (p === undefined) continue; // new
    if (p === null) { parent.set(s.id, null); continue; }
    const canMove = now - (movedAt.get(s.id) ?? -Infinity) >= opts.moveCooldownMs;
    if (!by.has(p)) continue; // the parent left: placed again at once
    if (s.bad && canMove) { avoid.set(s.id, p); movedAt.set(s.id, now); continue; }
    parent.set(s.id, p);
  }
  // drop what breaks the limits (cycles, depth, children); lower in the list = joined later = moved first
  const depthOf = (id: string): number => {
    let d = 1;
    const seen = new Set([id]);
    let p = parent.get(id) ?? null;
    while (p !== null) {
      if (seen.has(p) || !parent.has(p)) return Infinity;
      seen.add(p);
      d++;
      p = parent.get(p) ?? null;
    }
    return d;
  };
  for (let again = true; again;) {
    again = false;
    for (const s of screens) {
      if (!parent.has(s.id) || parent.get(s.id) === null) continue;
      if (depthOf(s.id) > opts.maxDepth) { parent.delete(s.id); again = true; }
    }
    const kids = new Map<string, string[]>();
    for (const s of screens) {
      const p = parent.get(s.id);
      if (p) kids.set(p, [...(kids.get(p) ?? []), s.id]);
    }
    for (const list of kids.values()) for (const id of list.slice(opts.childMax)) { parent.delete(id); again = true; }
  }
  // too many fed directly although nothing forces them: the later ones go under a screen (kept ones stay)
  let direct = screens.filter((s) => parent.get(s.id) === null).length;
  for (let i = screens.length - 1; i >= 0 && direct > opts.directMax; i--) {
    const s = screens[i];
    if (parent.get(s.id) === null && !forced.has(s.id)) { parent.delete(s.id); direct--; }
  }

  // 2. place the rest, in join order
  const hop = (id: string) => by.get(id)?.hopMs ?? UNKNOWN_HOP_MS;
  const kidsOf = (id: string) => screens.filter((s) => parent.get(s.id) === id).length;
  const pathOf = (id: string): number => pathDelays(parent, (x) => by.get(x)?.hopMs ?? null).get(id) ?? hop(id);
  for (const s of screens) {
    if (parent.has(s.id)) continue;
    const wasBad = avoid.has(s.id);
    if (!wasBad && direct < opts.directMax) { parent.set(s.id, null); direct++; continue; }
    let best: string | null = null;
    let bestCost = Infinity;
    for (const c of screens) {
      if (c.id === s.id || !parent.has(c.id) || c.bad || c.id === avoid.get(s.id)) continue;
      if (kidsOf(c.id) >= opts.childMax || depthOf(c.id) >= opts.maxDepth) continue;
      // a screen below s would make a cycle
      let q = parent.get(c.id) ?? null;
      let cyc = false;
      for (let n = 0; q !== null && n < 10; n++) { if (q === s.id) { cyc = true; break; } q = parent.get(q) ?? null; }
      if (cyc) continue;
      const cost = pathOf(c.id) + (c.lan === s.lan ? 0 : NETWORK_PENALTY_MS) + 15 * depthOf(c.id) + 10 * kidsOf(c.id);
      if (cost < bestCost) { bestCost = cost; best = c.id; }
    }
    parent.set(s.id, best);
    if (best === null) { direct++; if (wasBad || direct > opts.directMax) forced.add(s.id); }
    if (wasBad || !prev.parent.has(s.id)) movedAt.set(s.id, now);
  }
  for (const id of [...forced]) if (parent.get(id) !== null) forced.delete(id);
  return { parent, movedAt, forced };
}

/** The children of each screen in a plan, in join order. */
export function childrenOf(plan: TreePlan, order: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const id of order) {
    const p = plan.parent.get(id);
    if (p) out.set(p, [...(out.get(p) ?? []), id]);
  }
  return out;
}

/** A screen's health as the planner needs it. `fromScreen` = what the screen reported about its own incoming link (preferred), `byOperator` = what the operator measured on its own connection. */
export function screenInput(id: string, fromScreen: { health: LinkHealth; lan: boolean } | null, byOperator: LinkHealth | null, parentLan: boolean): TreeScreen {
  const h = fromScreen?.health ?? byOperator;
  const rtt = h?.rttMs ?? null;
  const lan = fromScreen ? fromScreen.lan && parentLan : (byOperator?.sameLan ?? false);
  return { id, hopMs: rtt === null ? null : Math.round(rtt / 2), lan, bad: h ? isBad(h) : false };
}

/** Words for the screen list: "via Screen 2 · 80 ms" (the delay from the operator through the chain), or '' for a screen fed directly. */
export function viaLabel(parentName: string | null, totalMs: number | null): string {
  if (!parentName) return '';
  return totalMs === null ? `via ${parentName}` : `via ${parentName} · ${Math.round(totalMs)} ms`;
}
