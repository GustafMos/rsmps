import { useLayoutEffect, useMemo, useRef } from 'react';
import { PAGE_TYPE } from '../../engine/lib/page-blocks';
import { ExportWebsiteButton } from '../inspector/PagePanel';
import { openPageSheet } from '../inspector/pageSheet';
import { useIsPhone } from '../viewer/toolDock';
import { opensWorkspace } from '../workspace3d/model';
import { openWorkspace3d } from '../workspace3d/workspaceStore';
import { Icon, type IconName } from '../components/Icon';
import { nodeRect } from '../lib/layout';
import { useApp, useEd } from '../store/context';
import { splitMergeOffers } from '../store/split-merge';
import { bakeSelection } from '../store/bake';
import { bindingsOf } from '../keymap';
import { defOf, GROUP_TYPE, isBoundaryNode } from '../../engine/group';

/**
 * Compact banner attached above the selected nodes: the mouse / touch way to the common shortcuts. It lives outside the scaled node
 * layer (constant on-screen size), follows pan and zoom, stays inside the graph view and hides while a gesture is running.
 */
export function SelectionToolbar() {
  const app = useApp();
  const { ed, graphCtl: ctl } = app;
  const selection = useEd((s) => s.selection);
  const graph = useEd((s) => s.level);
  const el = useRef<HTMLDivElement>(null);
  const single = selection.length === 1 ? graph.nodes.find((n) => n.id === selection[0]) : undefined;
  const phone = useIsPhone();

  const rawBounds = useMemo(() => {
    const picked = graph.nodes.filter((n) => selection.includes(n.id));
    if (!picked.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of picked) {
      const r = nodeRect(graph, n, defOf(ed.registry, n));
      x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    return { x0, y0, x1, y1 };
  }, [graph, selection, ed]);
  // same box = same object: an edit elsewhere (a slider on another node) must not re-place the banner
  const lastBounds = useRef(rawBounds);
  const a = lastBounds.current, b = rawBounds;
  if (a !== b && !(a && b && a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1)) lastBounds.current = b;
  const bounds = lastBounds.current;
  const barEl = useRef<HTMLElement | null>(null);

  const place = () => {
    const t = el.current;
    if (!t || !bounds) return;
    // phone: the toolbar is docked along the bottom edge by CSS (graph-touch.css), so it never covers a node
    if (document.documentElement.dataset.vp === 'phone') {
      t.style.transform = '';
      t.style.visibility = 'visible';
      t.classList.remove('is-below');
      return;
    }
    const { x, y, zoom } = ctl.view;
    const W = ctl.root?.clientWidth ?? 800;
    const H = ctl.root?.clientHeight ?? 600;
    const w = t.offsetWidth;
    const h = t.offsetHeight;
    // A banner attached to the top-left of the selection (top-most node's title bar), flush with it.
    let top = bounds.y0 * zoom + y - h + 1;
    const below = top < 4;
    if (below) top = bounds.y1 * zoom + y - 1; // no room above: attach under the selection instead
    t.classList.toggle('is-below', below);
    const left = Math.max(4, Math.min(bounds.x0 * zoom + x, W - w - 4));
    top = Math.max(4, Math.min(top, H - h - 4));
    // The graph's own toolbar (Add, frame, tidy, search, zoom) sits top left: if the banner would land on it, attach under the selection instead.
    if (!barEl.current?.isConnected) barEl.current = ctl.root?.querySelector('.rs-graph__bar') as HTMLElement | null;
    const bar = barEl.current;
    if (!below && bar && ctl.root) {
      const root = ctl.root.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const bl = b.left - root.left, bt = b.top - root.top, br = bl + b.width, bb = bt + b.height;
      if (left < br + 4 && left + w > bl - 4 && top < bb + 4 && top + h > bt - 4) {
        top = Math.min(bounds.y1 * zoom + y - 1, H - h - 4);
        t.classList.add('is-below');
      }
    }
    const left2 = left;
    t.style.transform = `translate(${Math.round(left2)}px, ${Math.round(top)}px)`;
    t.style.visibility = bounds.x1 * zoom + x < 0 || bounds.x0 * zoom + x > W || bounds.y1 * zoom + y < 0 || bounds.y0 * zoom + y > H ? 'hidden' : 'visible';
  };
  useLayoutEffect(() => {
    place();
    ctl.viewListeners.add(place);
    return () => void ctl.viewListeners.delete(place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds, selection.length]);

  if (!bounds || !selection.length) return null;
  const offers = splitMergeOffers(graph, selection);
  const btn = (icon: IconName, label: string, tip: string, run: () => void, on = false) => (
    <button key={label} className={`rs-seltb__btn${on ? ' is-on' : ''}`} title={tip} aria-label={label} onClick={run}>
      <Icon name={icon} size={15} />
    </button>
  );
  return (
    <div ref={el} className="rs-seltb" role="toolbar" aria-label="Selected nodes" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {phone && single?.type === PAGE_TYPE && (
        // phone: the page's buttons under the preview are behind the nodes here, so they sit in this bar too (its own row)
        <div className="rs-seltb__page">
          <button className="rs-btn" onClick={() => openPageSheet(single.id)}>Edit page</button>
          <ExportWebsiteButton nodeId={single.id} />
        </div>
      )}
      {selection.length > 1 && !selection.some((id) => { const n = graph.nodes.find((x) => x.id === id); return !n || isBoundaryNode(n); }) && (
        <button className="rs-seltb__make" title="Turn the selected nodes into one node you can reuse and share" onClick={() => ed.openMakeNode()}>
          <Icon name="puzzle" size={15} /> Make it a node
        </button>
      )}
      {btn('copy', 'Duplicate', 'Duplicate (Ctrl+D)', () => ed.duplicate())}
      {btn('trash', 'Delete', 'Delete (Del)', () => ed.deleteSelection())}
      {btn('bypass', 'Bypass', 'Bypass (B)', () => selection.forEach((id) => ed.toggleBypass(id)), !!single?.bypass)}
      {single && !isBoundaryNode(single) && btn('monitor', 'View', 'View this node (Ctrl+Shift+click)', () => ed.setViewed(ed.fullId(single.id)), ed.state.viewedNodeId === ed.fullId(single.id))}
      {offers.map((o) => [
        o.split && btn('swap', 'Split', o.kind.splitLabel, () => ed.splitSelected()),
        o.merge && btn('plug', 'Merge', o.kind.mergeLabel, () => ed.mergeSelected()),
      ])}
      {btn('save', 'Bake', `Bake selection: group these nodes and freeze the group into stored frames${bindingsOf('graph.bake')[0] ? ` (${bindingsOf('graph.bake')[0]})` : ''}`, () => void bakeSelection(app))}
      {single && opensWorkspace(single) && btn('cube', '3D workspace', 'Open the 3D workspace (double-click)', () => openWorkspace3d(single.id, ed.state.path))}
      {single?.type === GROUP_TYPE
        ? btn('stack', 'Open', 'Open the group (Tab or double-click)', () => ed.enterGroup(single.id))
        : btn('stack', 'Group', `Group into one node${bindingsOf('graph.makeGroup')[0] ? ` (${bindingsOf('graph.makeGroup')[0]})` : ''}`, () => ed.groupNodes())}
      {selection.length > 1 && btn('frame', 'Frame', `Put in a frame${bindingsOf('graph.group')[0] ? ` (${bindingsOf('graph.group')[0]})` : ''}`, () => ed.groupSelection())}
      <button
        className="rs-seltb__btn"
        title="More"
        aria-label="More"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          ed.openContextMenu({ clientX: r.left, clientY: r.bottom + 4, nodeId: selection[0] });
        }}
      >
        <Icon name="more" size={15} />
      </button>
    </div>
  );
}
