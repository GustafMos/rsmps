/**
 * Viewport culling for the node graph. Only what is near the visible part of the graph is drawn; the rest is not mounted at all.
 * Everything here works on the store (world coordinates), never on the DOM, so frame-all, jump-to-node, export and wire routing
 * still see every node.
 */
export interface CullWindow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How far past the screen edge (in screens) nodes stay drawn, and how close the screen may get to the window's edge before it is moved. */
export const CULL_MARGIN = 0.5;
export const CULL_TRIGGER = 0.15;

interface View {
  x: number;
  y: number;
  zoom: number;
}

/** The visible graph area in world coordinates, grown by `screens` of the panel size on every side. */
export function viewWorld(view: View, size: { w: number; h: number }, screens: number): CullWindow {
  const z = view.zoom || 1;
  const mw = (size.w * screens) / z;
  const mh = (size.h * screens) / z;
  const x0 = -view.x / z;
  const y0 = -view.y / z;
  return { x0: x0 - mw, y0: y0 - mh, x1: x0 + size.w / z + mw, y1: y0 + size.h / z + mh };
}

const contains = (outer: CullWindow, inner: CullWindow) => inner.x0 >= outer.x0 && inner.y0 >= outer.y0 && inner.x1 <= outer.x1 && inner.y1 <= outer.y1;

/** The window to draw for this view: the current one while the screen is still well inside it (so panning does not re-render), a fresh one otherwise. */
export function nextWindow(cur: CullWindow | null, view: View, size: { w: number; h: number }): CullWindow {
  const fresh = viewWorld(view, size, CULL_MARGIN);
  // keep the window while the screen is well inside it, but not when it has become far bigger than needed (after zooming in)
  if (cur && contains(cur, viewWorld(view, size, CULL_TRIGGER)) && cur.x1 - cur.x0 < (fresh.x1 - fresh.x0) * 2.2) return cur;
  return fresh;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const boxInWindow = (win: CullWindow | null, b: Box) => !win || (b.x + b.w >= win.x0 && b.x <= win.x1 && b.y + b.h >= win.y0 && b.y <= win.y1);

/** Size to assume for a node whose real size is not known yet. */
export const GUESS_SIZE = { w: 340, h: 700 };

/** The nodes to mount: those touching the window, plus selected ones (a small selection stays alive so keys and toolbars keep working). Order is kept. */
export function visibleNodes<N extends { id: string; x: number; y: number }>(nodes: readonly N[], win: CullWindow | null, sizeOf: (id: string) => { w: number; h: number } | undefined, selected: ReadonlySet<string>): N[] {
  if (!win) return nodes as N[];
  const keepSel = selected.size <= 40;
  return nodes.filter((n) => {
    if (keepSel && selected.has(n.id)) return true;
    const s = sizeOf(n.id) ?? GUESS_SIZE;
    return boxInWindow(win, { x: n.x, y: n.y, w: s.w, h: s.h });
  });
}

/** A wire is drawn when the box around its two ends (plus room for the bends) touches the window. */
export function wireInWindow(win: CullWindow | null, a: { x: number; y: number }, b: { x: number; y: number }, pad = 240): boolean {
  if (!win) return true;
  const x = Math.min(a.x, b.x) - pad;
  const y = Math.min(a.y, b.y) - pad;
  return boxInWindow(win, { x, y, w: Math.abs(a.x - b.x) + pad * 2, h: Math.abs(a.y - b.y) + pad * 2 });
}
