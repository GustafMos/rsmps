import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { libraryAssetName, nodeDisplayName } from '../lib/nodeTitle';
import { defOf, nodeAtPath } from '../../engine/group';
import { useSelector } from '../store/createStore';
import { useAppSettings } from '../settings/prefs';
import { watchStore } from '../watchdog';
import { batchCount } from '../../engine/graph';
import { nodeColor } from '../lib/family';
import { Icon } from '../components/Icon';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { menuProps } from '../menus/menuRegistry';
import { layerLabel } from '../../engine/lib/layers';
import { missingCapabilities } from '../lib/requirements';
import { trackPointer } from '../lib/drag';
import { useOwnerWin } from '../lib/ownerDoc';
import type { CameraValue } from '../../engine/types';
import { isTap } from '../graph-touch/pure';
import { inSdfScene } from '../../engine/sdf-scene-group';
import { planTap, sdfPictureScene, sdfViewFallback } from '../lib/sdf-view';
import { loadSdfView, pickShapeAt } from './sdfView';
import { useApp, useEd, usePlayer } from '../store/context';
import { resolveProgramOutput } from '../store/editor';
import { safetyStore } from '../safety';
import { getLive } from '../store/live';
import { recordLabel, recorderForViewer, recorderSettings } from '../store/recorder';
import { countdown, stopMotionForSelection } from '../store/stopMotion';
import { ViewerFaders } from './ViewerFaders';
import { PaintOverlay } from './PaintOverlay';
import { PluginOverlays } from '../plugins/overlays';
import { AiMaskOverlay } from './AiMaskOverlay';
import { PerfOverlay, perfStore, setPerfPanel } from './PerfOverlay';
import { SpeedPanel, setSpeedPanel, speedStore } from './SpeedPanel';
import { PointsOverlay } from './PointsOverlay';
import { WarpOverlay } from './WarpOverlay';
import { MeshWarp3dOverlay } from './MeshWarp3dOverlay';
import { EdgeBlendOverlay } from './EdgeBlendOverlay';
import { ProjectionMapOverlay } from './ProjectionMapOverlay';
import { ScreenWallOverlay } from './ScreenWallOverlay';
import { ProjectorCameraOverlay } from './ProjectorCameraOverlay';
import { XformGizmo } from './XformGizmo';
import { LightOverlay } from './LightOverlay';
import { SubjectOverlay } from './SubjectOverlay';
import { MatchCutOverlay } from './MatchCutOverlay';
import { DrawPatternButton, MatchRegionOverlay } from './MatchRegionOverlay';
import { endPick, matchPickStore } from './matchPick';
import { hasRegion } from '../../engine/nodes/time/match-cut.node';
import { ModelerObjectChip, ModelerOverlay } from './ModelerOverlay';
import { useModelerMode } from './modelerUi';
import { SculptOverlay } from './SculptOverlay';
import { KeyOp2D } from './KeyOp2D';
import { Handles2D, MoveThisButton } from './Handles2D';
import { CropHandles, ViewCropButton } from './CropHandles';
import { cropEditStore, cropSelection } from './cropView';
import { InDock, ToolDockProvider } from './toolDock';
import { DepthGuessNotice } from './DepthGuessNotice';
import { NoteFixNotice } from './NoteFixNotice';
import { isKind2D } from './box2d';
import { DRAW_TYPE, drawTarget } from './drawLogic';
import { DrawTools, ShowDrawingButton } from './DrawTools';
import { WalkDriver } from './WalkDriver';
import { GameDriver } from './GameDriver';
import { useGamePlaying } from '../store/game';
import { useWalkingId } from '../store/walk';
import { gizmoTarget } from './gizmoTarget';
import { orbitStore, setOrbitCam, turnOrbit } from './orbitStore';
import { ORBIT_ALL, isOrbitable, looksAround, orbitLine, orbitScope, viewControls } from './orbitView';
import { beginOrbitView, keepOrbitView } from './orbitSetup';
import { orbitBlockedReason, useGoingOut } from './goingOut';
import { FrameControl, useFrameMenuItems } from './FrameControl';
import { Loupe } from './Loupe';
import { CompareBar, CompareOverlay, CompareStrip, useCompareMenus } from './CompareUi'; // snapshots + A/B compare
import { useFoldLevel } from './useFoldLevel';
import { viewerMore } from './viewerMore';
import { PreviewLabel, openPreviewQuality } from './PreviewLabel';
import { useViewportClass } from '../responsive/viewport';
import { installViewerTouch } from '../responsive/viewerTouch';
import { PageView } from './PageView';
import { createWheelReader, onTrackpadPinch } from '../wheelIntent';
import './viewer.css';

type Bg = 'checker' | 'dark' | 'light';

export function Viewer() {
  const app = useApp();
  const { io, ed, graphCtl } = app;
  const live = getLive({ io, ed });
  const outOpen = useSelector(live.output.store, (s) => s.open);
  const onAir = useSelector(live.stream.store, (s) => s.phase !== 'idle');
  const programId = useEd((s) => resolveProgramOutput(s, io.registry).id);
  const ownWin = useOwnerWin(); // the window the picture is in: the main one, or the Viewer's pop-out
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [dockEl, setDockEl] = useState<HTMLDivElement | null>(null); // the bar under the picture on a phone (toolDock.tsx)
  // The docked phone strip grows by the tool row's height (responsive.css): publish it as --tools on that strip.
  useEffect(() => {
    const strip = dockEl?.closest<HTMLElement>('.rs-pshell__viewer');
    if (!dockEl || !strip) return;
    let last = -1;
    const ro = new ResizeObserver(() => {
      const h = dockEl.offsetHeight;
      if (h === last) return;
      last = h;
      strip.style.setProperty('--tools', `${h}px`);
    });
    ro.observe(dockEl, { box: 'border-box' });
    return () => {
      ro.disconnect();
      strip.style.removeProperty('--tools');
    };
  }, [dockEl]);
  const backing = useRef<HTMLDivElement>(null); // transparency checker: screen-space, so its squares keep one on-screen size at any zoom
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ zoom: 1, x: 0, y: 0, fit: true });
  const [zoomPct, setZoomPct] = useState(100);
  const [fit, setFit] = useState(true);
  const [snap, setSnap] = useState(true);
  const snapRef = useRef(true);
  const [loupe, setLoupe] = useState<0 | 1 | 2>(0);
  const [zHeld, setZHeld] = useState(false);
  const [hintOff, setHintOff] = useState(false);
  const hintCounted = useRef(false);
  const [bg, setBg] = useState<Bg>('checker');
  const imageSize = usePlayer((s) => s.imageSize);
  const shownLayers = usePlayer((s) => s.layers);
  const [layerMenu, setLayerMenu] = useState<{ x: number; y: number } | null>(null);
  const gamePlaying = useGamePlaying();
  const fillScreen = useEd((s) => !!s.graph.project.fillScreen);
  const gamePlayRef = useRef(false);
  const fillRef = useRef(false);
  gamePlayRef.current = gamePlaying;
  fillRef.current = fillScreen;
  const fps = usePlayer((s) => s.fps);
  const proxy = usePlayer((s) => s.proxyPct);
  const pixelSize = usePlayer((s) => s.pixelSize);
  const proxyReason = usePlayer((s) => s.proxyReason);
  const lastProxy = usePlayer((s) => s.lastProxyPct);
  const fullRes = usePlayer((s) => s.fullRes);
  const renderPaused = useSelector(safetyStore, (s) => s.paused);
  // With an Output pixel size the player renders on the art grid on purpose: that is not a playback proxy.
  const previewPct = pixelSize > 1 ? 100 : proxy;
  // What "Keep this look" uses: the scale the preview shows now, else the last playback proxy seen, else 25 %.
  const keepPct = previewPct < 100 ? previewPct : (lastProxy ?? 25);
  const playing = usePlayer((s) => s.playing);
  const errors = usePlayer((s) => s.errors);
  const viewedId = useEd((s) => s.viewedNodeId);
  // Orbit view: look around a 3D picture without changing the scene's camera (see orbitView.ts)
  const orbitOn = useSelector(orbitStore, (s) => s.on);
  const orbitText = useEd((s) => (orbitOn ? orbitLine(s.graph, sdfViewFallback(s.graph, s.viewedNodeId, io.registry) ?? s.viewedNodeId, orbitScope(s.graph, s.path, s.selection, io.registry), io.registry) : ''));
  const orbitable = useEd((s) => isOrbitable(s.graph, sdfViewFallback(s.graph, s.viewedNodeId, io.registry) ?? s.viewedNodeId, io.registry));
  // the picture leaves the app (Output window, stream, recording): no Orbit view, the old 2D pan and zoom apply
  const goingOut = useGoingOut(live);
  const orbitRef = useRef({ on: false, orbitable: false });
  orbitRef.current = { on: orbitOn && !goingOut, orbitable: orbitable && !goingOut };
  // drag and wheel: round the 3D thing, or (only look-around views) turning the head from inside
  const controls = () => {
    const s = ed.state;
    return viewControls(looksAround(s.graph, sdfViewFallback(s.graph, s.viewedNodeId, io.registry) ?? s.viewedNodeId, io.registry, orbitScope(s.graph, s.path, s.selection, io.registry)));
  };
  // the viewed node may be inside a group (its id is then a path: group/inner)
  const viewedNode = useEd((s) => (s.viewedNodeId ? (nodeAtPath(s.graph, s.viewedNodeId) ?? undefined) : undefined));
  const canFull = !!viewedNode && viewedNode.type !== 'page' && !renderPaused;
  const item = useEd((s) => s.item);
  const count = useEd((s) => batchCount(s.graph, ed.registry));
  const projW = useEd((s) => s.graph.project.width);
  const projH = useEd((s) => s.graph.project.height);
  const hasNodes = useEd((s) => s.graph.nodes.length > 0);
  const rendering = useSelector(watchStore, (s) => s.rendering);
  // only the slowest node's id (a string) is read, so a new set of numbers that names the same node does not re-render the viewer
  const slowestId = usePlayer((s) => {
    let best = '';
    let ms = 0;
    for (const [id, t] of s.timings) if (t > ms) { ms = t; best = id; }
    return best;
  });
  const slowest = useMemo(() => {
    const best = slowestId;
    const n = ed.state.graph.nodes.find((x) => x.id === best);
    return n ? n.label || io.registry.get(n.type)?.title || n.type : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slowestId, rendering]);
  const viewedDef = viewedNode ? io.registry.get(viewedNode.type) : undefined;
  // a Page node is shown as its web page (PageView), so the picture tools step aside
  const pageId = viewedDef?.id === 'page' ? viewedId : null;

  const iw = imageSize?.width ?? projW;
  const ih = imageSize?.height ?? projH;

  const viewerEnlarge = useAppSettings().viewerEnlarge;
  const enlargeRef = useRef(viewerEnlarge);
  enlargeRef.current = viewerEnlarge;
  useEffect(() => applyRef.current(), [viewerEnlarge]);
  const applyRef = useRef<() => void>(() => undefined);
  // two fingers and double-tap (here, not once for the app: the phone's viewer mounts after the start screen)
  useEffect(() => installViewerTouch(box.current!), []);

  const overRef = useRef(false); // the mouse is over the picture (kept across renders: this effect re-subscribes on every one)

  const apply = useCallback(() => {
    const v = view.current;
    const b = box.current;
    const s = stage.current;
    if (!b || !s) return;
    if (v.fit) {
      // playing a game: the picture uses the whole window (no frame around it), whole or cropped to cover it
      const margin = gamePlayRef.current ? 0 : document.documentElement.dataset.vp === 'phone' ? 12 : 32;
      const top = Number(b.dataset.inset ?? 0); // a tool row across the top (desktop drawing) keeps the picture out from under it
      const height = b.clientHeight - top;
      let z = gamePlayRef.current && fillRef.current ? Math.max(b.clientWidth / iw, b.clientHeight / ih) : Math.min((b.clientWidth - margin) / iw, (height - margin) / ih);
      if (snapRef.current && z >= 1 && !gamePlayRef.current) z = Math.floor(z); // whole-pixel zoom keeps pixels even squares
      v.zoom = Math.max(0.02, Math.min(z, 32));
      v.x = (b.clientWidth - iw * v.zoom) / 2;
      v.y = top + (height - ih * v.zoom) / 2;
    }
    s.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
    const k = backing.current;
    if (k) Object.assign(k.style, { left: `${v.x}px`, top: `${v.y}px`, width: `${iw * v.zoom}px`, height: `${ih * v.zoom}px` });
    // nearest-neighbour only when enlarging; shrinking with it aliases fine detail into fake chunky pixels
    if (canvas.current) canvas.current.style.imageRendering = (enlargeRef.current === 'sharp' ? !gamePlayRef.current : enlargeRef.current === 'auto' && v.zoom >= 1 && !gamePlayRef.current) ? 'pixelated' : 'auto';
    const pct = Math.round(v.zoom * 100);
    setZoomPct((p) => (p === pct ? p : pct));
    // tell the player how big the picture really is on the screen: playback does not render finer than that
    io.player.setViewerTarget({ cssWidth: iw * v.zoom, cssHeight: ih * v.zoom, dpr: ownWin.devicePixelRatio || 1 });
  }, [iw, ih, io, ownWin]);
  applyRef.current = apply;

  useEffect(() => {
    io.player.setCanvas(canvas.current);
    return () => {
      io.player.setCanvas(null);
      io.player.setViewerTarget(null);
    };
  }, [io]);

  useEffect(() => {
    if (gamePlaying && !view.current.fit) {
      view.current.fit = true;
      setFit(true);
    }
    apply();
    const ro = new ResizeObserver(apply);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [apply, gamePlaying, fillScreen]);

  const setFitMode = (on: boolean) => {
    view.current.fit = on;
    setFit(on);
    apply();
  };
  const zoomAt = (cx: number, cy: number, factor: number) => {
    const b = box.current!.getBoundingClientRect();
    const v = view.current;
    const mx = cx - b.left;
    const my = cy - b.top;
    const z = Math.min(64, Math.max(0.02, v.zoom * factor));
    const k = z / v.zoom;
    v.x = mx - (mx - v.x) * k;
    v.y = my - (my - v.y) * k;
    v.zoom = z;
    v.fit = false;
    setFit(false);
    apply();
  };
  const oneToOne = () => {
    const b = box.current!;
    const v = view.current;
    v.zoom = 1;
    v.x = (b.clientWidth - iw) / 2;
    v.y = (b.clientHeight - ih) / 2;
    v.fit = false;
    setFit(false);
    apply();
  };

  const wheelRead = useRef(createWheelReader());
  useEffect(() => {
    const el = box.current!;
    const orbiting = () => orbitRef.current.on && orbitRef.current.orbitable;
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-pageview]')) return; // the page scrolls itself
      e.preventDefault();
      const w = wheelRead.current(e);
      // Orbit view: the wheel and a pinch move the camera closer or away, two trackpad fingers turn it (Shift slides); Ctrl + mouse wheel still zooms the picture itself
      const pictureZoom = e.ctrlKey && Math.abs(e.deltaY) >= 40;
      if (orbiting() && !pictureZoom) {
        const b = el.getBoundingClientRect();
        const cam = orbitStore.get().cam;
        setOrbitCam(w.kind === 'pan' ? controls().drag(cam, w.dx, w.dy, e.shiftKey, Math.max(1, Math.min(b.width, b.height))) : controls().zoom(cam, w.factor));
        return;
      }
      if (w.kind === 'zoom') return zoomAt(e.clientX, e.clientY, w.factor);
      const v = view.current;
      v.x += w.dx;
      v.y += w.dy;
      v.fit = false;
      setFit(false);
      apply();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const offPinch = onTrackpadPinch(el, (k, x, y) => (orbiting() ? setOrbitCam(controls().zoom(orbitStore.get().cam, k)) : zoomAt(x, y, k)));
    return () => {
      el.removeEventListener('wheel', wheel);
      offPinch();
    };
  });

  useEffect(() => {
    const el = box.current!;
    const enter = () => (overRef.current = true);
    const leave = () => (overRef.current = false);
    const key = (e: KeyboardEvent) => {
      if (!overRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      const r = el.getBoundingClientRect();
      if (e.key === 'f' || e.key === 'F' || e.key === 'Home' || e.key === '0') setFitMode(true);
      else if (e.key === 'z' || e.key === 'Z') setZHeld(true);
      else if (e.key === '1') oneToOne();
      else if (e.key === '+' || e.key === '=') zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25);
      else if (e.key === '-') zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    const zup = (e: KeyboardEvent) => (e.key === 'z' || e.key === 'Z') && setZHeld(false);
    window.addEventListener('keyup', zup, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keyup', zup, true);
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      window.removeEventListener('keydown', key, true);
    };
  });

  // Tap on a picture of an SDF Scene: pick the shape under the finger (see lib/sdf-view.ts `planTap` for the rules)
  const sceneKey = useEd((s) => (sdfPictureScene(s.graph, s.viewedNodeId, io.registry) ?? []).join('/'));
  const tapTimer = useRef(0);
  const tapAt = (cx: number, cy: number) => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || !r.width || !sceneKey) return;
    const fx = (cx - r.left) / r.width;
    const fy = (cy - r.top) / r.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
    const scene = sceneKey.split('/');
    void loadSdfView(io, ed.state.graph, scene, { seconds: io.player.getState().seconds, item: ed.state.item, width: iw, height: ih })
      .then((sv) => {
        const picked = sv ? pickShapeAt(sv, iw, ih, fx, fy) : null;
        const plan = planTap({ path: ed.state.path, selection: ed.state.selection, picked, insideScene: inSdfScene(ed.state.graph, ed.state.path) });
        if (plan.kind === 'deselect') ed.select([]);
        else if (plan.kind === 'select') {
          if (plan.enter) ed.selectIn([...plan.path, plan.node], plan.enter.inner ? [plan.enter.inner] : []);
          else ed.selectIn(plan.path, [plan.node]);
          const sel = ed.state.selection[0];
          const n = sel ? ed.state.level.nodes.find((x) => x.id === sel) : undefined;
          if (n) graphCtl.centerOn({ x: n.x + 80, y: n.y + 30 });
          const hint = plan.hint === 'wired' ? 'That shape comes from a scene wired in here. Tap it again to open that scene.' : plan.hint === 'first' ? 'Tap the scene again to go inside and pick a shape.' : '';
          const key = `rsmps.ui.sdfTapHint.${plan.hint ?? ''}`;
          let seen = true;
          try { seen = !!localStorage.getItem(key); if (hint && !seen) localStorage.setItem(key, '1'); } catch { /* storage unavailable */ }
          if (hint && !seen) ed.toast(hint, 'info');
        }
      })
      .catch(() => undefined);
  };

  /** Drag the work camera: `orbit` turns around its target, `pan` slides it. Starts Orbit view first when it is off (the drag then catches up). */
  const camDrag = (e: { clientX: number; clientY: number; timeStamp: number; pointerId: number; button: number }, mode: 'orbit' | 'pan') => {
    const x0 = e.clientX;
    const y0 = e.clientY;
    let base: CameraValue | null = orbitStore.get().on ? orbitStore.get().cam : null;
    let at = { x: x0, y: y0 };
    const how = controls();
    const put = () => {
      if (!base) return;
      const dx = at.x - x0;
      const dy = at.y - y0;
      setOrbitCam(how.drag(base, dx, dy, mode === 'pan', Math.max(1, Math.min(iw, ih) * view.current.zoom)));
    };
    if (!base) void beginOrbitView(io, ed, iw, ih).then(() => { base = orbitStore.get().cam; put(); });
    box.current?.classList.add('is-panning');
    trackPointer(
      e,
      (ev) => { at = { x: ev.clientX, y: ev.clientY }; put(); },
      (ev, cancelled) => {
        box.current?.classList.remove('is-panning');
        // a finger that did not move is a tap, as ever
        if (cancelled || mode !== 'orbit' || e.button !== 0 || e.pointerId === 90001 || !sceneKey || paint || pointsNode || aiMask || modelerEditRef.current) return;
        if (!isTap(ev.timeStamp - e.timeStamp, Math.hypot(ev.clientX - x0, ev.clientY - y0))) return;
        const [x, y] = [ev.clientX, ev.clientY];
        tapTimer.current = window.setTimeout(() => { tapTimer.current = 0; tapAt(x, y); }, 280);
      },
    );
  };
  const camDragRef = useRef(camDrag);
  camDragRef.current = camDrag;

  // Middle-drag turns (Shift: slides) a 3D picture, Alt + drag too (laptops): caught before the overlays, which never use these buttons
  useEffect(() => {
    const el = box.current!;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !orbitRef.current.orbitable) return;
      const middle = e.button === 1;
      if (!middle && !(e.button === 0 && e.altKey)) return;
      // the middle button always turns (also over a handle); Alt + left leaves the handles to themselves
      if ((e.target as HTMLElement).closest(middle ? 'button, input, select, textarea, a, .rs-viewer__chip' : 'button, input, select, textarea, a, .rs-viewer__chip, [data-giz]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (tapTimer.current) { window.clearTimeout(tapTimer.current); tapTimer.current = 0; }
      camDragRef.current(e, e.shiftKey ? 'pan' : 'orbit');
    };
    const noAutoscroll = (e: MouseEvent) => { if (e.button === 1 && orbitRef.current.orbitable) e.preventDefault(); };
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('mousedown', noAutoscroll, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('mousedown', noAutoscroll, true);
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-nodrag]')) return;
    // a second tap in quick succession is the double-tap (Fit): the first one does not pick
    if (tapTimer.current) { window.clearTimeout(tapTimer.current); tapTimer.current = 0; }
    // Orbit view on: a finger (or pen) drag turns the camera; two fingers (the synthetic pointer of responsive/viewerTouch.ts) slide it
    if (orbitRef.current.on && orbitRef.current.orbitable && e.button === 0 && (e.pointerId === 90001 || e.pointerType !== 'mouse')) {
      camDrag(e.nativeEvent, e.pointerId === 90001 ? 'pan' : 'orbit');
      return;
    }
    if (e.button === 1 || e.button === 0) {
      const v = view.current;
      const down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, button: e.button };
      const x0 = e.clientX - v.x;
      const y0 = e.clientY - v.y;
      box.current?.classList.add('is-panning');
      trackPointer(
        e,
        (ev) => {
          v.fit = false;
          v.x = ev.clientX - x0;
          v.y = ev.clientY - y0;
          setFit(false);
          apply();
        },
        (ev, cancelled) => {
          box.current?.classList.remove('is-panning');
          // the pinch gestures speak through a synthetic pointer (id 90001): never a tap
          if (cancelled || down.button !== 0 || down.id === 90001 || !sceneKey || paint || pointsNode || aiMask || modelerEditRef.current) return;
          if (!isTap(ev.timeStamp - down.t, Math.hypot(ev.clientX - down.x, ev.clientY - down.y))) return;
          const [x, y] = [ev.clientX, ev.clientY];
          tapTimer.current = window.setTimeout(() => { tapTimer.current = 0; tapAt(x, y); }, 280);
        },
      );
    }
  };

  const phone = useViewportClass() === 'phone';
  const hintCount = (() => { try { return Number(localStorage.getItem('rsmps.ui.zoomHint') ?? '0'); } catch { return 0; } })();
  const showHint = !phone && !!imageSize && zoomPct < 100 && !hintOff && hintCount < 3;
  useEffect(() => {
    if (showHint && !hintCounted.current) {
      hintCounted.current = true;
      try { localStorage.setItem('rsmps.ui.zoomHint', String(hintCount + 1)); } catch { /* ignore */ }
    }
  }, [showHint, hintCount]);
  const reqFor = (id: string) => {
    const n = ed.state.graph.nodes.find((x) => x.id === id);
    return missingCapabilities(io, n && io.registry.get(n.type))[0];
  };
  const rawErr = viewedId ? errors.get(viewedId) : undefined;
  const rawOther = !rawErr && errors.size ? [...errors][0] : undefined;
  const reqErr = (rawErr && viewedId ? reqFor(viewedId) : undefined) ?? (rawOther ? reqFor(rawOther[0]) : undefined);
  const err = rawErr && reqErr && viewedId && reqFor(viewedId) ? reqErr.explanation : rawErr;
  const otherErr = rawOther && reqErr && !rawErr ? ([rawOther[0], reqErr.explanation] as [string, string]) : rawOther;
  const nodeTitle = viewedNode ? nodeDisplayName(viewedNode, viewedDef, libraryAssetName(io.library)) : null;
  const catColor = viewedDef ? nodeColor(viewedDef) : undefined;
  const paint = useEd((s) => (s.selection.length === 1 ? s.graph.nodes.find((n) => n.id === s.selection[0] && n.type === 'paint-mask') : undefined));
  const aiMask = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'ai-mask') : undefined));
  // any selected node with a `points` json param and a `closed` bool (or a `corners` choice) gets the on-viewer path editor (detected by shape)
  const pointsNode = useEd((s) => {
    if (s.selection.length !== 1) return undefined;
    const n = s.graph.nodes.find((x) => x.id === s.selection[0]);
    const d = n && io.registry.get(n.type);
    const ps = d?.params as Record<string, { type: string }> | undefined;
    return n && ps?.points?.type === 'json' && (ps?.closed?.type === 'bool' || ps?.corners?.type === 'enum') && n.params.mode !== 'curves' ? n : undefined;
  });
  // Corner Pin, Mesh Warp and Planar Track get their handles on the picture (WarpOverlay.tsx)
  const warpNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && (n.type === 'corner-pin' || n.type === 'mesh-warp' || n.type === 'planar-track') && !n.bypass) : undefined));
  const warp3dNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'mesh-warp-3d' && !n.bypass) : undefined));
  const blendNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'edge-blend' && !n.bypass) : undefined));
  const pmapNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'projection-map' && !n.bypass) : undefined));
  const wallNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'screen-wall' && !n.bypass) : undefined));
  const projNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'projector-camera' && !n.bypass) : undefined));
  // Subject Points: its handle shows while the node is selected and its own picture is the one looked at
  const subjectNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'subject-point' && !n.bypass) : undefined));
  const matchNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'match-cut' && !n.bypass) : undefined));
  // its handle also shows on an Output wired straight to it: that is the same picture
  const matchSeen = useEd((s) => !!matchNode && !!viewedNode && (viewedNode.id === matchNode.id || (viewedNode.type === 'image-out' && s.level.edges.some((e) => e.from.node === matchNode.id && e.to.node === viewedNode.id))));
  // Match Cut, Draw pattern: the box on its reference picture; it ends when something else is selected or looked at
  const matchWired = useEd((s) => !!matchNode && s.level.edges.some((e) => e.to.node === matchNode.id && e.to.port === 'pictures'));
  const pickNode = useSelector(matchPickStore, (p) => p.node);
  const picking = !!matchNode && !!pickNode && matchNode.params.pattern === 'region' && viewedNode?.id === matchNode.id && !goingOut;
  useEffect(() => {
    if (pickNode && !picking) endPick(app);
  }, [pickNode, picking, app]);
  // a node of the 3D family gets move / turn / size handles on the picture (which node: see gizmoTarget.ts)
  const gizmoId = useEd((s) => gizmoTarget(s.level, s.selection, s.viewedNodeId, s.path, io.registry, s.graph));
  const selectedOnly = useEd((s) => (s.selection.length === 1 ? s.selection[0] : null));
  const gizmoNode = useEd((s) => (gizmoId ? s.level.nodes.find((n) => n.id === gizmoId) : undefined));
  const gizmoDef = gizmoNode ? defOf(io.registry, gizmoNode) : undefined;
  // Once its picture has been seen the handles stay, even while the picture is briefly gone (a frame that failed, a slow re-render):
  // handles that blink away under the finger in the middle of a drag would be worse than handles over a picture that is a moment late.
  const gizmoSeen = useRef<string | null>(null);
  if (!gizmoId) gizmoSeen.current = null;
  else if (imageSize) gizmoSeen.current = gizmoId;
  // the 2D Transform node gets the transform keys (G / M, R, S) too, without handles on the picture
  const keys2d = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'transform' && !n.bypass) : undefined));
  const keys2dDef = keys2d ? io.registry.get(keys2d.type) : undefined;
  // a Transform, Shape or Text node gets a box with move / turn / size handles on the picture (Handles2D.tsx)
  const box2d = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && isKind2D(n.type) && n.type !== DRAW_TYPE && !n.bypass) : undefined));
  const box2dDef = box2d ? io.registry.get(box2d.type) : undefined;
  // a selected Draw node is drawn on, on the picture (DrawTools.tsx); selected but not shown, a button to show it
  const drawSel = useEd((s) => {
    const t = drawTarget(s.level, io.registry, s.path, s.selection, s.viewedNodeId);
    return t ? `${t.id}|${t.fullId}|${t.on ? 'on' : ''}|${t.stack ?? ''}` : '';
  });
  const [drawId, drawFull, drawOn, drawStack] = drawSel ? drawSel.split('|') : ['', '', '', ''];
  // a selected Crop node gets a frame on the picture while it is the one shown (CropHandles.tsx); selected but not shown, a button to show it
  const cropOff = useSelector(cropEditStore, (c) => c.off);
  const cropSel = useEd((s) => {
    const c = cropSelection(s.level, s.path, s.selection, s.viewedNodeId, cropOff);
    return c ? `${c.id}|${c.fullId}|${c.state}` : '';
  });
  const [cropId, cropFull, cropState] = cropSel ? cropSel.split('|') : ['', '', ''];
  const cropDef = cropId ? io.registry.get('crop') : undefined;
  // any other picture that is selected and has no Transform right after it is offered "Move this"
  const moveThis = useEd((s) => {
    if (s.selection.length !== 1) return null;
    const n = s.level.nodes.find((x) => x.id === s.selection[0]);
    const d = n && !n.bypass && !isKind2D(n.type) ? io.registry.get(n.type) : undefined;
    if (n && (n.type === 'crop' || n.type === 'corner-pin' || n.type === 'mesh-warp' || n.type === 'mesh-warp-3d' || n.type === 'projection-map' || n.type === 'screen-wall' || n.type === 'edge-blend' || n.type === 'match-cut')) return null;
    if (!n || !d || n.type === DRAW_TYPE || d.category === 'output' || Object.values(d.outputs as Record<string, { type: string }>)[0]?.type !== 'image') return null;
    if (s.level.edges.some((e) => e.from.node === n.id && s.level.nodes.find((x) => x.id === e.to.node)?.type === 'transform')) return null;
    return n.id;
  });
  const walkingId = useWalkingId();
  const showGizmo = !walkingId && !projNode && !warp3dNode && !!gizmoId && !!gizmoDef && !!viewedNode && gizmoSeen.current === gizmoId;
  // The 3D Modeler has two ways of working, never both at once: shaping (points, edges, faces) or the usual handles for the whole object
  const modelerId = gizmoNode?.type === 'modeler-3d' && gizmoId && selectedOnly === gizmoId ? gizmoId : null;
  const modelerMode = useModelerMode(modelerId);
  const modelerEditRef = useRef(false);
  const modelerEdit = showGizmo && !!modelerId && modelerMode === 'edit' && !paint && !pointsNode && !aiMask;
  modelerEditRef.current = modelerEdit;
  // Sculpt 3D: dragging on the picture shapes the clay, while the node is the only one selected and its picture is the one in the viewer
  const sculptNode = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0] && n.type === 'sculpt-3d' && !n.bypass) : undefined));
  const sculptId = sculptNode && viewedNode && viewedNode.id === sculptNode.id && !paint && !pointsNode && !aiMask && !walkingId && !!imageSize ? sculptNode.id : null;
  const sculptDef = sculptNode ? io.registry.get(sculptNode.type) : undefined;
  // Orbit view goes off by itself when the picture is not 3D (nothing to look around)
  useEffect(() => {
    if (orbitOn && !orbitable) turnOrbit(false);
  }, [orbitOn, orbitable]);
  useEffect(() => {
    if (!orbitOn) return;
    let seen = true;
    try { seen = !!localStorage.getItem('rsmps.ui.orbitHint'); if (!seen) localStorage.setItem('rsmps.ui.orbitHint', '1'); } catch { /* storage unavailable */ }
    if (!seen) ed.toast('Orbit view: hold the middle mouse button and drag to turn around, Shift + middle-drag to slide, wheel to zoom. Trackpad: two fingers turn, pinch zooms. On a phone: one finger turns, two fingers zoom and slide. The final picture keeps the scene camera.', 'info');
  }, [orbitOn, ed]);
  // A Camera In only starts once Play is pressed: say so (and offer Play) instead of showing an empty frame or a "waiting" error
  const camWaiting = !playing && hasNodes && viewedNode?.type === 'camera-in' && (!imageSize || /Waiting for the camera/.test(err ?? ''));
  const emptyMsg = !hasNodes
    ? 'The graph is empty. Add nodes with Shift+A in the graph below.'
    : !viewedNode
      ? 'Nothing is being viewed. Click the eye on a node to see its result here.'
      : null;

  /**
   * Fold level (priority+): 0 = every control inline; 1 = pixel size, snap, magnifier and background fold into the "…" menu; 2 = frame and batch
   * too; 3 = Snapshot / A/B / Node… become one icon button and the readouts shrink; 4 = Output joins the "…" menu and Full res / Keep this look
   * lose their labels; 5 = those two fold too. On a phone (6) the bar keeps only the name and preview scale: the header's "…" holds the rest.
   */
  const bar = useRef<HTMLDivElement>(null);
  const cmp = useCompareMenus();
  const measured = useFoldLevel(bar, 5, `${nodeTitle}|${count > 1}|${cmp.mode}|${fullRes}|${hasNodes}|${proxyReason}`);
  const level = phone ? 6 : measured;
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const frameItems = useFrameMenuItems({ frame: level >= 2, pix: level >= 1 });
  const openOutput = (x: number, y: number) => live.ui.set((s) => ({ ...s, outputMenu: { x, y } }));
  const perfOn = useSelector(perfStore, (st) => st.on);
  const viewerMenu: MenuItem[] = [
    { label: 'Fit to window', icon: 'fit', shortcut: 'F', onClick: () => setFitMode(true) },
    { label: 'Zoom to 100%', shortcut: '1', onClick: oneToOne },
    { sep: true },
    orbitOn
      ? { label: 'Back to the scene camera', icon: 'orbit', onClick: () => turnOrbit(false) }
      : { label: 'Orbit view: look around the 3D scene', icon: 'orbit', onClick: () => void beginOrbitView(io, ed, iw, ih), disabled: !orbitable || !!goingOut, reason: goingOut ? orbitBlockedReason(goingOut) : 'Only for a 3D picture' },
    ...(orbitOn ? [{ label: 'Use this view as the scene camera', icon: 'camera' as const, onClick: () => keepOrbitView(io, ed) }] : []),
    { sep: true },
    { label: 'Render this frame at full quality', icon: 'focus', onClick: () => io.player.renderFullFrame(), disabled: !canFull, reason: 'Nothing is shown to render yet' },
    { label: 'Keep this look in the export', icon: 'pin', onClick: () => ed.keepPreviewLook(keepPct), disabled: !viewedNode, reason: 'Look at a node first' },
    { sep: true },
    { label: 'Speed…', onClick: () => setSpeedPanel(io, !speedStore.get().open) },
    { label: `${perfOn ? 'Hide' : 'Show'} the performance readout`, onClick: () => setPerfPanel(io, !perfOn) },
  ];
  // First in the list, so it is reachable on a phone where this menu is long: the Performance readout (off by default)
  const moreItems: MenuItem[] = [{ label: 'Speed…', onClick: () => setSpeedPanel(io, !speedStore.get().open) }, { label: `${perfOn ? '✓ ' : ''}Performance readout`, onClick: () => setPerfPanel(io, !perfOn) }];
  if (level >= 5) {
    moreItems.push(
      { head: 'Render' },
      { label: 'Full res', disabled: !canFull, onClick: () => io.player.renderFullFrame() },
      { label: 'Keep this look', disabled: !viewedNode, onClick: () => ed.keepPreviewLook(keepPct) },
    );
  }
  if (level >= 4) moreItems.push({ label: 'Output window…', onClick: () => openOutput(Math.max(8, ownWin.innerWidth - 300), 90) });
  if (level >= 5) moreItems.push(...cmp.foldItems);
  if (level >= 2 && count > 1) moreItems.push({ head: `Batch item ${item + 1} / ${count}` }, { label: 'Previous item', onClick: () => ed.setItem(item - 1) }, { label: 'Next item', onClick: () => ed.setItem(item + 1) });
  moreItems.push(...frameItems);
  if (level >= 1) {
    moreItems.push(
      { head: 'View' },
      ...(phone ? [{ label: 'Fit to window', onClick: () => setFitMode(true) }, { label: 'Zoom to 100%', onClick: oneToOne }] : []),
      { label: `${snap ? '✓ ' : ''}Snap Fit to whole pixels (1:n)`, onClick: () => { snapRef.current = !snap; setSnap(!snap); apply(); } },
      { label: `Magnifier: ${loupe === 2 ? '2×' : loupe === 1 ? '1×' : 'off'} (click for next)`, onClick: () => setLoupe((l) => ((l + 1) % 3) as 0 | 1 | 2) },
      { label: `Background: ${bg} (click for next)`, onClick: () => setBg((b) => (b === 'checker' ? 'dark' : b === 'dark' ? 'light' : 'checker')) },
    );
  }
  useEffect(() => {
    if (phone) viewerMore.set({ items: moreItems });
  });
  useEffect(() => () => viewerMore.set({ items: [] }), []);

  return (
    <ToolDockProvider value={dockEl}>
    <div className="rs-viewer-wrap" data-panel="viewer" data-gameplay={gamePlaying ? 'on' : undefined}>
    <div ref={bar} className="rs-viewer__bar" data-fold={level}>
      <div className="rs-viewer__info rs-viewer__chip" data-nodrag>
        {nodeTitle ? (
          <>
            <span className="rs-viewer__dot" style={{ background: catColor }} />
            <span className="rs-viewer__name">{nodeTitle}</span>
            {onAir && (
              <span
                className="rs-viewer__onair"
                title={viewedNode?.id === programId ? 'The stream shows this picture.' : 'The stream sends the Output. What you see here is your private preview: it is not on air.'}
              >
                ON AIR{viewedNode?.id === programId ? '' : ': Output'}
              </span>
            )}
            {!pageId && imageSize && <span className="rs-num">{imageSize.width}×{imageSize.height}</span>}
            {!pageId && imageSize && shownLayers.length > 0 && (
              <button
                type="button"
                className="rs-viewer__layers"
                title="This picture carries extra layers. Tap to take one out as a picture with Pick Layer."
                aria-haspopup="menu"
                data-viewer-layers
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setLayerMenu({ x: r.left, y: r.bottom + 2 }); }}
              >
                + {shownLayers.map(layerLabel).join(', ')}
              </button>
            )}
            {!pageId && <>
            <span className="rs-num" title="Measured frames per second">{playing ? `${fps} fps` : 'paused'}</span>
            <PreviewLabel pct={previewPct} reason={proxyReason} onOpen={() => openPreviewQuality(ed)} />
            </>}
            {fullRes === 'rendering' && <span className="rs-viewer__spin" role="status" aria-label="Rendering the full-resolution frame" title="Rendering the full-resolution frame…" />}
            {fullRes === 'shown' && <span className="rs-viewer__badge" title="This is the current frame rendered once at final quality. It stays until you change frame, graph or view, or press play.">Full res</span>}
          </>
        ) : (
          <span className="rs-viewer__name">No view</span>
        )}
      </div>

      {count > 1 && level < 2 && !phone && (
        <div className="rs-viewer__batch rs-viewer__chip" data-nodrag title="Batch item (Ctrl+←/→)">
          <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.setItem(item - 1)} aria-label="Previous batch item"><Icon name="chevronLeft" /></button>
          <span className="rs-num">{item + 1} / {count}</span>
          <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.setItem(item + 1)} aria-label="Next batch item"><Icon name="chevronRight" /></button>
        </div>
      )}

      {level < 5 && !pageId && (
      <div className={`rs-viewer__look rs-viewer__chip${level >= 4 ? ' rs-viewer__look--icons' : ''}`} data-nodrag>
        <button
          className={`rs-btn rs-btn--ghost${fullRes !== 'off' ? ' is-on' : ''}`}
          disabled={!canFull}
          onClick={() => io.player.renderFullFrame()}
          title="Render this frame once at full resolution and final quality, whatever the preview scale (shortcut: Shift+R, rebindable)"
        >
          <Icon name="focus" /><span className="rs-viewer__btxt"> Full res</span>
        </button>
        <button
          className="rs-btn rs-btn--ghost"
          disabled={!viewedNode}
          onClick={() => ed.keepPreviewLook(keepPct)}
          title="Adds a Render Scale node before the output so the export looks like this preview"
        >
          <Icon name="pin" /><span className="rs-viewer__btxt"> Keep this look</span>
        </button>
        {level < 4 && (
        <button
          className={`rs-btn rs-btn--ghost${outOpen ? ' is-on' : ''}`}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); live.ui.set((s) => ({ ...s, outputMenu: { x: r.left, y: r.bottom + 2 } })); }}
          aria-haspopup="menu"
          title="Output window for a projector or second monitor, blackout and freeze, MIDI mappings (Ctrl+Shift+O opens it)"
        >
          <Icon name="maximize" /> Output
        </button>
        )}
      </div>
      )}

      {!phone && !pageId && (level < 5 || cmp.mode !== 'off') && <CompareBar compact={level >= 3} />}
      {!phone && !pageId && <FrameControl frame={level < 2} pix={level < 1} />}
      {!phone && !pageId && (
      <div className="rs-viewer__tools rs-viewer__chip" data-nodrag>
        <button className={`rs-btn rs-btn--ghost rs-viewer__fitbtn${fit ? ' is-on' : ''}`} onClick={() => setFitMode(true)} title="Fit to window (F or 0)"><Icon name="fit" /> Fit</button>
        <button className={`rs-btn rs-viewer__actual${zoomPct === 100 && !fit ? ' is-on' : ''}`} onClick={oneToOne} title="Zoom to 100%: one picture pixel per screen pixel (1). This changes the zoom, not the preview quality.">100%</button>
        {level < 1 && (
          <>
            <button className={`rs-btn rs-btn--ghost${snap ? ' is-on' : ''}`} onClick={() => { snapRef.current = !snap; setSnap(!snap); apply(); }} title="Snap Fit to whole-pixel zoom (1×, 2×, 3×…) when the image is smaller than the pane">1:n</button>
            <button className={`rs-btn rs-btn--ghost${loupe || zHeld ? ' is-on' : ''}`} onClick={() => setLoupe((l) => ((l + 1) % 3) as 0 | 1 | 2)} title="Magnifier: off → 200% → 100% (or hold Z)"><Icon name="search" />{loupe === 2 ? ' 2×' : loupe === 1 ? ' 1×' : ''}</button>
          </>
        )}
        <span className="rs-viewer__zoom rs-num" title={fit ? 'Zoom: fitted to the pane' : 'Zoom'}>{fit ? `Fit · ${zoomPct}%` : `${zoomPct}%`}</span>
        {level < 1 && (
          <button
            className="rs-btn rs-btn--icon rs-btn--ghost"
            onClick={() => setBg((b) => (b === 'checker' ? 'dark' : b === 'dark' ? 'light' : 'checker'))}
            title={`Background: ${bg} (click to change)`}
          >
            <Icon name="grid" />
          </button>
        )}
        {level > 0 && (
          <button className="rs-btn rs-btn--icon rs-btn--ghost" title="More view controls" aria-label="More view controls" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.left, y: r.bottom + 2 }); }}>…</button>
        )}
      </div>
      )}
      {layerMenu && (
        <MenuPopup
          x={layerMenu.x}
          y={layerMenu.y}
          items={[{ head: 'Pick layer' }, ...shownLayers.map((l): MenuItem => ({ label: layerLabel(l), onClick: () => { if (ed.addPickLayerForView(l)) ed.toast(`Added a Pick Layer for ${layerLabel(l)}.`, 'ok'); } }))]}
          onClose={() => setLayerMenu(null)}
        />
      )}
      {more && <MenuPopup x={more.x} y={more.y} items={moreItems} onClose={() => setMore(null)} />}
    </div>
    <div ref={box} className={`rs-viewer rs-viewer--${bg}`} onPointerDown={onPointerDown} onDoubleClick={() => setFitMode(true)} {...menuProps((e) => ((e.target as Element).closest('[data-sculpt], [data-nomenu]') ? null : viewerMenu))} data-menu-area="viewer">
      <div ref={backing} className="rs-viewer__backing" style={{ visibility: imageSize ? 'visible' : 'hidden' }} />
      <div ref={stage} className="rs-viewer__stage" style={{ width: iw, height: ih, visibility: imageSize ? 'visible' : 'hidden' }}>
        <canvas ref={canvas} className="rs-viewer__canvas" style={{ width: iw, height: ih }} />
        <CompareOverlay stage={stage} box={box} />
      </div>
      {pageId && <PageView nodeId={pageId} />}
      <PerfOverlay />
      <SpeedPanel />
      <ViewerFaders />
      <ViewerRecordButton />
      <ViewerStopMotionButtons />
      {orbitable && !walkingId && !gamePlaying && (orbitOn || !!imageSize) && (
        <InDock>
        <div className="rs-orbit rs-viewer__chip" data-nodrag data-on={orbitOn ? 'true' : undefined} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          {orbitOn ? (
            <>
              <span className="rs-orbit__label" title="You are looking around the 3D scene. The final picture and the export still use the scene's own camera.">
                <Icon name="orbit" size={14} /> <b>Orbit view</b><span className="rs-orbit__long"> – the final picture still uses the scene camera</span>
              </span>
              <span className="rs-orbit__who" data-all={orbitText === ORBIT_ALL || undefined} title="Select 3D objects in the graph to orbit only those. Select nothing to orbit every 3D object in this picture.">{orbitText}</span>
              <button className="rs-btn rs-btn--ghost" onClick={() => turnOrbit(false)} title="Leave Orbit view and go back to the scene's own camera">
                <span className="rs-orbit__long">Back to scene camera</span><span className="rs-orbit__short">Scene camera</span>
              </button>
              <button className="rs-btn rs-btn--primary" onClick={() => keepOrbitView(io, ed)} title="Make this view the scene's camera: adds a 3D Camera node (or moves the one that is wired in)">
                <span className="rs-orbit__long">Use as scene camera</span><span className="rs-orbit__short">Keep this view</span>
              </button>
            </>
          ) : (
            <button
              className="rs-btn rs-btn--ghost"
              disabled={!!goingOut}
              onClick={() => void beginOrbitView(io, ed, iw, ih)}
              title={goingOut ? orbitBlockedReason(goingOut) : "Orbit view: look around the 3D scene without changing the final camera. Middle-drag to turn, Shift + middle-drag to slide, wheel to zoom. Trackpad: two fingers turn, pinch zooms. On a phone: one finger turns, two fingers zoom and slide."}
            >
              <Icon name="orbit" /> Orbit view
            </button>
          )}
        </div>
        </InDock>
      )}

      {emptyMsg && (
        <div className="rs-viewer__empty">
          <div>{emptyMsg}</div>
        </div>
      )}
      {!emptyMsg && camWaiting && (
        <div className="rs-viewer__empty rs-viewer__empty--act" data-camera-wait>
          <div>
            <p>{phone ? 'Press Play to start the camera.' : 'Press Play (Space) to start the camera.'}</p>
            <button className="rs-btn rs-btn--primary rs-viewer__start" onClick={() => io.player.play()}>Start camera</button>
          </div>
        </div>
      )}
      {!emptyMsg && !camWaiting && !pageId && !imageSize && !err && !otherErr && (
        <div className="rs-viewer__empty">
          <div>{viewedDef?.category === 'output' || !viewedDef ? 'Connect an image to see it here.' : 'This node has no image to show yet.'}</div>
        </div>
      )}
      {(err || otherErr) && !(camWaiting && !otherErr) && (
        <div className="rs-viewer__error" role="alert" data-nodrag>
          <Icon name="warn" size={16} />
          <div>
            <strong>{reqErr ? reqErr.label : err ? 'This node failed' : 'A node in the graph failed'}</strong>
            <p>{err ?? (reqErr ? `${nameOf(ed, otherErr![0])}: ${otherErr![1]}` : `${nameOf(ed, otherErr![0])}: ${otherErr![1]}`)}</p>
          </div>
        </div>
      )}

      {rendering && !pageId && (
        <div className="rs-viewer__rendering rs-viewer__chip" role="status" data-nodrag onClick={() => setSpeedPanel(io, true)} title="Tap to see what is slow" style={{ cursor: 'pointer' }}>
          <span className="rs-ps__dot" /> Rendering…{slowest ? ` (${slowest})` : ''}
        </div>
      )}
      <Loupe active={loupe > 0 || zHeld} scale={loupe === 1 ? 1 : 2} box={box} stage={stage} />
      {showHint && !phone && !pageId && !drawOn && !paint && !gamePlaying && !modelerEdit && !orbitOn && !walkingId && (
        <div className="rs-viewer__scaled rs-viewer__chip" role="status" data-nodrag>
          Zoomed out to {zoomPct}%: press <span className="rs-kbd">1</span> for 100% zoom
          <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => { setHintOff(true); try { localStorage.setItem('rsmps.ui.zoomHint', '9'); } catch { /* ignore */ } }} title="Do not show again"><Icon name="close" size={12} /></button>
        </div>
      )}
      <CompareStrip />
      {pointsNode && <PointsOverlay key={pointsNode.id} nodeId={pointsNode.id} stage={stage} />}
      {warpNode && !pointsNode && !paint && !aiMask && imageSize && <WarpOverlay key={warpNode.id} nodeId={warpNode.id} kind={warpNode.type as 'corner-pin' | 'mesh-warp' | 'planar-track'} stage={stage} width={iw} height={ih} />}
      {warp3dNode && !pointsNode && !paint && !aiMask && imageSize && <MeshWarp3dOverlay key={warp3dNode.id} nodeId={warp3dNode.id} stage={stage} />}
      {blendNode && !pointsNode && !paint && !aiMask && imageSize && <EdgeBlendOverlay key={blendNode.id} nodeId={blendNode.id} stage={stage} />}
      {pmapNode && !pointsNode && !paint && !aiMask && imageSize && <ProjectionMapOverlay key={pmapNode.id} nodeId={pmapNode.id} stage={stage} width={iw} height={ih} />}
      {wallNode && !pointsNode && !paint && !aiMask && imageSize && <ScreenWallOverlay key={wallNode.id} nodeId={wallNode.id} stage={stage} width={iw} height={ih} />}
      {projNode && !pointsNode && !paint && !aiMask && imageSize && <ProjectorCameraOverlay key={projNode.id} nodeId={projNode.id} stage={stage} width={iw} height={ih} />}
      {imageSize && <PluginOverlays stage={stage} width={iw} height={ih} />}
      {subjectNode && viewedNode?.id === subjectNode.id && !walkingId && !paint && !aiMask && imageSize && <SubjectOverlay key={subjectNode.id} nodeId={subjectNode.id} stage={stage} />}
      {picking && imageSize && <MatchRegionOverlay key={`pick:${matchNode!.id}`} nodeId={matchNode!.id} stage={stage} />}
      {matchNode && matchSeen && !picking && matchNode.params.pattern === 'region' && !hasRegion(matchNode.params) && matchWired && !walkingId && !paint && !aiMask && imageSize && <DrawPatternButton nodeId={matchNode.id} />}
      {matchNode && matchSeen && !picking && !walkingId && !paint && !aiMask && imageSize && <MatchCutOverlay key={matchNode.id} nodeId={matchNode.id} stage={stage} />}
      {paint && <PaintOverlay nodeId={paint.id} stage={stage} />}
      {aiMask && <AiMaskOverlay key={aiMask.id} nodeId={aiMask.id} stage={stage} />}
      {sculptId && sculptDef && <SculptOverlay key={sculptId} nodeId={sculptId} def={sculptDef} stage={stage} width={iw} height={ih} />}
      {modelerEdit && modelerId && gizmoDef && <ModelerOverlay key={modelerId} nodeId={modelerId} def={gizmoDef} stage={stage} width={iw} height={ih} />}
      {showGizmo && !!modelerId && modelerMode === 'object' && !paint && !pointsNode && !aiMask && <ModelerObjectChip nodeId={modelerId} />}
      {showGizmo && gizmoId && gizmoDef && !paint && !pointsNode && !aiMask && !modelerEdit && !sculptId && <XformGizmo key={gizmoId} nodeId={gizmoId} def={gizmoDef} stage={stage} width={iw} height={ih} />}
      {imageSize && !walkingId && !paint && !pointsNode && !aiMask && !sculptId && !modelerEdit && !projNode && !warp3dNode && <LightOverlay viewed={viewedId} stage={stage} width={iw} height={ih} />}
      {box2d && box2dDef && !walkingId && !paint && !pointsNode && !aiMask && !sculptId && !modelerEdit && imageSize && <Handles2D key={`h2d:${box2d.id}`} nodeId={box2d.id} def={box2dDef} stage={stage} width={iw} height={ih} />}
      {moveThis && !showGizmo && !walkingId && !paint && !pointsNode && !aiMask && !sculptId && !modelerEdit && imageSize && <MoveThisButton key={`mv:${moveThis}`} nodeId={moveThis} />}
      {cropId && cropDef && (cropState === 'edit' || cropState === 'off') && !walkingId && !paint && !pointsNode && !aiMask && !sculptId && !modelerEdit && imageSize && <CropHandles key={`crop:${cropFull}`} nodeId={cropId} fullId={cropFull} def={cropDef} editing={cropState === 'edit'} blocked={goingOut} stage={stage} width={iw} height={ih} />}
      {cropId && cropState === 'notviewed' && !walkingId && !paint && !pointsNode && !aiMask && imageSize && <ViewCropButton key={`vc:${cropFull}`} nodeId={cropId} />}
      {drawId && !walkingId && !pageId && (drawOn ? imageSize && <DrawTools key={`draw:${drawFull}`} nodeId={drawId} fullId={drawFull} stack={drawStack || undefined} stage={stage} box={box} width={iw} height={ih} refit={() => applyRef.current()} /> : <ShowDrawingButton fullId={drawFull} />)}
      {keys2d && keys2dDef && !paint && !pointsNode && !aiMask && <KeyOp2D key={keys2d.id} nodeId={keys2d.id} def={keys2dDef} stage={stage} width={iw} height={ih} />}
      <WalkDriver />
      <GameDriver />

    </div>
    {!pageId && !gamePlaying && !emptyMsg && imageSize && <DepthGuessNotice />}
    {!pageId && !gamePlaying && !emptyMsg && imageSize && <NoteFixNotice />}
    <div ref={setDockEl} className="rs-viewer__dock" data-nodrag />
    </div>
    </ToolDockProvider>
  );
}

function nameOf(ed: ReturnType<typeof useApp>['ed'], id: string): string {
  const n = ed.state.graph.nodes.find((x) => x.id === id);
  return n ? n.label || ed.registry.get(n.type)?.title || n.type : id;
}

/**
 * Take picture and Auto shoot at the bottom of the viewer, shown only while a Stop Motion node is selected (the selected one is the
 * target, whatever the viewer shows): the same actions as in its settings, so a shot can be taken without leaving the picture.
 */
function ViewerStopMotionButtons() {
  const { io, ed } = useApp();
  const sm = getLive({ io, ed }).stopMotion;
  const ui = useSelector(sm.store, (s) => s);
  const pick = useEd((s) => stopMotionForSelection(s.graph.nodes, s.selection)?.id ?? '');
  const count = useEd((s) => {
    const n = s.graph.nodes.find((x) => x.id === pick);
    return Array.isArray(n?.params.shots) ? (n!.params.shots as unknown[]).length : 0;
  });
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ui.auto.running) return;
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [ui.auto.running]);
  if (!pick) return null;
  const auto = ui.auto.running && ui.nodeId === pick;
  const name = nameOf(ed, pick);
  return (
    <div className="rs-viewer__sm" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button className="rs-viewer__smbtn rs-viewer__smbtn--take" disabled={ui.busy} aria-label="Take picture" title={`Take the picture that is coming in now as the next shot of ${name}`} onClick={() => void sm.take(pick)}>
        <span className="rs-viewer__smdot" />
        {ui.busy ? 'Saving' : `Take picture${count ? ` (${count})` : ''}`}
      </button>
      <button className={`rs-viewer__smbtn${auto ? ' is-on' : ''}`} aria-label={auto ? 'Stop auto shoot' : 'Start auto shoot'} title={`Take a picture of ${name} by itself every few seconds. The page must stay open and on screen.`} onClick={() => sm.toggleAuto(pick)}>
        {auto ? `Stop · ${countdown(ui.auto, performance.now())} s · ${ui.auto.count}` : 'Auto'}
      </button>
    </div>
  );
}

/**
 * Record / Stop in the corner of the viewer, shown while the project has a Recorder node: the same button as the one in the
 * Recorder's settings, so a take can be started without leaving the picture.
 */
function ViewerRecordButton() {
  const { io, ed } = useApp();
  const recorder = getLive({ io, ed }).recorder;
  const ui = useSelector(recorder.store, (s) => s);
  // identity of the Recorder to use, as a string so the selector result is stable between renders
  const pick = useEd((s) => {
    const r = recorderForViewer(s.graph.nodes, s.viewedNodeId);
    return r ? r.id : '';
  });
  const params = useEd((s) => s.graph.nodes.find((n) => n.id === pick)?.params);
  if (!pick || !params) return null;
  // while a take runs the button belongs to the node being recorded, whichever that is
  const target = ui.phase !== 'idle' && ui.nodeId ? ui.nodeId : pick;
  const mine = ui.nodeId === target;
  const recording = mine && ui.phase === 'recording';
  // A smooth take is rendered after Stop: the button then shows how far that is, and a tap on it cancels (the raw clip is kept).
  const rendering = mine && ui.phase === 'rendering';
  const pictureBusy = ui.picture || ui.phase === 'saving' || ui.phase === 'rendering';
  return (
    <div className="rs-viewer__recbar">
    <button
      className="rs-viewer__rec rs-viewer__rec--icon"
      disabled={pictureBusy}
      title="Save one picture of what goes through the Recorder, at full quality, to Media"
      aria-label="Take picture"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => void recorder.takePicture(target, recorderSettings(params))}
    >
      <Icon name="camera" size={16} />
    </button>
    <button
      className={`rs-viewer__rec${recording ? ' is-on' : ''}`}
      disabled={ui.phase === 'saving'}
      title={rendering ? 'The effects are being rendered onto the recording. Press to cancel: the raw camera clip stays in Media' : recording ? (ui.smooth ? 'Stop: the clip is then rendered and saved' : 'Stop and save the clip') : 'Record through the Recorder node: shows it in the viewer, starts playback and records picture and sound'}
      aria-label={rendering ? 'Cancel rendering' : recording ? 'Stop recording' : 'Record'}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => (rendering ? recorder.cancelRender() : recorder.toggle(target, recorderSettings(params)))}
    >
      <span className="rs-viewer__recdot" />
      {recordLabel(ui, mine)}
      {rendering && <span className="rs-viewer__reccancel">Cancel</span>}
    </button>
    </div>
  );
}
