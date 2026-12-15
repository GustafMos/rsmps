import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AnyNodeDef, CameraValue } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { onGizmoModeRequest, onKeyOpRequest, type KeyOpKind } from './gizmoBus';
import { lastMouse, runKeyOp, type OpAdapter } from './keyOp';
import { AXIS_VEC, axisScreenDir, hintText, moveAlongAxis, radToDeg, signed, turnOneAxis, turnSign, wiredNote, type Axis, type OpInfo } from './xformKeys';
import { physicsOf } from '../../engine/lib/physics/objects';
import { PIVOT_KEYS, pivotChangePatch, pivotToWorldPoint, pivotOffset } from '../../engine/lib/gen-3d';
import { rotationZYX } from '../../engine/lib/gen-common';
import { cameraOf, drivenParams, OBJECT_KEYS, OBJECT_RADIUS, patchIsNoop, resetPatch, transformOf, type ResetKind } from '../lib/xform3d';
import { useApp, useEd, usePlayer } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { sdfPictureScene } from '../lib/sdf-view';
import { chainOf, IDENTITY_FRAME, modHint, reachOf, toLocal, toWorld, composeFrames, frameOfPlace } from './sdfHandles';
import { loadSdfView, type SdfView } from './sdfView';
import { effectiveCamera, useOrbitCam } from './orbitStore';
import {
  angleStep,
  axisTriad,
  clampTo,
  depthFactorForDrag,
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
  { id: 'move', label: 'Move', title: 'Drag the object to move it. The round handle beside it pushes it away or pulls it closer.', reset: 'position', resetTitle: 'Back to the middle' },
  { id: 'turn', label: 'Turn', title: 'Drag on the object to turn it freely. Drag the outer ring to roll it. This sets the starting angles; any Spin is added on top.', reset: 'rotation', resetTitle: 'No rotation: 0, 0, 0' },
  { id: 'size', label: 'Size', title: 'Drag the corner handle away from the object to make it larger.', reset: 'size', resetTitle: 'Normal size' },
];
/** Shown only for objects that have a pivot. Not remembered: it is a quick tool, the handles come back as Move next time. */
const PIVOT_MODE = { id: 'pivot' as const, label: 'Pivot', title: 'Move the point the object turns around (a hinge, where you stand). The object stays where it is; Turn and Size then work about this point.' };
const HELP: Record<Exclude<GizmoMode, 'off'>, string> = {
  move: 'Drag the object to move it. The round handle beside it pushes it away or pulls it closer. X / Y / Z lock the move to one direction.',
  turn: 'Drag on the object to turn it freely. Drag the outer ring to roll it. X / Y / Z turn it about one axis only.',
  size: 'Drag the square handle away from the object to make it larger, towards it to make it smaller.',
  pivot: 'Drag the dot to change the point the object turns around. The object stays where it is.',
};
const MODE_KEY = 'rsmps.ui.gizmoMode';
/** Finger-sized: every handle is at least this many CSS pixels across. */
const TOUCH = 44;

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

  // params with the defaults filled in (an older project may not have every key yet), exactly what the node itself renders with
  const params = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(def.params as Record<string, { default: unknown }>)) out[k] = node?.params[k] ?? p.default;
    return out;
  }, [def, node?.params]);
  // A body of the Physics node moves this object: at the START (paused at the beginning) the handles edit where it starts, anywhere else they are locked
  const physLink = useMemo(() => physicsOf({ edges, nodes: nodesHere } as never, nodeId), [edges, nodesHere, nodeId]);
  const physAtStart = !!physLink && !playing && seconds <= (typeof physLink.phys.params.startAt === 'number' ? physLink.phys.params.startAt : 0) + 1e-6;
  const wired = useMemo(() => {
    const out = drivenParams(def, edges.filter((e) => e.to.node === nodeId && !(physAtStart && physLink?.how === 'motion' && e.to.port === 'xform@motion')).map((e) => e.to.port));
    return out;
  }, [edges, nodeId, def, physAtStart, physLink]);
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
  const off = { move: OBJECT_KEYS.pos.some((k) => wired.has(k)), turn: OBJECT_KEYS.rot.some((k) => wired.has(k)), size: wired.has(OBJECT_KEYS.scale), pivot: [...OBJECT_KEYS.pos, ...PIVOT_KEYS].some((k) => wired.has(k)), off: true };
  // the Pivot tool exists only for objects that have a pivot
  const mode: GizmoMode = modeWanted === 'pivot' && !t.pivot ? 'move' : modeWanted;
  const key = (what: string) => `giz:${nodeId}:${what}`;

  // `pos` is what the node's own numbers say (in the space of what is above it); the handle lives at `posW`, where the picture shows it
  const posW: V3 = isSdf ? toWorld(frame, pos) : pos;
  const parentR = frame.R;
  const writePos = (w: V3, k: string) => {
    const p = isSdf ? toLocal(frame, w) : w;
    ed.setObjectPose(nodeId, Object.fromEntries(OBJECT_KEYS.pos.map((name, i) => [name, roundTo(clampTo(p[i], ...range(name)), 3)])), k);
  };
  const writeRot = (r: Euler, k: string) => ed.setObjectPose(nodeId, Object.fromEntries(OBJECT_KEYS.rot.map((name, i) => [name, roundTo(clampTo(r[i], ...range(name)), 1)])), k);
  const frameOf = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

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
    const ang = (p: { x: number; y: number }) => screenAngle(centre.x, centre.y, p.x, p.y);
    let last = ang(start);
    let total = 0;
    const adapter: OpAdapter = {
      axis: (a) => (kind === 'size' ? { ok: false, note: 'Size is the same on every axis' } : { ok: true }),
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
        const next = typed !== null ? clampTo(s0 * typed, min, max) : dragScale(s0, Math.max(8, d(start)), d(mouse), min, max);
        ed.setParams(nodeId, { [OBJECT_KEYS.scale]: roundTo(next, 3) }, k);
        return { value: `x${Number((next / s0).toFixed(2))}`, axis: null };
      },
    };
    keyStop.current = runKeyOp({
      ed,
      kind,
      adapter,
      start,
      lock: { get: () => lockRef.current, set: setLock },
      onInfo: setKeyInfo,
      onEnd: () => { keyStop.current = null; },
    });
    return true;
  };

  /** Common start of every handle drag: the drag is ours alone, and all its edits are one undo step. */
  const begin = (e: React.PointerEvent, onMove: (ev: PointerEvent) => void, wheel?: (factor: number) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    dragging.current = { wheel };
    setBusy(true);
    trackPointer(e.nativeEvent, onMove, () => {
      dragging.current = null;
      setBusy(false);
      ed.endHold();
    });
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
      ed.setObjectPose(nodeId, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, roundTo(v, 3)])), key('pivot'));
    });
  };
  const startDepth = (e: React.PointerEvent) => {
    if (!lens || off.move) return;
    const p0 = posW;
    const y0 = e.clientY;
    begin(e, (ev) => writePos(dragDepth(lens, p0, depthFactorForDrag(ev.clientY - y0)), key('move')));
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
  const startSize = (e: React.PointerEvent, cx: number, cy: number) => {
    if (off.size) return;
    const o = root.current!.getBoundingClientRect();
    const dist = (ev: { clientX: number; clientY: number }) => Math.hypot(ev.clientX - o.left - cx, ev.clientY - o.top - cy);
    const d0 = dist(e);
    begin(e, (ev) => ed.setParams(nodeId, { [OBJECT_KEYS.scale]: roundTo(dragScale(size, d0, dist(ev), ...range(OBJECT_KEYS.scale)), 3) }, key('size')));
  };

  const active = MODES.find((m) => m.id === mode) ?? (mode === 'pivot' ? { ...PIVOT_MODE, reset: 'position' as ResetKind, resetTitle: '' } : undefined);
  const sdfNote = !isSdf ? null : sdfView === 'none' ? 'The picture of the scene is not shown' : sdfView && !chain ? 'Not connected to the SDF Render' : chain ? modHint(chain.mods) : null;
  const resetNow = active ? resetPatch(t, active.reset, wired) : {};
  const bar = (
    <div className="rs-giz__bar rs-viewer__chip" data-nodrag onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {[...MODES, ...(t.pivot ? [PIVOT_MODE] : [])].map((m) => (
        <button key={m.id} className={`rs-btn rs-btn--ghost${m.id === mode ? ' is-on' : ''}`} aria-pressed={m.id === mode} title={`${m.title}${m.id === mode ? ' Press again to put the handles away.' : ''}`} onClick={() => setMode(m.id === mode ? 'off' : m.id)}>{m.label}</button>
      ))}
      {active && <span className="rs-giz__sep" />}
      {!active || mode === 'pivot' ? null : off[mode] ? (
        physLink && !physAtStart && edges.some((e) => e.to.node === nodeId && e.to.port === 'xform@motion') ? (
          <span className="rs-giz__note" title="Physics moves this object while the animation plays. Go to the start (time 0) to change where it starts.">Driven by Physics: go to the start to move it</span>
        ) : (
          <span className="rs-giz__note" title="This setting is driven by another node. Disconnect the wire in the inspector to set it by hand.">Driven by a wire</span>
        )
      ) : (
        <button className="rs-btn rs-btn--ghost" title={active.resetTitle} disabled={patchIsNoop(params, resetNow)} onClick={() => ed.setParams(nodeId, resetNow, key('reset'))}>Reset</button>
      )}
      {(mode === 'move' || mode === 'turn') && !off[mode] && (
        <span className="rs-giz__axes" role="group" aria-label={`Lock ${mode === 'move' ? 'moving' : 'turning'} to one axis`}>
          {(['x', 'y', 'z'] as Axis[]).map((a) => (
            <button
              key={a}
              className={`rs-btn rs-btn--ghost rs-giz__axisbtn rs-giz__axisbtn--${a}${lock === a ? ' is-on' : ''}`}
              data-axis={a}
              aria-pressed={lock === a}
              title={lock === a ? `Locked to the ${a.toUpperCase()} axis. Press to unlock.` : `${mode === 'move' ? 'Only slide' : 'Only turn'} along the ${a.toUpperCase()} axis. Press again to unlock.`}
              onClick={() => setLock(lock === a ? null : a)}
            >
              {a.toUpperCase()}
            </button>
          ))}
        </span>
      )}
      {mode === 'pivot' && !off.pivot && (
        <button className="rs-btn rs-btn--ghost" title="Put the pivot back in the middle of the object. The object stays where it is." disabled={PIVOT_KEYS.every((k) => num(k) === 0)} onClick={() => ed.setObjectPose(nodeId, pivotChangePatch(params, [0, 0, 0]), key('pivot'))}>Center</button>
      )}
      {mode === 'pivot' && off.pivot && <span className="rs-giz__note" title="This setting is driven by another node. Disconnect the wire in the inspector to set it by hand.">Driven by a wire</span>}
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
  const diag = Math.SQRT1_2;
  const hx = clampTo(cx + (R + TOUCH / 2 + 4) * diag, TOUCH / 2, rect.bw - TOUCH / 2);
  const hy = clampTo(cy + (R + TOUCH / 2 + 4) * diag, TOUCH / 2, rect.bh - TOUCH / 2);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // Pivot tool: where the middle of the object is, when it is not at the pivot (a dot joined to the pivot by a dashed line)
  let mid: { x: number; y: number } | null = null;
  if (mode === 'pivot' && t.pivot && !isSdf) {
    const o = pivotOffset({ objectScale: size, pivotX: num('pivotX'), pivotY: num('pivotY'), pivotZ: num('pivotZ') }, rotationZYX(rot[0], rot[1], rot[2]));
    if (o.some((v) => Math.abs(v) > 1e-4)) {
      const pm = projectPoint(lens, [posW[0] - o[0], posW[1] - o[1], posW[2] - o[2]]);
      if (pm.visible) mid = { x: rect.l + pm.x * rect.w, y: rect.t + pm.y * rect.h };
    }
  }
  const triad = axisTriad(lens, rot, parentR);

  // the coloured line through the object: the axis a key operation is locked to, or the Axis button's lock while Move / Turn is up
  const shownAxis: Axis | null = keyInfo ? keyInfo.axis : mode === 'move' || mode === 'turn' ? lock : null;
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
          {mode === 'move' && (
            <>
              <g className="rs-giz__h rs-giz__h--move" data-nodrag data-giz="move" transform={`translate(${cx} ${cy})`} onPointerDown={startMove} onDoubleClick={stop}>
                <title>Drag to move the object. Alt + mouse wheel: push away or pull closer.</title>
                <circle className="rs-giz__hit" r={Math.max(R, TOUCH / 2)} />
                <circle className="rs-giz__line rs-giz__line--under" r={R} />
                <circle className="rs-giz__line" r={R} />
                <path className="rs-giz__glyph rs-giz__glyph--under" d="M-14 0h28 M0 -14v28 M-14 0l5 -5 M-14 0l5 5 M14 0l-5 -5 M14 0l-5 5 M0 -14l-5 5 M0 -14l5 5 M0 14l-5 -5 M0 14l5 -5" />
                <path className="rs-giz__glyph" d="M-14 0h28 M0 -14v28 M-14 0l5 -5 M-14 0l5 5 M14 0l-5 -5 M14 0l-5 5 M0 -14l-5 5 M0 -14l5 5 M0 14l-5 -5 M0 14l5 -5" />
              </g>
              <g className="rs-giz__h rs-giz__h--depth" data-nodrag data-giz="depth" transform={`translate(${hx} ${hy})`} onPointerDown={startDepth} onDoubleClick={stop}>
                <title>Depth: drag up to push the object away, down to pull it closer.</title>
                <circle className="rs-giz__hit" r={TOUCH / 2} />
                <circle className="rs-giz__knob" r={15} />
                <path className="rs-giz__glyph rs-giz__glyph--dark" d="M0 -9v18 M0 -9l-4 4 M0 -9l4 4 M0 9l-4 -4 M0 9l4 -4" />
              </g>
            </>
          )}
          {mode === 'turn' && (
            <>
              <g className="rs-giz__h rs-giz__h--roll" data-nodrag data-giz="roll" transform={`translate(${cx} ${cy})`} onPointerDown={(e) => startRoll(e, cx, cy)} onDoubleClick={stop}>
                <title>Drag round the ring to roll the object.</title>
                <circle className="rs-giz__hitring" r={R + TOUCH / 2} strokeWidth={TOUCH} />
                <circle className="rs-giz__line rs-giz__line--under" r={R + TOUCH / 2} />
                <circle className="rs-giz__line rs-giz__line--ring" r={R + TOUCH / 2} />
              </g>
              <g className="rs-giz__h rs-giz__h--ball" data-nodrag data-giz="ball" transform={`translate(${cx} ${cy})`} onPointerDown={(e) => (lock ? startRoll(e, cx, cy) : startTrackball(e, R))} onDoubleClick={stop}>
                <title>{lock ? `Drag round the object to turn it about the ${lock.toUpperCase()} axis only.` : 'Drag to turn the object: the side facing you follows the pointer.'}</title>
                <circle className="rs-giz__hit" r={R} />
                <circle className="rs-giz__line rs-giz__line--under" r={R} />
                <circle className="rs-giz__line" r={R} />
                {triad.map(([ax, ay], i) => (
                  <g key={i} className={`rs-giz__axis rs-giz__axis--${'xyz'[i]}`}>
                    <line className="rs-giz__axisunder" x2={ax * R * 0.8} y2={ay * R * 0.8} />
                    <line x2={ax * R * 0.8} y2={ay * R * 0.8} />
                    <text x={ax * R * 0.8 + ax * 9} y={ay * R * 0.8 + ay * 9 + 4} textAnchor="middle">{'XYZ'[i]}</text>
                  </g>
                ))}
              </g>
            </>
          )}
          {mode === 'pivot' && (
            <>
              {mid && (
                <g transform={`translate(${mid.x} ${mid.y})`} pointerEvents="none">
                  <line className="rs-giz__line rs-giz__line--under" x1={0} y1={0} x2={cx - mid.x} y2={cy - mid.y} />
                  <line className="rs-giz__line rs-giz__line--dash" x1={0} y1={0} x2={cx - mid.x} y2={cy - mid.y} />
                  <circle className="rs-giz__dot" r={5} />
                </g>
              )}
              <g className="rs-giz__h rs-giz__h--pivot" data-nodrag data-giz="pivot" transform={`translate(${cx} ${cy})`} onPointerDown={startPivot} onDoubleClick={stop}>
                <title>Drag to move the pivot, the point the object turns around. The object stays where it is.</title>
                <circle className="rs-giz__hit" r={TOUCH / 2 + 4} />
                <circle className="rs-giz__knob" r={14} />
                <path className="rs-giz__glyph rs-giz__glyph--dark" d="M-9 0h18 M0 -9v18" />
                <circle className="rs-giz__line" r={5} />
                <text className="rs-giz__label" y={34} textAnchor="middle">Turns around here</text>
              </g>
            </>
          )}
          {mode === 'size' && (
            <>
              <g transform={`translate(${cx} ${cy})`} pointerEvents="none">
                <circle className="rs-giz__line rs-giz__line--under" r={R} />
                <circle className="rs-giz__line" r={R} />
              </g>
              <g className="rs-giz__h rs-giz__h--size" data-nodrag data-giz="size" transform={`translate(${cx + R * diag} ${cy + R * diag})`} onPointerDown={(e) => startSize(e, cx, cy)} onDoubleClick={stop}>
                <title>Drag away from the object to make it larger, towards it to make it smaller.</title>
                <circle className="rs-giz__hit" r={TOUCH / 2} />
                <rect className="rs-giz__knob" x={-9} y={-9} width={18} height={18} />
              </g>
            </>
          )}
        </svg>
      )}
      <InDock>{bar}</InDock>
    </div>
  );
}
