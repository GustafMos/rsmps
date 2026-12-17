import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { readProjectorPoints, type ProjectorPointParam } from '../../engine/nodes/generate/projector-camera.node';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { clampPt, nudgeOf, nudgePt, roundPt, toFrame, TOUCH } from './warpHandles';
import { useProjectorPicks } from './projectorPicks';
import {
  boundsOf, edgeSegments, errorPx, fitOrbit, frameOf, markerAt, newPointId, orbitBy, panBy, pickOnModel, toScreen, worstPoint, zoomBy,
  SNAP_MOUSE, SNAP_TOUCH, type OrbitCam, type PickHit, type V3,
} from './projectorView';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

/**
 * Editor of a Projector Camera on the picture, two views (the node's View setting).
 * Pick: the picture is covered by the model's edges seen from a work camera of its own (drag turns, wheel or two fingers zoom, middle-drag or
 * two fingers slide); a tap on the model adds a point (to the nearest corner with Snap on, else the nearest spot on an edge) and stays in Pick.
 * Aim: the viewed picture stays; every point has a numbered cross to drag onto the real spot (arrow keys nudge by a picture pixel, Shift ten).
 * ONE undo step per drag. The work camera is not saved in the project.
 */
export function ProjectorCameraOverlay({ nodeId, stage, width, height }: { nodeId: string; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const picks = useProjectorPicks(nodeId);
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState<OrbitCam | null>(null);
  const [hover, setHover] = useState<PickHit | null>(null);

  const points = readProjectorPoints(params?.points);
  const view = params?.view === 'aim' ? 'aim' : 'pick';
  const snap = params?.snap !== false;
  const selId = String(params?.selected ?? '');
  const selIdx = points.findIndex((p) => p.id === selId);
  const live = useRef({ points, selIdx, cam, picks, snap, view });
  live.current = { points, selIdx, cam, picks, snap, view };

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

  // the work camera starts framing the whole model, and again when another model comes in
  const boundsKey = picks ? (boundsOf(picks.vertices.length ? picks.vertices : picks.edges) ?? null) : null;
  const fitKey = boundsKey ? [...boundsKey.min, ...boundsKey.max].map((n) => n.toFixed(3)).join(',') : '';
  useEffect(() => {
    if (!boundsKey || !live.current.picks) return;
    setCam(fitOrbit(boundsKey.min, boundsKey.max, width / Math.max(1, height)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const writePoints = (next: ProjectorPointParam[]) => ed.setParam(nodeId, 'points', next.map((p) => ({ id: p.id, p: p.p, a: p.a, on: p.on !== false })));
  const writeAim = (id: string, a: [number, number]) => writePoints(live.current.points.map((p) => (p.id === id ? { ...p, a: roundPt(clampPt(a)) } : p)));
  const select = (id: string) => ed.selectProjectorPoint(nodeId, id);

  /* ---------- Pick: draw ---------- */
  const worldMarkers = (c: OrbitCam, w: number, h: number) => live.current.points.map((p) => toScreen(c, p.p, w, h));
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !rect || view !== 'pick') return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(rect.w * dpr);
    cv.height = Math.round(rect.h * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(cv);
    const tok = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = tok('--bg-0', '#101010');
    g.fillRect(0, 0, rect.w, rect.h);
    if (!picks || !cam) return;
    const seg = edgeSegments(cam, picks.edges, rect.w, rect.h);
    g.strokeStyle = tok('--text-dim', '#aaa');
    g.lineWidth = 1.25;
    g.beginPath();
    for (let i = 0; i + 3 < seg.length; i += 4) { g.moveTo(seg[i], seg[i + 1]); g.lineTo(seg[i + 2], seg[i + 3]); }
    g.stroke();
    if (snap) {
      g.fillStyle = tok('--text', '#ddd');
      const v = picks.vertices;
      for (let i = 0; i + 2 < v.length; i += 3) {
        const s = toScreen(cam, [v[i], v[i + 1], v[i + 2]], rect.w, rect.h);
        if (s) g.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
      }
    }
    if (hover) {
      const s = toScreen(cam, hover.p, rect.w, rect.h);
      if (s) { g.strokeStyle = tok('--accent', '#4a8eff'); g.lineWidth = 2; g.beginPath(); g.arc(s.x, s.y, 9, 0, Math.PI * 2); g.stroke(); }
    }
    points.forEach((p, i) => {
      const s = toScreen(cam, p.p, rect.w, rect.h);
      if (!s) return;
      const on = p.id === selId;
      g.globalAlpha = p.on === false ? 0.45 : 1;
      g.fillStyle = on ? tok('--giz', '#fff') : '#1b1b1b';
      g.strokeStyle = on ? '#000' : tok('--giz', '#fff');
      g.lineWidth = 1;
      g.beginPath();
      g.arc(s.x, s.y, 10, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = on ? '#000' : tok('--giz', '#fff');
      g.font = `700 12px ${tok('--font-ui', 'sans-serif')}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), s.x, s.y + 0.5);
      g.globalAlpha = 1;
    });
  });

  /* ---------- Pick: pointers ---------- */
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef<{ moved: boolean; sx: number; sy: number; button: number; touch: boolean; dist: number } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = surface.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
  };
  const tap = (x: number, y: number, touch: boolean) => {
    const { picks: pk, cam: c, points: pts } = live.current;
    if (!pk || !c || !rect) return;
    const hit = markerAt(worldMarkers(c, rect.w, rect.h), x, y, touch ? 24 : 14);
    if (hit >= 0) { select(pts[hit].id); return; }
    const found = pickOnModel(c, pk, rect.w, rect.h, x, y, live.current.snap, touch ? SNAP_TOUCH : SNAP_MOUSE);
    if (!found) return;
    const p = found.p.map((n) => Number(n.toFixed(5))) as V3;
    const same = pts.find((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) < 1e-4);
    if (same) { select(same.id); return; }
    const id = newPointId(pts.map((q) => q.id));
    writePoints([...pts, { id, p, a: frameOf(pk.camera, p, pk.width, pk.height), on: true }]);
    select(id);
  };
  const down = (e: ReactPointerEvent) => {
    if (e.button === 2) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pair = [...ptrs.current.values()];
    gest.current = { moved: ptrs.current.size > 1, sx: e.clientX, sy: e.clientY, button: e.button, touch: e.pointerType !== 'mouse', dist: pair.length > 1 ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0 };
    if (ptrs.current.size > 1) setHover(null);
  };
  const move = (e: ReactPointerEvent) => {
    const g = gest.current;
    const prev = ptrs.current.get(e.pointerId);
    if (!rect) return;
    if (!prev || !g) {
      // a mouse over the model shows what a tap would pick
      if (e.pointerType === 'mouse' && live.current.picks && live.current.cam) {
        const l = local(e);
        setHover(pickOnModel(live.current.cam, live.current.picks, rect.w, rect.h, l.x, l.y, live.current.snap, SNAP_MOUSE));
      }
      return;
    }
    const cur = { x: e.clientX, y: e.clientY };
    const c = live.current.cam;
    if (!c) return;
    if (ptrs.current.size === 1) {
      if (!g.moved && Math.hypot(cur.x - g.sx, cur.y - g.sy) < 6) return;
      g.moved = true;
      setHover(null);
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      setCam(g.button === 1 || e.shiftKey ? panBy(c, dx, dy, rect.h) : orbitBy(c, dx, dy, rect.h));
      ptrs.current.set(e.pointerId, cur);
    } else if (ptrs.current.size === 2) {
      const before = [...ptrs.current.values()];
      ptrs.current.set(e.pointerId, cur);
      const after = [...ptrs.current.values()];
      const d0 = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y);
      const d1 = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y);
      const m0 = { x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2 };
      const m1 = { x: (after[0].x + after[1].x) / 2, y: (after[0].y + after[1].y) / 2 };
      let next = c;
      if (d0 > 8 && d1 > 8) next = zoomBy(next, d0 / d1);
      setCam(panBy(next, m1.x - m0.x, m1.y - m0.y, rect.h));
    }
  };
  const up = (e: ReactPointerEvent) => {
    const g = gest.current;
    const had = ptrs.current.delete(e.pointerId);
    if (!had || !g) return;
    if (ptrs.current.size === 0) {
      gest.current = null;
      if (!g.moved && g.button === 0 && e.type === 'pointerup') { const l = local(e); tap(l.x, l.y, g.touch); }
    }
  };
  // the wheel zooms the work camera (it must not zoom the viewer behind)
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const c = live.current.cam;
      if (c) setCam(zoomBy(c, Math.exp(e.deltaY * 0.0015)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  /* ---------- Aim: keys and drags ---------- */
  useEffect(() => {
    if (view !== 'aim') return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const by = nudgeOf(e.key, e.shiftKey, width, height);
      const { points: pts, selIdx: si } = live.current;
      if (!by || si < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      writeAim(pts[si].id, nudgePt(pts[si].a, by));
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, nodeId, width, height]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const startCross = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    select(id);
    const r0 = stage.current?.getBoundingClientRect();
    const p0 = live.current.points.find((p) => p.id === id);
    if (!r0 || !r0.width || !p0) return;
    const from = toFrame(e.clientX, e.clientY, r0);
    const gap: [number, number] = [p0.a[0] - from[0], p0.a[1] - from[1]];
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      writeAim(id, [p[0] + gap[0], p[1] + gap[1]]);
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  const worst = worstPoint(!!picks?.solved, picks?.rms ?? 0, (picks?.errors ?? []).map((v) => errorPx(v, picks?.width ?? 1920)));
  const usable = points.filter((p) => p.on !== false);
  const worstId = worst >= 0 ? usable[worst]?.id : undefined;
  const n = points.length;
  const hint = !picks && n === 0 ? 'Wire a 3D model into this node'
    : view === 'pick' ? (n === 0 ? 'Tap a corner of the model' : n < 4 ? 'Tap another corner of the model' : 'Now switch to Aim')
    : n === 0 ? 'No points yet: switch to Pick' : 'Drag each cross onto its real spot';
  const help = view === 'pick'
    ? 'Turn the model by dragging. Zoom with the wheel or two fingers. Tap a corner you can also find on the real object: it gets a number. Pick four or more, then switch to Aim.'
    : 'Drag each numbered cross onto the real spot it belongs to. Select a cross and press the arrow keys to nudge it by one pixel (Shift for ten). With six points or more the lens shift is found too.';
  const sp = (a: [number, number]) => ({ x: rect.l + a[0] * rect.w, y: rect.t + a[1] * rect.h });

  return (
    <div ref={root} className={`rs-giz rs-pjc${busy ? ' is-busy' : ''}`} data-kind="projector-camera" data-view={view} data-busy={busy ? '1' : ''}>
      {view === 'pick' && (
        <div ref={surface} className="rs-pjc__pick" data-nodrag data-pjc-pick style={{ left: rect.l, top: rect.t, width: rect.w, height: rect.h }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setHover(null)} onContextMenu={(e) => e.preventDefault()}>
          <canvas ref={canvas} className="rs-pjc__canvas" style={{ width: rect.w, height: rect.h }} />
        </div>
      )}
      {view === 'aim' && (
        <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
          {points.map((p, i) => ({ p, i })).sort((x, y) => Number(x.p.id === selId) - Number(y.p.id === selId)).map(({ p, i }) => {
            const c = sp(p.a);
            const on = p.id === selId;
            const bad = p.id === worstId;
            return (
              <g key={p.id} className="rs-giz__h rs-pjc__cross" data-nodrag data-point={p.id} data-selected={on ? '1' : '0'} data-worst={bad ? '1' : '0'} transform={`translate(${c.x} ${c.y})`} opacity={p.on === false ? 0.45 : 1} onPointerDown={(e) => startCross(e, p.id)}>
                <title>{`Point ${i + 1}: drag onto its real spot`}</title>
                <circle className="rs-giz__hit" r={TOUCH / 2} />
                {bad && <circle className="rs-pjc__worst" r={17} />}
                <path className="rs-pjc__arm rs-pjc__arm--under" d="M-12 0H12M0 -12V12" />
                <path className={`rs-pjc__arm${on ? ' is-sel' : ''}`} d="M-12 0H12M0 -12V12" />
                <text className={`rs-pjc__num${on ? ' is-sel' : ''}`} x={9} y={-9}>{i + 1}</text>
              </g>
            );
          })}
        </svg>
      )}
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip rs-pjc__bar">
            <div className="rs-pjc__switch" role="group" aria-label="View">
              {(['pick', 'aim'] as const).map((v) => (
                <button key={v} className={`rs-btn rs-pjc__sw${view === v ? ' is-on' : ''}`} data-pjc-view={v} aria-pressed={view === v} title={v === 'pick' ? 'Turn the model and tap corners on it' : 'Drag each cross onto its real spot'} onClick={() => ed.setProjectorView(nodeId, v)}>{v === 'pick' ? 'Pick' : 'Aim'}</button>
              ))}
            </div>
            <HelpButton text={help} />
            <span className="rs-giz__note rs-pjc__hint" role="status" data-pjc-hint>{hint}</span>
          </div>
        </div>
      </InDock>
    </div>
  );
}
