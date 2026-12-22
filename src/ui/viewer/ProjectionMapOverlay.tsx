import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { duplicateSurface, newSurface, outlineOf, readSurfaces, surfaceAt, type Surface } from '../../engine/lib/projection-map';
import { meshFor, meshLines, UNIT_QUAD, type Pt } from '../../engine/lib/warp';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { cornersOf, movedSurface, snapPoint } from './projectionHandles';
import { clampPt, meshHitSize, nudgeOf, nudgePt, roundPt, toFrame, TOUCH } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

/**
 * The surfaces of a Projection Map on the picture: every surface shows its outline and number; tap one to select it (a setting of the node,
 * no undo step). The selected one has its corner handles (quad) or mesh points (mesh), dragged like Corner Pin / Mesh Warp: ONE undo step
 * per drag, arrow keys nudge (Shift = 10 pixels). Dragging inside the selected surface moves all of it. A dragged corner snaps to another
 * surface's corner or the frame edge within 8 screen pixels (Alt switches it off on a mouse). The tool row adds, duplicates, deletes and resets.
 */
export function ProjectionMapOverlay({ nodeId, stage, width, height }: { nodeId: string; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [handle, setHandle] = useState(0);
  const [busy, setBusy] = useState(false);

  const list = readSurfaces(params?.surfaces);
  const selId = String(params?.selected ?? '');
  const found = list.findIndex((s) => s.id === selId);
  const selIdx = found >= 0 ? found : -1;
  const sel = selIdx >= 0 ? list[selIdx] : null;
  const live = useRef({ list, selIdx });
  live.current = { list, selIdx };

  // a node with surfaces always has one being edited (the top one at first): written quietly, so the handles show at once
  useEffect(() => {
    if (found < 0 && list.length) ed.selectSurface(nodeId, list[list.length - 1].id);
  }, [found, list.length, nodeId, ed]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const write = (next: Surface[]) => ed.setParam(nodeId, 'surfaces', next);
  const replace = (i: number, s: Surface) => write(live.current.list.map((x, k) => (k === i ? s : x)));
  const pointCount = (s: Surface) => (s.kind === 'quad' ? 4 : s.cols * s.rows);
  const pointAt = (s: Surface, i: number): Pt => (s.kind === 'quad' ? s.corners[i] : (meshFor(s.mesh, s.cols, s.rows)[Math.floor(i / s.cols)][i % s.cols] as Pt));
  /** The surface with handle `i` moved to `p` (rounded, kept near the picture). */
  const withPoint = (s: Surface, i: number, p: Pt): Surface => {
    const q = roundPt(clampPt(p));
    if (s.kind === 'quad') return { ...s, corners: s.corners.map((c, k) => (k === i ? q : c)) };
    return { ...s, mesh: meshFor(s.mesh, s.cols, s.rows).map((row, r) => row.map((c, k) => (r * s.cols + k === i ? q : c))) };
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const by = nudgeOf(e.key, e.shiftKey, width, height);
      const { list: l, selIdx: si } = live.current;
      if (!by || si < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const s = l[si];
      const h = Math.min(handle, pointCount(s) - 1);
      ed.beginHold();
      replace(si, withPoint(s, h, nudgePt(pointAt(s, h), by)));
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, nodeId, width, height]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const sp = (p: Pt) => ({ x: rect.l + p[0] * rect.w, y: rect.t + p[1] * rect.h });
  const poly = (pts: Pt[]) => `${pts.map((c, i) => `${i ? 'L' : 'M'}${sp(c).x.toFixed(1)} ${sp(c).y.toFixed(1)}`).join('')}Z`;

  const startHandle = (e: ReactPointerEvent, i: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    setHandle(i);
    const si = live.current.selIdx;
    const r0 = stage.current?.getBoundingClientRect();
    if (si < 0 || !r0 || !r0.width) return;
    const from = toFrame(e.clientX, e.clientY, r0);
    const at = pointAt(live.current.list[si], i);
    const gap: Pt = [at[0] - from[0], at[1] - from[1]];
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      let q: Pt = [p[0] + gap[0], p[1] + gap[1]];
      const touch = ev.pointerType !== 'mouse';
      if (touch || !ev.altKey) {
        const others = live.current.list.flatMap((s, k) => (k === live.current.selIdx ? [] : cornersOf(s)));
        q = snapPoint(q, others, r.width, r.height);
      }
      replace(live.current.selIdx, withPoint(live.current.list[live.current.selIdx], i, q));
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  /** Pointer down inside a surface: select it; when it was the selected one, dragging moves all of it. */
  const startSurface = (e: ReactPointerEvent, i: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const r0 = stage.current?.getBoundingClientRect();
    if (!r0 || !r0.width) return;
    // overlapping surfaces: the one drawn on top at this point wins
    const from = toFrame(e.clientX, e.clientY, r0);
    const top = surfaceAt(live.current.list, from);
    const hit = live.current.selIdx === i ? i : top >= 0 ? top : i;
    const s = live.current.list[hit];
    ed.selectSurface(nodeId, s.id);
    if (live.current.selIdx !== hit) { e.preventDefault(); return; }
    e.preventDefault();
    const base = s;
    let started = false;
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      const dx = p[0] - from[0];
      const dy = p[1] - from[1];
      if (!started) {
        if (Math.hypot(dx * r.width, dy * r.height) < 3) return;
        started = true;
        ed.beginHold();
        setBusy(true);
      }
      replace(live.current.selIdx, movedSurface(base, dx, dy));
    }, (_ev, cancelled) => {
      if (!started) return;
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  const add = () => {
    const n = newSurface(live.current.list);
    if (live.current.list.length >= 32) return;
    ed.beginHold();
    write([...live.current.list, n]);
    ed.endHold();
    ed.selectSurface(nodeId, n.id);
  };
  const duplicate = () => {
    if (!sel || list.length >= 32) return;
    const n = duplicateSurface(sel, list);
    write([...list.slice(0, selIdx + 1), n, ...list.slice(selIdx + 1)]);
    ed.selectSurface(nodeId, n.id);
  };
  const remove = () => {
    if (!sel) return;
    const next = list.filter((_, k) => k !== selIdx);
    write(next);
    ed.selectSurface(nodeId, next.length ? next[Math.min(selIdx, next.length - 1)].id : '');
  };
  const reset = () => {
    if (!sel) return;
    replace(selIdx, { ...sel, corners: UNIT_QUAD.map((p) => [...p] as Pt), mesh: [] });
    setHandle(0);
  };

  let handles: { p: Pt; label: string | null }[] = [];
  let meshPath = '';
  let hit = TOUCH;
  if (sel) {
    if (sel.kind === 'quad') handles = sel.corners.map((p, i) => ({ p, label: String(i + 1) }));
    else {
      const m = meshFor(sel.mesh, sel.cols, sel.rows);
      handles = m.flat().map((p) => ({ p: p as Pt, label: null }));
      hit = meshHitSize(m, rect.w, rect.h);
      const segs = meshLines(m, true, 4);
      const d: string[] = [];
      for (let i = 0; i < segs.length; i += 4) {
        const a = sp([segs[i], segs[i + 1]]);
        const b = sp([segs[i + 2], segs[i + 3]]);
        d.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
      }
      meshPath = d.join('');
    }
  }
  const activeHandle = sel ? Math.min(handle, handles.length - 1) : 0;
  const help = 'Tap a surface to select it. Drag its numbered corners onto the real surface, or drag inside it to move all of it. Corners snap to other corners and the frame edge (hold Alt to switch that off). With a corner selected the arrow keys nudge it by one pixel (Shift for ten). + Surface adds another.';

  return (
    <div ref={root} className={`rs-giz rs-warp rs-pmap${busy ? ' is-busy' : ''}`} data-kind="projection-map" data-busy={busy ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        {list.map((s, i) => {
          if (!s.on) return null;
          const o = outlineOf(s);
          const c = o.reduce<Pt>((a, p) => [a[0] + p[0] / o.length, a[1] + p[1] / o.length], [0, 0]);
          const on = i === selIdx;
          const mid = sp(c);
          return (
            <g key={s.id} className="rs-pmap__surface" data-surface={s.id} data-selected={on ? '1' : '0'}>
              <path className="rs-pmap__hit" d={poly(o)} data-nodrag onPointerDown={(e) => startSurface(e, i)} />
              <path className="rs-giz__line rs-giz__line--under" d={poly(o)} pointerEvents="none" />
              <path className="rs-giz__line" d={poly(o)} pointerEvents="none" style={on ? undefined : { strokeWidth: 1.25, opacity: 0.7 }} />
              <text className="rs-giz__label" x={mid.x} y={mid.y + 4} textAnchor="middle" fontSize={on ? 16 : 13}>{i + 1}</text>
            </g>
          );
        })}
        {meshPath && <path className="rs-giz__line" d={meshPath} pointerEvents="none" style={{ strokeWidth: 1 }} />}
        {handles.map((h, i) => {
          const c = sp(h.p);
          const on = i === activeHandle;
          return (
            <g key={i} className="rs-giz__h" data-nodrag data-warp={i} data-selected={on ? '1' : '0'} transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => startHandle(e, i)}>
              <title>{h.label ? `Corner ${h.label}: drag to move` : 'Drag to move'}</title>
              <circle className="rs-giz__hit" r={hit / 2} />
              {h.label ? (
                <>
                  <circle className={`rs-giz__knob rs-giz__knob--point${on ? ' is-sel' : ''}`} r={9} />
                  <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill={on ? '#111' : '#fff'} pointerEvents="none">{h.label}</text>
                </>
              ) : (
                <circle className={`rs-giz__knob rs-giz__knob--point${on ? ' is-sel' : ''}`} r={on ? 5.5 : 4.5} />
              )}
            </g>
          );
        })}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <HelpButton text={help} />
            <button className="rs-btn rs-btn--ghost" data-testid="pmap-add" title="Add a surface in the middle of the picture." onClick={add}>+ Surface</button>
            <button className="rs-btn rs-btn--ghost" data-testid="pmap-duplicate" disabled={!sel} title="Copy the selected surface." onClick={duplicate}>Duplicate</button>
            <button className="rs-btn rs-btn--ghost" data-testid="pmap-delete" disabled={!sel} title="Remove the selected surface." onClick={remove}>Delete</button>
            <button className="rs-btn rs-btn--ghost" data-testid="pmap-reset" disabled={!sel} title="Put the selected surface back over the whole picture." onClick={reset}>Reset</button>
          </div>
        </div>
      </InDock>
    </div>
  );
}
