import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { defOf } from '../../engine/group';
import { offsetSourceOf, type OffsetSource } from '../../engine/lib/offset-setup';
import { sceneFraming } from '../../engine/lib/model-render';
import { RELIGHT_CAMERA } from '../../engine/lib/relight';
import { lampSpace, smokeLampCamera } from '../../engine/lib/smoke-depth/lamps';
import type { AnyNodeDef, CameraValue, ModelPart, ModelValue } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { drivenParams } from '../lib/xform3d';
import { useApp, useEd, usePlayer } from '../store/context';
import { isCoarse } from './GizmoShapes';
import { clampTo, depthFactorForDrag, depthFactorForWheel, dragDepth, dragMove, lensOf, projectPoint, roundTo, type Lens, type V3 } from './gizmoMath';
import { startDrag, writeDrag, type Drag } from './handleWrite';
import { keyClockOf } from '../lib/keying';
import { keyedSettings, paramsWithKeys } from './keyedHandles';
import { answersTooSlow, anythingMoves, coneEnds, depthWords, lampMoves, lightHost, partPlace, placeDot, SLOW_ANSWER_COUNT, whatMoves, type LampRef, type LightHost, type Moves } from './lightHandles';
import { effectiveCamera, useOrbitCam } from './orbitStore';
import { wiredNote } from './xformKeys';

/**
 * The lamps on the picture: a small sun in the lamp's colour for every 3D Light that lights the viewed Relight or 3D Scene
 * (lightHandles.ts says which). Tap one to select it; drag it to move it across the picture, drag the short upright handle beside it
 * (or wheel / pinch while dragging) to take it nearer or behind the subject. Spot, Area and Sun also have a ring at their Aim point.
 *
 * While playing, only what moves is asked for again (lightHandles.ts `whatMoves`), one question at a time; slow answers hide the handles
 * until paused. Pressing a handle that something moving decides pauses until it is let go.
 */

interface Rect { l: number; t: number; w: number; h: number; bw: number; bh: number }
type Part = 'lamp' | 'aim';
interface LampView {
  ref: LampRef;
  def: AnyNodeDef;
  params: Record<string, unknown>;
  keyed: Set<string>;
  offsets: Map<string, OffsetSource>;
  /** No drag can change it: a Motion or another node carries it, or a wire that takes no offset drives it. */
  locked: string | null;
  lockedAim: boolean;
  pos: V3;
  aim: V3;
  name: string;
}
/** What only the engine can say: the camera, the scene's models and where a carried lamp really is. */
interface World {
  sig: string;
  graph: unknown;
  sources: string;
  /** The time it was asked for. */
  seconds: number;
  camera: CameraValue;
  subject: V3;
  /** The scene's models, kept so that playback does not ask for them again. */
  parts: ModelPart[];
  carried: Record<string, { pos: V3; dir: V3; scale: number }>;
  vals: Record<string, Record<string, number>>;
  moves: Moves;
}

const num = (p: Record<string, unknown>, k: string) => Number(p[k]) || 0;
const cssColor = (c: unknown): string => {
  const v = Array.isArray(c) ? c : [1, 1, 1];
  return `rgb(${[0, 1, 2].map((i) => Math.round(clampTo(Number(v[i]) || 0, 0, 1) * 255)).join(' ')})`;
};

export function LightOverlay({ viewed, stage, width, height }: { viewed: string | null; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  // a JSON string, so the store only redraws this when the answer changes
  const hostKey = useEd((s) => {
    const prefix = s.path.length ? s.path.join('/') + '/' : '';
    const local = viewed && viewed.startsWith(prefix) && !viewed.slice(prefix.length).includes('/') ? viewed.slice(prefix.length) : null;
    return JSON.stringify(lightHost(s.level, io.registry, local, s.selection.length === 1 ? s.selection[0] : null));
  });
  const host = useMemo(() => JSON.parse(hostKey) as LightHost | null, [hostKey]);
  if (!host) return null;
  return <Lamps key={host.id} host={host} stage={stage} width={width} height={height} />;
}

function Lamps({ host, stage, width, height }: { host: LightHost; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  const edges = useEd((s) => s.level.edges);
  const nodes = useEd((s) => s.level.nodes);
  const graph = useEd((s) => s.graph);
  const path = useEd((s) => s.path);
  const selected = useEd((s) => (s.selection.length === 1 ? s.selection[0] : null));
  const playing = usePlayer((s) => s.playing);
  const [seconds, setSeconds] = useState(() => io.player.getState().seconds);
  useEffect(() => io.player.subscribe((s) => { if (!s.playing) setSeconds(s.seconds); }), [io]);
  const orbitCam = useOrbitCam();
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const worldRef = useRef<World | null>(null);
  const put = (w: World) => {
    worldRef.current = w;
    setWorld(w);
  };
  /** Questions to the engine still unanswered: the next one during playback waits for them. */
  const busy = useRef(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => { if (!playing) setSlow(false); }, [playing]);
  const [over, setOver] = useState<{ node: string; v: Record<string, number> } | null>(null);
  /** The handle being dragged, as `lamp id` + part. */
  const [dragging, setDragging] = useState<{ id: string; part: Part } | null>(null);
  /** The part of the selected lamp that the depth handle belongs to: the last one touched. */
  const [touched, setTouched] = useState<Part>('lamp');
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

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

  const base = host.lamps.flatMap((ref) => {
    const node = nodes.find((n) => n.id === ref.id);
    if (!node) return [];
    const def = defOf(io.registry, node)!;
    const keyed = keyedSettings(ed.level, ref.id, def);
    const wired = drivenParams(def, edges.filter((e) => e.to.node === ref.id && e.to.port !== 'motion' && e.to.port !== 'camera').map((e) => e.to.port));
    const offsets = new Map<string, OffsetSource>();
    for (const k of wired) {
      const src = keyed.has(k) ? null : offsetSourceOf(ed.level, ed.registry, ref.id, k);
      if (src) offsets.set(k, src);
    }
    return [{ ref, node, def, keyed, wired, offsets }];
  });
  const carried = host.lamps.filter((l) => l.via || l.motion);

  // The camera, the models it frames, the values behind wires and where carried lamps are. Not during a drag.
  const sources = base.flatMap((b) => [...b.offsets].map(([k, x]) => `${b.ref.id}.${k}=${x.edge.from.node}:${x.edge.from.port}:${x.index}`)).join('|');
  const sig = `${host.id}|${width}x${height}`;

  /**
   * Ask the engine at `seconds`. Without `prev`: everything, noting what changes with time. With it (playback): only what moves, and
   * the framing stays that of the paused models.
   */
  const ask = async (seconds: number, prev: World | null): Promise<World | null> => {
    const at = { seconds, item: ed.state.item };
    let varied = false;
    const evaluate = (node: string, port: string) =>
      io.evaluate(graph, path.length ? [...path, node].join('/') : node, { port, ...at, onVaries: (v) => { if (v) varied = true; } }).catch(() => null);
    /** Run `f` and say whether anything it asked for changes with time (one question at a time, so the flag is its own). */
    const watch = async <T,>(f: () => Promise<T>): Promise<[T, boolean]> => {
      varied = false;
      const out = await f();
      return [out, varied];
    };
    const node = ed.level.nodes.find((n) => n.id === host.id);
    if (!node) return null;
    const def = defOf(io.registry, node)!;
    const hostKeys = keyedSettings(ed.level, host.id, def);
    const p = paramsWithKeys(ed.level, host.id, def, hostKeys, keyClockOf(ed.state.graph.project, seconds));
    const camEdge = ed.level.edges.find((e) => e.to.node === host.id && e.to.port === 'camera');
    const usesCam = !!camEdge && (host.kind !== 'relight' || p.useCamera === true);
    let camera = prev?.camera ?? RELIGHT_CAMERA;
    let subject: V3 = prev?.subject ?? [0, 0, 0];
    let parts = prev?.parts ?? [];
    let wiredCam: CameraValue | null = null;
    let camVaries = false;
    if (!prev || prev.moves.camera) {
      if (usesCam) {
        const [v, varies] = await watch(() => evaluate(camEdge!.from.node, camEdge!.from.port));
        if (v && typeof v === 'object' && 'kind' in v && v.kind === 'camera') wiredCam = v as CameraValue;
        camVaries = varies;
      }
      if (host.kind === 'relight') {
        camera = wiredCam ?? RELIGHT_CAMERA;
        // as the node does: other lenses count as a normal one
        if (camera.projection !== 'orthographic' && camera.projection !== 'perspective') camera = { ...camera, projection: 'perspective' };
        subject = camera.target;
      } else if (host.kind === 'smoke') {
        // Depth Smoke and Depth Fire & Smoke: Relight's camera, walked round with Turn, Tilt and Zoom like the smoke's own
        const n = (k: string) => p[k] as number;
        camera = wiredCam ?? smokeLampCamera(lampSpace(Math.min(n('near'), n('far')), Math.max(n('near'), n('far')), n('relief'), null), n('turn'), n('tilt'), n('zoom'));
        if (camera.projection !== 'orthographic' && camera.projection !== 'perspective') camera = { ...camera, projection: 'perspective' };
        subject = camera.target;
      } else {
        if (!prev) {
          parts = [];
          for (const e of ed.level.edges.filter((x) => x.to.node === host.id && x.to.port === 'models')) {
            const m = (await evaluate(e.from.node, e.from.port)) as ModelValue | null;
            if (m?.kind === 'model') parts.push(...m.parts);
          }
        }
        const f = sceneFraming(p as never, parts, width, height);
        camera = wiredCam ?? f.camera;
        if (!prev) subject = [0, 1, 2].map((i) => (f.min[i] + f.max[i]) / 2) as V3;
      }
    }
    const moved: World['carried'] = { ...prev?.carried };
    const carriedVaries = new Set<string>();
    for (const l of carried) {
      if (prev && !prev.moves.carried.includes(l.id)) continue;
      const [both, varies] = await watch(async () => {
        const own = (await evaluate(l.id, 'model')) as ModelValue | null;
        return [own, l.via ? ((await evaluate(l.feed.from.node, l.feed.from.port)) as ModelValue | null) : own] as const;
      });
      if (varies) carriedVaries.add(l.id);
      const [own, fed] = both;
      const mine = own?.parts.find((q) => q.light)?.light;
      const key = JSON.stringify(mine);
      const part = fed?.parts.find((q) => q.light && JSON.stringify(q.light) === key);
      if (part?.light) moved[l.id] = partPlace(part.matrix, part.light);
      else delete moved[l.id];
    }
    const vals: World['vals'] = { ...prev?.vals };
    const valueVaries = new Set<string>();
    for (const b of base) {
      if (prev && !prev.moves.vals.includes(b.ref.id)) continue;
      delete vals[b.ref.id];
      for (const [k, x] of b.offsets) {
        const [v, varies] = await watch(() => evaluate(x.edge.from.node, x.edge.from.port));
        if (varies) valueVaries.add(b.ref.id);
        const n = x.kind === 'vector' ? (Array.isArray(v) ? (v[x.index] as unknown) : null) : v;
        if (typeof n === 'number' && Number.isFinite(n)) (vals[b.ref.id] ??= {})[k] = n;
      }
    }
    const moves = prev?.moves ?? whatMoves({
      wiredCamera: usesCam,
      cameraVaries: camVaries,
      hostKeyed: hostKeys.size > 0,
      lamps: base.map((b) => ({ id: b.ref.id, keyed: b.keyed.size > 0, valueVaries: valueVaries.has(b.ref.id), carriedVaries: carriedVaries.has(b.ref.id) })),
    });
    return { sig, graph, sources, seconds, camera, subject, parts, carried: moved, vals, moves };
  };
  const askRef = useRef(ask);
  askRef.current = ask;
  const tracked = async (seconds: number, prev: World | null) => {
    busy.current++;
    try {
      return await askRef.current(seconds, prev);
    } finally {
      busy.current--;
    }
  };

  useEffect(() => {
    if (stopDrag.current) return;
    const w = worldRef.current;
    // playing with nothing edited: the paused answers stand, and the loop below refreshes what moves
    if (io.player.getState().playing && w && w.sig === sig && w.graph === graph && w.sources === sources) return;
    let dead = false;
    void tracked(io.player.getState().seconds, null).then((next) => { if (next && !dead) put(next); });
    return () => { dead = true; };
    // the clock stands still while playing on purpose: the loop below asks for what moves
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, graph, seconds, playing, sources, dragging === null]);

  const live = playing && !slow && !!world && world.sig === sig && anythingMoves(world.moves);
  useEffect(() => {
    if (!live) return;
    let dead = false;
    let raf = 0;
    let asked = NaN;
    const times: number[] = [];
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const st = io.player.getState();
      const prev = worldRef.current;
      if (!st.playing || busy.current || stopDrag.current || st.seconds === asked || !prev) return;
      asked = st.seconds;
      const t0 = performance.now();
      void tracked(asked, prev).then((next) => {
        if (dead || !next || !io.player.getState().playing) return;
        times.push(performance.now() - t0);
        if (times.length > SLOW_ANSWER_COUNT) times.shift();
        if (answersTooSlow(times)) setSlow(true);
        else put(next);
      });
    };
    tick();
    return () => { dead = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, sig, graph]);

  const lensFor = (w: World) => lensOf(host.kind !== 'relight' ? effectiveCamera(w.camera, orbitCam) : w.camera, width, height);
  const lens: Lens | null = useMemo(
    () => (world && world.sig === sig ? lensFor(world) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, sig, host.kind, orbitCam, width, height],
  );

  // wheel while a handle is held: nearer / farther, caught before the viewer's own zoom
  const wheelRef = useRef<((f: number) => void) | null>(null);
  useEffect(() => {
    const box = root.current?.parentElement;
    if (!box) return;
    const wheel = (e: WheelEvent) => {
      if (!wheelRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      wheelRef.current(depthFactorForWheel(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY));
    };
    box.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => box.removeEventListener('wheel', wheel, { capture: true });
  }, []);

  // a thumbnail-sized picture (a phone with the Inspector up) has no room for handles: they would only cover it
  if (!lens || !rect || !world || (slow && playing) || Math.min(rect.w, rect.h) < 90) return <div ref={root} className="rs-giz rs-lights" />;

  const viewOf = (b: (typeof base)[number], w: World, at: number | null): LampView => {
    const id = b.ref.id;
    const shown = paramsWithKeys(ed.level, id, b.def, b.keyed, at === null ? ed.keyClock() : keyClockOf(ed.state.graph.project, at));
    const params = { ...shown, ...(w.vals[id] ?? {}), ...(over?.node === id ? over.v : {}) };
    const real = w.carried[id];
    const pos: V3 = real ? real.pos : [num(params, 'posX'), num(params, 'posY'), num(params, 'posZ')];
    let aim: V3 = [num(params, 'aimX'), num(params, 'aimY'), num(params, 'aimZ')];
    if (real) {
      const reach = Math.hypot(aim[0] - num(params, 'posX'), aim[1] - num(params, 'posY'), aim[2] - num(params, 'posZ')) * real.scale;
      aim = [0, 1, 2].map((i) => pos[i] + real.dir[i] * reach) as V3;
    }
    const stuck = (keys: string[]) => keys.some((k) => b.wired.has(k) && !b.keyed.has(k) && !(b.offsets.has(k) && k in (w.vals[id] ?? {})));
    const node = nodes.find((n) => n.id === id)!;
    const via = b.ref.via ? nodes.find((n) => n.id === b.ref.via) : null;
    const name = node.label || 'Light';
    const locked = via
      ? `Moved by ${via.label || io.registry.get(via.type)?.title || 'another node'}: drag it there, or wire the Light straight in.`
      : b.ref.motion
        ? 'Moved by its Motion wire: take that wire off to drag it.'
        : stuck(['posX', 'posY', 'posZ']) ? wiredNote(false) : null;
    return { ref: b.ref, def: b.def, params, keyed: b.keyed, offsets: b.offsets, locked, lockedAim: !!b.ref.via || b.ref.motion || stuck(['aimX', 'aimY', 'aimZ']), pos, aim, name };
  };
  // keyed settings at the time the shown camera was asked for, so the two agree while playing
  const views: LampView[] = base.map((b) => viewOf(b, world, playing ? world.seconds : null));

  const coarse = isCoarse();
  const hitR = coarse ? 22 : 13;

  const frameOf = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  /** Press on a dot, ring or depth handle: select the lamp, then move it (one undo step; a press that does not move changes nothing). */
  const begin = (e: React.PointerEvent, v: LampView, part: Part, how: 'plane' | 'depth') => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    // a press let go of while its paused moment is still being asked for
    if (stopDrag.current) return;
    const id = v.ref.id;
    if (selected !== id) ed.select([id]);
    setTouched(part);
    const note = part === 'aim' ? (v.lockedAim ? v.locked ?? wiredNote(false) : null) : v.locked;
    if (note) {
      ed.toast(note, 'info');
      return;
    }
    const keys = part === 'aim' ? ['aimX', 'aimY', 'aimZ'] : ['posX', 'posY', 'posZ'];
    let start = part === 'aim' ? v.aim : v.pos;
    let lns = lens;
    let params = v.params;
    // something moving decides where this handle is: stop there first, and drag with that moment's camera
    const hold = io.player.getState().playing && lampMoves(world.moves, id);
    let ready = !hold;
    const box = root.current!.parentElement!;
    const win = box.ownerDocument.defaultView ?? window;
    const [x0, y0] = [e.clientX, e.clientY];
    let drag: Drag | null = null;
    let cur: V3 = start;
    // where the move in the picture plane counts from
    let from: V3 = start;
    // a dot waiting at the edge comes to the finger; else it keeps its offset from it
    const grabAt = () => {
      const shown = projectPoint(lns, start);
      const offEdge = placeDot(lns, start, { l: rect.l, t: rect.t, w: rect.w, h: rect.h }, rect.bw, rect.bh).off;
      return offEdge && shown.visible ? { x: shown.x, y: shown.y } : frameOf({ clientX: x0, clientY: y0 });
    };
    let grab = grabAt();
    let dy0 = y0;
    let last = { x: x0, y: y0 };
    const write = (p: V3) => {
      if (!drag) return;
      cur = p;
      const patch = Object.fromEntries(keys.map((k, i) => {
        const def = (v.def.params as Record<string, { min?: number; max?: number }>)[k];
        return [k, roundTo(clampTo(p[i], def.min ?? -Infinity, def.max ?? Infinity), 3)];
      }));
      writeDrag(ed, id, v.def, drag, patch, `light:${id}:${part}`);
      setOver({ node: id, v: patch });
    };
    const startMoving = () => {
      if (drag) return;
      ed.beginHold();
      drag = startDrag(ed, id, params, v.keyed, new Set(v.offsets.keys()));
      setDragging({ id, part });
    };
    const rebase = () => {
      from = cur;
      grab = frameOf({ clientX: last.x, clientY: last.y });
      dy0 = last.y;
    };
    const deeper = (factor: number) => {
      if (!ready) return;
      startMoving();
      write(dragDepth(lns, cur, factor));
      rebase();
    };
    wheelRef.current = deeper;
    // a second finger while the first holds a lamp: pinch = nearer / farther (and it must not pan the picture)
    const fingers = new Map<number, { x: number; y: number }>([[e.pointerId, { x: x0, y: y0 }]]);
    let pinch: number | null = null;
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const down2 = (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse' || fingers.size > 1) return;
      ev.stopPropagation();
      ev.preventDefault();
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      pinch = spread();
    };
    const move2 = (ev: PointerEvent) => {
      if (!fingers.has(ev.pointerId)) return;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (ev.pointerId === e.pointerId) last = { x: ev.clientX, y: ev.clientY };
      const d = spread();
      // fingers apart = closer (larger), together = farther
      if (pinch && d > 8 && Math.abs(d - pinch) > 1) {
        deeper(pinch / d);
        pinch = d;
      }
    };
    const up2 = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId || !fingers.delete(ev.pointerId)) return;
      pinch = null;
      rebase();
    };
    win.addEventListener('pointerdown', down2, true);
    win.addEventListener('pointermove', move2, true);
    win.addEventListener('pointerup', up2, true);
    win.addEventListener('pointercancel', up2, true);
    /** Move to where the finger is (`last`). */
    let past = false;
    const follow = () => {
      startMoving();
      if (how === 'depth') write(dragDepth(lns, from, depthFactorForDrag(last.y - dy0)));
      else {
        const p = dragMove(lns, from, grab, frameOf({ clientX: last.x, clientY: last.y }));
        if (p) write(p);
      }
    };
    let gone = false;
    const settle = (cancelled: boolean) => {
      if (gone) return;
      gone = true;
      stopDrag.current = null;
      if (drag) ed.endHold(cancelled);
      setOver(null);
      setDragging(null);
      // it was playing until the press: go on
      if (hold) io.player.play();
    };
    /** Let go before the paused moment was known: the move still happens once it is. */
    let released = false;
    const finish = (cancelled: boolean) => {
      win.removeEventListener('pointerdown', down2, true);
      win.removeEventListener('pointermove', move2, true);
      win.removeEventListener('pointerup', up2, true);
      win.removeEventListener('pointercancel', up2, true);
      wheelRef.current = null;
      if (!ready && !cancelled && past) released = true;
      else settle(cancelled);
    };
    const cancel = trackPointer(
      e.nativeEvent,
      (ev) => {
        last = { x: ev.clientX, y: ev.clientY };
        if (pinch !== null) return;
        if (!past && Math.hypot(ev.clientX - x0, ev.clientY - y0) < (ev.pointerType === 'mouse' ? 3 : 8)) return;
        past = true;
        if (ready) follow();
      },
      (_ev, cancelled) => finish(cancelled),
    );
    stopDrag.current = () => { cancel(); finish(true); settle(true); };

    if (hold) {
      io.player.pause();
      void tracked(io.player.getState().seconds, null).then((w) => {
        if (gone) return;
        if (!w) return settle(true);
        put(w);
        const b = base.find((x) => x.ref.id === id)!;
        const now = viewOf(b, w, w.seconds);
        lns = lensFor(w);
        params = now.params;
        start = cur = from = part === 'aim' ? now.aim : now.pos;
        grab = grabAt();
        ready = true;
        if (past) follow();
        if (released) settle(false);
      });
    }
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const frame = { l: rect.l, t: rect.t, w: rect.w, h: rect.h };
  const px = (p: V3) => {
    const q = projectPoint(lens, p);
    return q.visible ? { x: rect.l + q.x * rect.w, y: rect.t + q.y * rect.h } : null;
  };
  // the selected lamp is drawn last, so it is on top
  const ordered = [...views].sort((a, b) => Number(a.ref.id === selected) - Number(b.ref.id === selected));

  const line = (x1: number, y1: number, x2: number, y2: number, cls = '') => (
    <>
      <line className={`rs-giz__line rs-giz__line--under${cls.includes('dash') ? ' rs-giz__line--dash' : ''}`} x1={x1} y1={y1} x2={x2} y2={y2} />
      <line className={`rs-giz__line ${cls}`} x1={x1} y1={y1} x2={x2} y2={y2} />
    </>
  );

  return (
    <div ref={root} className={`rs-giz rs-lights${dragging ? ' is-busy' : ''}`}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        {ordered.map((v) => {
          const id = v.ref.id;
          const sel = id === selected;
          const kind = String(v.params.kind);
          const aimed = kind === 'spot' || kind === 'area' || kind === 'sun';
          const at = placeDot(lens, v.pos, frame, rect.bw, rect.bh);
          const ring = sel && aimed ? placeDot(lens, v.aim, frame, rect.bw, rect.bh) : null;
          const cone = sel && kind === 'spot' ? coneEnds(lens, v.pos, v.aim, num(v.params, 'cone')) : null;
          const from = px(v.pos);
          const color = cssColor(v.params.color);
          const r = sel ? 7 : 4.5;
          const rays = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const a = (i * Math.PI) / 4;
            return `M${(Math.cos(a) * (r + 3)).toFixed(1)} ${(Math.sin(a) * (r + 3)).toFixed(1)}L${(Math.cos(a) * (r + (sel ? 8 : 6))).toFixed(1)} ${(Math.sin(a) * (r + (sel ? 8 : 6))).toFixed(1)}`;
          }).join('');
          // the depth handle stands beside the part last touched, on whichever side has room
          const on = sel && touched === 'aim' && ring ? ring : at;
          const depthOk = sel && !(on === ring ? v.lockedAim : v.locked);
          const gap = coarse ? 40 : 28;
          const side = on.x + gap + hitR > rect.bw ? -gap : gap;
          const hy = clampTo(on.y, 26, Math.max(26, rect.bh - 26));
          const moving = dragging?.id === id;
          const words = moving ? depthWords(lens, dragging.part === 'aim' ? v.aim : v.pos, world.subject) : null;
          const label = dragging?.part === 'aim' && ring ? ring : at;
          return (
            <g key={id} data-light={id} data-selected={sel ? 'yes' : undefined} data-off={at.off ? 'yes' : undefined}>
              {cone && from && cone.map((c, i) => {
                const to = px(c);
                return to ? <g key={i} pointerEvents="none">{line(from.x, from.y, to.x, to.y, 'rs-giz__line--soft')}</g> : null;
              })}
              {ring && (
                <>
                  <g pointerEvents="none">{line(at.x, at.y, ring.x, ring.y, 'rs-giz__line--dash')}</g>
                  <g className={`rs-giz__h${v.lockedAim ? ' is-wired' : ''}`} data-nodrag data-nomenu data-giz="aim" transform={`translate(${ring.x} ${ring.y})`} onPointerDown={(e) => begin(e, v, 'aim', 'plane')} onDoubleClick={stop}>
                    <title>{`Aim of ${v.name}: drag to point it`}</title>
                    <circle className="rs-giz__hit" r={hitR} />
                    <circle className="rs-giz__line rs-giz__line--under" r={8} />
                    <circle className="rs-giz__line" r={8} />
                    <circle className="rs-giz__dot" r={2} />
                  </g>
                </>
              )}
              <g className={`rs-giz__h rs-giz__h--move${v.locked ? ' is-wired' : ''}`} data-nodrag data-nomenu data-giz="lamp" transform={`translate(${at.x} ${at.y})`} onPointerDown={(e) => begin(e, v, 'lamp', 'plane')} onDoubleClick={stop}>
                <title>{v.locked ?? `${v.name}: drag to move it`}</title>
                <circle className="rs-giz__hit" r={hitR} />
                {at.off && <path className="rs-giz__head" d="M0 -5L7 0L0 5Z" transform={`rotate(${(at.angle * 180) / Math.PI}) translate(${r + 8} 0)`} />}
                <path className="rs-giz__glyph rs-giz__glyph--under" d={rays} />
                <path className="rs-giz__glyph" d={rays} />
                <circle className="rs-lights__under" r={r + 1} />
                <circle className="rs-lights__core" r={r} fill={color} />
                {sel && (
                  <>
                    <circle className="rs-giz__line rs-giz__line--under" r={r + 2} />
                    <circle className="rs-giz__line" r={r + 2} />
                  </>
                )}
              </g>
              {depthOk && (
                <g className="rs-giz__h rs-lights__depth" data-nodrag data-nomenu data-giz="depth" transform={`translate(${on.x + side} ${hy})`} onPointerDown={(e) => begin(e, v, on === ring ? 'aim' : 'lamp', 'depth')} onDoubleClick={stop}>
                  <title>Drag up to take it farther (behind the subject), down to bring it nearer</title>
                  <rect className="rs-giz__hit" x={-hitR} y={-24} width={hitR * 2} height={48} />
                  <path className="rs-giz__glyph rs-giz__glyph--under" d="M0 -18V18M-5 -12L0 -19L5 -12M-5 12L0 19L5 12" />
                  <path className="rs-giz__glyph" d="M0 -18V18M-5 -12L0 -19L5 -12M-5 12L0 19L5 12" />
                </g>
              )}
              {words && (
                <text className="rs-giz__label rs-lights__label" x={clampTo(label.x, 64, Math.max(64, rect.bw - 64))} y={label.y > 44 ? label.y - 26 : label.y + 36} textAnchor="middle">{words}</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
