import { useEffect, useRef, useState, type RefObject } from 'react';
import { useApp, useEd } from '../store/context';
import { polyline, validPoints as valid, type Corners } from '../../engine/lib/path';

type Pt = [number, number];

/** The outline the node uses: straight segments (sharp) or a Catmull-Rom spline (smooth), as an SVG path. */
function outline(pts: Pt[], closed: boolean, corners: Corners, W: number, H: number): string {
  if (pts.length < 2) return '';
  const line = polyline(pts, closed, corners, 12);
  const d = line.map((p, i) => `${i ? 'L' : 'M'}${(p[0] * W).toFixed(1)} ${(p[1] * H).toFixed(1)}`).join('');
  return closed ? `${d}Z` : d;
}

/** Where a new point goes: before the first, after the last, or into the nearest segment, so the order stays natural while the shape grows. */
export function insertIndex(pts: Pt[], p: Pt, closed: boolean): number {
  const n = pts.length;
  if (n < 3) return n; // still being built: each tap adds to the end
  const segDist = (a: Pt, b: Pt) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
  };
  let best = n; // append
  let bd = Infinity;
  if (!closed) {
    bd = Math.hypot(p[0] - pts[n - 1][0], p[1] - pts[n - 1][1]);
    const dh = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
    if (dh < bd) { bd = dh; best = 0; }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const d = segDist(pts[i], pts[(i + 1) % n]);
    if (d < bd) { bd = d; best = i + 1; }
  }
  return best;
}

/**
 * Point editor for any node with a `points` json param (a list of [x, y] in 0..1 frame coordinates), detected by shape.
 * Optional params: `closed` (bool; a node without it is always a closed shape) and `corners` ('sharp' | 'smooth', default smooth).
 * Tap the picture to place points one by one (the first taps append in order), drag a point to move it, tap point 1 to close the loop,
 * Delete or the Remove button takes the selected point away.
 */
export function PointsOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed } = useApp();
  const raw = useEd((s) => s.graph.nodes.find((n) => n.id === nodeId)?.params.points);
  const hasClosed = useEd((s) => typeof s.graph.nodes.find((n) => n.id === nodeId)?.params.closed === 'boolean');
  const closedParam = useEd((s) => !!s.graph.nodes.find((n) => n.id === nodeId)?.params.closed);
  const corners = useEd((s) => (s.graph.nodes.find((n) => n.id === nodeId)?.params.corners === 'sharp' ? 'sharp' : 'smooth')) as Corners;
  const closed = hasClosed ? closedParam : true;
  const pts = valid(raw);
  const ptsRef = useRef(pts);
  ptsRef.current = pts;
  const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const read = () => {
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o) return;
      setRect((cur) => (cur && Math.abs(cur.l - (r.left - o.left)) < 0.5 && Math.abs(cur.t - (r.top - o.top)) < 0.5 && Math.abs(cur.w - r.width) < 0.5 && Math.abs(cur.h - r.height) < 0.5 ? cur : { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height }));
    };
    read();
    const id = setInterval(read, 120);
    return () => clearInterval(id);
  }, [stage]);

  const write = (next: Pt[]) => ed.setParam(nodeId, 'points', next.map((p) => [Number(p[0].toFixed(4)), Number(p[1].toFixed(4))]));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null && ptsRef.current.length > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        write(ptsRef.current.filter((_, i) => i !== sel));
        setSel(null);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, nodeId]);

  if (!rect) return <div ref={root} className="rs-pts" />;
  const norm = (cx: number, cy: number): Pt => {
    const r = stage.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (cx - r.left) / r.width)), Math.min(1, Math.max(0, (cy - r.top) / r.height))];
  };
  const drag = (i: number, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setSel(i);
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    ed.beginHold();
    const [x0, y0] = [e.clientX, e.clientY];
    let moved = false;
    const mv = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) moved = true;
      if (moved) write(ptsRef.current.map((p, k) => (k === i ? norm(ev.clientX, ev.clientY) : p)));
    };
    const up = () => {
      // a tap (no drag) on point 1 of an open shape joins its end back to the start
      if (!moved && i === 0 && hasClosed && !closed && ptsRef.current.length >= 3) ed.setParam(nodeId, 'closed', true);
      el.removeEventListener('pointermove', mv as EventListener);
      el.removeEventListener('pointerup', up);
      ed.endHold();
    };
    el.addEventListener('pointermove', mv as EventListener);
    el.addEventListener('pointerup', up);
  };
  const add = (e: React.PointerEvent) => {
    e.stopPropagation();
    const p = norm(e.clientX, e.clientY);
    const at = insertIndex(ptsRef.current, p, closed);
    const next = [...ptsRef.current];
    next.splice(at, 0, p);
    write(next);
    setSel(at);
  };
  const removeSel = () => {
    if (sel === null) return;
    write(ptsRef.current.filter((_, i) => i !== sel));
    setSel(null);
  };

  const d = outline(pts, closed, corners, rect.w, rect.h);
  const n = pts.length;
  const building = !closed || n < 3;
  const hint = n === 0
    ? 'Tap the picture to place points'
    : n < 3
      ? `Tap to add the next point (${n} of 3 or more)`
      : hasClosed && !closed
        ? 'Tap to add points · tap point 1 to close the loop'
        : 'Tap to add a point · drag a point to move it';

  return (
    <div ref={root} className="rs-pts">
      <svg className="rs-pts__svg" style={{ touchAction: 'none', left: rect.l, top: rect.t, width: rect.w, height: rect.h }} viewBox={`0 0 ${rect.w} ${rect.h}`}>
        <rect width={rect.w} height={rect.h} fill="transparent" onPointerDown={add} style={{ cursor: 'copy' }} />
        {closed && n >= 3 && <path d={d} fill="var(--giz)" opacity={0.12} pointerEvents="none" />}
        <path d={d} fill="none" stroke="var(--giz-shadow)" strokeWidth={3.5} pointerEvents="none" />
        <path d={d} fill="none" stroke="var(--giz)" strokeWidth={1.5} pointerEvents="none" />
        {building && !closed && hasClosed && n >= 3 && <circle cx={pts[0][0] * rect.w} cy={pts[0][1] * rect.h} r={15} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray="4 3" pointerEvents="none" />}
        {pts.map((p, i) => (
          <g key={i} transform={`translate(${p[0] * rect.w} ${p[1] * rect.h})`} onPointerDown={(e) => drag(i, e)} style={{ cursor: 'grab' }}>
            <circle r={9} fill={i === sel ? 'var(--giz)' : '#1b1b1b'} stroke={i === sel ? 'rgba(0,0,0,0.85)' : 'var(--giz)'} strokeWidth={1} />
            <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill={i === sel ? '#000' : 'var(--giz)'} pointerEvents="none">{i + 1}</text>
          </g>
        ))}
      </svg>
      <div className="rs-pts__hint rs-viewer__chip">{hint}</div>
      {n > 0 && (
        <div className="rs-pts__tools">
          {sel !== null && sel < n && <button className="rs-btn rs-btn--ghost" onClick={removeSel}>Remove point {sel + 1}</button>}
          <button className="rs-btn rs-btn--ghost" onClick={() => { write([]); setSel(null); }}>Start over</button>
        </div>
      )}
    </div>
  );
}
