import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { AnyNodeDef, CameraValue } from '../../engine/types';
import {
  averageNormal,
  deleteSel,
  extrudeFaces,
  insetFaces,
  selectedFaces,
  selectedVerts,
  startMesh,
  subdivideFaces,
  transformVerts,
  validMesh,
  type EditMesh,
  type Sel,
  type SelMode,
  type V3,
} from '../../engine/lib/mesh-edit';
import { FALLOFF_SHAPES, type FalloffShape } from '../../engine/lib/falloff';
import { orientationBasis, scaleAlong, softWeights, transformVertsWeighted, type Basis, type Orientation } from '../../engine/lib/mesh-soft';
import { modelerWorldMatrix, type ModelerParams } from '../../engine/nodes/generate/modeler-3d.node';
import { trackPointer } from '../lib/drag';
import { cameraOf } from '../lib/xform3d';
import { effectiveCamera, useOrbitCam } from './orbitStore';
import { useApp, useEd } from '../store/context';
import { modelerLayout } from './modelerLayout';
import { InDock, useDockElement, useIsPhone } from './toolDock';
import { onKeyOpRequest, type KeyOpKind } from './gizmoBus';
import { FalloffCircle } from './FalloffCircle';
import { trackFalloffRadius, useFalloffKey } from './falloffTool';
import { angleStep, dragMove, lensOf, projectPoint, screenAngle, type Lens } from './gizmoMath';
import { lastMouse, runKeyOp, type OpAdapter, type OpFrame } from './keyOp';
import {
  allIds,
  ccwSign,
  dragAlongDir,
  frontFaces,
  invertAffine,
  mulDir,
  mulPoint,
  pickElement,
  pixelsPerUnit,
  projectMesh,
  pruneIds,
  rotateAbout,
  toggleId,
  visibleParts,
  worldCenter,
  worldDeltaToMesh,
} from './modelerPick';
import { setModelerMode, useModelerMode } from './modelerUi';
import { AXIS_INDEX, hintText, signed, type Axis, type OpInfo } from './xformKeys';
import { clamp } from '../../engine/lib/num';

/** Finger-sized: how far (px) from a point or an edge a tap still counts. A mouse is more exact. */
const TOUCH_TOL = 26;
const MOUSE_TOL = 12;
const DEFAULT_PULL = 0.25;
const DEFAULT_INSET = 0.2;
const PULL_RANGE: [number, number] = [-1, 3];
const INSET_RANGE: [number, number] = [0, 0.9];
/** Proportional Edit reach, in the shape's own units (the starting cube is 1 wide). */
const RADIUS_LIMITS = { min: 0.05, max: 10 };
const ORIENTATIONS: { value: Orientation; label: string; title: string }[] = [
  { value: 'global', label: 'Global', title: "Global: the scene's X Y Z" },
  { value: 'local', label: 'Local', title: "Local: the object's own X Y Z, turned with it" },
  { value: 'normal', label: 'Normal', title: 'Normal: Z points straight out of what you picked' },
];

interface Rect {
  l: number;
  t: number;
  w: number;
  h: number;
  bw: number;
  bh: number;
  /** The whole viewer (toolbar, picture and dock), which does not change when the bars move into the dock. */
  ww: number;
  wh: number;
  /** Whether the viewer is a panel of the main window that can be maximised (not the picture behind the graph, not a popped-out window). */
  full: boolean;
}

/** A pull-out or inset that is still being adjusted: all its writes are ONE undo step (an open hold) until it ends. */
interface Session {
  kind: 'extrude' | 'inset';
  key: string;
  /** The mesh the amount is applied to (for an extrude: just after extruding, nothing pulled yet). */
  base: EditMesh;
  faces: number[];
  verts: number[];
  normal: V3;
  amount: number;
}

type KeyKind = KeyOpKind | 'extrude' | 'inset';

const SEL_MODES: { id: SelMode; label: string; title: string }[] = [
  { id: 'point', label: 'Points', title: 'Pick corner points (key 1)' },
  { id: 'edge', label: 'Edges', title: 'Pick edges, the lines between points (key 2)' },
  { id: 'face', label: 'Faces', title: 'Pick faces, the flat sides (key 3)' },
];
const NOUN: Record<SelMode, string> = { point: 'a point', edge: 'an edge', face: 'a face' };

let opCounter = 0;
const opKey = () => `mesh:${++opCounter}`;
const round = (n: number) => Number(n.toFixed(4));

/** The small "Edit shape" button shown while the whole-object handles are up (the way back). */
export function ModelerObjectChip({ nodeId }: { nodeId: string }) {
  const box = useRef<HTMLDivElement>(null);
  // Tab goes back too (with the mouse over the picture)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('.rs-dlg')) return;
      const lm = lastMouse();
      const r = box.current?.parentElement?.getBoundingClientRect(); // the anchor sits straight in the viewer
      if (!lm || !r || lm.x < r.left || lm.x > r.right || lm.y < r.top || lm.y > r.bottom) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setModelerMode(nodeId, 'edit');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [nodeId]);
  return (
    <div ref={box} className="rs-mdl__anchor">
      <InDock>
        <div className="rs-mdl__back rs-viewer__chip" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <button className="rs-btn rs-btn--ghost" title="Go back to shaping: points, edges and faces (Tab)" onClick={() => setModelerMode(nodeId, 'edit')}>Edit shape</button>
        </div>
      </InDock>
    </div>
  );
}

/**
 * Editing the 3D Modeler's shape on the picture: its edges and points are drawn exactly over the rendered mesh, and a tap picks a
 * face, edge or point. The buttons Move, Extrude, Inset, Cut into 4 and Delete change the mesh (the node's `mesh` param) with one
 * setParams per edit, so every step is on the undo stack. Selection is only kept here, it is not part of the project.
 * Maths: modelerPick.ts. The whole-object handles (XformGizmo) are not shown while this is up (see Viewer.tsx).
 */
export function ModelerOverlay({ nodeId, def, stage, width, height }: { nodeId: string; def: AnyNodeDef; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const edges = useEd((s) => s.level.edges);
  const graph = useEd((s) => s.graph);
  const path = useEd((s) => s.path);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cam, setCam] = useState<{ edge: string; value: CameraValue | null } | null>(null);
  const [selMode, setSelMode] = useState<SelMode>('face');
  const [ids, setIds] = useState<(number | string)[]>([]);
  const [tool, setTool] = useState<'none' | 'move'>('none');
  const [lock, setLockState] = useState<Axis | null>(null);
  const lockRef = useRef<Axis | null>(null);
  const setLock = (a: Axis | null) => {
    lockRef.current = a;
    setLockState(a);
  };
  const [sess, setSess] = useState<{ kind: 'extrude' | 'inset'; amount: number } | null>(null);
  const session = useRef<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyInfo, setKeyInfo] = useState<{ kind: KeyKind; info: OpInfo } | null>(null);
  const keyStop = useRef<((cancel?: boolean) => void) | null>(null);
  const phone = useIsPhone();
  const dock = useDockElement();
  // Full view: the existing viewer maximise. What it was before comes back when shaping ends (the overlay goes away).
  const maximized = useEd((s) => s.prefs.maximized);
  const fullBefore = useRef<{ prev: typeof maximized } | null>(null);
  if (maximized !== 'viewer') fullBefore.current = null;
  const toggleFull = () => {
    if (maximized === 'viewer') ed.setPrefs({ maximized: fullBefore.current?.prev ?? null });
    else {
      ed.setPrefs({ maximized: 'viewer' });
      fullBefore.current = { prev: maximized };
    }
  };
  useEffect(() => () => {
    if (fullBefore.current && ed.state.prefs.maximized === 'viewer') ed.setPrefs({ maximized: fullBefore.current.prev });
  }, [ed]);

  const params = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(def.params as Record<string, { default: unknown }>)) out[k] = node?.params[k] ?? p.default;
    return out;
  }, [def, node?.params]);
  const mesh = useMemo(() => validMesh(params.mesh), [params.mesh]);
  const spinning = Number(params.spinX) !== 0 || Number(params.spinY) !== 0 || Number(params.spinZ) !== 0;

  // where the picture is on screen right now (the viewer pans and zooms without telling anyone)
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const el = root.current!;
      const wr = (el.closest('.rs-viewer-wrap') ?? el.parentElement!).getBoundingClientRect();
      const full = !!el.closest('.rs-panel--viewer') && !el.closest('.rs-center[data-over]');
      const next: Rect = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, bw: o.width, bh: o.height, ww: wr.width, wh: wr.height, full };
      setRect((cur) => (cur && (Object.keys(next) as (keyof Rect)[]).every((k) => (k === 'full' ? cur.full === next.full : Math.abs((cur[k] as number) - (next[k] as number)) < 0.25)) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  // a wired Camera: ask the engine what it gives right now
  const camEdge = edges.find((e) => e.to.node === nodeId && e.to.port === 'camera');
  const camFrom = camEdge ? `${camEdge.from.node}:${camEdge.from.port}` : '';
  useEffect(() => {
    if (!camEdge) {
      setCam(null);
      return;
    }
    let dead = false;
    const id = path.length ? [...path, camEdge.from.node].join('/') : camEdge.from.node;
    io.evaluate(graph, id, { port: camEdge.from.port, seconds: io.player.getState().seconds, item: ed.state.item })
      .then((v) => { if (!dead) setCam({ edge: camFrom, value: v && typeof v === 'object' && 'kind' in v && v.kind === 'camera' ? (v as CameraValue) : null }); })
      .catch(() => { if (!dead) setCam({ edge: camFrom, value: null }); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camFrom, graph]);
  const camPending = !!camEdge && cam?.edge !== camFrom;
  // Orbit view: the picture is drawn with the work camera, so points, edges and picks use it too
  const orbitCam = useOrbitCam();
  const lens: Lens | null = useMemo(() => (camPending ? null : lensOf(effectiveCamera(cameraOf(params, camEdge ? (cam?.value ?? null) : null, width, height), orbitCam), width, height)), [params, cam, camEdge, camPending, width, height, orbitCam]);
  const M = useMemo(() => modelerWorldMatrix(params as unknown as ModelerParams, 0), [params]);

  const view = useMemo(() => {
    if (!mesh || !lens || !rect) return null;
    const scr = projectMesh(mesh, M, lens, rect.w, rect.h);
    const front = frontFaces(mesh, scr, M, lens);
    return { scr, front, vis: visibleParts(mesh, front) };
  }, [mesh, lens, rect, M]);

  const viewRef = useRef(view);
  viewRef.current = view;

  const sel: Sel = useMemo(() => ({ mode: selMode, ids }), [selMode, ids]);
  const faces = useMemo(() => (mesh ? selectedFaces(mesh, sel) : []), [mesh, sel]);
  const verts = useMemo(() => (mesh ? selectedVerts(mesh, sel) : []), [mesh, sel]);

  // Proportional Edit and Orientation are how the user is working right now: kept here like the selection, not in the project
  const [soft, setSoft] = useState(false);
  const [radius, setRadiusState] = useState(0.6);
  const [shape, setShape] = useState<FalloffShape>('smooth');
  const [orient, setOrient] = useState<Orientation>('global');
  const softRef = useRef({ on: soft, radius, shape });
  softRef.current = { on: soft, radius, shape };
  const setRadius = (r: number) => {
    softRef.current.radius = r; // a running drag reads it before React has drawn again
    setRadiusState(round(r));
  };
  useFalloffKey(() => setSoft((v) => !v));
  const weights = useRef<{ m: EditMesh; key: string; w: number[] } | null>(null);
  /** Move / turn / size the picked points; with Proportional on, the points near them go part of the way. */
  const shift = (m: EditMesh, vs: number[], fn: (p: V3) => V3): EditMesh => {
    const { on, radius: r, shape: sh } = softRef.current;
    if (!on) return transformVerts(m, vs, fn);
    const key = `${r}|${sh}|${vs.join(',')}`;
    if (weights.current?.m !== m || weights.current.key !== key) weights.current = { m, key, w: softWeights(m, vs, r, sh) };
    return transformVertsWeighted(m, weights.current.w, fn);
  };
  /** While dragging with Proportional on: wheel / pinch set the reach, and `again` redraws with it. Returns the undo. */
  const trackRadius = (again: () => void, first?: PointerEvent): (() => void) =>
    softRef.current.on ? trackFalloffRadius(() => softRef.current.radius, (r) => { setRadius(r); again(); }, RADIUS_LIMITS, first) : () => {};

  // everything callbacks and native listeners need, always the latest
  const live = useRef({ mesh, lens, rect, M, sel, faces, verts, params, selMode, orient });
  live.current = { mesh, lens, rect, M, sel, faces, verts, params, selMode, orient };
  /** The directions X, Y and Z mean for an edit that starts now. */
  const axesNow = (): Basis => {
    const { mesh: m, M: mat, sel: s, orient: o } = live.current;
    return orientationBasis(o, mat, m!, s);
  };

  const lastJson = useRef('');
  const write = (m: EditMesh, key: string) => {
    lastJson.current = JSON.stringify(m);
    ed.setParams(nodeId, { mesh: m }, key);
  };

  const endSession = () => {
    if (!session.current) return;
    session.current = null;
    ed.endHold(false);
    setSess(null);
  };
  useEffect(() => () => {
    if (session.current) ed.endHold(false);
    session.current = null;
    keyStop.current?.(true);
  }, [ed]);

  // The shape changed from outside this overlay (undo, redo, Start over in the inspector): forget what was being adjusted, keep what can be kept
  useEffect(() => {
    const j = JSON.stringify(params.mesh);
    if (j === lastJson.current) return;
    lastJson.current = j;
    if (session.current) {
      session.current = null;
      ed.endHold(false);
      setSess(null);
    }
    const m = validMesh(params.mesh);
    setIds((cur) => (m ? pruneIds(m, live.current.selMode, cur) : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.mesh]);

  /* ------------------------------ tapping ------------------------------ */

  const tapAt = (clientX: number, clientY: number, additive: boolean, touch: boolean) => {
    const { mesh: m, rect: r } = live.current;
    const v = viewRef.current;
    const box = stage.current?.getBoundingClientRect();
    if (!m || !v || !r || !box) return;
    const x = clientX - box.left;
    const y = clientY - box.top;
    if (x < 0 || y < 0 || x > box.width || y > box.height) return;
    const hit = pickElement(m, v.scr, v.front, live.current.selMode, x, y, touch ? TOUCH_TOL : MOUSE_TOL);
    endSession();
    if (hit === null) {
      if (!additive || touch) setIds([]);
      return;
    }
    setIds((cur) => (additive ? toggleId(cur, hit) : cur.length === 1 && cur[0] === hit ? cur : [hit]));
  };
  // A tap on the picture: pressed and released close by and soon. A drag is the viewer's pan and is left alone.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let down: { x: number; y: number; t: number; id: number; touch: boolean; shift: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-nodrag]') || e.pointerId === 90001 || e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, touch: e.pointerType !== 'mouse', shift: e.shiftKey };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId) return;
      if (e.timeStamp - d.t > 450 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
      // a finger has no Shift key: tapping a chosen thing again unchooses it, so several can be picked
      tapAt(e.clientX, e.clientY, d.touch || d.shift || e.shiftKey, d.touch);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  /* ------------------------------ actions ------------------------------ */

  const toFaceSel = (fs: number[]) => {
    setSelMode('face');
    setIds(fs);
  };

  const applySession = (s: Session, amount: number) => {
    s.amount = amount;
    if (s.kind === 'extrude') {
      const d = s.normal.map((c) => c * amount) as V3;
      write(transformVerts(s.base, s.verts, (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]), s.key);
    } else {
      write(insetFaces(s.base, s.faces, amount).mesh, s.key);
    }
    setSess({ kind: s.kind, amount });
  };

  /** Extrude the picked faces (nothing pulled yet) and keep the change open, so the pull that follows is the same undo step. */
  const beginExtrude = (amount: number): Session | null => {
    const { mesh: m, faces: fs } = live.current;
    if (!m || !fs.length) return null;
    endSession();
    ed.beginHold();
    const r = extrudeFaces(m, fs);
    const s: Session = { kind: 'extrude', key: opKey(), base: r.mesh, faces: r.faces, verts: r.verts, normal: averageNormal(r.mesh, r.faces), amount: 0 };
    session.current = s;
    toFaceSel(r.faces);
    setTool('none');
    applySession(s, amount);
    return s;
  };
  const beginInset = (amount: number): void => {
    const { mesh: m, faces: fs } = live.current;
    if (!m || !fs.length) return;
    endSession();
    ed.beginHold();
    const s: Session = { kind: 'inset', key: opKey(), base: m, faces: fs, verts: [], normal: [0, 1, 0], amount: 0 };
    session.current = s;
    toFaceSel(insetFaces(m, fs, 0).faces);
    setTool('none');
    applySession(s, amount);
  };
  const cut = () => {
    const { mesh: m, faces: fs } = live.current;
    if (!m || !fs.length) return;
    endSession();
    const r = subdivideFaces(m, fs);
    write(r.mesh, opKey());
    toFaceSel(r.faces);
  };
  const remove = () => {
    const { mesh: m, sel: s } = live.current;
    if (!m || !s.ids.length) return;
    endSession();
    write(deleteSel(m, s), opKey());
    setIds([]);
  };
  const toggleAll = () => {
    const m = live.current.mesh;
    if (!m) return;
    endSession();
    const all = allIds(m, live.current.selMode);
    setIds((cur) => (cur.length >= all.length ? [] : all));
  };
  const startOver = () => {
    endSession();
    keyStop.current?.(true);
    write(startMesh(String(live.current.params.startShape) as 'cube'), opKey());
    setIds([]);
    setTool('none');
  };
  const changeSelMode = (m: SelMode) => {
    if (m === selMode) return;
    endSession();
    setSelMode(m);
    setIds([]);
  };

  /* ------------------------------ drags ------------------------------ */

  const frameOf = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  /** Drag on the picture with the Move tool: the picked points follow the finger in the plane of the screen, or along one locked axis. */
  const startMove = (e: React.PointerEvent) => {
    const { mesh: m, lens: l, rect: r, verts: vs, M: mat } = live.current;
    if ((e.button !== 0 && e.pointerType === 'mouse') || !m || !l || !r || !vs.length) return;
    const inv = invertAffine(mat);
    if (!inv) return;
    e.stopPropagation();
    e.preventDefault();
    endSession();
    const touch = e.pointerType !== 'mouse';
    const additive = e.shiftKey;
    const c0 = worldCenter(m, mat, vs);
    const grab = frameOf(e);
    const [x0, y0] = [e.clientX, e.clientY];
    const key = opKey();
    const only = lockRef.current;
    const axis = only ? axesNow()[AXIS_INDEX[only]] : null;
    let moved = false;
    let last: PointerEvent | null = null;
    const apply = () => {
      const ev = last;
      if (!ev) return;
      let dW: V3;
      if (axis) {
        const v = dragAlongDir(l, c0, axis, ev.clientX - x0, ev.clientY - y0, r.w, r.h);
        dW = [axis[0] * v, axis[1] * v, axis[2] * v];
      } else {
        const p = dragMove(l, c0, grab, frameOf(ev));
        if (!p) return;
        dW = [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]];
      }
      const dm = worldDeltaToMesh(inv, dW);
      write(shift(m, vs, (p) => [p[0] + dm[0], p[1] + dm[1], p[2] + dm[2]]), key);
    };
    ed.beginHold();
    setBusy(true);
    const stopRadius = trackRadius(apply, e.nativeEvent);
    trackPointer(
      e.nativeEvent,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        last = ev;
        apply();
      },
      (ev, cancelled) => {
        stopRadius();
        setBusy(false);
        ed.endHold(cancelled);
        if (!moved && !cancelled) tapAt(ev.clientX, ev.clientY, touch || additive, touch);
      },
    );
  };

  /** With Proportional on the arrow adds nothing new: it pulls the picked faces, and what is near them, along the way they face. */
  const startSoftPull = (e: React.PointerEvent, origin: V3, dirW: V3) => {
    const { mesh: m, lens: l, rect: r, M: mat, verts: vs, faces: fs } = live.current;
    if (!m || !l || !r) return;
    endSession();
    const n = averageNormal(m, fs);
    const perMesh = Math.hypot(...mulDir(mat, n)) || 1;
    const [x0, y0] = [e.clientX, e.clientY];
    const key = opKey();
    let amount = 0;
    let moved = false;
    const apply = () => {
      if (moved) write(shift(m, vs, (p) => [p[0] + n[0] * amount, p[1] + n[1] * amount, p[2] + n[2] * amount]), key);
    };
    ed.beginHold();
    setBusy(true);
    const stopRadius = trackRadius(apply, e.nativeEvent);
    trackPointer(
      e.nativeEvent,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        amount = dragAlongDir(l, origin, dirW, ev.clientX - x0, ev.clientY - y0, r.w, r.h) / perMesh;
        apply();
      },
      (_ev, cancelled) => {
        stopRadius();
        setBusy(false);
        ed.endHold(cancelled);
      },
    );
  };

  /** Drag the big arrow: pulls the picked faces out (or in) along the way they face. The first drag does the extrude itself. */
  const startPull = (e: React.PointerEvent, origin: V3, dirW: V3) => {
    const { lens: l, rect: r, M: mat } = live.current;
    if ((e.button !== 0 && e.pointerType === 'mouse') || !l || !r) return;
    e.stopPropagation();
    e.preventDefault();
    const fresh = !session.current || session.current.kind !== 'extrude';
    if (fresh && softRef.current.on) return startSoftPull(e, origin, dirW);
    const s = fresh ? beginExtrude(0) : session.current;
    if (!s) return;
    const a0 = s.amount;
    const perMesh = Math.hypot(...mulDir(mat, s.normal)) || 1;
    const [x0, y0] = [e.clientX, e.clientY];
    let moved = false;
    setBusy(true);
    trackPointer(
      e.nativeEvent,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        const d = dragAlongDir(l, origin, dirW, ev.clientX - x0, ev.clientY - y0, r.w, r.h);
        applySession(s, clamp(a0 + d / perMesh, -50, 50));
      },
      () => {
        setBusy(false);
        // a plain tap on the arrow: pull out a little so something visible happens
        if (!moved && fresh) applySession(s, DEFAULT_PULL);
      },
    );
  };

  /* ------------------------------ keys: G R S E I ------------------------------ */

  const runKey = (kind: KeyKind): boolean => {
    if (keyStop.current) return true;
    const { mesh: m, lens: l, rect: r, M: mat, verts: vs, faces: fs } = live.current;
    const box = root.current?.getBoundingClientRect();
    if (!m || !l || !r || !box) {
      ed.toast('The picture is not ready yet', 'info');
      return true;
    }
    const needFaces = kind === 'extrude' || kind === 'inset';
    if (needFaces ? !fs.length : !vs.length) {
      ed.toast(needFaces ? 'Tap a face first, then press this again' : 'Tap something on the shape first', 'info');
      return true;
    }
    const inv = invertAffine(mat);
    if (!inv) return true;
    endSession();
    setTool('none');
    const targets = needFaces ? [...new Set(fs.flatMap((fi) => m.f[fi]))] : vs;
    const c0 = worldCenter(m, mat, targets);
    const pr = projectPoint(l, c0);
    const centre = { x: box.left + r.l + pr.x * r.w, y: box.top + r.t + pr.y * r.h };
    const start = lastMouse() ?? { x: centre.x + 100, y: centre.y };
    const fr = (p: { x: number; y: number }) => ({ x: (p.x - box.left - r.l) / r.w, y: (p.y - box.top - r.t) / r.h });
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
    const ang = (p: { x: number; y: number }) => screenAngle(centre.x, centre.y, p.x, p.y);
    const key = opKey();
    const asWorld = (fn: (w: V3) => V3) => (p: V3): V3 => {
      const q = fn(mulPoint(mat, p));
      return mulPoint(inv, q);
    };
    let last = ang(start);
    let total = 0;
    const axes = axesNow();
    const soften = kind === 'move' || kind === 'turn' || kind === 'size';
    let frame: OpFrame | null = null;
    let base = m;
    let extruded: { verts: number[]; normal: V3 } | null = null;
    if (kind === 'extrude') {
      const x = extrudeFaces(m, fs);
      base = x.mesh;
      extruded = { verts: x.verts, normal: averageNormal(x.mesh, x.faces) };
    }
    const adapter: OpAdapter = {
      axis: () => (soften ? { ok: true } : { ok: false, note: 'This goes one way only' }),
      apply: (f) => {
        const { mouse, axis, typed } = f;
        frame = f;
        const along = axis ? axes[AXIS_INDEX[axis]] : null;
        if (kind === 'move') {
          let dW: V3;
          let value: string;
          if (along) {
            const v = typed ?? dragAlongDir(l, c0, along, mouse.x - start.x, mouse.y - start.y, r.w, r.h);
            dW = [along[0] * v, along[1] * v, along[2] * v];
            value = `${signed(v)} units`;
          } else {
            const p = dragMove(l, c0, fr(start), fr(mouse)) ?? c0;
            dW = [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]];
            value = `moved ${dW.map((c) => signed(c, 1)).join(', ')}`;
          }
          write(shift(m, vs, asWorld((w) => [w[0] + dW[0], w[1] + dW[1], w[2] + dW[2]])), key);
          return { value };
        }
        if (kind === 'turn') {
          const a = ang(mouse);
          total += angleStep(last, a);
          last = a;
          const axisVec: V3 = along ?? [-l.fwd[0], -l.fwd[1], -l.fwd[2]];
          const rad = typed !== null ? (typed * Math.PI) / 180 : total;
          const turn = rad * ccwSign(l, c0, axisVec);
          write(shift(m, vs, asWorld((w) => rotateAbout(w, c0, axisVec, turn))), key);
          return { value: `${signed((rad * 180) / Math.PI, 1)}°` };
        }
        if (kind === 'size') {
          const f = typed !== null ? typed : dist(mouse) / Math.max(8, dist(start));
          write(shift(m, vs, asWorld((w) => (along ? scaleAlong(w, c0, along, f) : [c0[0] + (w[0] - c0[0]) * f, c0[1] + (w[1] - c0[1]) * f, c0[2] + (w[2] - c0[2]) * f]))), key);
          return { value: `x${Number(f.toFixed(2))}` };
        }
        if (kind === 'extrude' && extruded) {
          const dirW = mulDir(mat, extruded.normal);
          const perMesh = Math.hypot(...dirW) || 1;
          const v = typed ?? dragAlongDir(l, c0, dirW, mouse.x - start.x, mouse.y - start.y, r.w, r.h);
          const a = v / (typed !== null ? 1 : perMesh);
          const d = extruded.normal.map((c) => c * a) as V3;
          write(transformVerts(base, extruded.verts, (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]), key);
          return { value: `${signed(a)}`, axis: null };
        }
        // inset: moving towards the middle of the picked faces makes the border wider
        const d0 = Math.max(8, dist(start));
        const t = clamp(typed !== null ? typed : (d0 - dist(mouse)) / d0, 0, 0.95);
        write(insetFaces(m, fs, t).mesh, key);
        return { value: `${Math.round(t * 100)}%`, axis: null };
      },
    };
    if (needFaces) toFaceSel(fs);
    const stopRadius = soften ? trackRadius(() => { if (frame) adapter.apply(frame); }) : () => {};
    keyStop.current = runKeyOp({
      ed,
      kind: kind === 'extrude' || kind === 'inset' ? 'move' : kind,
      adapter,
      start,
      lock: { get: () => lockRef.current, set: setLock },
      onInfo: (i) => setKeyInfo(i ? { kind, info: i } : null),
      onEnd: () => {
        stopRadius();
        keyStop.current = null;
      },
    });
    return true;
  };
  const runKeyRef = useRef(runKey);
  runKeyRef.current = runKey;

  // G / R / S come from shortcuts.ts through the key bus; asked before the object handles (which are not shown while shaping anyway)
  useEffect(() => onKeyOpRequest((k) => runKeyRef.current(k), 2), []);

  // E, I, Delete / X, A, 1 2 3, Tab, Esc: only while the mouse is over the picture (so Delete in the graph still deletes nodes)
  const act = useRef({ toggleAll, remove, changeSelMode, endSession });
  act.current = { toggleAll, remove, changeSelMode, endSession };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keyStop.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('.rs-dlg')) return;
      const lm = lastMouse();
      const box = root.current?.parentElement?.getBoundingClientRect();
      if (!lm || !box || lm.x < box.left || lm.x > box.right || lm.y < box.top || lm.y > box.bottom) return;
      const k = e.key.toLowerCase();
      const { sel: s } = live.current;
      const eat = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (k === 'e') { eat(); if (!e.repeat) runKeyRef.current('extrude'); }
      else if (k === 'i') { eat(); if (!e.repeat) runKeyRef.current('inset'); }
      else if (k === 'delete' || k === 'x' || k === 'backspace') { if (s.ids.length) { eat(); if (!e.repeat) act.current.remove(); } }
      else if (k === 'a') { eat(); if (!e.repeat) act.current.toggleAll(); }
      else if (k === '1' || k === '2' || k === '3') { eat(); act.current.changeSelMode(k === '1' ? 'point' : k === '2' ? 'edge' : 'face'); }
      else if (k === 'tab') { eat(); setModelerMode(nodeId, 'object'); }
      else if (k === 'escape') {
        if (session.current || s.ids.length) { eat(); if (session.current) act.current.endSession(); else setIds([]); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [nodeId]);

  /* ------------------------------ drawing ------------------------------ */

  const faceCount = mesh?.f.length ?? 0;
  const hasFaces = faces.length > 0;
  const anySel = ids.length > 0;
  const allSelected = !!mesh && ids.length > 0 && ids.length >= allIds(mesh, selMode).length;

  const hint = keyInfo
    ? null
    : spinning
      ? 'Spin is on, so the dots can be off. Set Spin to 0 to shape it.'
      : sess
        ? sess.kind === 'extrude'
          ? 'Drag the arrow or the slider to set how far. Press Done when it looks right.'
          : 'Drag the slider to set how wide the border is. Press Done when it looks right.'
        : tool === 'move'
          ? lock
            ? `Drag on the picture to slide it along ${lock.toUpperCase()} only. Press Move again to stop.`
            : 'Drag anywhere on the picture to move it. Press Move again to stop.'
          : !anySel
            ? selMode === 'face'
              ? 'Tap a face to pick it, then press Extrude to pull it out.'
              : `Tap ${NOUN[selMode]} to pick it, then press Move and drag.`
            : hasFaces
              ? 'Drag the arrow to pull it, or pick another tool.'
              : 'Press Move, then drag on the picture.';

  const layout = rect ? modelerLayout(phone, rect.ww, rect.wh) : null;
  const stop = { onPointerDown: (e: React.PointerEvent) => e.stopPropagation(), onDoubleClick: (e: React.MouseEvent) => e.stopPropagation() };

  // in a small viewer the real answer is to enlarge, so there it is the one primary button (the slider's Done takes that over while it is up)
  const docked = layout === 'dock' || layout === 'short' || layout === 'phone';
  const fullOn = maximized === 'viewer';
  const fullBtn = !phone && rect?.full ? (
    <button className={`rs-btn ${docked && !fullOn && !sess ? 'rs-btn--primary' : 'rs-btn--ghost'}${fullOn ? ' is-on' : ''}`} aria-pressed={fullOn} title="Give the picture the whole window while you shape. Press again to go back" onClick={toggleFull}>Full view</button>
  ) : null;

  const modeGrp = (
    <div className="rs-mdl__grp" role="group" aria-label="What to work on">
      <button className="rs-btn rs-btn--ghost is-on" aria-pressed title="Pick and change parts of the shape (Tab switches)">Edit shape</button>
      <button className="rs-btn rs-btn--ghost" aria-pressed={false} title="Move, turn or resize the whole object (Tab switches)" onClick={() => setModelerMode(nodeId, 'object')}>Move whole object</button>
    </div>
  );
  const pickGrp = (
    <div className="rs-mdl__grp" role="group" aria-label="Pick">
      {SEL_MODES.map((m) => (
        <button key={m.id} className={`rs-btn rs-btn--ghost${m.id === selMode ? ' is-on' : ''}`} aria-pressed={m.id === selMode} title={m.title} onClick={() => changeSelMode(m.id)}>{m.label}</button>
      ))}
    </div>
  );

  const status = keyInfo ? (
    <div className="rs-giz__keys rs-mdl__keys rs-viewer__chip" role="status" data-nodrag>
      {keyInfo.kind === 'extrude' || keyInfo.kind === 'inset'
        ? `${keyInfo.kind === 'extrude' ? 'Pull out' : 'Inset'} · ${keyInfo.info.typed ? keyInfo.info.typed + ' ' : ''}${keyInfo.info.value}  —  move the mouse or type a number · Enter or click: done · Esc: cancel`
        : hintText(keyInfo.info, false, true)}
    </div>
  ) : (
    <div className="rs-mdl__hint rs-viewer__chip" role="status" data-nodrag>{hint}</div>
  );

  const slider = sess && (
    <div className="rs-mdl__slider rs-viewer__chip" data-nodrag {...stop}>
      <label>
        <span>{sess.kind === 'extrude' ? 'Pull out' : 'Inset'}</span>
        <input
          type="range"
          aria-label={sess.kind === 'extrude' ? 'How far to pull out' : 'How wide the border is'}
          min={sess.kind === 'extrude' ? PULL_RANGE[0] : INSET_RANGE[0]}
          max={sess.kind === 'extrude' ? PULL_RANGE[1] : INSET_RANGE[1]}
          step={0.01}
          value={clamp(sess.amount, ...(sess.kind === 'extrude' ? PULL_RANGE : INSET_RANGE))}
          onChange={(e) => session.current && applySession(session.current, round(Number(e.target.value)))}
        />
        <b className="rs-num">{sess.kind === 'extrude' ? sess.amount.toFixed(2) : `${Math.round(sess.amount * 100)}%`}</b>
      </label>
      <button className="rs-btn rs-btn--primary" onClick={endSession}>Done</button>
    </div>
  );

  const tools = (
    <>
      <button className={`rs-btn rs-btn--ghost${tool === 'move' ? ' is-on' : ''}`} aria-pressed={tool === 'move'} disabled={!verts.length} title="Drag on the picture to move what you picked (G on a keyboard)" onClick={() => { endSession(); setTool(tool === 'move' ? 'none' : 'move'); }}>Move</button>
      {tool === 'move' && (
        <div className="rs-mdl__grp" role="group" aria-label="Lock to an axis">
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <button key={a} className={`rs-btn rs-btn--ghost rs-mdl__axis${lock === a ? ' is-on' : ''}`} aria-pressed={lock === a} title={lock === a ? `Moving along ${a.toUpperCase()} only. Press to free it.` : `Only move along ${a.toUpperCase()}`} onClick={() => setLock(lock === a ? null : a)}>
              <b className={`rs-giz__ax rs-giz__ax--${a}`}>{a.toUpperCase()}</b>
            </button>
          ))}
        </div>
      )}
      <button className="rs-btn rs-btn--ghost" disabled={!hasFaces} title="Pull the picked faces out into a new part (E on a keyboard)" onClick={() => beginExtrude(DEFAULT_PULL)}>Extrude</button>
      <button className="rs-btn rs-btn--ghost" disabled={!hasFaces} title="Make a smaller face inside each picked face (I on a keyboard)" onClick={() => beginInset(DEFAULT_INSET)}>Inset</button>
      <button className="rs-btn rs-btn--ghost" disabled={!hasFaces} title="Cut each picked face into 4 smaller ones" onClick={cut}>Cut into 4</button>
      <button className="rs-btn rs-btn--ghost" disabled={!anySel} title="Remove what you picked (Delete or X on a keyboard)" onClick={remove}>Delete</button>
    </>
  );
  const whole = (
    <>
      <button className="rs-btn rs-btn--ghost" disabled={!faceCount} title="Pick everything, or nothing when everything is picked (A on a keyboard)" onClick={toggleAll}>{allSelected ? 'Select none' : 'Select all'}</button>
      <button className="rs-btn rs-btn--ghost" title="Throw away your changes and begin again from the shape chosen under Start from" onClick={startOver}>Start over</button>
    </>
  );

  const options = (
    <div className="rs-mdl__bar rs-mdl__actions rs-mdl__opts rs-viewer__chip" data-nodrag {...stop}>
      <button className={`rs-btn rs-btn--ghost${soft ? ' is-on' : ''}`} aria-pressed={soft} title="Nearby points follow what you move, fading with distance (O on a keyboard)" onClick={() => setSoft(!soft)}>Proportional</button>
      <label className="rs-mdl__pick" title={ORIENTATIONS.find((o) => o.value === orient)!.title}>
        <span>Orientation</span>
        <select aria-label="Orientation" value={orient} onChange={(e) => setOrient(e.target.value as Orientation)}>
          {ORIENTATIONS.map((o) => <option key={o.value} value={o.value} title={o.title}>{o.label}</option>)}
        </select>
      </label>
      {soft && (
        <div className="rs-mdl__grp" role="group" aria-label="Proportional editing">
          <label className="rs-mdl__pick" title="How far it reaches. While dragging: mouse wheel or two-finger pinch.">
            <span>Radius</span>
            <input type="number" aria-label="Radius" min={RADIUS_LIMITS.min} max={RADIUS_LIMITS.max} step={0.05} value={Number(radius.toFixed(2))} onChange={(e) => { const v = Number(e.target.value); if (v > 0) setRadius(clamp(v, RADIUS_LIMITS.min, RADIUS_LIMITS.max)); }} />
          </label>
          <select aria-label="Falloff" title="How the pull fades towards the edge of the circle" value={shape} onChange={(e) => setShape(e.target.value as FalloffShape)}>
            {FALLOFF_SHAPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      )}
    </div>
  );

  const bar = (cls: string, children: React.ReactNode) => (
    <div className={`rs-mdl__bar ${cls} rs-viewer__chip`} data-nodrag {...stop}>{children}</div>
  );

  // over the picture while the viewer is large; else in the bar under it (always on a phone), so no button can stick out or cover the shape.
  // Docked, the rows wrap and are ordered by how much they are needed: the tools, what a tap picks, the options, the rest.
  const ui =
    layout === null || layout === 'none' ? null : layout === 'over' ? (
      <>
        <div className="rs-mdl__head">
          {bar('rs-mdl__top', <>{modeGrp}<span className="rs-giz__sep" />{pickGrp}{fullBtn}</>)}
          {status}
        </div>
        <div className="rs-mdl__foot">
          {slider}
          {options}
          {bar('rs-mdl__actions', <>{tools}<span className="rs-giz__sep" />{whole}</>)}
        </div>
      </>
    ) : dock ? (
      createPortal(
        <div className="rs-mdl__dock" data-layout={layout} data-nodrag {...stop}>
          {(layout !== 'short' || keyInfo) && status}
          {slider}
          <div className="rs-mdl__rows">
            {bar('rs-mdl__actions', <>{fullBtn}{tools}</>)}
            {bar('rs-mdl__top', pickGrp)}
            {options}
            {bar('rs-mdl__actions', <>{modeGrp}{whole}</>)}
          </div>
        </div>,
        dock,
      )
    ) : null;

  // a short strip (the viewer docked above the inspector on a phone): no room for the buttons, the full viewer has them
  if (layout === 'none') return <div ref={root} className="rs-mdl" />;
  if (!rect || !lens || !mesh || !view) return <div ref={root} className="rs-mdl">{ui}</div>;

  const { scr, front, vis } = view;
  const px = (i: number) => rect.l + scr.x[i];
  const py = (i: number) => rect.t + scr.y[i];
  const selFaces = new Set(faces);
  const selVerts = new Set(verts);
  const selEdges = new Set(selMode === 'edge' ? (ids as string[]) : []);
  const pointMode = selMode === 'point';
  const manyDots = vis.verts.length > 2500;

  // the pull arrow: from the middle of the picked faces, along the way they face
  let arrow: { x0: number; y0: number; x1: number; y1: number; origin: V3; dir: V3; atCamera: boolean } | null = null;
  if (hasFaces && tool !== 'move' && !keyInfo) {
    const corner = [...new Set(faces.flatMap((fi) => mesh.f[fi]))];
    const c0 = worldCenter(mesh, M, corner);
    const dir = mulDir(M, averageNormal(mesh, faces));
    const len = Math.hypot(...dir) || 1;
    const pc = projectPoint(lens, c0);
    const pe = projectPoint(lens, [c0[0] + (dir[0] / len) * 0.25, c0[1] + (dir[1] / len) * 0.25, c0[2] + (dir[2] / len) * 0.25]);
    if (pc.visible) {
      const sx = (pe.x - pc.x) * rect.w;
      const sy = (pe.y - pc.y) * rect.h;
      const sl = Math.hypot(sx, sy);
      const atCamera = !pe.visible || sl < 6;
      const L = 76;
      const [ux, uy] = atCamera ? [0, -1] : [sx / sl, sy / sl];
      const x0 = rect.l + pc.x * rect.w;
      const y0 = rect.t + pc.y * rect.h;
      arrow = { x0, y0, x1: clamp(x0 + ux * L, 28, rect.bw - 28), y1: clamp(y0 + uy * L, 28, rect.bh - 28), origin: c0, dir, atCamera };
    }
  }

  // Proportional: the circle round what is picked that shows how far the pull reaches
  let ring: { x: number; y: number; r: number } | null = null;
  if (soft && verts.length) {
    const c = worldCenter(mesh, M, verts);
    const p = projectPoint(lens, c);
    const spread = Math.max(...verts.map((i) => Math.hypot(scr.world[i][0] - c[0], scr.world[i][1] - c[1], scr.world[i][2] - c[2])));
    const world = spread + radius * Math.hypot(M[0], M[1], M[2]);
    if (p.visible) ring = { x: rect.l + p.x * rect.w, y: rect.t + p.y * rect.h, r: world * pixelsPerUnit(lens, c, rect.w, rect.h) };
  }

  return (
    <div ref={root} className={`rs-mdl${busy ? ' is-busy' : ''}${keyInfo ? ' is-modal' : ''}`} data-tool={tool}>
      <svg className="rs-mdl__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`} pointerEvents="none">
        {mesh.f.map((f, fi) => (selFaces.has(fi) && front[fi] ? <polygon key={`f${fi}`} className="rs-mdl__face" points={f.map((i) => `${px(i)},${py(i)}`).join(' ')} /> : null))}
        {vis.edges.map((e) => (scr.ok[e.a] && scr.ok[e.b] ? <line key={`u${e.key}`} className="rs-mdl__edge rs-mdl__edge--under" x1={px(e.a)} y1={py(e.a)} x2={px(e.b)} y2={py(e.b)} /> : null))}
        {vis.edges.map((e) => (scr.ok[e.a] && scr.ok[e.b] ? <line key={`e${e.key}`} className={`rs-mdl__edge${selEdges.has(e.key) || (selMode === 'face' && selVerts.has(e.a) && selVerts.has(e.b) && faceHasEdge(mesh, selFaces, e.a, e.b)) ? ' is-sel' : ''}`} x1={px(e.a)} y1={py(e.a)} x2={px(e.b)} y2={py(e.b)} /> : null))}
        {ring && <circle cx={ring.x} cy={ring.y} r={ring.r} fill="none" stroke="var(--giz-shadow)" strokeWidth={3} />}
        {ring && <FalloffCircle cx={ring.x} cy={ring.y} r={ring.r} />}
        {!manyDots && vis.verts.map((v, i) => (v && scr.ok[i] ? <circle key={`p${i}`} className={`rs-mdl__dot${selVerts.has(i) && (pointMode ? ids.includes(i) : true) ? ' is-sel' : ''}${pointMode ? ' is-big' : ''}`} cx={px(i)} cy={py(i)} r={selVerts.has(i) ? (pointMode ? 6 : 4.5) : pointMode ? 5 : 3.2} /> : null))}
      </svg>
      {arrow && (
        <svg className="rs-mdl__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
          <g className="rs-mdl__pull" data-nodrag onPointerDown={(e) => startPull(e, arrow!.origin, arrow!.dir)} onDoubleClick={(e) => e.stopPropagation()}>
            <title>{soft && !sess ? 'Drag to pull the picked faces and what is near them' : 'Drag to pull the picked faces out (or push them in)'}</title>
            <line className="rs-mdl__arrowunder" x1={arrow.x0} y1={arrow.y0} x2={arrow.x1} y2={arrow.y1} />
            <line className="rs-mdl__arrow" x1={arrow.x0} y1={arrow.y0} x2={arrow.x1} y2={arrow.y1} />
            <circle className="rs-mdl__tip" cx={arrow.x1} cy={arrow.y1} r={11} />
            <path className="rs-mdl__tri" transform={`translate(${arrow.x1} ${arrow.y1}) rotate(${(Math.atan2(arrow.y1 - arrow.y0, arrow.x1 - arrow.x0) * 180) / Math.PI})`} d="M 6 0 L -4 -7 L -4 7 Z" />
            <circle className="rs-mdl__hit" cx={arrow.x1} cy={arrow.y1} r={30} />
            <circle className="rs-mdl__hit" cx={arrow.x0} cy={arrow.y0} r={16} />
          </g>
        </svg>
      )}
      {tool === 'move' && !keyInfo && <div className="rs-mdl__drag" data-nodrag onPointerDown={startMove} onDoubleClick={(e) => e.stopPropagation()} />}
      {ui}
    </div>
  );
}

/** True when some picked face has the edge a-b: in Faces mode only the outline of what is picked glows. */
function faceHasEdge(mesh: EditMesh, picked: ReadonlySet<number>, a: number, b: number): boolean {
  for (const fi of picked) {
    const f = mesh.f[fi];
    for (let k = 0; k < f.length; k++) {
      const p = f[k];
      const q = f[(k + 1) % f.length];
      if ((p === a && q === b) || (p === b && q === a)) return true;
    }
  }
  return false;
}
