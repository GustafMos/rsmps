import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AnyNodeDef, CameraValue } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { onGizmoModeRequest, onKeyOpRequest, type KeyOpKind } from './gizmoBus';
import { startDrag, writeDrag, type Drag } from './handleWrite';
import { keyedSettings, paramsWithKeys } from './keyedHandles';
import { offsetSourceOf, type OffsetSource } from '../../engine/lib/offset-setup';
import { lastMouse, runKeyOp, type OpAdapter } from './keyOp';
import { AXES, AXIS_INDEX, AXIS_VEC, axisScreenDir, hintText, moveAlongAxis, radToDeg, signed, turnOneAxis, turnSign, wiredNote, type Axis, type OpInfo } from './xformKeys';
import { physicsOf } from '../../engine/lib/physics/objects';
import { PIVOT_KEYS, pivotChangePatch, pivotToWorldPoint, pivotOffset, stretchOf } from '../../engine/lib/gen-3d';
import { rotationZYX } from '../../engine/lib/gen-common';
import { cameraOf, drivenParams, OBJECT_KEYS, OBJECT_RADIUS, patchIsNoop, resetPatch, transformOf, hasStretch, type ResetKind } from '../lib/xform3d';
import { scaleAxes } from '../workspace3d/gizmo';
import { useApp, useEd, usePlayer } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { sdfPictureScene } from '../lib/sdf-view';
import { chainOf, IDENTITY_FRAME, modHint, reachOf, toLocal, toWorld, composeFrames, frameOfPlace } from './sdfHandles';
import { loadSdfView, type SdfView } from './sdfView';
import { effectiveCamera, useOrbitCam } from './orbitStore';
import { isCoarse, MoveShape, PivotShape, RotateShape, ScaleShape, type ArrowGeom, type ShapeBase } from './GizmoShapes';
import {
  angleStep,
  axisLook,
  clampTo,
  depthAlong,
  FORESHORTENED,
  gimbalNormals,
  moveAlongDir,
  moveAxes,
  ringAngle,
  depthFactorForWheel,
  dragDepth,
  dragMove,
  dragScale,
  isRectilinear,
  lensOf,
  projectPoint,
  roundTo,
  screenAngle,
  screenRadius,
  turnRoll,
  turnTrackball,
  type Euler,
  type Lens,
  type V3,
} from './gizmoMath';

/** 'off' = the handles are put away (press the lit button again): the whole picture pans and zooms as if they were not there. */
export type GizmoMode = 'move' | 'turn' | 'size' | 'pivot' | 'off';
const MODES: { id: Exclude<GizmoMode, 'off' | 'pivot'>; label: string; title: string; reset: ResetKind; resetTitle: string }[] = [
  { id: 'move', label: 'Move', title: 'Drag an arrow to move along one axis, the small ring (or the object) to move freely. A dot beside the ring pushes it away or pulls it closer.', reset: 'position', resetTitle: 'Back to the middle' },
  { id: 'turn', label: 'Rotate', title: 'Drag a coloured ring to rotate about one axis, the white ring to roll, or the object itself to turn it freely. This sets the starting angles; any Spin is added on top.', reset: 'rotation', resetTitle: 'No rotation: 0, 0, 0' },
  { id: 'size', label: 'Scale', title: 'Drag a square (or the circle) away from the object to make it larger.', reset: 'size', resetTitle: 'Normal size' },
];
/** Shown only for objects that have a pivot. Not remembered: it is a quick tool, the handles come back as Move next time. */
const PIVOT_MODE = { id: 'pivot' as const, label: 'Pivot', title: 'Move the point the object turns around (a hinge, where you stand). The object stays where it is; Rotate and Scale then work about this point.' };
const HELP: Record<Exclude<GizmoMode, 'off'>, string> = {
  move: 'Drag a red, green or blue arrow to move along that one axis. Drag the small ring, or the object itself, to move it freely. When an axis points at you, a dot beside the ring pushes the object away (up) or pulls it closer (down). X / Y / Z lock the move to one direction.',
  turn: 'Drag a red, green or blue ring to rotate about that one axis. Drag the white outer ring to roll it. Drag the object itself to turn it freely. X / Y / Z turn it about one axis only.',
  size: 'Drag a square, or the circle, away from the object to make it larger, towards it to make it smaller.',
  pivot: 'Drag the small ring to change the point the object turns around. The object stays where it is.',
};
const MODE_KEY = 'rsmps.ui.gizmoMode';

const readMode = (): GizmoMode => {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === 'move' || m === 'turn' || m === 'size' || m === 'off') return m;
  } catch {
    /* storage unavailable */
  }
  return 'move';
};

interface Rect {
  l: number;
  t: number;
  w: number;
  h: number;
  bw: number;
  bh: number;
}

/**
 * Handles on the picture for a node of the 3D family (see lib/xform3d.ts): drag the object where you want it, turn it, size it,
 * with a mouse or a finger. A drag that starts on a handle belongs to the handle (the handles carry `data-nodrag`, which both the
 * viewer's own panning and the touch gestures in responsive/viewerTouch.ts respect); anywhere else the viewer pans and zooms as always.
 *
 * The handle positions come from the node's own camera maths (gizmoMath.ts), not from the pixels, so they are right even before the
 * picture has caught up, and a whole drag is one undo step.
 */
export function XformGizmo({ nodeId, def, stage, width, height }: { nodeId: string; def: AnyNodeDef; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const edges = useEd((s) => s.level.edges);
  const nodesHere = useEd((s) => s.level.nodes);
  const path = useEd((s) => s.path);
  const playing = usePlayer((s) => s.playing);
  // the paused playhead (the store for React leaves the clock out on purpose; while playing we do not follow it either, see below)
  const [seconds, setSeconds] = useState(() => io.player.getState().seconds);
  useEffect(() => io.player.subscribe((s) => { if (!s.playing) setSeconds(s.seconds); }), [io]);
  const [modeWanted, setModeState] = useState<GizmoMode>(readMode);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cam, setCam] = useState<{ edge: string; value: CameraValue | null } | null>(null);
  const [busy, setBusy] = useState(false); // a handle is being dragged
  const [activeId, setActiveId] = useState<string | null>(null); // which one (the others fade)
  const pendingId = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ wheel?: (factor: number) => void } | null>(null);
  // the axis lock: set with the Axis button of the tool bar or with X / Y / Z during a transform key; the running key operation (`keyInfo`) shares it
  const [lock, setLockState] = useState<Axis | null>(null);
  const lockRef = useRef<Axis | null>(null);
  const setLock = (a: Axis | null) => {
    lockRef.current = a;
    setLockState(a);
  };
  const [keyInfo, setKeyInfo] = useState<OpInfo | null>(null);
  const keyCtx = useRef<(kind: KeyOpKind) => boolean>(() => false);
  const keyStop = useRef<((cancel?: boolean) => void) | null>(null);
  // G / M, R, S start an operation on this object (the command lives in shortcuts.ts); it ends when the handles go away
  useEffect(() => onKeyOpRequest((k) => keyCtx.current(k)), []);
  useEffect(() => () => keyStop.current?.(true), []);

  // "Move pivot" in the inspector's Pivot section puts the handles into the Pivot tool
  useEffect(() => onGizmoModeRequest((m) => setModeState(m)), []);
  const setMode = (m: GizmoMode) => {
    setModeState(m);
    if (m === 'pivot') return;
    try { localStorage.setItem(MODE_KEY, m); } catch { /* storage unavailable */ }
  };

  // settings animated with keys: the handle shows what the keys give at the play head, and a drag sets a key there
  const keyed = useMemo(() => keyedSettings(ed.level, nodeId, def), [ed, def, edges, nodesHere, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  // params with the defaults filled in (an older project may not have every key yet), exactly what the node itself renders with
  const ownParams = useMemo(() => paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock()), [ed, def, node?.params, nodesHere, keyed, seconds, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A body of the Physics node moves this object: at the START (paused at the beginning) the handles edit where it starts, anywhere else they are locked
  const physLink = useMemo(() => physicsOf({ edges, nodes: nodesHere } as never, nodeId), [edges, nodesHere, nodeId]);
  const physAtStart = !!physLink && !playing && seconds <= (typeof physLink.phys.params.startAt === 'number' ? physLink.phys.params.startAt : 0) + 1e-6;
  const wired = useMemo(() => {
    const out = drivenParams(def, edges.filter((e) => e.to.node === nodeId && !(physAtStart && physLink?.how === 'motion' && e.to.port === 'xform@motion')).map((e) => e.to.port));
    return out;
  }, [edges, nodeId, def, physAtStart, physLink]);
  // settings driven by another wire that a drag can add an offset to: the handle stands at the value the wire gives now
  const offsetSrc = useMemo(() => {
    const out = new Map<string, OffsetSource>();
    for (const k of wired) {
      const src = keyed.has(k) ? null : offsetSourceOf(ed.level, ed.registry, nodeId, k);
      if (src) out.set(k, src);
    }
    return out;
  }, [ed, wired, keyed, edges, nodesHere, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [wireVals, setWireVals] = useState<{ node: string; v: Record<string, number> }>({ node: nodeId, v: {} });
  // what the running drag has written behind a wire (the engine answers only after the drag)
  const [over, setOver] = useState<Record<string, number>>({});
  const overRef = useRef<Record<string, number>>({});
  const drag = useRef<Drag | null>(null);
  const [opTick, setOpTick] = useState(0); // a key operation (G / R / S) has ended
  const params = useMemo(() => {
    const out: Record<string, unknown> = { ...ownParams };
    if (wireVals.node === nodeId) for (const k of offsetSrc.keys()) if (k in wireVals.v) out[k] = wireVals.v[k];
    return { ...out, ...over };
  }, [ownParams, wireVals, offsetSrc, over, nodeId]);
  // Image to Splats with no view camera wired looks through its capture camera: that is the camera the handles must follow
  const camEdge = edges.find((e) => e.to.node === nodeId && e.to.port === 'camera') ?? (def.id === 'image-to-splats' ? edges.find((e) => e.to.node === nodeId && e.to.port === 'captureCamera') : undefined);

  // Where the picture is on screen right now. Read every frame: the viewer pans and zooms without telling anyone.
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof Rect)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  // A wired Camera: ask the engine what it gives right now (it may be animated or driven by other nodes). Not during a drag: the
  // drag works with the camera it started with, and the camera does not depend on the object being moved.
  const camFrom = camEdge ? `${camEdge.from.node}:${camEdge.from.port}` : '';
  const graph = useEd((s) => s.graph);
  useEffect(() => {
    if (!camEdge) {
      setCam(null);
      return;
    }
    if (dragging.current) return;
    let dead = false;
    const id = path.length ? [...path, camEdge.from.node].join('/') : camEdge.from.node;
    io.evaluate(graph, id, { port: camEdge.from.port, seconds: io.player.getState().seconds, item: ed.state.item })
      .then((v) => { if (!dead) setCam({ edge: camFrom, value: v && typeof v === 'object' && 'kind' in v && v.kind === 'camera' ? (v as CameraValue) : null }); })
      .catch(() => { if (!dead) setCam({ edge: camFrom, value: null }); });
    return () => { dead = true; };
    // while playing the clock stands still here on purpose: one evaluation per shown frame would only get in the player's way
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camFrom, graph, seconds, playing, busy]);

  // The values behind the wires, asked the same way as the camera: not during a drag (it works with what it started with)
  const srcSig = [...offsetSrc].map(([k, x]) => `${k}=${x.edge.from.node}:${x.edge.from.port}:${x.index}`).join('|');
  useEffect(() => {
    if (!offsetSrc.size || dragging.current) return;
    let dead = false;
    const at = { seconds: io.player.getState().seconds, item: ed.state.item };
    void Promise.all(
      [...offsetSrc].map(async ([k, x]) => {
        const from = x.edge.from.node;
        const v = await io.evaluate(graph, path.length ? [...path, from].join('/') : from, { port: x.edge.from.port, ...at }).catch(() => null);
        const n = x.kind === 'vector' ? (Array.isArray(v) ? (v[x.index] as unknown) : null) : v;
        const p = (def.params as Record<string, { min?: number; max?: number }>)[k];
        return [k, typeof n === 'number' && Number.isFinite(n) ? clampTo(n, p.min ?? -Infinity, p.max ?? Infinity) : null] as const;
      }),
    ).then((list) => {
      if (dead) return;
      setWireVals({ node: nodeId, v: Object.fromEntries(list.filter((e): e is [string, number] => e[1] !== null)) });
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcSig, graph, seconds, playing, busy, opTick, nodeId]);

  // An SDF Shape / SDF Transform inside a scene: the scene's tree and camera for this moment (what is above the node, and how the picture looks)
  const isSdf = def.id === 'sdf-shape' || def.id === 'sdf-transform';
  const viewed = useEd((s) => s.viewedNodeId);
  const [sdfView, setSdfView] = useState<SdfView | null | 'none'>(null);
  useEffect(() => {
    if (!isSdf) return;
    if (dragging.current) return; // what is above the node does not change while it is dragged
    const scene = sdfPictureScene(graph, viewed, ed.registry);
    if (!scene) {
      setSdfView('none');
      return;
    }
    let dead = false;
    loadSdfView(io, graph, scene, { seconds: io.player.getState().seconds, item: ed.state.item, width, height })
      .then((v) => { if (!dead) setSdfView(v ?? 'none'); })
      .catch(() => { if (!dead) setSdfView('none'); });
    return () => { dead = true; };
    // the clock stands still while playing on purpose (see the camera above)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSdf, graph, viewed, seconds, playing, busy, width, height]);
  const fullId = [...path, nodeId].join('/');
  const chain = useMemo(() => (isSdf && sdfView && sdfView !== 'none' ? chainOf(sdfView.root, fullId) : null), [isSdf, sdfView, fullId]);
  const frame = chain?.frame ?? IDENTITY_FRAME;

  const camPending = !!camEdge && cam?.edge !== camFrom;
  // Orbit view: the picture is drawn with the work camera, so the handles are placed with it too
  const orbitCam = useOrbitCam();
  const lens: Lens | null = useMemo(() => {
    if (isSdf) return sdfView && sdfView !== 'none' && chain ? lensOf(effectiveCamera(sdfView.camera, orbitCam), width, height) : null;
    return camPending ? null : lensOf(effectiveCamera(cameraOf(params, camEdge ? (cam?.value ?? null) : null, width, height), orbitCam), width, height);
  }, [isSdf, sdfView, chain, params, cam, camEdge, camPending, width, height, orbitCam]);

  // Alt + wheel over a handle (or the wheel while the object is held): push away / pull closer. Caught before the viewer's own zoom.
  const live = useRef<{ depth: (f: number) => void } | null>(null);
  useEffect(() => {
    const box = root.current?.parentElement;
    if (!box) return;
    const wheel = (e: WheelEvent) => {
      const onHandle = !!(e.target as Element | null)?.closest?.('.rs-giz__h');
      const held = dragging.current?.wheel;
      if (!held && !(onHandle && e.altKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const f = depthFactorForWheel(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY);
      if (held) held(f);
      else live.current?.depth(f);
    };
    box.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => box.removeEventListener('wheel', wheel, { capture: true });
  }, []);

  const t = transformOf(def);
  if (!node || !t || t.kind !== 'object') return <div ref={root} className="rs-giz" />;

  const num = (k: string) => Number(params[k]) || 0;
  const pos: V3 = [num('posX'), num('posY'), num('posZ')];
  const rot: Euler = [num('rotX'), num('rotY'), num('rotZ')];
  const size = Math.max(0.001, num(OBJECT_KEYS.scale));
  const range = (k: string): [number, number] => {
    const p = (def.params as Record<string, { min?: number; max?: number }>)[k];
    return [p?.min ?? -Infinity, p?.max ?? Infinity];
  };
  // what no drag can change: a wire that takes no offset (Motion, a picture...), and for a moment one whose value is not known yet
  const known = (k: string) => keyed.has(k) || k in over || (offsetSrc.has(k) && wireVals.node === nodeId && k in wireVals.v);
  const stuck = new Set([...wired].filter((k) => !keyed.has(k) && !offsetSrc.has(k)));
  const locked = new Set([...wired].filter((k) => !known(k)));
  const canStretch = hasStretch(def);
  // Scale is only fully off when Size is locked and (where there are Scale X / Y / Z) all three of those are too
  const offOf = (set: ReadonlySet<string>) => ({ move: OBJECT_KEYS.pos.some((k) => set.has(k)), turn: OBJECT_KEYS.rot.some((k) => set.has(k)), size: set.has(OBJECT_KEYS.scale) && (!canStretch || OBJECT_KEYS.stretch.every((k) => set.has(k))), pivot: [...OBJECT_KEYS.pos, ...PIVOT_KEYS].some((k) => set.has(k)), off: true });
  const off = offOf(locked);
  const wiredAxes = new Set(AXES.filter((_, i) => locked.has(OBJECT_KEYS.stretch[i])));
  // the Pivot tool exists only for objects that have a pivot
  const mode: GizmoMode = modeWanted === 'pivot' && !t.pivot ? 'move' : modeWanted;
  const key = (what: string) => `giz:${nodeId}:${what}`;

  // `pos` is what the node's own numbers say (in the space of what is above it); the handle lives at `posW`, where the picture shows it
  const posW: V3 = isSdf ? toWorld(frame, pos) : pos;
  const parentR = frame.R;
  const newDrag = (): Drag => startDrag(ed, nodeId, params, keyed, new Set(offsetSrc.keys()));
  /** Every write of a handle goes through here: plain settings, keys at the play head, offsets on top of a wire. */
  const write = (patch: Record<string, unknown>, k: string) => {
    const behind = writeDrag(ed, nodeId, def, drag.current ?? newDrag(), patch, k);
    if (drag.current) {
      overRef.current = { ...overRef.current, ...behind };
      setOver(overRef.current);
    } else if (Object.keys(behind).length) setWireVals((cur) => ({ node: nodeId, v: { ...cur.v, ...behind } }));
  };
  /** A drag (or key operation) is over: what it wrote behind a wire is what the wire gives now, unless it was cancelled. */
  const endDrag = (cancelled: boolean) => {
    const behind = overRef.current;
    drag.current = null;
    overRef.current = {};
    setOver({});
    if (!cancelled) setWireVals((cur) => ({ node: nodeId, v: { ...cur.v, ...behind } }));
  };
  /** A drag that writes keys pauses playback first, or it would leave a trail of keys. */
  const startWriting = () => {
    if (keyed.size && playing) io.player.pause();
    drag.current = newDrag();
  };
  /** A button that writes (Reset, Center): one undo step. */
  const once = (fn: () => void) => {
    ed.beginHold();
    fn();
    ed.endHold();
  };
  const writePos = (w: V3, k: string) => {
    const p = isSdf ? toLocal(frame, w) : w;
    write(Object.fromEntries(OBJECT_KEYS.pos.map((name, i) => [name, roundTo(clampTo(p[i], ...range(name)), 3)])), k);
  };
  const writeRot = (r: Euler, k: string) => write(Object.fromEntries(OBJECT_KEYS.rot.map((name, i) => [name, roundTo(clampTo(r[i], ...range(name)), 1)])), k);
  const writeSize = (v: number, k: string) => write({ [OBJECT_KEYS.scale]: roundTo(v, 3) }, k);
  const frameOf = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const scaled = lens && canStretch ? scaleAxes(lens, posW, rot, rect?.w ?? 1, rect?.h ?? 1) : [];

  live.current = lens && !off.move ? { depth: (f) => writePos(dragDepth(lens, posW, f), key('depth')) } : null;

  keyCtx.current = (kind) => {
    if (keyStop.current) return true;
    if (off[kind]) {
      ed.toast(wiredNote(!!physLink && !physAtStart && edges.some((e) => e.to.node === nodeId && e.to.port === 'xform@motion')), 'info');
      return true;
    }
    const box = root.current?.getBoundingClientRect();
    if (!lens || !rect || !box) {
      ed.toast('The picture is not ready yet', 'info');
      return true;
    }
    const pr0 = projectPoint(lens, posW);
    const centre = pr0.visible ? { x: box.left + rect.l + pr0.x * rect.w, y: box.top + rect.t + pr0.y * rect.h } : { x: box.left + rect.l + rect.w / 2, y: box.top + rect.t + rect.h / 2 };
    const start = lastMouse() ?? { x: centre.x + 100, y: centre.y };
    const fr = (p: { x: number; y: number }) => ({ x: (p.x - box.left - rect.l) / rect.w, y: (p.y - box.top - rect.t) / rect.h });
    const k = key('keys');
    const [p0, rot0, s0] = [posW, rot, size];
    const st0 = stretchOf(params);
    const ang = (p: { x: number; y: number }) => screenAngle(centre.x, centre.y, p.x, p.y);
    let last = ang(start);
    let total = 0;
    const adapter: OpAdapter = {
      axis: (a) => (kind === 'size' && !canStretch ? { ok: false, note: 'Size is the same on every axis' } : kind === 'size' && wiredAxes.has(a) ? { ok: false, note: 'Driven by a wire' } : { ok: true }),
      apply: ({ mouse, axis, typed }) => {
        if (kind === 'move') {
          let p: V3;
          let value: string;
          if (axis) {
            const v = typed ?? moveAlongAxis(lens, p0, axis, mouse.x - start.x, mouse.y - start.y, rect.w, rect.h);
            const a = AXIS_VEC[axis];
            p = [p0[0] + a[0] * v, p0[1] + a[1] * v, p0[2] + a[2] * v];
            value = `${signed(v)} units`;
          } else {
            p = dragMove(lens, p0, fr(start), fr(mouse)) ?? p0;
            value = `moved ${p.map((c, i) => signed(c - p0[i], 1)).join(', ')}`;
          }
          writePos(p, k);
          return { value };
        }
        if (kind === 'turn') {
          const a = ang(mouse);
          total += angleStep(last, a);
          last = a;
          if (axis) {
            const deg = typed ?? radToDeg(total) * turnSign(lens, axis, parentR);
            writeRot(turnOneAxis(rot0, axis, deg), k);
            return { value: `${signed(deg, 1)}°` };
          }
          const rad = typed !== null ? (typed * Math.PI) / 180 : total;
          writeRot(turnRoll(lens, rot0, rad, rot0, parentR), k);
          return { value: `${signed(radToDeg(rad), 1)}°` };
        }
        const d = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
        const [min, max] = range(OBJECT_KEYS.scale);
        // S then X / Y / Z: that Scale value only (Size goes back to what it was when the key was pressed, and the other way round)
        const i = axis && canStretch ? AXIS_INDEX[axis] : -1;
        const from = i < 0 ? s0 : st0[i];
        const [lo, hi] = i < 0 ? [min, max] : range(OBJECT_KEYS.stretch[i]);
        const next = typed !== null ? clampTo(from * typed, lo, hi) : dragScale(from, Math.max(8, d(start)), d(mouse), lo, hi);
        const patch: Record<string, number> = { [OBJECT_KEYS.scale]: s0 };
        if (canStretch) OBJECT_KEYS.stretch.forEach((key2, j) => (patch[key2] = st0[j]));
        patch[i < 0 ? OBJECT_KEYS.scale : OBJECT_KEYS.stretch[i]] = roundTo(next, 3);
        for (const name of locked) delete patch[name];
        write(patch, k);
        return { value: `x${Number((next / from).toFixed(2))}`, ...(i < 0 ? { axis: null } : {}) };
      },
    };
    startWriting();
    dragging.current = {};
    keyStop.current = runKeyOp({
      ed,
      kind,
      adapter,
      start,
      lock: { get: () => lockRef.current, set: setLock },
      onInfo: setKeyInfo,
      onEnd: (cancelled) => {
        keyStop.current = null;
        dragging.current = null;
        endDrag(cancelled);
        setOpTick((n) => n + 1);
      },
    });
    return true;
  };

  /** Common start of every handle drag: the drag is ours alone, and all its edits are one undo step. */
  const begin = (e: React.PointerEvent, onMove: (ev: PointerEvent) => void, wheel?: (factor: number) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    startWriting();
    dragging.current = { wheel };
    setBusy(true);
    setActiveId(pendingId.current);
    // behind keys or wires a press that does not really move must add nothing
    const slack = keyed.size || offsetSrc.size ? 3 : 0;
    const [x0, y0] = [e.clientX, e.clientY];
    let moving = slack === 0;
    trackPointer(
      e.nativeEvent,
      (ev) => {
        moving = moving || Math.hypot(ev.clientX - x0, ev.clientY - y0) >= slack;
        if (moving) onMove(ev);
      },
      (_ev, cancelled) => {
        dragging.current = null;
        setBusy(false);
        setActiveId(null);
        endDrag(cancelled);
        ed.endHold(cancelled);
      },
    );
  };

  const startMove = (e: React.PointerEvent) => {
    if (!lens || off.move) return;
    const st = { p0: posW, grab: frameOf(e), now: frameOf(e), cur: posW };
    const only = lockRef.current; // the Axis button: the object slides along that one axis only
    const [x0, y0] = [e.clientX, e.clientY];
    begin(
      e,
      (ev) => {
        st.now = frameOf(ev);
        const p = only
          ? (() => {
              const v = moveAlongAxis(lens, st.p0, only, ev.clientX - x0, ev.clientY - y0, rect!.w, rect!.h);
              return [st.p0[0] + AXIS_VEC[only][0] * v, st.p0[1] + AXIS_VEC[only][1] * v, st.p0[2] + AXIS_VEC[only][2] * v] as V3;
            })()
          : dragMove(lens, st.p0, st.grab, st.now);
        if (!p) return;
        st.cur = p;
        writePos(p, key('move'));
      },
      (factor) => {
        // the wheel while holding the object: change its distance and carry on dragging from there
        st.cur = dragDepth(lens, st.cur, factor);
        st.p0 = st.cur;
        st.grab = st.now;
        writePos(st.cur, key('move'));
      },
    );
  };
  /** Drag the pivot: the pivot point follows the pointer, the object stays exactly where it is (Move and Pivot change together). */
  const startPivot = (e: React.PointerEvent) => {
    if (!lens || off.pivot) return;
    const st = { p0: posW, grab: frameOf(e), start: params };
    begin(e, (ev) => {
      const w = dragMove(lens, st.p0, st.grab, frameOf(ev));
      if (!w) return;
      const patch = pivotToWorldPoint(st.start, w);
      write(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, roundTo(v, 3)])), key('pivot'));
    });
  };
  /** An arrow: slide along that one axis of the parent (the scene's, or an SDF Transform's own) and nothing else. */
  const startAxisMove = (e: React.PointerEvent, i: number) => {
    if (!lens || off.move || !rect) return;
    const dir = moveAxes(parentR)[i];
    const p0 = posW;
    const [x0, y0] = [e.clientX, e.clientY];
    begin(e, (ev) => {
      const v = moveAlongDir(lens, p0, dir, ev.clientX - x0, ev.clientY - y0, rect.w, rect.h);
      writePos([p0[0] + dir[0] * v, p0[1] + dir[1] * v, p0[2] + dir[2] * v], key('move'));
    });
  };
  /** The dot of an axis that points at you: drag up to push the object away along it, down to pull it closer. */
  const startAxisDepth = (e: React.PointerEvent, i: number) => {
    if (!lens || off.move) return;
    const dir = moveAxes(parentR)[i];
    const p0 = posW;
    const y0 = e.clientY;
    begin(e, (ev) => {
      const v = depthAlong(lens, dir, ev.clientY - y0);
      writePos([p0[0] + dir[0] * v, p0[1] + dir[1] * v, p0[2] + dir[2] * v], key('move'));
    });
  };
  /** A ring: turn about the axis that ONE of Rotate X / Y / Z really turns about, changing only that value. */
  const startRing = (e: React.PointerEvent, i: number, cx: number, cy: number, R: number) => {
    if (!lens || off.turn) return;
    const n = gimbalNormals(rot, parentR)[i];
    const o = root.current!.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }, near?: number) => ringAngle(lens, n, [(ev.clientX - o.left - cx) / R, (ev.clientY - o.top - cy) / R], near);
    const st = { last: at(e), total: 0 };
    begin(e, (ev) => {
      const a = at(ev, st.last);
      st.total += angleStep(st.last, a);
      st.last = a;
      writeRot(turnOneAxis(rot, 'xyz'[i] as Axis, radToDeg(st.total)), key('turn'));
    });
  };
  const startTrackball = (e: React.PointerEvent, radius: number) => {
    if (!lens || off.turn) return;
    const [x0, y0] = [e.clientX, e.clientY];
    const st = { near: rot };
    begin(e, (ev) => {
      st.near = turnTrackball(lens, rot, ev.clientX - x0, ev.clientY - y0, radius, st.near, parentR);
      writeRot(st.near, key('turn'));
    });
  };
  const startRoll = (e: React.PointerEvent, cx: number, cy: number) => {
    if (!lens || off.turn) return;
    const o = root.current!.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => screenAngle(o.left + cx, o.top + cy, ev.clientX, ev.clientY);
    const st = { last: at(e), total: 0, near: rot };
    const only = lockRef.current; // the Axis button: only this one angle changes
    begin(e, (ev) => {
      const a = at(ev);
      st.total += angleStep(st.last, a);
      st.last = a;
      if (only) {
        writeRot(turnOneAxis(rot, only, radToDeg(st.total) * turnSign(lens, only, parentR)), key('turn'));
        return;
      }
      st.near = turnRoll(lens, rot, st.total, st.near, parentR);
      writeRot(st.near, key('turn'));
    });
  };
  const startStretch = (e: React.PointerEvent, cx: number, cy: number, a: Axis, dir: [number, number]) => {
    if (off.size || wiredAxes.has(a)) return;
    const o = root.current!.getBoundingClientRect();
    const along = (ev: { clientX: number; clientY: number }) => (ev.clientX - o.left - cx) * dir[0] + (ev.clientY - o.top - cy) * dir[1];
    const d0 = Math.max(8, along(e));
    const i = AXIS_INDEX[a];
    const v0 = stretchOf(params)[i];
    begin(e, (ev) => write({ [OBJECT_KEYS.stretch[i]]: roundTo(dragScale(v0, d0, Math.max(0, along(ev)), ...range(OBJECT_KEYS.stretch[i])), 3) }, key('size')));
  };
  const startSize = (e: React.PointerEvent, cx: number, cy: number) => {
    const only = canStretch ? lockRef.current : null;
    if (only) {
      const g = scaled[AXIS_INDEX[only]];
      if (off.size || wiredAxes.has(only) || !g) return;
      const o2 = root.current!.getBoundingClientRect();
      const far = (ev: { clientX: number; clientY: number }) => Math.hypot(ev.clientX - o2.left - cx, ev.clientY - o2.top - cy);
      const from = far(e);
      const i = AXIS_INDEX[only];
      const v0 = stretchOf(params)[i];
      return begin(e, (ev) => write({ [OBJECT_KEYS.stretch[i]]: roundTo(dragScale(v0, from, far(ev), ...range(OBJECT_KEYS.stretch[i])), 3) }, key('size')));
    }
    if (off.size || locked.has(OBJECT_KEYS.scale)) return;
    const o = root.current!.getBoundingClientRect();
    const dist = (ev: { clientX: number; clientY: number }) => Math.hypot(ev.clientX - o.left - cx, ev.clientY - o.top - cy);
    const d0 = dist(e);
    begin(e, (ev) => writeSize(dragScale(size, d0, dist(ev), ...range(OBJECT_KEYS.scale)), key('size')));
  };

  const active = MODES.find((m) => m.id === mode) ?? (mode === 'pivot' ? { ...PIVOT_MODE, reset: 'position' as ResetKind, resetTitle: '' } : undefined);
  const sdfNote = !isSdf ? null : sdfView === 'none' ? 'The picture of the scene is not shown' : sdfView && !chain ? 'Not connected to the SDF Render' : chain ? modHint(chain.mods) : null;
  // Reset puts plain settings back and keys animated ones at the play head; a setting behind any other wire stays as it is
  const resetNow = active ? resetPatch(t, active.reset, new Set([...wired].filter((k) => !keyed.has(k)))) : {};
  const reset = () =>
    once(() => {
      const plain: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(resetNow)) {
        if (!keyed.has(k)) plain[k] = v;
        else if (params[k] !== v) ed.keySetting(nodeId, k, v, { quiet: true, coalesce: key('reset') });
      }
      if (Object.keys(plain).length) ed.setParams(nodeId, plain, key('reset'));
    });
  const hard = offOf(stuck);
  // the settings the current tool changes
  const toolKeys: readonly string[] = mode === 'move' ? OBJECT_KEYS.pos : mode === 'turn' ? OBJECT_KEYS.rot : mode === 'size' ? [OBJECT_KEYS.scale, ...(canStretch ? OBJECT_KEYS.stretch : [])] : mode === 'pivot' ? [...OBJECT_KEYS.pos, ...PIVOT_KEYS] : [];
  const stuckNote = <span className="rs-giz__note" title="This wire can't take a drag. Take it out in the inspector to set this by hand.">Driven by a wire</span>;
  const bar = (
    <div className="rs-giz__bar rs-viewer__chip" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {[...MODES, ...(t.pivot ? [PIVOT_MODE] : [])].map((m) => (
        <button key={m.id} className={`rs-btn rs-btn--ghost${m.id === mode ? ' is-on' : ''}`} aria-pressed={m.id === mode} title={`${m.title}${m.id === mode ? ' Press again to put the handles away.' : ''}`} onClick={() => setMode(m.id === mode ? 'off' : m.id)}>{m.label}</button>
      ))}
      {active && <span className="rs-giz__sep" />}
      {!active || mode === 'pivot' ? null : off[mode] ? (
        physLink && !physAtStart && edges.some((e) => e.to.node === nodeId && e.to.port === 'xform@motion') ? (
          <span className="rs-giz__note" title="Physics moves this object while the animation plays. Go to the start (time 0) to change where it starts.">Driven by Physics: go to the start to move it</span>
        ) : hard[mode] ? stuckNote : null
      ) : (
        <button className="rs-btn rs-btn--ghost" title={active.resetTitle} disabled={patchIsNoop(params, resetNow)} onClick={reset}>Reset</button>
      )}
      {(mode === 'move' || mode === 'turn' || (mode === 'size' && canStretch)) && !off[mode] && (
        <span className="rs-giz__axes" role="group" aria-label={`Lock ${mode === 'move' ? 'moving' : 'turning'} to one axis`}>
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <button
              key={a}
              className={`rs-btn rs-btn--ghost rs-giz__axisbtn rs-giz__axisbtn--${a}${lock === a ? ' is-on' : ''}`}
              data-axis={a}
              aria-pressed={lock === a}
              title={lock === a ? `Locked to the ${a.toUpperCase()} axis. Press to unlock.` : `${mode === 'move' ? 'Only slide' : mode === 'turn' ? 'Only turn' : 'Only scale'} along the ${a.toUpperCase()} axis. Press again to unlock.`}
              onClick={() => setLock(lock === a ? null : a)}
            >
              {a.toUpperCase()}
            </button>
          ))}
        </span>
      )}
      {mode === 'pivot' && !off.pivot && (
        <button className="rs-btn rs-btn--ghost" title="Put the pivot back in the middle of the object. The object stays where it is." disabled={PIVOT_KEYS.every((k) => num(k) === 0)} onClick={() => once(() => write(pivotChangePatch(params, [0, 0, 0]), key('pivot')))}>Center</button>
      )}
      {mode === 'pivot' && hard.pivot && stuckNote}
      {mode !== 'off' && !off[mode] && (busy && toolKeys.some((k) => keyed.has(k)) ? (
        <span className="rs-giz__note" role="status">Sets a key at the play head</span>
      ) : toolKeys.some((k) => offsetSrc.has(k)) ? (
        <span className="rs-giz__note" title="Another node drives this. A drag adds its offset on top, in an Add node you can see and remove.">Adds to the wire</span>
      ) : null)}
      {sdfNote && <span className="rs-giz__note" title={sdfNote}>{sdfNote}</span>}
      <HelpButton text={HELP[mode === 'off' ? 'move' : mode]} />
    </div>
  );

  if (!rect || !lens) return <div ref={root} className="rs-giz"><InDock>{bar}</InDock></div>;

  const pr = projectPoint(lens, posW);
  const shortPx = Math.min(rect.w, rect.h);
  // What the node covers, in the world: a shape or an SDF Transform reaches as far as its own sphere (its size is live: the tree is from before the drag)
  let reach: { c: V3; r: number } | null = null;
  if (isSdf && chain) {
    const own = frameOfPlace({ pos, rot, scale: size });
    const kids = chain.node.t === 'shape' ? reachOf({ ...chain.node, pos: [0, 0, 0], scale: 1 }) : reachOf(chain.node.t === 'move' ? { ...chain.node, pos: [0, 0, 0], rot: [0, 0, 0], matrix: undefined, scale: 1 } : chain.node);
    const whole = composeFrames(frame, own);
    reach = { c: toWorld(whole, kids.center), r: Number.isFinite(kids.radius) ? kids.radius * whole.s : OBJECT_RADIUS * whole.s };
  }
  // the handle circle is as large as the object looks, but never too small for a finger nor larger than the pane
  const R = clampTo(screenRadius(lens, reach ? reach.c : posW, reach ? reach.r : OBJECT_RADIUS * size) * shortPx, 40, Math.max(40, Math.min(rect.bw, rect.bh) * 0.4));
  // the quiet outline that says which shape the handles belong to (as large as the shape really looks, down to a small dot)
  const pc = reach ? projectPoint(lens, reach.c) : null;
  const outline = reach && pc && pc.visible ? { x: clampTo(rect.l + pc.x * rect.w, -200, rect.bw + 200), y: clampTo(rect.t + pc.y * rect.h, -200, rect.bh + 200), r: Math.max(8, screenRadius(lens, reach.c, reach.r) * shortPx) } : null;
  // an object that has left the pane keeps its handle at the edge, so it can always be dragged back
  const cx = clampTo(rect.l + pr.x * rect.w, 24, Math.max(24, rect.bw - 24));
  const cy = clampTo(rect.t + pr.y * rect.h, 24, Math.max(24, rect.bh - 24));
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // Pivot tool: where the middle of the object is, when it is not at the pivot (a dot joined to the pivot by a dashed line)
  let mid: { x: number; y: number } | null = null;
  if (mode === 'pivot' && t.pivot && !isSdf) {
    const o = pivotOffset({ ...params, objectScale: size, pivotX: num('pivotX'), pivotY: num('pivotY'), pivotZ: num('pivotZ') }, rotationZYX(rot[0], rot[1], rot[2]));
    if (o.some((v) => Math.abs(v) > 1e-4)) {
      const pm = projectPoint(lens, [posW[0] - o[0], posW[1] - o[1], posW[2] - o[2]]);
      if (pm.visible) mid = { x: rect.l + pm.x * rect.w, y: rect.t + pm.y * rect.h };
    }
  }
  // the arrows: where each axis the Move values slide along points on screen; an axis that points at you gets a dot instead
  const arrows: ArrowGeom[] = moveAxes(parentR).map((dir, i) => {
    const look = axisLook(lens, posW, dir, rect.w, rect.h);
    return { axis: 'xyz'[i] as ArrowGeom['axis'], dir: look.dir, frac: look.frac, usable: look.frac >= FORESHORTENED };
  });
  const normals = gimbalNormals(rot, parentR);
  const depthIndex = arrows.filter((a) => !a.usable).sort((p, q) => p.frac - q.frac)[0];
  /** One handle was pressed: which drag it starts. */
  const down = (id: string, e: React.PointerEvent) => {
    pendingId.current = id;
    if (id === 'body' || id === 'move') return startMove(e);
    if (id.startsWith('move-')) return startAxisMove(e, 'xyz'.indexOf(id[5]));
    if (id === 'depth') return depthIndex ? startAxisDepth(e, 'xyz'.indexOf(depthIndex.axis)) : undefined;
    if (id === 'ball') return lock ? startRoll(e, cx, cy) : startTrackball(e, R);
    if (id === 'roll') return startRoll(e, cx, cy);
    if (id.startsWith('turn-')) return startRing(e, 'xyz'.indexOf(id[5]), cx, cy, R);
    if (id === 'pivot') return startPivot(e);
    if (id.startsWith('stretch-')) {
      const g = scaled[AXIS_INDEX[id[8] as Axis]];
      return g ? startStretch(e, cx, cy, id[8] as Axis, g.dir) : undefined;
    }
    if (id.startsWith('size')) return startSize(e, cx, cy);
  };
  const shape: ShapeBase = { cx, cy, attr: 'data-giz', active: activeId, coarse: isCoarse(), onDown: down, onDouble: stop };

  // the coloured line through the object: the axis a key operation is locked to, or the Axis button's lock while Move / Turn is up
  const shownAxis: Axis | null = keyInfo ? keyInfo.axis : mode === 'move' || mode === 'turn' || (mode === 'size' && canStretch) ? lock : null;
  const axisDir = shownAxis && pr.visible ? axisScreenDir(lens, posW, shownAxis, rect.w, rect.h) : null;
  const reachPx = Math.hypot(rect.bw, rect.bh);

  return (
    <div ref={root} className={`rs-giz${busy ? ' is-busy' : ''}${keyInfo ? ' is-modal' : ''}`} data-mode={mode} data-exact={isRectilinear(lens) ? 'yes' : 'no'}>
      {shownAxis && pr.visible && (
        <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`} pointerEvents="none" data-lock={shownAxis}>
          <g className={`rs-giz__axis rs-giz__axis--${shownAxis}`} transform={`translate(${cx} ${cy})`}>
            {axisDir ? (
              <>
                <line className="rs-giz__axisunder" x1={-axisDir[0] * reachPx} y1={-axisDir[1] * reachPx} x2={axisDir[0] * reachPx} y2={axisDir[1] * reachPx} />
                <line x1={-axisDir[0] * reachPx} y1={-axisDir[1] * reachPx} x2={axisDir[0] * reachPx} y2={axisDir[1] * reachPx} />
                <text x={axisDir[0] * (R + 24)} y={axisDir[1] * (R + 24) + 4} textAnchor="middle">{shownAxis.toUpperCase()}</text>
              </>
            ) : (
              <text y={-R - 8} textAnchor="middle">{shownAxis.toUpperCase()} points at you</text>
            )}
          </g>
        </svg>
      )}
      {keyInfo && <div className="rs-giz__keys rs-viewer__chip" role="status" data-nodrag>{hintText(keyInfo)}</div>}
      {outline && (
        <svg className="rs-giz__svg rs-giz__svg--quiet" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`} pointerEvents="none">
          <circle className="rs-giz__pick rs-giz__pick--under" cx={outline.x} cy={outline.y} r={outline.r} />
          <circle className="rs-giz__pick" cx={outline.x} cy={outline.y} r={outline.r} />
        </svg>
      )}
      {pr.visible && !off[mode] && (
        <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
          {mode === 'move' && <MoveShape b={shape} R={R} arrows={arrows} />}
          {mode === 'turn' && <RotateShape b={shape} R={R} lens={lens} normals={normals} lockLabel={lock ? lock.toUpperCase() : null} />}
          {mode === 'pivot' && <PivotShape b={shape} mid={mid} />}
          {mode === 'size' && <ScaleShape b={shape} R={R} bounds={{ w: rect.bw, h: rect.bh }} axes={scaled} only={canStretch ? lock : null} wiredAxes={wiredAxes} />}
        </svg>
      )}
      <InDock>{bar}</InDock>
    </div>
  );
}
