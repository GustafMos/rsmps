import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Icon } from '../components/Icon';
import { useApp, useEd } from '../store/context';
import { createGestures, frameGraph } from './gestures';
import { frameLegible } from '../graph-touch/phoneGraph';
import { PinchTracker, pinchView } from './touchGestures';
import { NodeView } from './NodeView';
import { visibleNodes } from './cull';
import { Wires } from './Wires';
import { installWireFlow } from './wireFlow';
import { Frames } from './Frames';
import { SelectionToolbar } from './SelectionToolbar';
import { nodeViewStore } from '../store/nodeView';
import { PresetRow } from '../components/PresetRow';
import { groupAtPath, groupDefOf } from '../../engine/group';
import { createWheelReader, onTrackpadPinch } from '../wheelIntent';
import './graph.css';

export function GraphView() {
  const app = useApp();
  const { ed, graphCtl: ctl } = app;
  const empty = useEd((s) => s.level.nodes.length === 0);
  const docRev = useEd((s) => s.docRev);
  const pathKey = useEd((s) => s.path.join('/'));
  const debug = useEd((s) => s.prefs.debug);
  const gridSnap = useEd((s) => s.prefs.gridSnap !== false);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const pending = useRef<SVGPathElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const cut = useRef<SVGLineElement>(null);
  const gestures = useMemo(() => createGestures(app), [app]);
  const zoomPct = useSyncExternalStore(ctl.subscribeZoom, ctl.getZoomPct);

  useEffect(() => {
    ctl.root = root.current;
    ctl.layer = layer.current;
    ctl.pending = pending.current;
    ctl.hint = hint.current;
    ctl.box = box.current;
    ctl.cut = cut.current;
    const el = root.current!;
    ctl.size = { w: el.clientWidth || 1280, h: el.clientHeight || 800 };
    ctl.applyView();
    // mouse wheel and pinch zoom; two fingers on a trackpad move the graph
    const read = createWheelReader();
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = read(e);
      if (w.kind === 'pan') ctl.panBy(w.dx, w.dy);
      else ctl.zoomAt(e.clientX, e.clientY, w.factor);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const offPinch = onTrackpadPinch(el, (k, x, y) => ctl.zoomAt(x, y, k));
    // frame the graph as soon as the panel has a real size (it may be 0x0 when first mounted)
    const fitNow = () => {
      frameGraph(app);
      ctl.fitView = { ...ctl.view };
    };
    const ro = new ResizeObserver(() => {
      ctl.size = { w: el.clientWidth || ctl.size.w, h: el.clientHeight || ctl.size.h };
      const ok = el.clientWidth > 50 && el.clientHeight > 50;
      const v = ctl.view;
      const f = ctl.fitView;
      const owed = ok ? ctl.takeFit() : null;
      if (owed) {
        if (document.documentElement.dataset.vp === 'phone') {
          fitNow();
          frameLegible(app); // like the default view: readable, around the selected node
        } else if (owed.later) {
          ctl.fit(owed.later.bounds, owed.later.maxZoom);
          ctl.fitView = { ...ctl.view };
        } else fitNow();
      } else if (ok && f && f.x === v.x && f.y === v.y && f.zoom === v.zoom) fitNow(); // still showing the last automatic fit: keep it fitted when the panel is resized (docked timeline, window)
      else ctl.applyView();
    });
    ro.observe(el);
    return () => {
      el.removeEventListener('wheel', wheel);
      offPinch();
      ro.disconnect();
      ctl.root = ctl.layer = null;
    };
  }, [ctl, app]);

  // Touch: two fingers pinch-zoom and pan together. Single fingers keep working through the normal gestures; the mouse never gets here.
  useEffect(() => {
    const el = root.current!;
    const tracker = new PinchTracker();
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const was = tracker.active;
      tracker.down(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!tracker.active) return;
      if (!was) gestures.reset(); // the first finger had started a drag or a box select: drop it
      e.stopPropagation();
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const m = tracker.move(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!tracker.active) return;
      e.stopPropagation();
      e.preventDefault();
      if (!m) return;
      const r = ctl.rect();
      const v = pinchView(ctl.view, m.prev, m.next, { x: r.left, y: r.top });
      ctl.needsFit = false;
      ctl.view.x = v.x;
      ctl.view.y = v.y;
      ctl.view.zoom = v.zoom;
      ctl.applyView();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const was = tracker.active;
      tracker.up(e.pointerId);
      if (was) e.stopPropagation(); // no click or drop from the finger that is left over
    };
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true);
    el.addEventListener('pointercancel', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true);
      el.removeEventListener('pointercancel', up, true);
      tracker.reset();
    };
  }, [ctl, gestures]);

  // expanding "N more…" or pinning a param changes a node's height: reflow the nodes below it
  useEffect(() => nodeViewStore.subscribe(() => ed.reflow()), [ed]);
  // Floating cards: wire states (glow, flow) are written on the wires from here, never through React
  useEffect(() => installWireFlow(app, root.current!), [app]);

  // Native drag-and-drop, focus loss and tab switches swallow pointerup / keyup: drop back to idle on each of them
  useEffect(() => {
    const reset = () => gestures.reset();
    const hidden = () => document.hidden && reset();
    const names = ['dragstart', 'dragend', 'drop', 'pointercancel'] as const;
    names.forEach((n) => window.addEventListener(n, reset, true));
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && reset();
    window.addEventListener('keydown', esc);
    window.addEventListener('blur', reset); // not captured: field blurs inside the page must not end a gesture
    document.addEventListener('visibilitychange', hidden);
    return () => {
      names.forEach((n) => window.removeEventListener(n, reset, true));
      window.removeEventListener('blur', reset);
      window.removeEventListener('keydown', esc);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [gestures]);

  // frame the graph whenever a different document is loaded
  useEffect(() => {
    ctl.resetFit();
    const id = requestAnimationFrame(() => {
      if (root.current && root.current.clientWidth > 50) {
        ctl.takeFit();
        frameGraph(app);
        ctl.fitView = { ...ctl.view };
        if (document.documentElement.dataset.vp === 'phone') frameLegible(app); // nodes must not open tiny (it clears fitView when it zooms in)
      }
    });
    return () => cancelAnimationFrame(id);
  }, [docRev, pathKey, app, ctl]);

  return (
    <div
      ref={root}
      className="rs-graph"
      tabIndex={0}
      data-panel="graph"
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerEnter={() => (ctl.hovering = true)}
      onPointerLeave={() => (ctl.hovering = false)}
      onDoubleClick={gestures.onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={gestures.onDragOver}
      onDragLeave={gestures.onDragLeave}
      onDrop={gestures.onDrop}
    >
      <div ref={layer} className="rs-graph__layer">
        <Frames />
        <Wires />
        <NodeList />
        <svg className="rs-wires rs-wires--pending" width="1" height="1">
          <path ref={pending} className="rs-wire is-pending" />
        </svg>
      </div>
      <div ref={box} className="rs-graph__box" />
      <Breadcrumb />
      <SelectionToolbar />
      <svg className="rs-graph__overlay">
        <line ref={cut} className="rs-wire is-cut" style={{ display: 'none', stroke: 'var(--danger)', strokeWidth: 2 }} />
      </svg>
      <div ref={hint} className="rs-graph__hint" />

      <div className="rs-graph__bar" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
        <button
          className="rs-btn rs-btn--primary"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            ed.openAddMenu({ clientX: r.left, clientY: r.bottom + 4, world: ctl.toWorld(r.left + 120, r.bottom + 80) });
          }}
          title="Add node (Shift+A)"
        >
          <Icon name="plus" /> Add
        </button>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => frameGraph(app)} title="Frame all (F / Home)">
          <Icon name="focus" />
        </button>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.autoLayout(true)} title="Auto-layout (L): arranges the selection, or everything">
          <Icon name="layout" />
        </button>
        <button className={`rs-btn rs-btn--icon rs-btn--ghost${gridSnap ? ' is-on' : ''}`} aria-pressed={gridSnap} onClick={() => ed.setPrefs({ gridSnap: !gridSnap })} title={gridSnap ? 'Grid snap on: dropped nodes snap to an 8 px grid' : 'Grid snap off'}>
          <Icon name="grid" />
        </button>
        <button className={`rs-btn rs-btn--icon rs-btn--ghost${debug ? ' is-on' : ''}`} onClick={() => ed.setPrefs({ debug: !debug })} title="Show per-node render time">
          <Icon name="search" />
        </button>
        <span className="rs-graph__zoom rs-num">{zoomPct}%</span>
      </div>

      {empty && !pathKey && (
        <div className="rs-graph__empty">
          <div>
            Empty graph.
            <br />
            Press <span className="rs-kbd">Shift+A</span> to add a node, or drag media here from the library.
            <PresetRow />
          </div>
        </div>
      )}
    </div>
  );
}

/** The node elements on their own, so an edit re-renders only the nodes whose object changed (NodeView is memoised per node), not the toolbar and panels around them. */
const NodeList = memo(function NodeList() {
  const { graphCtl } = useApp();
  const nodes = useEd((s) => s.level.nodes);
  const selection = useEd((s) => s.selection);
  const win = useSyncExternalStore(graphCtl.subscribeCull, graphCtl.getCull);
  // nodes far outside the screen are not mounted at all; they stay in the store, so frame-all, jump-to-node and export see them
  const shown = useMemo(() => visibleNodes(nodes, win, (id) => graphCtl.rects.get(id), new Set(selection)), [nodes, win, selection, graphCtl]);
  return (
    <>
      {shown.map((n) => (
        <NodeView key={n.id} node={n} />
      ))}
    </>
  );
});

/** Where the graph view is: "Project › Logo fall › Recolor pass" while a group is open. Click a level to go back to it (Esc = one up). */
function Breadcrumb() {
  const { ed } = useApp();
  const path = useEd((s) => s.path);
  const root = useEd((s) => s.graph);
  if (!path.length) return null;
  const names = path.map((id, i) => {
    const n = groupAtPath(root, path.slice(0, i + 1));
    return n ? n.label || groupDefOf(n).title : id;
  });
  return (
    <nav className="rs-graph__crumbs" aria-label="Open groups" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
      <button className="rs-graph__crumb" onClick={() => ed.exitGroup(0)} title="Back to the top level (Esc closes one level)">
        {root.name || 'Project'}
      </button>
      {names.map((name, i) => (
        <span key={path[i]} className="rs-graph__crumbsep">
          ›
          {i < names.length - 1 ? (
            <button className="rs-graph__crumb" onClick={() => ed.exitGroup(i + 1)}>
              {name}
            </button>
          ) : (
            <span className="rs-graph__crumb is-here" aria-current="location">
              <Icon name="stack" size={14} /> {name}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
