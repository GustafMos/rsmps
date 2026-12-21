import { useEffect, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { CacheShotBar, DialogHost, ExportBar, SupportCard, Toasts } from './dialogs/Overlays';
import { GraphView } from './graph/GraphView';
import { AddMenu } from './menus/AddMenu';
import { NodeContextMenu } from './menus/NodeContextMenu';
import { MenuHost } from './menus/MenuHost';
import { SocketPicker } from './menus/SocketPicker';
import { Sidebar } from './sidebar/Sidebar';
import { PanelColumn } from './panels/PanelColumn';
import { PopoutHost } from './panels/PopoutHost';
import { TabletInspector } from './panels/TabletInspector';
import { useApp, useEd } from './store/context';
import { TopBar } from './topbar/TopBar';
import { ProjectTabs } from './topbar/ProjectTabs';
import { Transport } from './transport/Transport';
import { Viewer } from './viewer/Viewer';
import { trackPointer } from './lib/drag';
import { popOutHint } from './panels/popupWindow';
import { usePanelActions } from './panels/usePanelActions';
import { usePanels } from './store/panels';
import { useAppSettings } from './settings/prefs';
import { defaultFloatViewer, floatViewerFromDrag, floatViewerSize, largestFreeRect } from './graph/floatViewer';
import { useShortcuts } from './shortcuts';
import { ScanView } from './scan/ScanView';
import { TimelineEditor } from './timeline/TimelineEditor';
import { MediaEditor } from './timeline/MediaEditor';
import { MEDIA_TIMELINE_ID } from '../engine/lib/media-edit';
import { ScanQuickSettings, ScanStepper } from './scan/ScanStage';
import { usePlayKeys } from './playKeys';
import { useRenderWatchdog } from './watchdog';
import { SafetyBar } from './components/SafetyBar';
import { LiveHost } from './live/LiveHost';
import { Workspace3DHost } from './workspace3d/Workspace3D';
import { FeatureHost } from './FeatureHost'; // share, queue, templates, stop-motion (see FeatureHost.tsx)
import './app.css';
// the responsive layer comes after every component's own css on purpose: its same-specificity rules must win
import { PhoneShell } from './responsive/PhoneShell';
import { TabletDrawer } from './responsive/TabletDrawer';
import { GraphTouchChip, SelectToggle } from './responsive/GraphToolbar';
import { useResponsiveEffects } from './responsive/useResponsiveEffects';
import { useViewport } from './responsive/viewport';
import { isGameProject } from './store/editor';
import { StartScreen } from './start/StartScreen';
import { useStartOpen } from './start/startOpen';
import { GameBar } from './transport/GameBar';
import { PluginPageHost } from './plugins/PageHost';
import { frameGraph } from './graph/gestures';
import { graphOverDefault } from './responsive/graphOver';
// the "Floating cards" look (html[data-look='float']) comes last of all: it overrides the layers above only while that look is on
import './look-float.css';

export function App() {
  const app = useApp();
  const { ed, io } = app;
  useShortcuts(app);
  usePlayKeys(useApp());
  useRenderWatchdog(useApp());
  useResponsiveEffects();
  const vp = useViewport();
  const cls = vp.cls;
  const prefs = useEd((s) => s.prefs);
  const mode = useEd((s) => s.mode);
  const isGame = useEd((s) => isGameProject(s, io.registry));
  const timelineNode = useEd((s) => s.timelineNode);
  const timelineIsMedia = useEd((s) => s.graph.nodes.find((n) => n.id === s.timelineNode)?.type === MEDIA_TIMELINE_ID);
  const scanStage = useEd((s) => s.scanStage);
  const switching = useEd((s) => s.switching);
  const startOpen = useStartOpen();
  const center = useRef<HTMLDivElement>(null);
  const viewerPanel = useRef<HTMLDivElement>(null);
  // The Viewer in a window of its own (desktop only): the graph takes the whole centre; the saved picture-over-graph, maximise and card-size choices stay as they are
  const viewerOut = usePanels((s) => s.viewerPopped) && cls === 'desktop';
  const panelAct = usePanelActions();
  const over = !viewerOut && graphOverDefault(prefs.graphOver, vp.coarse);
  const nodesHidden = over && !!prefs.nodesHidden && !timelineNode;
  const max = over || viewerOut ? null : prefs.maximized;
  // Floating cards look, desktop, nothing maximised, picture and graph side by side: the viewer is a card lying over the graph
  const look = useAppSettings().look;
  const floatMode = look === 'float' && cls === 'desktop' && !over && !max && !startOpen && !(mode === 'scan' && scanStage === 1);
  const [colW, setColW] = useState(1200);
  const fv = prefs.floatViewer ?? defaultFloatViewer(colW);
  useEffect(() => {
    // the open tab's own name (a scan tab has no graph name of its own, so the graph's "Untitled" must not leak into the title)
    const set = () => {
      const st = ed.state;
      const tab = st.projects.find((p) => p.id === st.activeProject);
      const name = st.mode === 'scan' ? tab?.name : st.graph.name || tab?.name;
      document.title = `${name || 'Untitled'} · RSMPS`;
    };
    set();
    return ed.store.subscribe(set);
  }, [ed]);

  // the centre column's width: a narrow one gets the card across the top by default
  useEffect(() => {
    const c = center.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setColW(Math.round(c.clientWidth)));
    ro.observe(c);
    setColW(Math.round(c.clientWidth));
    return () => ro.disconnect();
  }, []);

  // fits frame the nodes in the part of the graph the floating card leaves free (the graph panel fills the whole centre column then)
  useEffect(() => {
    app.graphCtl.freeRect = () => {
      const c = center.current;
      if (!c || c.dataset.fv !== 'on') return null;
      const col = { w: c.clientWidth, h: c.clientHeight };
      const size = floatViewerSize(ed.state.prefs.floatViewer ?? defaultFloatViewer(col.w), col);
      return largestFreeRect(col, { x: 0, y: 0, ...size });
    };
    return () => {
      app.graphCtl.freeRect = null;
    };
  }, [app, ed]);

  // popping the picture out (or back behind the graph) changes which part of the graph is free but not the panel's size, so the resize
  // observer never fires: re-frame here, but only when the graph still shows the last automatic fit (a view the user moved is left alone)
  const lastFloat = useRef(floatMode);
  useEffect(() => {
    if (lastFloat.current === floatMode) return;
    lastFloat.current = floatMode;
    const ctl = app.graphCtl;
    const f = ctl.fitView;
    const v = ctl.view;
    if (!f || f.x !== v.x || f.y !== v.y || f.zoom !== v.zoom) return;
    const t = setTimeout(() => {
      frameGraph(app);
      ctl.fitView = { ...ctl.view };
    }, 60);
    return () => clearTimeout(t);
  }, [floatMode, app]);

  const dragGrip = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const c = center.current!;
    const r = c.getBoundingClientRect();
    let next = fv;
    document.body.style.cursor = 'nwse-resize';
    trackPointer(
      e,
      (ev) => {
        next = floatViewerFromDrag(ev.clientX - r.left, ev.clientY - r.top, { w: r.width, h: r.height });
        const v = viewerPanel.current;
        if (v) {
          v.style.setProperty('--fv-w', String(next.w));
          v.style.setProperty('--fv-h', String(next.h));
        }
      },
      () => {
        document.body.style.cursor = '';
        ed.setPrefs({ floatViewer: next });
      },
    );
  };

  const dragDivider = (e: React.PointerEvent) => {
    e.preventDefault();
    const c = center.current!;
    const r = c.getBoundingClientRect();
    let frac = prefs.split;
    document.body.style.cursor = 'row-resize';
    trackPointer(
      e,
      (ev) => {
        frac = Math.min(0.85, Math.max(0.15, (ev.clientY - r.top) / r.height));
        if (viewerPanel.current) viewerPanel.current.style.flexBasis = `${frac * 100}%`;
      },
      () => {
        document.body.style.cursor = '';
        ed.setPrefs({ split: frac });
      },
    );
  };

  const maxBtn = (panel: 'viewer' | 'graph') => (
    <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.setPrefs({ maximized: max === panel ? null : panel })} title="Maximise / restore (`)">
      <Icon name={max === panel ? 'restore' : 'maximize'} size={14} />
    </button>
  );
  // the Floating cards look says what the button does to the picture; the classic look keeps its wording
  const cardLook = look === 'float' && cls === 'desktop';
  const layoutLabel = cardLook ? (over ? 'Pop the picture out as a viewer card' : 'Put the picture behind the graph') : over ? 'Show the picture and graph side by side' : 'Show the graph over the picture';
  const popBtn = (
    <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => panelAct.popOut('viewer')} aria-label="Pop out Viewer into its own window" title={`${popOutHint()}. Move the Viewer out of the app, for example to another screen.`}>
      <Icon name="popout" size={14} />
    </button>
  );
  const layoutBtn = (
    <button
      className={`rs-btn rs-btn--icon rs-btn--ghost${over ? ' is-on' : ''}`}
      onClick={() => ed.setPrefs({ graphOver: !over, maximized: null, nodesHidden: false })}
      aria-pressed={over}
      aria-label={layoutLabel}
      title={layoutLabel}
    >
      <Icon name={over ? 'layout' : 'stack'} size={14} />
    </button>
  );

  return (
    <div
      className="rs-app"
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (e.defaultPrevented || !e.dataTransfer.files.length) return;
        e.preventDefault();
        io.library
          .add(Array.from(e.dataTransfer.files))
          .then((i) => ed.toast(`Imported ${i.length} file${i.length === 1 ? '' : 's'}`, 'ok'))
          .catch((err) => ed.toast(`Import failed: ${String(err)}`, 'error'));
      }}
    >
      {cls !== 'phone' && <TopBar />}
      {cls !== 'phone' && <SafetyBar />}
      {cls !== 'phone' && <ProjectTabs />}
      {switching && (
        <div className="rs-switching" role="status" aria-live="polite">
          <div>Loading {switching}…</div>
        </div>
      )}
      {startOpen && <StartScreen />}
      {cls === 'phone' && !startOpen && <PhoneShell />}
      {cls !== 'phone' && mode === 'scan' && <ScanStepper />}
      {cls !== 'phone' && mode === 'scan' && scanStage === 2 && <ScanQuickSettings />}
      {cls === 'phone' || startOpen ? null : mode === 'scan' && scanStage === 1 ? <ScanView /> : (
      <div className="rs-main">
        {cls === 'desktop' ? <PanelColumn side="left" /> : <TabletDrawer side="left" title="Media"><Sidebar fill /></TabletDrawer>}
        <section className="rs-center" ref={center} data-over={over ? 'on' : undefined} data-nodes={nodesHidden ? 'off' : 'on'} data-fv={floatMode ? 'on' : undefined}>
          {max !== 'graph' && !viewerOut && (
            <div className="rs-panel rs-panel--viewer" ref={viewerPanel} style={floatMode ? ({ '--fv-w': fv.w, '--fv-h': fv.h } as React.CSSProperties) : over || max === 'viewer' ? { flex: 1 } : { flex: `0 0 ${prefs.split * 100}%` }}>
              <div className="rs-panel__head"><span className="rs-caps">Viewer</span><span className="rs-panel__spacer" />{layoutBtn}{cls === 'desktop' && popBtn}{maxBtn('viewer')}</div>
              <div className="rs-panel__body"><Viewer /></div>
              {floatMode && <div className="rs-fvgrip" onPointerDown={dragGrip} role="separator" aria-label="Resize the viewer" title="Drag to resize the viewer" />}
            </div>
          )}
          {!max && !over && !floatMode && !viewerOut && <div className="rs-divider" onPointerDown={dragDivider} role="separator" aria-orientation="horizontal" title="Drag to resize" />}
          {max !== 'viewer' && (
            <div className="rs-panel rs-panel--graph" style={{ flex: 1 }}>
              <div className="rs-panel__head"><span className="rs-caps">Node graph</span><span className="rs-panel__spacer" />{!over && <span className="rs-panel__tip">Shift+A add · Space+drag pan · wheel zoom</span>}{!viewerOut && layoutBtn}{!over && !viewerOut && maxBtn('graph')}</div>
              <div className="rs-panel__body" hidden={nodesHidden}>
                <GraphView />
                {vp.coarse && <div className="rs-gt-overlay"><SelectToggle /></div>}
                {vp.coarse && <GraphTouchChip />}
              </div>
              {over && !timelineNode && (
                <button
                  className={`rs-btn rs-btn--icon rs-eye${nodesHidden ? ' is-on' : ''}`}
                  onClick={() => ed.setPrefs({ nodesHidden: !nodesHidden })}
                  aria-pressed={nodesHidden}
                  aria-label={nodesHidden ? 'Show the nodes' : 'Hide the nodes to see the whole picture'}
                  title={nodesHidden ? 'Show the nodes (Shift+H)' : 'Hide the nodes (Shift+H)'}
                >
                  <Icon name={nodesHidden ? 'eyeOff' : 'eye'} size={20} />
                </button>
              )}
              {timelineNode && (timelineIsMedia ? <MediaEditor nodeId={timelineNode} onClose={() => ed.openTimeline(null)} /> : <TimelineEditor nodeId={timelineNode} onClose={() => ed.openTimeline(null)} />)}
            </div>
          )}
        </section>
        {cls === 'desktop' ? <PanelColumn side="right" /> : <TabletDrawer side="right" title="Inspector"><TabletInspector /></TabletDrawer>}
      </div>
      )}
      {cls !== 'phone' && !startOpen && (mode === 'edit' || scanStage === 2) && (isGame ? <GameBar /> : <Transport />)}
      {cls === 'desktop' && <PopoutHost />}
      <AddMenu />
      <NodeContextMenu />
      <MenuHost />
      <DialogHost />
      <PluginPageHost />
      <FeatureHost />
      <Workspace3DHost />
      <LiveHost />
      <SocketPicker />
      <div className="rs-expbars">
        <ExportBar />
        <CacheShotBar />
      </div>
      <SupportCard />
      <Toasts />
    </div>
  );
}
