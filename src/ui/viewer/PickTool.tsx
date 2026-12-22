/**
 * The Move tool of the Draw node. With nothing picked it is the box around the whole drawing (Handles2D); a tap on a stroke or a
 * shape picks it, and it gets a box of its own whose changes are baked into its points. The maths is in drawLogic.ts.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { setParam } from '../../engine/graph';
import type { Item, Matrix } from '../../engine/lib/drawing/model';
import type { AnyNodeDef } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { boxOf, CORNER_SIGNS, cornersOf, toScreen, turnCw, turnDegrees, type Box, type ScreenRect, type V2 } from './box2d';
import { around, compose, drawMatrix, hitItem, invert, readDrawing, transformPicked } from './drawLogic';
import type { Frame } from './DrawTools';
import { isCoarse } from './GizmoShapes';
import { Handles2D } from './Handles2D';
import { keyedSettings, paramsWithKeys } from './keyedHandles';

/** A pointer that moves less than this (screen px) is a tap. */
const TAP = 6;

interface Props {
  nodeId: string;
  def: AnyNodeDef;
  stage: RefObject<HTMLDivElement | null>;
  frame: Frame;
  picked: string[];
  setPicked: (ids: string[]) => void;
  /** Set while a drag runs: Escape undoes it. */
  cancel: RefObject<(() => boolean) | null>;
}

export function MoveTool({ nodeId, def, stage, frame, picked, setPicked, cancel }: Props) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const edges = useEd((s) => s.level.edges);
  const keyed = useMemo(() => keyedSettings(ed.level, nodeId, def), [ed, def, edges, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const seconds = useSyncExternalStore(
    (fn) => (keyed.size ? io.player.subscribe(fn) : () => {}),
    () => (keyed.size ? io.player.getState().seconds : 0),
  );
  const params = useMemo(() => paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock()), [ed, def, node?.params, keyed, seconds, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef({ params, picked, frame });
  latest.current = { params, picked, frame };
  const unwatch = useRef<() => void>(() => undefined);
  useEffect(
    () => () => {
      unwatch.current();
      cancel.current?.();
      cancel.current = null;
    },
    [cancel],
  );

  /** The frame's place on the screen right now. */
  const screen = (): ScreenRect | null => {
    const r = stage.current?.getBoundingClientRect();
    const f = latest.current.frame;
    return r && r.width ? { left: r.left + f.x * r.width, top: r.top + f.y * r.height, width: f.w * r.width, height: f.h * r.height } : null;
  };

  const hit = (x: number, y: number, pointerType: string): string | null => {
    const r = screen();
    const { params, frame } = latest.current;
    const m = drawMatrix(params, frame.fw, frame.fh);
    const back = invert(m);
    if (!r || !back || x < r.left || y < r.top || x > r.left + r.width || y > r.top + r.height) return null;
    const fx = ((x - r.left) / r.width) * frame.fw;
    const fy = ((y - r.top) / r.height) * frame.fh;
    const perUnit = Math.hypot(m[0], m[1]) * (r.width / frame.fw);
    const at = ed.state.level.nodes.find((n) => n.id === nodeId);
    return hitItem(readDrawing(at?.params.items), back[0] * fx + back[2] * fy + back[4], back[1] * fx + back[3] * fy + back[5], (pointerType === 'touch' ? 12 : 6) / perUnit);
  };

  // every press is watched: one that stays put is a tap, whatever else (the box, the viewer's pan) also had it
  const watch = (e: ReactPointerEvent) => {
    const on = (e.target as Element).closest<HTMLElement>('[data-b2d]')?.dataset.b2d;
    if (e.button !== 0 || (on && on !== 'move')) return;
    unwatch.current();
    const win = (e.target as Element).ownerDocument.defaultView ?? window;
    const id = e.pointerId;
    const x = e.clientX;
    const y = e.clientY;
    let far = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId === id && Math.hypot(ev.clientX - x, ev.clientY - y) >= TAP) far = true;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      if (far || ev.type !== 'pointerup') return;
      const found = hit(x, y, ev.pointerType);
      const now = latest.current.picked;
      if (found) setPicked(!ev.shiftKey ? [found] : now.includes(found) ? now.filter((i) => i !== found) : [...now, found]);
      // (a tap inside the picked box that finds nothing, such as the middle of an outline, keeps it)
      else if (!ev.shiftKey && !(on && now.length)) setPicked([]);
    };
    // a second finger: it is a pinch
    const second = (ev: PointerEvent) => ev.pointerId !== id && stop();
    const stop = () => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', up);
      win.removeEventListener('pointerdown', second);
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', up);
    win.addEventListener('pointerdown', second);
    unwatch.current = stop;
  };

  return (
    <div className="rs-draw__pick" data-nomenu onPointerDownCapture={watch}>
      {picked.length ? (
        <PickedBox nodeId={nodeId} params={params} items={readDrawing(node?.params.items)} picked={picked} screen={screen} frame={frame} cancel={cancel} />
      ) : (
        <Handles2D nodeId={nodeId} def={def} stage={stage} width={frame.fw} height={frame.fh} frame={frame} slop={TAP} />
      )}
    </div>
  );
}

interface BoxProps {
  nodeId: string;
  params: Record<string, unknown>;
  items: Item[];
  picked: string[];
  screen: () => ScreenRect | null;
  frame: Frame;
  cancel: RefObject<(() => boolean) | null>;
}

/** One box around the picked strokes: drag inside to move, a corner to size, the circle to turn. */
function PickedBox({ nodeId, params, items, picked, screen, frame, cancel }: BoxProps) {
  const { ed } = useApp();
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ l: number; t: number; w: number; bw: number; bh: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [turned, setTurned] = useState<Box | null>(null); // while turning: the box from before, turned along
  const dims = { w: frame.fw, h: frame.fh };
  const chosen = useMemo(() => items.filter((i) => picked.includes(i.id)), [items, picked.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // where the picture is on screen now, every frame: the viewer pans and zooms without telling anyone
  const place = useRef(screen);
  place.current = screen;
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = place.current();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!rect || !chosen.length) return <div ref={root} className="rs-giz" />;
  const coarse = isCoarse();
  const box = turned ?? boxOf('draw', { ...params, items: chosen }, dims);
  // a dot or a flat line still gets a box with room to drag inside it
  const k = rect.w / frame.fw;
  const least = (coarse ? 30 : 14) / k;
  const shown = { ...box, hw: Math.max(box.hw + 4 / k, least), hh: Math.max(box.hh + 4 / k, least) };
  const sp = (p: V2): V2 => ({ x: rect.l + p.x * k, y: rect.t + p.y * k });
  const corners = cornersOf(shown).map(sp);
  const poly = corners.map((c) => `${c.x},${c.y}`).join(' ');
  // the round handle: above the box, else below it, else kept inside the viewer
  const gap = coarse ? 40 : 24;
  const up = turnCw({ x: 0, y: -1 }, shown.ang);
  const mid = sp(shown.centre);
  const edge = (s: number) => ({ x: mid.x + up.x * shown.hh * k * s, y: mid.y + up.y * shown.hh * k * s });
  const knob = (s: number) => ({ x: edge(s).x + up.x * gap * s, y: edge(s).y + up.y * gap * s });
  const inside = (p: V2) => p.x >= 22 && p.y >= 22 && p.x <= rect.bw - 22 && p.y <= rect.bh - 22;
  const side = inside(knob(1)) || !inside(knob(-1)) ? 1 : -1;
  const turnFrom = edge(side);
  const turnAt = { x: Math.min(Math.max(knob(side).x, 24), rect.bw - 24), y: Math.min(Math.max(knob(side).y, 24), rect.bh - 24) };

  const begin = (e: ReactPointerEvent, what: 'move' | 'size' | 'turn') => {
    const r = screen();
    const m = drawMatrix(params, frame.fw, frame.fh);
    const back = invert(m);
    if ((e.button !== 0 && e.pointerType === 'mouse') || !r || !back || cancel.current) return;
    e.stopPropagation();
    e.preventDefault();
    const start = items;
    const ids = new Set(picked);
    const from = boxOf('draw', { ...params, items: chosen }, dims);
    const c = from.centre; // frame px
    const about = toScreen(c, r, dims);
    const grab = { x: e.clientX, y: e.clientY };
    let last = grab;
    let total = 0;
    let going = false;
    const slop = what === 'move' ? TAP : 2;
    ed.beginHold();
    setBusy(what);
    const done = (cancelled: boolean) => {
      cancel.current = null;
      setBusy(null);
      setTurned(null);
      ed.endHold(cancelled);
    };
    const stop = trackPointer(
      e.nativeEvent,
      (ev) => {
        const now = { x: ev.clientX, y: ev.clientY };
        if (what === 'turn') total += turnDegrees(about, last, now);
        last = now;
        if (!(going ||= Math.hypot(now.x - grab.x, now.y - grab.y) >= slop)) return;
        const at = screen() ?? r;
        const perPx = frame.fw / at.width;
        let g: Matrix;
        if (what === 'move') g = around(0, 0, 1, 0, (now.x - grab.x) * perPx, (now.y - grab.y) * (frame.fh / at.height));
        else if (what === 'size') {
          const a = toScreen(c, at, dims);
          g = around(c.x, c.y, Math.max(0.05, Math.hypot(now.x - a.x, now.y - a.y) / Math.max(1, Math.hypot(grab.x - a.x, grab.y - a.y))), 0);
        } else {
          g = around(c.x, c.y, 1, total);
          setTurned({ ...from, ang: from.ang + (total * Math.PI) / 180 });
        }
        ed.commitLevel(setParam(ed.level, nodeId, 'items', transformPicked(start, ids, compose(back, compose(g, m)))), 'draw-pick:drag');
      },
      (_ev, cancelled) => done(cancelled),
    );
    cancel.current = () => {
      stop();
      done(true);
      return true;
    };
  };

  const dim = (what: string) => (busy && busy !== what ? ' is-dim' : '');
  const radius = coarse ? 22 : 12;
  return (
    <div ref={root} className={`rs-giz rs-b2d${busy ? ' is-busy' : ''}`} data-kind="pick" data-busy={busy ?? ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <polygon className="rs-b2d__body rs-giz__h" points={poly} data-nodrag data-b2d="move" onPointerDown={(e) => begin(e, 'move')}>
          <title>Drag to move; tap another stroke to pick it instead</title>
        </polygon>
        <polygon className="rs-giz__line rs-giz__line--under" points={poly} pointerEvents="none" />
        <polygon className="rs-giz__line rs-b2d__edge" points={poly} pointerEvents="none" />
        <g pointerEvents="none" className={dim('turn')}>
          <line className="rs-giz__line rs-giz__line--under" x1={turnFrom.x} y1={turnFrom.y} x2={turnAt.x} y2={turnAt.y} />
          <line className="rs-giz__line rs-b2d__stem" x1={turnFrom.x} y1={turnFrom.y} x2={turnAt.x} y2={turnAt.y} />
        </g>
        {corners.map((p, i) => (
          <g key={i} className={`rs-giz__h rs-b2d__corner${dim('size')}`} data-nodrag data-b2d={`size-${CORNER_SIGNS[i][0] > 0 ? 'r' : 'l'}${CORNER_SIGNS[i][1] > 0 ? 'b' : 't'}`} transform={`translate(${p.x} ${p.y})`} onPointerDown={(e) => begin(e, 'size')}>
            <title>Drag to make it bigger or smaller</title>
            <circle className="rs-giz__hit" r={radius} />
            <rect className="rs-giz__knob" x={-4} y={-4} width={8} height={8} />
          </g>
        ))}
        <g className={`rs-giz__h rs-b2d__turn${dim('turn')}`} data-nodrag data-b2d="turn" transform={`translate(${turnAt.x} ${turnAt.y})`} onPointerDown={(e) => begin(e, 'turn')}>
          <title>Drag around to turn it</title>
          <circle className="rs-giz__hit" r={radius} />
          <circle className="rs-giz__knob" r={4.5} />
        </g>
      </svg>
    </div>
  );
}
