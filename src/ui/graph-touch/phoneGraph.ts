/** Small-screen helpers for the node graph that need the editor but not the graph's own files: legible framing and compact nodes. */
import type { AppCtx } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { boundsOf, nodeRects } from '../lib/geometry';
import { phoneFrame } from './pure';

/** Below this zoom node titles are too small to read on a phone. */
export const MIN_LEGIBLE_ZOOM = 0.8;
/** The Frame button shows the whole graph down to this zoom: two nodes under each other still fit a phone held sideways. */
export const MIN_WHOLE_ZOOM = 0.4;

/**
 * The phone's frame of the graph, in the whole panel. All of the graph when it fits at MIN_WHOLE_ZOOM or larger (`whole`, the Frame button), else all of it
 * when it fits readably (MIN_LEGIBLE_ZOOM), else a readable size around the selected node (or the first node, left to right).
 * Whole-graph overviews are what the pinch gesture is for; this is the default view.
 */
export function frameLegible(app: AppCtx, opts: { whole?: boolean } = {}): void {
  const { ed, io, graphCtl: ctl } = app;
  const r = ctl.rect();
  if (r.width < 50 || r.height < 50) return; // the panel is hidden (another tab): framing now would fit the graph into nothing
  const rects = nodeRects(ed.state.level, io.registry);
  const b = boundsOf(rects.values());
  if (!b) {
    frameGraph(app);
    return;
  }
  const nodes = ed.state.level.nodes;
  const sel = nodes.find((n) => ed.state.selection.includes(n.id));
  const first = sel ?? [...nodes].sort((p, q) => p.x - q.x || p.y - q.y)[0];
  const fr = first ? rects.get(first.id) : undefined;
  const focus = fr ? { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 } : null;
  const v = phoneFrame(b, { width: r.width, height: r.height }, MIN_LEGIBLE_ZOOM, focus, { wholeFrom: opts.whole ? MIN_WHOLE_ZOOM : MIN_LEGIBLE_ZOOM });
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
