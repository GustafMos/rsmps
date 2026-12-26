import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultParams } from '../../engine/engine';
import { defOf } from '../../engine/group';
import type { CameraValue, ImageValue } from '../../engine/types';
import { OffscreenPresenter, imageToBlob } from '../../io/encode';
import { Icon } from '../components/Icon';
import { Inspector } from '../inspector/Inspector';
import { trackPointer } from '../lib/drag';
import { drivenParams, OBJECT_KEYS, OBJECT_RADIUS, transformOf, hasStretch } from '../lib/xform3d';
import { useViewportClass } from '../responsive/viewport';
import { useApp, useEd } from '../store/context';
import { angleStep, axisLook, depthFactorForWheel, depthSign, FORESHORTENED, gimbalNormals, lensOf, moveAxes, projectPoint, ringAngle, screenAngle, screenRadius, type Euler, type V3 } from '../viewer/gizmoMath';
import { isCoarse, MoveShape, PivotShape, RotateShape, ScaleShape, type ArrowGeom, type ShapeBase } from '../viewer/GizmoShapes';
import { orbitBy, panBy, zoomBy } from '../viewer/orbitView';
import { axisDepth, axisMoveDrag, axisTurnDrag, depthDrag, moveDrag, pivotAt, pivotDrag, pivotIsMiddle, ringTurnDrag, rollDrag, scaleAxes, sizePatch, stretchPatch, turnDrag, type Axis, type Tool } from './gizmo';
import { AXES, AXIS_INDEX, axisScreenDir, toggleLock } from '../viewer/xformKeys';
import { PIVOT_KEYS, pivotOffset, stretchOf } from '../../engine/lib/gen-3d';
import { rotationZYX } from '../../engine/lib/gen-common';
import { bottomPivotY, hasKnownBottom } from '../lib/pivotBounds';
import { modelCentre } from '../../engine/lib/model-value';
import type { ModelValue } from '../../engine/types';
import { frameCamera, pickObject, targetOf, workspaceGraph, workspaceMembers } from './model';
import { canMergeBack, mergeBack, MODEL_PART_TYPE, popOutPart } from './pop';
import { closeWorkspace3d, useWorkspace3d } from './workspaceStore';
import { createWheelReader, onTrackpadPinch } from '../wheelIntent';
import './workspace3d.css';

const TOOLS: { id: Tool; label: string; title: string }[] = [
  { id: 'move', label: 'Move', title: 'Drag an arrow to move along one axis, the small ring (or the object) to move freely. A dot beside the ring pushes it away or pulls it closer.' },
  { id: 'turn', label: 'Rotate', title: 'Drag a coloured ring to rotate about one axis, the white ring to roll, or the object itself to turn it freely.' },
  { id: 'size', label: 'Scale', title: 'Drag a square (or the circle) away from the object to make it larger. A coloured handle makes it longer along that one direction only.' },
  { id: 'pivot', label: 'Pivot', title: 'Choose the point the object turns and sizes around. The object stays where it is.' },
];

interface PartInfo {
  count: number;
  names: string[];
  centre: V3;
  /** The Move settings the picture was made with (so a popped part's own middle can be told from where it was moved to). */
  pos: V3;
}

/** Mounted once in the app: shows the workspace while one is open. */
export function Workspace3DHost() {
  const ws = useWorkspace3d();
  const path = useEd((s) => s.path);
  const exists = useEd((s) => (ws.nodeId ? s.level.nodes.some((n) => n.id === ws.nodeId) : false));
  const here = ws.path.length === path.length && ws.path.every((p, i) => p === path[i]);
  useEffect(() => {
    if (ws.nodeId && (!here || !exists)) closeWorkspace3d(); // stepped out of the level, or the node was deleted or undone away
  }, [ws.nodeId, here, exists]);
  if (!ws.nodeId || !here || !exists) return null;
  return <Workspace3D key={ws.nodeId} rootId={ws.nodeId} />;
}

function Workspace3D({ rootId }: { rootId: string }) {
  const { ed, io } = useApp();
  const vp = useViewportClass();
  const phone = vp === 'phone';
  const graph = useEd((s) => s.graph);
  const level = useEd((s) => s.level);
  const path = useEd((s) => s.path);
  const selection = useEd((s) => s.selection);
  const root = level.nodes.find((n) => n.id === rootId)!;
  const rootDef = defOf(io.registry, root);
  const members = useMemo(() => workspaceMembers(level, rootId, io.registry), [level, rootId, io.registry]);
  const isScene = root.type === 'scene-3d';

  // what is picked: a member, or the scene itself
  const picked = selection.length === 1 && (selection[0] === rootId || members.some((m) => m.id === selection[0])) ? selection[0] : null;
  // opening a scene picks its first object, so the handles are there straight away
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current || !picked) ed.select([members[0]?.id ?? rootId]);
    opened.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  /* What each wire into the scene carries: how many parts, their names, and (for a popped part) where its middle is. Evaluated, never guessed. */
  const [infos, setInfos] = useState<Record<string, PartInfo>>({});
  const infoGraph = useRef(graph);
  infoGraph.current = graph;
  useEffect(() => {
    let dead = false;
    const t = setTimeout(async () => {
      const next: Record<string, PartInfo> = {};
      for (const m of members) {
        const n = level.nodes.find((x) => x.id === m.id);
        for (const w of m.wires.length ? m.wires : [{ port: 'model', edgeId: '' }]) {
          try {
            const v = (await io.evaluate(infoGraph.current, [...path, m.id].join('/'), { port: w.port, seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 })) as ModelValue | null;
            if (!v || v.kind !== 'model') continue;
            const pn = (k: string) => Number(n?.params[k]) || 0;
            // the rest of a popped part keeps the numbers the whole model had (a part that has its own name keeps it)
            const gone = n?.type === MODEL_PART_TYPE && w.port === 'rest' ? Math.max(1, Math.round(pn('part'))) : 0;
            const names = v.parts.map((q, i) => (q.name?.trim() ? q.name.trim() : `Part ${gone && i + 1 >= gone ? i + 2 : i + 1}`));
            next[`${m.id}:${w.port}`] = { count: v.parts.length, names, centre: modelCentre(v), pos: [pn('posX'), pn('posY'), pn('posZ')] };
          } catch {
            /* a model that cannot be read just has no parts list */
          }
        }
      }
      if (!dead) setInfos((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    }, 200);
    return () => {
      dead = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, members]);
  /** A popped part's handles sit on the part: base = where its middle is with no offset, so the handle's place = base + the Move settings. */
  const baseOf = (id: string): V3 => {
    const n = level.nodes.find((x) => x.id === id);
    const i = n?.type === MODEL_PART_TYPE ? infos[`${id}:part`] : undefined;
    return i ? [i.centre[0] - i.pos[0], i.centre[1] - i.pos[1], i.centre[2] - i.pos[2]] : [0, 0, 0];
  };

  const [toolWanted, setTool] = useState<Tool>('move');
  // X / Y / Z lock: Move and Rotate change that one axis only (buttons, or the keys X Y Z)
  const [axis, setAxisState] = useState<Axis | null>(null);
  const axisRef = useRef<Axis | null>(null);
  const setAxis = (a: Axis | null) => {
    axisRef.current = a;
    setAxisState(a);
  };
  const [pivotNote, setPivotNote] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null); // the handle being dragged (the others fade)
  const pendingId = useRef<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [sheet, setSheet] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const read = () => setBox((b) => (Math.abs(b.w - el.clientWidth) < 1 && Math.abs(b.h - el.clientHeight) < 1 ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the work camera: this window's own, never the scene's (the project's camera is not touched)
  const params = (id: string): Record<string, unknown> | null => {
    const n = level.nodes.find((x) => x.id === id);
    const d = n && defOf(io.registry, n);
    return n && d ? { ...defaultParams(d), ...n.params } : null;
  };
  const [cam, setCam] = useState<CameraValue>(() => frameCamera(members.filter((m) => m.placeable).map((m) => targetOf(m.id, params(m.id) ?? {}).pos)));
  const camRef = useRef(cam);
  camRef.current = cam;
  const [still, setStill] = useState(0); // counts finished interactions: a full-quality picture follows each

  /* ---------------- the picture at the workspace's own size ---------------- */
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const interacting = useRef(false);
  const want = useRef({ graph, cam, w: 0, h: 0 });
  want.current = { graph, cam, w: box.w, h: box.h };
  const loop = useRef({ busy: false, dirty: false });
  const presenter = useRef<OffscreenPresenter | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => () => {
    presenter.current?.dispose();
    if (last.current) URL.revokeObjectURL(last.current);
  }, []);
  const fullId = [...path, rootId].join('/');
  useEffect(() => {
    if (!box.w || !box.h) return;
    const l = loop.current;
    if (l.busy) {
      l.dirty = true;
      return;
    }
    l.busy = true;
    void (async () => {
      try {
        do {
          l.dirty = false;
          const w = want.current;
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * (interacting.current ? 0.6 : 1);
          const k = Math.min(dpr, 1600 / Math.max(w.w, w.h));
          const g = workspaceGraph(w.graph, fullId, w.cam, w.w * k, w.h * k, io.registry);
          const v = (await io.evaluate(g, fullId, { port: 'image', seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 })) as ImageValue | null;
          if (!v || v.kind !== 'image') {
            setFailed(true);
            continue;
          }
          presenter.current ??= new OffscreenPresenter(io.engine.gpu, false);
          const blob = await imageToBlob(io.engine.gpu, v, 'image/png', undefined, presenter.current);
          const next = URL.createObjectURL(blob);
          const old = last.current;
          last.current = next;
          setUrl(next);
          setFailed(false);
          if (old) setTimeout(() => URL.revokeObjectURL(old), 500);
        } while (l.dirty);
      } catch {
        setFailed(true);
      } finally {
        l.busy = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, cam, box.w, box.h, still, fullId]);

  /* ---------------- looking around: drag turns, shift / two fingers slide, wheel / pinch zoom ---------------- */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: false, x0: 0, y0: 0, pinch: 0 });
  const frameOf = (e: { clientX: number; clientY: number }) => {
    const r = view.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const altWheel = useRef<(e: WheelEvent) => boolean>(() => false);
  const lens = box.w ? lensOf(cam, box.w, box.h) : null;
  const targets = members.filter((m) => m.placeable).map((m) => {
    const t = targetOf(m.id, params(m.id) ?? {});
    const b = baseOf(m.id);
    return { ...t, pos: [t.pos[0] + b[0], t.pos[1] + b[1], t.pos[2] + b[2]] as V3 };
  });
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('[data-h]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    interacting.current = true;
    const g = gesture.current;
    if (pointers.current.size === 1) Object.assign(g, { moved: false, x0: e.clientX, y0: e.clientY, pinch: 0 });
    else {
      const [a, b] = [...pointers.current.values()];
      Object.assign(g, { moved: true, pinch: Math.hypot(a.x - b.x, a.y - b.y) });
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const g = gesture.current;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      let c = camRef.current;
      if (g.pinch > 0 && dist > 0) c = zoomBy(c, dist / g.pinch);
      g.pinch = dist;
      setCam(panBy(c, dx / 2, dy / 2, Math.max(1, Math.min(box.w, box.h))));
      return;
    }
    if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 5) return;
    g.moved = true;
    const pan = e.shiftKey || e.buttons === 4 || e.buttons === 2;
    setCam(pan ? panBy(camRef.current, dx, dy, Math.max(1, Math.min(box.w, box.h))) : orbitBy(camRef.current, -dx * 0.35, dy * 0.35));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (!g.moved && lens) {
      // a tap on the picture: pick the object under it
      const id = pickObject(lens, targets, frameOf(e).x, frameOf(e).y);
      if (id) ed.select([id]);
    }
    if (!pointers.current.size) {
      interacting.current = false;
      setStill((n) => n + 1);
    }
  };
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const read = createWheelReader();
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.altKey && altWheel.current(e)) return;
      const w = read(e);
      const short = Math.max(1, Math.min(el.clientWidth, el.clientHeight));
      // two trackpad fingers turn the view like a drag (Shift slides); the mouse wheel and a pinch zoom
      if (w.kind === 'zoom') setCam((c) => zoomBy(c, w.factor));
      else setCam((c) => (e.shiftKey ? panBy(c, w.dx, w.dy, short) : orbitBy(c, -w.dx * 0.35, w.dy * 0.35)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const offPinch = onTrackpadPinch(el, (k) => setCam((c) => zoomBy(c, k)));
    return () => {
      el.removeEventListener('wheel', wheel);
      offPinch();
    };
  }, []);

  // Esc closes (and nothing underneath reacts to it)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      e.stopPropagation();
      e.preventDefault();
      closeWorkspace3d();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  // X / Y / Z lock the drag to one axis (press again to free it)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k !== 'x' && k !== 'y' && k !== 'z') return;
      e.stopPropagation();
      e.preventDefault();
      setAxis(toggleLock(axisRef.current, k as Axis));
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  /* ---------------- the handles on the picked object ---------------- */
  const pickedNode = picked ? level.nodes.find((n) => n.id === picked) : undefined;
  const pickedDef = pickedNode && defOf(io.registry, pickedNode);
  const placeable = !!pickedDef && transformOf(pickedDef)?.kind === 'object' && pickedNode?.type !== 'scene-3d';
  const p = placeable && picked ? params(picked) : null;
  const hasPivot = !!pickedDef && !!transformOf(pickedDef)?.pivot;
  const tool: Tool = toolWanted === 'pivot' && !hasPivot ? 'move' : toolWanted;
  const wired = useMemo(() => (pickedDef && picked ? drivenParams(pickedDef, level.edges.filter((e) => e.to.node === picked).map((e) => e.to.port)) : new Set<string>()), [pickedDef, picked, level.edges]);
  const canStretch = hasStretch(pickedDef);
  // Size stays on when a wire sets only Size: the single directions can still be stretched
  const wiredAxes = new Set(AXES.filter((_, i) => wired.has(OBJECT_KEYS.stretch[i])));
  const off = { move: OBJECT_KEYS.pos.some((k) => wired.has(k)), turn: OBJECT_KEYS.rot.some((k) => wired.has(k)), size: wired.has(OBJECT_KEYS.scale) && (!canStretch || wiredAxes.size === 3), pivot: [...OBJECT_KEYS.pos, ...PIVOT_KEYS].some((k) => wired.has(k)) };
  const num = (k: string): number => Number(p?.[k]) || 0;
  const base = picked ? baseOf(picked) : ([0, 0, 0] as V3);
  const pos: V3 = [num('posX') + base[0], num('posY') + base[1], num('posZ') + base[2]];
  const rot: Euler = [num('rotX'), num('rotY'), num('rotZ')];
  const size = Math.max(0.001, num(OBJECT_KEYS.scale) || 1);
  const pr = lens && p ? projectPoint(lens, pos) : null;
  const cx = pr ? pr.x * box.w : 0;
  const cy = pr ? pr.y * box.h : 0;
  const R = lens && pr ? Math.max(28, screenRadius(lens, pos, OBJECT_RADIUS * size) * Math.min(box.w, box.h)) : 0;

  /** All the edits of one drag are one undo step. */
  const drag = (e: React.PointerEvent, move: (ev: PointerEvent) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    setActiveId(pendingId.current);
    trackPointer(e.nativeEvent, move, () => {
      setActiveId(null);
      ed.endHold();
    });
  };
  const write = (patch: Record<string, number> | null, key: string) => {
    if (!patch || !picked) return;
    // the handle's place includes `base` (a popped part's own middle); the setting is only the offset from it
    const out = { ...patch };
    OBJECT_KEYS.pos.forEach((k, i) => {
      if (typeof out[k] === 'number') out[k] = Math.round((out[k] - base[i]) * 1000) / 1000;
    });
    ed.setObjectPose(picked, out, key);
  };

  /* pop out / merge back: one undo step each; the new node is picked so the handles move just that part */
  const popOut = (edgeId: string, part: number) => {
    let made = '';
    ed.editLevel((g) => {
      const r = popOutPart(g, io.registry, edgeId, part);
      made = r.nodeId;
      return r.graph;
    });
    if (made) ed.select([made]);
  };
  const mergeIn = (id: string) => {
    let back = '';
    ed.editLevel((g) => {
      const r = mergeBack(g, io.registry, id);
      back = r.sourceId;
      return r.graph;
    });
    if (back) ed.select([back]);
  };
  const startMove = (e: React.PointerEvent) => {
    if (!lens || !pickedDef || off.move) return;
    const grab = frameOf(e);
    const [x0, y0] = [e.clientX, e.clientY];
    drag(e, (ev) => {
      const a = axisRef.current; // read each move: X / Y / Z may be pressed during the drag
      write(a ? axisMoveDrag(pickedDef, lens, pos, a, ev.clientX - x0, ev.clientY - y0, box.w, box.h) : moveDrag(pickedDef, lens, pos, grab, frameOf(ev)), `ws:${picked}:move`);
    });
  };
  /** An arrow: slide along that one axis only. */
  const startAxisMove = (e: React.PointerEvent, a: Axis) => {
    if (!lens || !pickedDef || off.move) return;
    const [x0, y0] = [e.clientX, e.clientY];
    drag(e, (ev) => write(axisMoveDrag(pickedDef, lens, pos, a, ev.clientX - x0, ev.clientY - y0, box.w, box.h), `ws:${picked}:move`));
  };
  /** The dot of an axis that points at you: up pushes the object away along it, down pulls it closer. */
  const startDepth = (e: React.PointerEvent, a: Axis) => {
    if (!lens || !pickedDef || off.move) return;
    const y0 = e.clientY;
    const sign = depthSign(lens, moveAxes()['xyz'.indexOf(a)]);
    drag(e, (ev) => write(axisDepth(pickedDef, pos, a, Math.exp((-sign * (ev.clientY - y0)) / 216)), `ws:${picked}:move`));
  };
  /** A ring: turn about the axis that ONE of Rotate X / Y / Z really turns about, changing only that value. */
  const startRing = (e: React.PointerEvent, i: number) => {
    if (!lens || !pickedDef || off.turn) return;
    const n = gimbalNormals(rot)[i];
    const o = view.current!.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }, near?: number) => ringAngle(lens, n, [(ev.clientX - o.left - cx) / R, (ev.clientY - o.top - cy) / R], near);
    let prev = at(e);
    let total = 0;
    drag(e, (ev) => {
      const a = at(ev, prev);
      total += angleStep(prev, a);
      prev = a;
      write(ringTurnDrag(pickedDef, rot, 'xyz'[i] as Axis, total), `ws:${picked}:turn`);
    });
  };
  // Alt + wheel: push away / pull closer (along the locked axis when one is set)
  altWheel.current = (e) => {
    if (!lens || !pickedDef || !placeable || off.move || tool === 'size') return false;
    const f = depthFactorForWheel(e.deltaY * (e.deltaMode === 1 ? 20 : 1));
    write(axisRef.current ? axisDepth(pickedDef, pos, axisRef.current, f) : depthDrag(pickedDef, lens, pos, -Math.log(f) * 216), `ws:${picked}:move`);
    return true;
  };
  /* Pivot: drag the dot, or Middle / Bottom. The 3D Object's own Pivot settings change, together with Move so nothing jumps. */
  const startPivot = (e: React.PointerEvent) => {
    if (!lens || !p || off.pivot) return;
    const grab = frameOf(e);
    const start = p;
    const at = pos;
    drag(e, (ev) => write(pivotDrag(start, lens, at, grab, frameOf(ev)), `ws:${picked}:pivot`));
  };
  const pivotMiddle = () => p && !off.pivot && write(pivotAt(p, [0, 0, 0]), `ws:${picked}:pivot`);
  const pivotBottom = async () => {
    if (!p || !pickedNode || off.pivot) return;
    setPivotNote('');
    try {
      const y = await bottomPivotY(pickedNode, p, (id) => io.library.assetBytes?.(id) ?? Promise.resolve(null));
      if (y === null) return setPivotNote('Choose a file first: the lowest point is read from it.');
      write(pivotAt(p, [0, Math.round(y * 1000) / 1000, 0]), `ws:${picked}:pivot`);
    } catch (err) {
      setPivotNote(err instanceof Error ? err.message : 'Could not read the file.');
    }
  };
  const startTurn = (e: React.PointerEvent) => {
    if (!lens || !pickedDef || off.turn) return;
    const [x0, y0] = [e.clientX, e.clientY];
    if (axisRef.current) return startRoll(e); // locked to one axis: go round the object to turn it about that axis
    let near = rot;
    drag(e, (ev) => {
      const r = turnDrag(pickedDef, lens, rot, near, ev.clientX - x0, ev.clientY - y0, R);
      near = r.near;
      write(r.patch, `ws:${picked}:turn`);
    });
  };
  const startRoll = (e: React.PointerEvent) => {
    if (!lens || !pickedDef || off.turn) return;
    const o = view.current!.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => screenAngle(o.left + cx, o.top + cy, ev.clientX, ev.clientY);
    let prev = at(e);
    let total = 0;
    let near = rot;
    drag(e, (ev) => {
      const a = at(ev);
      total += angleStep(prev, a);
      prev = a;
      if (axisRef.current) return write(axisTurnDrag(pickedDef, lens, rot, axisRef.current, total), `ws:${picked}:turn`);
      const r = rollDrag(pickedDef, lens, rot, near, total);
      near = r.near;
      write(r.patch, `ws:${picked}:turn`);
    });
  };
  /** A coloured Scale handle: the distance along that axis on screen, so only that Scale X / Y / Z changes. */
  const startStretch = (e: React.PointerEvent, a: Axis) => {
    const g = scaled.find((x) => x.axis === a);
    if (!pickedDef || !g || wiredAxes.has(a)) return;
    const o = view.current!.getBoundingClientRect();
    const along = (ev: { clientX: number; clientY: number }) => (ev.clientX - o.left - cx) * g.dir[0] + (ev.clientY - o.top - cy) * g.dir[1];
    const d0 = Math.max(8, along(e));
    const v0 = stretchOf(p ?? {})[AXIS_INDEX[a]];
    drag(e, (ev) => write(stretchPatch(pickedDef, a, v0, d0, Math.max(0, along(ev))), `ws:${picked}:size`));
  };
  const startSize = (e: React.PointerEvent) => {
    if (!pickedDef || off.size) return;
    const only = canStretch ? axisRef.current : null; // X / Y / Z locked: that one direction only
    if (only ? wiredAxes.has(only) : wired.has(OBJECT_KEYS.scale)) return;
    const v0 = only ? stretchOf(p ?? {})[AXIS_INDEX[only]] : 1;
    const o = view.current!.getBoundingClientRect();
    const dist = (ev: { clientX: number; clientY: number }) => Math.hypot(ev.clientX - o.left - cx, ev.clientY - o.top - cy);
    const d0 = Math.max(8, dist(e));
    drag(e, (ev) => write(only ? stretchPatch(pickedDef, only, v0, d0, dist(ev)) : sizePatch(pickedDef, size, d0, dist(ev)), `ws:${picked}:size`));
  };

  // the arrows: where each axis the Move values slide along points on screen; an axis that points at you gets a dot instead
  const arrows: ArrowGeom[] = lens
    ? moveAxes().map((dir, i) => {
        const look = axisLook(lens, pos, dir, box.w, box.h);
        return { axis: 'xyz'[i] as ArrowGeom['axis'], dir: look.dir, frac: look.frac, usable: look.frac >= FORESHORTENED };
      })
    : [];
  const scaled = lens && canStretch ? scaleAxes(lens, pos, rot, box.w, box.h) : [];
  const depthAxis = arrows.filter((a) => !a.usable).sort((x, y) => x.frac - y.frac)[0];
  /** One handle was pressed: which drag it starts. */
  const down = (id: string, e: React.PointerEvent) => {
    pendingId.current = id;
    if (id === 'body' || id === 'move') return startMove(e);
    if (id.startsWith('move-')) return startAxisMove(e, id[5] as Axis);
    if (id === 'depth') return depthAxis ? startDepth(e, depthAxis.axis) : undefined;
    if (id === 'ball') return startTurn(e);
    if (id === 'roll') return startRoll(e);
    if (id.startsWith('turn-')) return startRing(e, 'xyz'.indexOf(id[5]));
    if (id === 'pivot') return startPivot(e);
    if (id.startsWith('stretch-')) return startStretch(e, id[8] as Axis);
    if (id.startsWith('size')) return startSize(e);
  };
  const shape: ShapeBase = { cx, cy, attr: 'data-h', active: activeId, coarse: isCoarse(), onDown: down, onDouble: (e) => e.stopPropagation() };
  const note = !placeable
    ? isScene && picked === rootId
      ? 'Tap an object in the picture or in the list to move it.'
      : 'This one has no handles. Its settings are on the right.'
    : off[tool]
      ? `A wire sets this ${tool === 'move' ? 'position' : tool === 'turn' ? 'turn' : tool === 'size' ? 'size' : 'pivot'}, so the handle is off. Change it where the wire comes from.`
      : tool === 'pivot'
        ? pivotNote || (pivotIsMiddle(p ?? {}) ? 'It rotates and scales around its middle. Drag the ring to choose another point.' : 'It rotates and scales around the ring. Drag it to change.')
        : axis && (tool === 'move' || tool === 'turn' || (tool === 'size' && canStretch))
          ? tool === 'size'
            ? `Locked to ${axis.toUpperCase()}: only Scale ${axis.toUpperCase()} changes. Tap ${axis.toUpperCase()} again to unlock.`
            : `Locked to ${axis.toUpperCase()}: only ${axis.toUpperCase()} changes. Tap ${axis.toUpperCase()} again to unlock.`
          : '';
  const name = members.find((m) => m.id === picked)?.name;

  return (
    <div className="rs-ws3" role="dialog" aria-label="3D workspace">
      <header className="rs-ws3__head">
        <Icon name="cube" size={18} />
        <span className="rs-ws3__title">3D workspace{rootDef ? ` · ${rootDef.title}` : ''}</span>
        {phone && (
          <button className="rs-btn rs-ws3__sheetbtn" style={{ height: 40 }} onClick={() => setSheet((s) => !s)} aria-expanded={sheet}>
            {sheet ? 'Hide settings' : 'Settings'}
          </button>
        )}
        <button className="rs-btn rs-btn--primary rs-ws3__close" onClick={closeWorkspace3d} title="Close (Esc)">
          Close
        </button>
      </header>
      <div className="rs-ws3__body">
        <aside className="rs-ws3__list" aria-label="In this scene">
          <div className="rs-ws3__cap">{isScene ? 'In this scene' : 'This object'}</div>
          {isScene && (
            <button className="rs-ws3__item" aria-pressed={picked === rootId} onClick={() => ed.select([rootId])} title="Light, camera and the look of the whole scene">
              <Icon name="cube" size={14} />
              <span>Scene settings</span>
            </button>
          )}
          {members.map((m) => {
            const node = level.nodes.find((n) => n.id === m.id);
            const popped = node?.type === MODEL_PART_TYPE;
            const partNum = Math.max(1, Math.round(Number(node?.params.part) || 1));
            const own = popped ? infos[`${m.id}:part`]?.names[0] : undefined;
            const label = popped ? `${own && !/^Part \d+$/.test(own) ? own : `Part ${partNum}`} (popped)` : m.name;
            return (
              <div key={m.id} className="rs-ws3__group">
                <div className="rs-ws3__row">
                  <button className="rs-ws3__item" aria-pressed={picked === m.id} onClick={() => ed.select([m.id])}>
                    <span>{label}</span>
                  </button>
                  {popped && canMergeBack(level, node) && (
                    <button className="rs-btn rs-ws3__mini" onClick={() => mergeIn(m.id)} title="Put this part back into the model: the original wire comes back">
                      Merge back
                    </button>
                  )}
                </div>
                {isScene &&
                  m.wires.map((w) => {
                    const info = infos[`${m.id}:${w.port}`];
                    // a popped part's own piece is the row above; only parts you can still pop out are listed
                    if (!info || (w.port === 'part' && popped) || info.count < 2 && !(w.port === 'rest' && info.count > 0)) return null;
                    return (
                      <div key={w.edgeId} className="rs-ws3__parts" role="group" aria-label={w.port === 'rest' ? `The rest of ${m.name}` : `Parts of ${m.name}`}>
                        {w.port === 'rest' && <div className="rs-ws3__cap">The rest</div>}
                        {info.names.map((nm, i) => (
                          <div key={i} className="rs-ws3__part">
                            <span className="rs-ws3__partname">{nm}</span>
                            <button className="rs-btn rs-ws3__mini" onClick={() => popOut(w.edgeId, i + 1)} title="Pull this part out so you can move, turn or resize only it">
                              Pop out
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
              </div>
            );
          })}
          {isScene && !members.length && <div className="rs-ws3__empty">Nothing is wired into this scene yet. On a 3D Object, use Set up in one step, then Put in a 3D Scene.</div>}
        </aside>
        <div className="rs-ws3__mid">
          <div className="rs-ws3__tools" role="toolbar" aria-label="Handles">
            {TOOLS.filter((t) => t.id !== 'pivot' || hasPivot).map((t) => (
              <button key={t.id} className="rs-btn" aria-pressed={tool === t.id} title={t.title} onClick={() => setTool(t.id)}>
                {t.label}
              </button>
            ))}
            {placeable && (tool === 'move' || tool === 'turn' || (tool === 'size' && canStretch)) && (
              <span className="rs-ws3__axes" role="group" aria-label="Only change one direction">
                {AXES.map((a) => (
                  <button key={a} className="rs-btn rs-ws3__axis" aria-pressed={axis === a} title={axis === a ? `Locked to ${a.toUpperCase()}. Tap to unlock.` : `Only ${tool === 'move' ? 'slide' : tool === 'turn' ? 'turn' : 'scale'} along ${a.toUpperCase()}. Tap again to unlock.`} onClick={() => setAxis(toggleLock(axis, a))}>
                    {a.toUpperCase()}
                  </button>
                ))}
              </span>
            )}
            {placeable && tool === 'pivot' && !!p && (
              <span className="rs-ws3__axes" role="group" aria-label="Pivot point">
                <button className="rs-btn" aria-pressed={pivotIsMiddle(p)} disabled={off.pivot} title="Rotate and scale around the middle of the object. It stays where it is." onClick={pivotMiddle}>Middle</button>
                {pickedNode && hasKnownBottom(pickedNode.type) && (
                  <button className="rs-btn" disabled={off.pivot} title="Rotate and scale around the lowest point, like standing on its feet. It stays where it is." onClick={() => void pivotBottom()}>Bottom</button>
                )}
                <button className="rs-btn" aria-pressed={!pivotIsMiddle(p)} title="Drag the ring in the picture to choose any point." onClick={() => setPivotNote("Drag the ring in the picture to choose any point.")}>Custom</button>
              </span>
            )}
            <button className="rs-btn rs-btn--icon" style={{ minWidth: 40 }} aria-label="How to use the handles" aria-expanded={showHelp} onClick={() => setShowHelp((s) => !s)}>
              <Icon name="help" size={16} />
            </button>
            <span className="rs-ws3__note">{showHelp ? 'Drag the picture to look around, pinch or use the mouse wheel to zoom, tap an object to pick it. Shift + drag slides. On a trackpad, two fingers look around. Drag a red, green or blue arrow to move along one direction, or a ring to rotate about one. X, Y, Z (or the buttons) lock Move, Rotate and Scale to one direction. In Scale, a coloured handle makes the object longer along its own direction. Alt + scroll pushes the object away or pulls it closer.' : note}</span>
          </div>
          <div className="rs-ws3__view" ref={view} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-testid="ws3-view">
            {url && <img className="rs-ws3__img" src={url} alt="The 3D scene, seen from your own view" draggable={false} />}
            {!url && !failed && <div className="rs-ws3__msg">Drawing the scene…</div>}
            {failed && !url && <div className="rs-ws3__msg">Nothing to draw yet. Wire a 3D Model into the scene.</div>}
            {placeable && pr && pr.visible && !!p && (
              <svg className={`rs-ws3__svg${activeId ? ' is-busy' : ''}`} aria-label={name ? `Handles on ${name}` : 'Handles'}>
                {axis && (tool === 'move' || tool === 'turn' || (tool === 'size' && canStretch)) && lens && (() => {
                  // Move and Rotate lock to the scene's axes; Scale stretches the object's own
                  const d = tool === 'size' ? (scaled[AXIS_INDEX[axis]]?.usable ? scaled[AXIS_INDEX[axis]].dir : null) : axisScreenDir(lens, pos, axis, box.w, box.h);
                  const reach = Math.hypot(box.w, box.h);
                  return d ? (
                    <g className="rs-ws3__axisline" data-axis={axis}>
                      <line className="rs-ws3__under" x1={cx - d[0] * reach} y1={cy - d[1] * reach} x2={cx + d[0] * reach} y2={cy + d[1] * reach} />
                      <line x1={cx - d[0] * reach} y1={cy - d[1] * reach} x2={cx + d[0] * reach} y2={cy + d[1] * reach} />
                      <text x={cx + d[0] * (R + 30)} y={cy + d[1] * (R + 30) + 4} textAnchor="middle">{axis.toUpperCase()}</text>
                    </g>
                  ) : (
                    <text className="rs-ws3__axislabel" x={cx} y={cy - R - 8} textAnchor="middle">{axis.toUpperCase()} points at you</text>
                  );
                })()}
                {tool === 'pivot' && p && !!lens && (() => {
                  const o = pivotOffset({ ...p, objectScale: size, pivotX: num('pivotX'), pivotY: num('pivotY'), pivotZ: num('pivotZ') }, rotationZYX(rot[0], rot[1], rot[2]));
                  const pm = o.some((v) => Math.abs(v) > 1e-4) ? projectPoint(lens, [pos[0] - o[0], pos[1] - o[1], pos[2] - o[2]]) : null;
                  return <PivotShape b={shape} mid={pm?.visible ? { x: pm.x * box.w, y: pm.y * box.h } : null} wired={off.pivot} />;
                })()}
                {tool === 'move' && !off.move && lens && <MoveShape b={shape} R={R} arrows={arrows} />}
                {tool === 'turn' && !off.turn && lens && <RotateShape b={shape} R={R} lens={lens} normals={gimbalNormals(rot)} lockLabel={axis ? axis.toUpperCase() : null} />}
                {tool === 'size' && !off.size && <ScaleShape b={shape} R={R} bounds={{ w: box.w, h: box.h }} axes={scaled} only={canStretch ? axis : null} wiredAxes={wiredAxes} />}
              </svg>
            )}
          </div>
        </div>
        <aside className="rs-ws3__insp" hidden={phone && !sheet} aria-label="Settings">
          <Inspector />
        </aside>
      </div>
    </div>
  );
}
