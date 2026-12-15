/**
 * While a wire is being dragged: which nodes can take it (they get an outline) and, for the node the wire comes close to, which of its
 * HIDDEN inputs open up so one can be dropped on. Pure: the gesture layers (mouse / finger drag) feed it and write the answer to
 * `nodeViewStore` (`setWireHints`). Nothing here is saved; dropping pins the input (`Editor.pinPort`) so it stays.
 */
import type { Registry } from '../../engine/define';
import { defOf } from '../../engine/group';
import type { Edge, GraphDoc, NodeInstance } from '../../engine/types';
import { compatibleSockets } from './compat';
import { effectivePins, isParamPort, layoutFor, visibleParams } from './layout';

/** How close (screen pixels) the wire's end must come to a node before its hidden inputs open. */
export const NEAR_PX = 60;
/** The most hidden inputs that open at once (a 3D object has dozens of numbers). */
export const MAX_OPENED = 8;

export interface NodeRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Distance from a point to a rectangle (0 inside). */
export function rectDistance(r: NodeRect, p: { x: number; y: number }): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** The settings of a node that can take this wire but have no row and dot on the face now (so would need opening). */
export function hiddenCompatible(g: GraphDoc, reg: Registry, node: NodeInstance, from: Edge['from']): string[] {
  const def = defOf(reg, node);
  if (!def || node.collapsed || node.showAll) return [];
  const shownPins = new Set(effectivePins(def, node));
  const wired = new Set(g.edges.filter((e) => e.to.node === node.id).map((e) => e.to.port));
  const visible = new Map(visibleParams(def, node.params).map(([k, p]) => [k, p] as const));
  const out: string[] = [];
  for (const c of compatibleSockets(g, reg, node.id, from)) {
    // an input the node keeps out of sight until asked for (the Mask socket of Only affect) opens for a wire that fits it
    if (c.kind === 'input') {
      const d = (def.inputs as Record<string, { visibleIf?: (p: Record<string, unknown>) => boolean }>)[c.port];
      if (d?.visibleIf && !c.wired && !shownPins.has(c.port)) {
        let shown = true;
        try { shown = d.visibleIf({ ...node.params, __pinned: [...shownPins] }); } catch { /* keep it hidden-safe */ }
        if (!shown) out.push(c.port);
      }
      continue;
    }
    if (c.kind !== 'param' || !isParamPort(def, c.port) || wired.has(c.port) || shownPins.has(c.port)) continue;
    // a plain setting must be visible now; a bundle or Motion port (no setting of its own) opens with its settings
    if (c.port in def.params && !visible.has(c.port)) continue;
    out.push(c.port);
  }
  return out;
}

export interface WireHints {
  /** Nodes that could take the wire (outlined). */
  accepts: string[];
  /** The one node the wire is close to, with the hidden inputs to open. */
  near: Record<string, string[]>;
}

/**
 * `rects` should hold only the nodes on screen (the caller filters), `cache` memoises "can this node take the wire" for the whole drag
 * (the answer does not change while dragging), so a pointer move only measures distances.
 */
export function wireHints(
  g: GraphDoc,
  reg: Registry,
  from: Edge['from'],
  rects: readonly NodeRect[],
  point: { x: number; y: number },
  radius: number,
  cache: Map<string, string[] | null>,
): WireHints {
  const accepts: string[] = [];
  let best: { id: string; d: number } | null = null;
  for (const r of rects) {
    if (r.id === from.node) continue;
    let hidden = cache.get(r.id);
    if (hidden === undefined) {
      const node = g.nodes.find((n) => n.id === r.id);
      const can = node ? compatibleSockets(g, reg, r.id, from).length > 0 : false;
      hidden = can && node ? hiddenCompatible(g, reg, node, from) : can ? [] : null;
      cache.set(r.id, hidden);
    }
    if (hidden === null) continue;
    accepts.push(r.id);
    const d = rectDistance(r, point);
    if (d <= radius && hidden.length && (!best || d < best.d)) best = { id: r.id, d };
  }
  const near: Record<string, string[]> = {};
  if (best) near[best.id] = (cache.get(best.id) ?? []).slice(0, MAX_OPENED);
  return { accepts, near };
}

/** The rectangles of the nodes inside (or within `pad` of) the visible world area: only these are ever looked at while a wire is dragged. */
export function visibleRects(g: GraphDoc, reg: Registry, view: { x0: number; y0: number; x1: number; y1: number }, pad = 0): NodeRect[] {
  const out: NodeRect[] = [];
  for (const n of g.nodes) {
    // a cheap box test before the layout: the widest a node can be is its fixed width, the tallest is bounded by the layout cache
    if (n.x > view.x1 + pad || n.y > view.y1 + pad || n.x + 240 < view.x0 - pad) continue;
    const l = layoutFor(g, n, reg.get(n.type));
    if (n.y + l.height < view.y0 - pad || n.x + l.width < view.x0 - pad) continue;
    out.push({ id: n.id, x: n.x, y: n.y, w: l.width, h: l.height });
  }
  return out;
}
