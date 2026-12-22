import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { AnyNodeDef } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { drivenParams } from '../lib/xform3d';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { isCoarse } from './GizmoShapes';
import { keyedSettings, paramsWithKeys, writeHandlePatch } from './keyedHandles';
import { boxOf, capsOf, CORNER_SIGNS, cornersOf, deltaToImage, isDriven, isKind2D, movePatch, pivotPatch, SIDES, sideAllowed, sideCaps, sideCursor, sidePatch, sidePoint, sizePatch, textSize, toImage, toScreen, turnCw, turnDegrees, turnPatch, type Box, type Dims, type Kind2D, type Params, type Ranges, type ScreenRect, type Side, type V2 } from './box2d';

/** The invisible hit zone of a small handle, as a radius: 44 px across for a finger, 22 with a mouse. */
const hitR = (coarse: boolean) => (coarse ? 22 : 12);
/** How far the small round turning handle sits above the box: far enough on a touch screen that its 44 px hit zone clears the top corners'. */
const turnGap = (coarse: boolean) => (coarse ? 40 : 24);

/** A line shape has no top / bottom handles; everything else that can have side handles does (sideAllowed also checks the pivot, for the greying). */
const sideAllowedShape = (kind: Kind2D, p: Params, side: Side): boolean => !(kind === 'shape' && p.kind === 'line' && (side === 't' || side === 'b'));

/** The size of a Text node's words on the picture (image px), measured with the browser; null when that is not possible. */
function measureText(p: Params): V2 | null {
  if (typeof document === 'undefined') return null;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return null;
    const fs = Math.max(1, Number(p.fontSize) || 96);
    ctx.font = `${p.italic ? 'italic ' : ''}${Number(p.weight) || 700} ${fs}px ${String(p.font || 'sans-serif')}`;
    const lines = String(p.text ?? '').split('\n');
    const w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
    return { x: w, y: lines.length * (Number(p.lineHeight) || 1.2) * fs };
  } catch {
    return null;
  }
}

/**
 * Handles on the picture for a Transform, Shape or Text node (the maths is in box2d.ts): a box around the thing, a corner handle
 * to size it, a round handle above to turn it, a centre dot for the pivot (Transform only: the other two have no pivot setting),
 * and a drag inside the box to move it. A mouse or one finger. Every drag writes the node's normal settings and is ONE undo step.
 * A setting driven by a wire is shown greyed and does not drag (wires are the only connections).
 */
export function Handles2D({ nodeId, def, stage, width, height, frame, slop = 0 }: { nodeId: string; def: AnyNodeDef; stage: RefObject<HTMLDivElement | null>; width: number; height: number; frame?: { x: number; y: number; w: number; h: number }; /** A drag of the box starts only after this many screen px (a shorter one is left to the caller as a tap). */ slop?: number }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const edges = useEd((s) => s.level.edges);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<(ScreenRect & { l: number; t: number; bw: number; bh: number }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dims: Dims = useMemo(() => ({ w: width, h: height }), [width, height]);
  const kind: Kind2D | null = node && isKind2D(node.type) ? node.type : null;
  // where the node's own picture is on screen: all of the viewed one, or (a Draw layer of another shape) a `frame` of it
  const partRef = useRef(frame);
  partRef.current = frame;
  const stageRect = (): ScreenRect | null => {
    const r = stage.current?.getBoundingClientRect();
    const f = partRef.current;
    if (!r || !r.width || !r.height) return null;
    return f ? { left: r.left + f.x * r.width, top: r.top + f.y * r.height, width: f.w * r.width, height: f.h * r.height } : r;
  };

  // where the picture is on screen now, every frame: the viewer pans and zooms without telling anyone
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stageRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o) return;
      const next = { left: r.left, top: r.top, width: r.width, height: r.height, l: r.left - o.left, t: r.top - o.top, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const keyed = useMemo(() => keyedSettings(ed.level, nodeId, def), [ed, def, edges, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a keyed setting follows the play head: the box shows what the keys give now
  const seconds = useSyncExternalStore(
    (fn) => (keyed.size ? io.player.subscribe(fn) : () => {}),
    () => (keyed.size ? io.player.getState().seconds : 0),
  );
  const params = useMemo(() => paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock()), [ed, def, node?.params, keyed, seconds, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranges = def.params as unknown as Ranges;
  // a wire from a key node does not block the handle (a drag sets a key at the play head); any other wire does
  const driven = useMemo(() => drivenParams(def, edges.filter((e) => e.to.node === nodeId && !keyed.has(e.to.port)).map((e) => e.to.port)), [def, edges, nodeId, keyed]);
  const keyedHere = (names: readonly string[]) => names.some((n) => keyed.has(n));
  const measured = useMemo(() => (kind === 'text' ? measureText(params) : null), [kind, params.text, params.font, params.fontSize, params.weight, params.italic, params.lineHeight]); // eslint-disable-line react-hooks/exhaustive-deps

  // (an empty drawing has nothing to hold)
  const empty = kind === 'draw' && Array.isArray(params.items) && !params.items.length;
  if (!node || !kind || !rect || empty) return <div ref={root} className="rs-giz" />;

  const caps = capsOf(kind);
  const off = { move: isDriven(caps.move, driven), turn: isDriven(caps.turn, driven), size: isDriven(caps.size, driven), pivot: isDriven(caps.pivot, driven) };
  const box = boxOf(kind, params, dims, measured ?? textSize(params));
  const sp = (p: V2): V2 => {
    const s = toScreen(p, rect, dims);
    return { x: s.x - rect.left + rect.l, y: s.y - rect.top + rect.t };
  };
  const corners = cornersOf(box).map(sp);
  const poly = corners.map((c) => `${c.x},${c.y}`).join(' ');
  const canTurn = caps.turn.length > 0;
  const coarse = isCoarse();
  const TURN_GAP = turnGap(coarse);
  // the turning handle: above the middle of the top edge, in the box's own "up"
  const topMid = sp({ x: box.centre.x + turnCw({ x: 0, y: -box.hh }, box.ang).x, y: box.centre.y + turnCw({ x: 0, y: -box.hh }, box.ang).y });
  const up = turnCw({ x: 0, y: -1 }, box.ang);
  let turnFrom = topMid;
  let turnAt = { x: topMid.x + up.x * TURN_GAP, y: topMid.y + up.y * TURN_GAP };
  // too close to the edge of the viewer to reach with a finger: put the round handle below the box instead
  if (turnAt.x < 22 || turnAt.y < 22 || turnAt.x > rect.bw - 22 || turnAt.y > rect.bh - 22) {
    const botMid = sp({ x: box.centre.x - turnCw({ x: 0, y: -box.hh }, box.ang).x + 0, y: box.centre.y - turnCw({ x: 0, y: -box.hh }, box.ang).y });
    const alt = { x: botMid.x - up.x * TURN_GAP, y: botMid.y - up.y * TURN_GAP };
    if (alt.x >= 22 && alt.y >= 22 && alt.x <= rect.bw - 22 && alt.y <= rect.bh - 22) {
      turnFrom = botMid;
      turnAt = alt;
    } else {
      // the box fills the viewer: keep the handle on screen, just inside the edge
      turnAt = { x: Math.min(Math.max(turnAt.x, 24), rect.bw - 24), y: Math.min(Math.max(turnAt.y, 24), rect.bh - 24) };
    }
  }
  const pivotAt = box.pivot && caps.pivot.length ? sp(box.pivot) : null;
  // the side handles: the middle of each edge, hidden on an edge too short to carry one next to its corners (the corners win)
  const minEdge = coarse ? 72 : 48;
  const edgeLen = (a: number, b: number) => Math.hypot(corners[a].x - corners[b].x, corners[a].y - corners[b].y);
  const sideEdge: Record<Side, number> = { l: edgeLen(0, 3), r: edgeLen(1, 2), t: edgeLen(0, 1), b: edgeLen(3, 2) };
  const sideList = SIDES.filter((sd) => kind !== 'text' && kind !== 'draw' && sideAllowedShape(kind, params, sd) && sideEdge[sd] >= minEdge);
  const sideOff = (sd: Side) => isDriven(sideCaps(kind, sd), driven) || !sideAllowed(kind, params, sd, dims);

  const notes = [off.move && 'Moved', off.turn && canTurn && 'Turned', off.size && 'Sized'].filter(Boolean) as string[];
  const note = notes.length ? `${notes.join(' and ')} by a wire` : '';
  const keysNow = busy && keyedHere(busy === 'move' ? caps.move : busy === 'turn' ? caps.turn : busy === 'size' || busy.startsWith('side-') ? caps.size : caps.pivot);

  const live = (): { r: ScreenRect; start: Params; box: Box } | null => {
    const r = stageRect();
    const n = ed.state.level.nodes.find((x) => x.id === nodeId);
    if (!r || !n) return null;
    const start = paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock());
    return { r, start, box: boxOf(kind, start, dims, kind === 'text' ? (measureText(start) ?? textSize(start)) : null) };
  };
  const write = (patch: Record<string, unknown>, what: string) => {
    writeHandlePatch(ed, nodeId, patch, keyed, what);
  };
  /** Start of every drag: it is ours alone (the viewer does not pan), and all its edits are one undo step. */
  const begin = (e: ReactPointerEvent, what: string, onMove: (ev: PointerEvent, r: ScreenRect) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    setBusy(what);
    let going = what !== 'move' || !slop;
    trackPointer(e.nativeEvent, (ev) => {
      if (!(going ||= Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= slop)) return;
      const r = stageRect();
      if (r) onMove(ev, r);
    }, (_ev, cancelled) => {
      setBusy(null);
      ed.endHold(cancelled);
    });
  };
  const img = (ev: { clientX: number; clientY: number }, r: ScreenRect): V2 => toImage({ x: ev.clientX, y: ev.clientY }, r, dims);

  const startMove = (e: ReactPointerEvent) => {
    const L = live();
    if (!L || off.move) return;
    const grab = img(e, L.r);
    begin(e, 'move', (ev, r) => {
      const p = img(ev, r);
      write(movePatch(kind, L.start, { x: p.x - grab.x, y: p.y - grab.y }, dims, ranges), 'move');
    });
  };
  const startTurn = (e: ReactPointerEvent) => {
    const L = live();
    if (!L || off.turn || !canTurn) return;
    // turning is about the pivot (Transform) or the middle (Shape); both stay where they are on screen while turning
    const about = toScreen(L.box.pivot ?? L.box.centre, L.r, dims);
    let last = { x: e.clientX, y: e.clientY };
    let total = 0;
    begin(e, 'turn', (ev) => {
      const now = { x: ev.clientX, y: ev.clientY };
      total += turnDegrees(about, last, now);
      last = now;
      write(turnPatch(kind, L.start, total, ranges, L.box, dims), 'turn');
    });
  };
  const startSize = (e: ReactPointerEvent, corner: number) => {
    const L = live();
    if (!L || off.size) return;
    // the pointer may not be exactly on the corner: keep that gap, so the picture does not jump
    const c0 = cornersOf(L.box)[corner];
    const g = img(e, L.r);
    const gap = { x: c0.x - g.x, y: c0.y - g.y };
    begin(e, 'size', (ev, r) => {
      const p = img(ev, r);
      // corners keep the proportions; Shift (desktop) frees them (Transform stretches, Shape changes width and height on their own)
      write(sizePatch(kind, L.start, L.box, corner, { x: p.x + gap.x, y: p.y + gap.y }, kind === 'text' ? true : !ev.shiftKey, dims, ranges), 'size');
    });
  };
  const startSide = (e: ReactPointerEvent, side: Side) => {
    const L = live();
    if (!L || kind === 'text' || kind === 'draw' || isDriven(sideCaps(kind, side), driven) || !sideAllowed(kind, L.start, side, dims)) return;
    // keep the gap between the pointer and the middle of the edge, so the picture does not jump
    const c0 = sidePoint(L.box, side);
    const g = img(e, L.r);
    const gap = { x: c0.x - g.x, y: c0.y - g.y };
    begin(e, `side-${side}`, (ev, r) => {
      const p = img(ev, r);
      write(sidePatch(kind, L.start, L.box, side, { x: p.x + gap.x, y: p.y + gap.y }, dims, ranges), `side-${side}`);
    });
  };
  const startPivot = (e: ReactPointerEvent) => {
    const L = live();
    if (!L || off.pivot || !L.box.pivot) return;
    const g = img(e, L.r);
    const gap = { x: L.box.pivot.x - g.x, y: L.box.pivot.y - g.y };
    begin(e, 'pivot', (ev, r) => {
      const p = img(ev, r);
      write(pivotPatch(L.start, { x: p.x + gap.x, y: p.y + gap.y }, dims, ranges), 'pivot');
    });
  };

  const grey = (b: boolean) => (b ? ' is-wired' : '');
  // while one handle is dragged the others fade
  const dim = (what: string) => (busy && busy !== what ? ' is-dim' : '');
  return (
    <div ref={root} className={`rs-giz rs-b2d${busy ? ' is-busy' : ''}`} data-kind={kind} data-busy={busy ?? ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <polygon className={`rs-b2d__body rs-giz__h${grey(off.move)}`} points={poly} data-nodrag data-b2d="move" onPointerDown={startMove}>
          <title>{off.move ? 'Moved by a wire' : 'Drag to move'}</title>
        </polygon>
        <polygon className="rs-giz__line rs-giz__line--under" points={poly} pointerEvents="none" />
        <polygon className={`rs-giz__line rs-b2d__edge${grey(off.move && off.size)}`} points={poly} pointerEvents="none" />
        {canTurn && (
          <g pointerEvents="none" className={dim('turn')}>
            <line className="rs-giz__line rs-giz__line--under" x1={turnFrom.x} y1={turnFrom.y} x2={turnAt.x} y2={turnAt.y} />
            <line className={`rs-giz__line rs-b2d__stem${grey(off.turn)}`} x1={turnFrom.x} y1={turnFrom.y} x2={turnAt.x} y2={turnAt.y} />
          </g>
        )}
        {sideList.map((sd) => {
          const c = sp(sidePoint(box, sd));
          const w = sideOff(sd);
          return (
            <g key={sd} className={`rs-giz__h rs-b2d__side${grey(w)}${dim(`side-${sd}`)}`} data-nodrag data-b2d={`side-${sd}`} transform={`translate(${c.x} ${c.y})`} style={w ? undefined : { cursor: sideCursor(sd, box.ang) }} onPointerDown={(e) => startSide(e, sd)}>
              <title>{w ? (isDriven(sideCaps(kind, sd), driven) ? 'Stretched by a wire' : 'The centre point is on this side, so it cannot stretch') : kind === 'transform' ? 'Drag to stretch only this direction' : 'Drag to change only the ' + (sd === 'l' || sd === 'r' ? 'width' : 'height')}</title>
              <circle className="rs-giz__hit" r={hitR(coarse)} />
              <rect className="rs-giz__knob" x={-3} y={-3} width={6} height={6} transform={`rotate(${(box.ang * 180) / Math.PI})`} />
            </g>
          );
        })}
        {corners.map((c, i) => (
          <g key={i} className={`rs-giz__h rs-b2d__corner${grey(off.size)}${dim('size')}`} data-nodrag data-b2d={`size-${CORNER_SIGNS[i][0] > 0 ? 'r' : 'l'}${CORNER_SIGNS[i][1] > 0 ? 'b' : 't'}`} transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => startSize(e, i)}>
            <title>{off.size ? 'Sized by a wire' : 'Drag to make it bigger or smaller'}</title>
            <circle className="rs-giz__hit" r={hitR(coarse)} />
            <rect className="rs-giz__knob" x={-4} y={-4} width={8} height={8} />
          </g>
        ))}
        {canTurn && (
          <g className={`rs-giz__h rs-b2d__turn${grey(off.turn)}${dim('turn')}`} data-nodrag data-b2d="turn" transform={`translate(${turnAt.x} ${turnAt.y})`} onPointerDown={startTurn}>
            <title>{off.turn ? 'Turned by a wire' : 'Drag around to turn it'}</title>
            <circle className="rs-giz__hit" r={hitR(coarse)} />
            <circle className="rs-giz__knob" r={4.5} />
          </g>
        )}
        {pivotAt && (
          <g className={`rs-giz__h rs-b2d__pivot${grey(off.pivot)}${dim('pivot')}`} data-nodrag data-b2d="pivot" transform={`translate(${pivotAt.x} ${pivotAt.y})`} onPointerDown={startPivot}>
            <title>{off.pivot ? 'The centre point is set by a wire' : 'Drag the ring to change the point it turns and sizes around'}</title>
            <circle className="rs-giz__hit" r={hitR(coarse)} />
            <circle className="rs-giz__line rs-giz__line--under" r={6} />
            <circle className="rs-giz__line" r={6} />
            <path className="rs-giz__glyph rs-giz__glyph--under" d="M-11 0h22 M0 -11v22" />
            <path className="rs-giz__glyph" d="M-11 0h22 M0 -11v22" />
          </g>
        )}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          {(kind !== 'draw' || keysNow || note) && <div className="rs-giz__bar rs-viewer__chip">
            {kind !== 'draw' && <HelpButton text={`Drag the picture to move it. Drag a corner square to make it bigger or smaller${kind === 'text' ? '' : '. Drag a side square to stretch only that direction'}${canTurn ? '. Drag the small circle above it to turn it' : ''}${pivotAt ? '. Drag the ring in the middle to change the point it turns around' : ''}.`} />}
            {keysNow ? (
              <span className="rs-giz__note" role="status" style={{ color: 'var(--text)' }}>Sets a key at the play head</span>
            ) : note ? (
              <span className="rs-giz__note" role="status" style={{ color: 'var(--text)' }}>{note}</span>
            ) : null}
          </div>}
        </div>
      </InDock>
    </div>
  );
}

/**
 * "Move this": the selected picture has no Transform after it, so offer one. A real Transform node is added after the picture
 * and wired in (the editor's normal "add after the selected node"), as one undo step; its box then appears on the picture.
 */
export function MoveThisButton({ nodeId }: { nodeId: string }) {
  const { ed } = useApp();
  return (
    <InDock>
    <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
      <button
        className="rs-btn rs-b2d__movethis"
        data-testid="move-this"
        title="Adds a Transform node after this picture, so you can drag it around, turn it and make it bigger or smaller."
        onClick={() => {
          if (ed.state.selection.length === 1 && ed.state.selection[0] === nodeId) ed.addNodeAt('transform', { x: 0, y: 0 });
        }}
      >
        Move this
      </button>
    </div>
    </InDock>
  );
}
