import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { dragPoint, editSlot, parsePoints, pointAt, setPoint, totalOf, type Point } from '../../engine/lib/subject-points';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { isCoarse } from './GizmoShapes';
import { InDock } from './toolDock';

/**
 * Subject Points on the picture: a round handle where the current picture's subject is. A tap or a drag anywhere on the picture sets
 * it, for the picture the node is at now (also when Index is wired: the wired value is asked of the engine). One undo step per drag.
 * A second finger (pinch to zoom) takes the drag back.
 */
export function SubjectOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const wire = useEd((s) => s.level.edges.find((e) => e.to.node === nodeId && e.to.port === 'index'));
  const graph = useEd((s) => s.graph);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number; bw: number; bh: number } | null>(null);
  /** The wired Index as last read. */
  const [wired, setWired] = useState(0);
  const wiredRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const holding = useRef(false);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const from = wire ? `${wire.from.node}|${wire.from.port}` : '';
  const ask = async (): Promise<number> => {
    if (!wire) return Number(ed.level.nodes.find((n) => n.id === nodeId)?.params.index ?? 0);
    const v = await io
      .evaluate(ed.state.graph, ed.fullId(wire.from.node), { port: wire.from.port, seconds: io.player.getState().seconds, item: ed.state.item })
      .catch(() => null);
    if (typeof v === 'number' && Number.isFinite(v)) {
      wiredRef.current = v;
      setWired(v);
    }
    return wiredRef.current;
  };
  const askRef = useRef(ask);
  askRef.current = ask;
  // follow a wired Index as time goes by, one question at a time (never during a drag: it stays on its picture)
  useEffect(() => {
    if (!from) return;
    let asking = false;
    let again = false;
    let seen = NaN;
    const run = () => {
      if (asking || holding.current) {
        again = asking;
        return;
      }
      asking = true;
      void askRef.current().finally(() => {
        asking = false;
        if (again) {
          again = false;
          run();
        }
      });
    };
    run();
    const off = io.player.subscribe((s) => {
      if (s.seconds === seen) return;
      seen = s.seconds;
      run();
    });
    return off;
  }, [from, graph, io]);

  if (!node || !rect) return <div ref={root} className="rs-giz" />;

  const text = String(node.params.points ?? '');
  const count = Number(node.params.count ?? 0);
  const list = parsePoints(text);
  const index = wire ? wired : Number(node.params.index ?? 0);
  const slot = editSlot(list, index, count);
  const set = !!list[slot];
  const [x, y] = pointAt(list, slot);
  const at = { x: rect.l + x * rect.w, y: rect.t + y * rect.h };
  const hit = isCoarse() ? 22 : 13;

  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (holding.current) return;
    holding.current = true;
    setBusy(true);
    const playing = io.player.getState().playing;
    if (playing) io.player.pause();
    ed.beginHold();
    const screen = () => stage.current!.getBoundingClientRect();
    let target: { slot: number; grab: { x: number; y: number } } | null = null;
    let last = { x: e.clientX, y: e.clientY };
    let moved = false;
    let over: boolean | null = null;
    const write = (p: Point) => {
      const now = String(ed.level.nodes.find((n) => n.id === nodeId)?.params.points ?? '');
      const next = setPoint(now, target!.slot, p);
      if (next !== now) ed.setParams(nodeId, { points: next }, `subject:${nodeId}`);
    };
    const settle = () => {
      if (over === null || !target) return;
      holding.current = false;
      ed.endHold(over);
      setBusy(false);
      if (playing) io.player.play();
    };
    trackPointer(
      e.nativeEvent,
      (ev) => {
        last = { x: ev.clientX, y: ev.clientY };
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < (ev.pointerType === 'mouse' ? 2 : 6)) return;
        moved = true;
        if (target) write(dragPoint(last, screen(), target.grab));
      },
      (_ev, cancelled) => {
        over = cancelled;
        settle();
      },
    );
    const start = (i: number) => {
      const now = parsePoints(ed.level.nodes.find((n) => n.id === nodeId)?.params.points);
      const s = editSlot(now, i, count);
      const [px, py] = pointAt(now, s);
      const r = screen();
      const off = { x: r.left + px * r.width - e.clientX, y: r.top + py * r.height - e.clientY };
      const onHandle = Math.hypot(off.x, off.y) <= hit;
      target = { slot: s, grab: onHandle ? off : { x: 0, y: 0 } };
      if (over) return;
      // a tap elsewhere puts it there; on the handle only a drag moves it (a tap keeps what it shows, and sets it if it was not set)
      if (!onHandle || moved) write(dragPoint(last, r, target.grab));
      else if (!now[s]) write([px, py]);
    };
    // the picture may have been playing: ask which one it stopped on first
    if (wire && playing) void askRef.current().then((i) => { start(i); settle(); });
    else {
      start(index);
      settle();
    }
  };

  const total = Math.max(totalOf(list, count), slot + 1);
  return (
    <div ref={root} className={`rs-giz rs-subject${busy ? ' is-busy' : ''}`}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <rect
          className="rs-subject__area"
          data-draw
          data-nomenu
          data-testid="subject-area"
          x={rect.l}
          y={rect.t}
          width={rect.w}
          height={rect.h}
          onPointerDown={down}
          onDoubleClick={(e) => e.stopPropagation()}
        />
        <g className="rs-giz__h" data-draw data-nomenu data-testid="subject-handle" data-set={set ? 'yes' : 'no'} transform={`translate(${at.x} ${at.y})`} onPointerDown={down} onDoubleClick={(e) => e.stopPropagation()}>
          <title>{set ? 'Drag to move the subject point' : 'Not set yet: tap the subject'}</title>
          <circle className="rs-giz__hit" r={hit} />
          <circle className={`rs-giz__line rs-giz__line--under${set ? '' : ' rs-giz__line--dash'}`} r={10} />
          <circle className={`rs-giz__line${set ? '' : ' rs-giz__line--dash'}`} r={10} />
          <circle className="rs-giz__knob" r={2.5} />
        </g>
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <span className="rs-giz__note" role="status" data-testid="subject-label">
              Picture {slot + 1} of {total}
              {set ? '' : ': tap the subject'}
            </span>
          </div>
        </div>
      </InDock>
    </div>
  );
}
