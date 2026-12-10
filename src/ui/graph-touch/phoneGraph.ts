/** Small-screen helpers for the node graph that need the editor but not the graph's own files: legible framing and compact nodes. */
import type { AppCtx } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { legibleView } from './pure';

/** Below this zoom node titles are too small to read on a phone. */
export const MIN_LEGIBLE_ZOOM = 0.8;

/**
 * "Frame all", then, if that made everything tiny, zoom in to a readable size around the selected node (or the first node, left to
 * right). Whole-graph overviews are what the pinch gesture is for; this is the default view.
 */
export function frameLegible(app: AppCtx, min = MIN_LEGIBLE_ZOOM): void {
  const { ed, graphCtl: ctl } = app;
  const r = ctl.rect();
  if (r.width < 50 || r.height < 50) return; // the panel is hidden (another tab): framing now would fit the graph into nothing
  frameGraph(app);
  const nodes = ed.state.level.nodes;
  const sel = nodes.find((n) => ed.state.selection.includes(n.id));
  const first = sel ?? [...nodes].sort((a, b) => a.x - b.x || a.y - b.y)[0];
  const focus = first ? { x: first.x + 100, y: first.y + 40 } : undefined;
  const v = legibleView(ctl.view, { width: r.width, height: r.height }, min, focus);
  if (v === ctl.view) return;
  ctl.view.x = v.x;
  ctl.view.y = v.y;
  ctl.view.zoom = v.zoom;
  ctl.fitView = null; // a panel resize must not refit over this
  ctl.applyView();
}

/** Collapse every expanded node to title + sockets (one undo step), or expand them all when none is expanded. */
export function toggleCompactAll(app: AppCtx): void {
  const { ed } = app;
  const nodes = ed.state.level.nodes.filter((n) => !n.type.startsWith('@'));
  const open = nodes.filter((n) => !n.collapsed);
  if (open.length) ed.toggleCollapse(open.map((n) => n.id));
  else if (nodes.length) ed.toggleCollapse(nodes.map((n) => n.id));
}
