import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AnyNodeDef } from '../../engine/types';
import { sculptKey, sculptLive } from '../../engine/nodes/mesh3d/sculpt-3d.node';
import { DAB_SPACING, rayHit, validStrokes, type Stroke, type V3 } from '../../engine/lib/sculpt';
import { orbitStore, setOrbitCam } from './orbitStore';
import { orbitBy } from './orbitView';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { lensOf, rayAt, screenRadius } from './gizmoMath';
import { invertAffine, mulDir, mulPoint } from './modelerPick';

/**
 * Sculpting on the picture of a Sculpt 3D node. One finger / mouse / pen drags the brush over the clay; every move writes the growing
 * stroke into the node's `strokes` param (one undo step per stroke: an open hold), and the node replays only the new dabs. The surface
 * point under the finger comes from a ray through the SAME camera the node drew its picture with (`sculptLive`).
 * Move view: one finger (or a right-drag) turns the clay around instead (View turn / View tilt). Two fingers always zoom and pan the
 * picture (viewerTouch.ts), which cancels a stroke that has just begun.
 */

const round = (n: number, d = 4) => Number(n.toFixed(d));
const BRUSH_LABELS: [string, string][] = [
  ['draw', 'Draw (raise)'], ['clay', 'Clay (build up)'], ['inflate', 'Inflate (puff up)'], ['grab', 'Grab (drag a piece)'],
  ['smooth', 'Smooth'], ['flatten', 'Flatten'], ['pinch', 'Pinch (crease)'], ['dig', 'Dig (lower)'],
];

interface Rect { l: number; t: number; w: number; h: number; bw: number; bh: number }

export function SculptOverlay({ nodeId, def, stage }: { nodeId: string; def: AnyNodeDef; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const path = useEd((s) => s.path);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [mode, setMode] = useState<'sculpt' | 'view'>('sculpt');
  const [cursor, setCursor] = useState<{ x: number; y: number; r: number; down: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const params = (() => {
    const out: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(def.params as Record<string, { default: unknown }>)) out[k] = node?.params[k] ?? p.default;
    return out;
  })();
  const live = useRef({ params, mode, rect });
  live.current = { params, mode, rect };
  const strokes = validStrokes(params.strokes);

  // where the picture is on screen right now (the viewer pans and zooms without telling anyone)
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof Rect)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const liveKey = sculptKey(path, nodeId);

  /** The surface under a screen point: scene-space hit point, how far from the eye, and the radius of the brush there in px. */
  const pick = (clientX: number, clientY: number) => {
    const L = sculptLive.get(liveKey);
    const box = stage.current?.getBoundingClientRect();
    if (!L || !box || !box.width) return null;
    const lens = lensOf(L.camera, L.width, L.height);
    const ray = rayAt(lens, (clientX - box.left) / box.width, (clientY - box.top) / box.height);
    if (!ray) return null;
    let best: { p: V3; d: number } | null = null;
    for (const part of L.parts) {
      const inv = invertAffine(part.matrix);
      if (!inv) continue;
      const ro = mulPoint(inv, ray.ro);
      const rd = mulDir(inv, ray.rd);
      const h = rayHit(part.mesh.positions, part.mesh.indices, ro, rd);
      if (!h) continue;
      const w = mulPoint(part.matrix, h.p);
      const d = Math.hypot(w[0] - ray.ro[0], w[1] - ray.ro[1], w[2] - ray.ro[2]);
      if (!best || d < best.d) best = { p: w, d };
    }
    const R = Number(live.current.params.size) * L.space.diag;
    return { L, lens, ray, hit: best, box, R };
  };

  const ringAt = (clientX: number, clientY: number, down: boolean) => {
    const pk = pick(clientX, clientY);
    const o = root.current?.getBoundingClientRect();
    if (!pk || !pk.hit || !o) { setCursor(null); return pk; }
    const px = screenRadius(pk.lens, pk.hit.p, pk.R) * Math.min(pk.box.width, pk.box.height);
    setCursor({ x: clientX - o.left, y: clientY - o.top, r: Math.max(4, px), down });
    return pk;
  };

  const writeStrokes = (list: Stroke[], key: string) => ed.setParams(nodeId, { strokes: list }, key);

  /* ------------------------------ a stroke ------------------------------ */

  const startSculpt = (e: React.PointerEvent) => {
    const prm = live.current.params;
    const base = validStrokes(prm.strokes);
    const brush = String(prm.brush) as Stroke['b'];
    const key = `sculpt:${Date.now()}`;
    const invert = e.shiftKey;
    let st: Stroke | null = null;
    let pending: { x: number; y: number } | null = { x: e.clientX, y: e.clientY };
    let last: { x: number; y: number } | null = null;
    let grabPlane: { p0: V3; n: V3 } | null = null;
    let raf = 0;
    let lastWrite = 0;
    ed.beginHold();
    setBusy(true);

    const newStroke = (pk: NonNullable<ReturnType<typeof pick>>): Stroke | null => {
      if (!pk.hit) return null;
      const v = pk.lens.fwd;
      const p = pk.hit.p;
      const s: Stroke = {
        b: brush,
        r: round(Number(prm.size), 4),
        s: round(Number(prm.strength), 3),
        m: prm.mirror === 'x' || prm.mirror === 'z' ? prm.mirror : 'off',
        f: prm.falloff === 'hard' ? 'hard' : 'soft',
        i: invert ? 1 : 0,
        p: [round(p[0]), round(p[1]), round(p[2])],
        v: [round(v[0], 3), round(v[1], 3), round(v[2], 3)],
      };
      if (brush === 'grab') grabPlane = { p0: p, n: v };
      return s;
    };

    const addAt = (cx: number, cy: number, force: boolean) => {
      const pk = ringAt(cx, cy, true);
      if (!pk) return;
      if (!st) { st = newStroke(pk); return; }
      if (st.b === 'grab') {
        // the pointer's ray meets the plane through the first point that faces the viewer
        const g = grabPlane!;
        const den = pk.ray.rd[0] * g.n[0] + pk.ray.rd[1] * g.n[1] + pk.ray.rd[2] * g.n[2];
        if (Math.abs(den) < 1e-6) return;
        const t = ((g.p0[0] - pk.ray.ro[0]) * g.n[0] + (g.p0[1] - pk.ray.ro[1]) * g.n[1] + (g.p0[2] - pk.ray.ro[2]) * g.n[2]) / den;
        const q: V3 = [pk.ray.ro[0] + pk.ray.rd[0] * t, pk.ray.ro[1] + pk.ray.rd[1] * t, pk.ray.ro[2] + pk.ray.rd[2] * t];
        const n = st.p.length;
        if (Math.hypot(q[0] - st.p[n - 3], q[1] - st.p[n - 2], q[2] - st.p[n - 1]) > pk.R * 0.02 || force) st.p.push(round(q[0]), round(q[1]), round(q[2]));
        return;
      }
      if (!pk.hit) return;
      const n = st.p.length;
      const d = Math.hypot(pk.hit.p[0] - st.p[n - 3], pk.hit.p[1] - st.p[n - 2], pk.hit.p[2] - st.p[n - 1]);
      if (d >= pk.R * DAB_SPACING || force) st.p.push(round(pk.hit.p[0]), round(pk.hit.p[1]), round(pk.hit.p[2]));
    };

    const flush = () => {
      raf = 0;
      if (!pending) return;
      const cur = pending;
      pending = null;
      const pk = pick(cur.x, cur.y);
      const stepPx = pk ? Math.max(3, screenRadius(pk.lens, pk.hit?.p ?? [0, 0, 0], pk.R) * Math.min(pk.box.width, pk.box.height) * DAB_SPACING) : 8;
      // walk from the last place to here in steps, so a fast flick still leaves a continuous line of dabs
      if (last && st) {
        const dx = cur.x - last.x, dy = cur.y - last.y;
        const dist = Math.hypot(dx, dy);
        const steps = Math.min(6, Math.floor(dist / stepPx));
        for (let k = 1; k <= steps; k++) addAt(last.x + (dx * k) / (steps + 1), last.y + (dy * k) / (steps + 1), false);
      }
      addAt(cur.x, cur.y, false);
      last = cur;
      if (st && st.p.length >= 3) { writeStrokes([...base, st], key); lastWrite = performance.now(); }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(flush); };
    flush();
    schedule();

    trackPointer(
      e,
      (ev) => { pending = { x: ev.clientX, y: ev.clientY }; schedule(); },
      (ev, cancelled) => {
        if (raf) cancelAnimationFrame(raf);
        setBusy(false);
        if (cancelled) {
          ed.endHold(true);
          setCursor(null);
          return;
        }
        pending = { x: ev.clientX, y: ev.clientY };
        flush();
        if (st && st.p.length >= 3) {
          // a tap: the brush lands a few times, so it leaves a mark
          if (st.p.length === 3 && st.b !== 'grab') st.p.push(...st.p.slice(0, 3), ...st.p.slice(0, 3));
          writeStrokes([...base, st], key);
        }
        void lastWrite;
        ed.endHold(false);
        if (ev.pointerType !== 'mouse') setCursor(null);
      },
    );
  };

  /* ------------------------------ turning the view ------------------------------ */

  const startOrbit = (e: React.PointerEvent) => {
    const prm = live.current.params;
    const t0 = Number(prm.viewTurn);
    const k0 = Number(prm.viewTilt);
    const x0 = e.clientX, y0 = e.clientY;
    const key = `sculpt:view:${Date.now()}`;
    // Orbit view is on: turning means moving the viewer's work camera, not the node's own View turn / View tilt (which the picture ignores then)
    const work = orbitStore.get().on ? orbitStore.get().cam : null;
    if (work) {
      trackPointer(
        e,
        (ev) => setOrbitCam(orbitBy(work, -(ev.clientX - x0) * 0.35, (ev.clientY - y0) * 0.35)),
        () => undefined,
      );
      return;
    }
    ed.beginHold();
    setBusy(true);
    trackPointer(
      e,
      (ev) => ed.setParams(nodeId, { viewTurn: round(t0 - (ev.clientX - x0) * 0.4, 1), viewTilt: round(Math.max(-89, Math.min(89, k0 + (ev.clientY - y0) * 0.4)), 1) }, key),
      (_ev, cancelled) => { setBusy(false); ed.endHold(cancelled); },
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-sculpt-ui]')) return;
    if (e.pointerId === 90001) return;
    if (e.button === 2) { e.stopPropagation(); e.preventDefault(); startOrbit(e); return; }
    if (e.button !== 0) return; // the middle button pans the picture (the viewer's own drag)
    e.stopPropagation();
    if (live.current.mode === 'view') startOrbit(e);
    else startSculpt(e);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (busy || e.pointerType !== 'mouse' || live.current.mode !== 'sculpt') return;
    ringAt(e.clientX, e.clientY, false);
  };

  const undo = () => { if (strokes.length) writeStrokes(strokes.slice(0, -1), `sculpt:undo:${Date.now()}`); };
  const clear = () => { if (strokes.length) writeStrokes([], `sculpt:clear:${Date.now()}`); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' && !e.repeat) return;
      if (e.key === '[' || e.key === ']') {
        const s = Number(live.current.params.size);
        ed.setParams(nodeId, { size: round(Math.max(0.02, Math.min(0.5, s * (e.key === ']' ? 1.15 : 1 / 1.15))), 3) }, 'sculpt:size');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ed, nodeId]);

  const hint = busy
    ? null
    : mode === 'view'
      ? 'One finger turns the clay around. Pinch with two fingers to zoom. Press Sculpt to shape it again.'
      : strokes.length === 0
        ? 'Drag on the picture to sculpt. Press Move view to turn the clay around.'
        : `${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'}.${typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? '' : ' Shift pushes the other way. [ and ] change the brush size.'}`;

  return (
    <div ref={root} className={`rs-scl${busy ? ' is-busy' : ''}`} data-mode={mode}>
      <div className="rs-scl__pad" data-sculpt onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerLeave={() => !busy && setCursor(null)} onContextMenu={(e) => e.preventDefault()} onDoubleClick={(e) => e.stopPropagation()} />
      {cursor && mode === 'sculpt' && rect && (
        <svg className="rs-scl__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`} pointerEvents="none">
          <circle cx={cursor.x} cy={cursor.y} r={cursor.r} className="rs-scl__ring-under" />
          <circle cx={cursor.x} cy={cursor.y} r={cursor.r} className={`rs-scl__ring${cursor.down ? ' is-down' : ''}`} />
          <circle cx={cursor.x} cy={cursor.y} r={2} className="rs-scl__dot" />
        </svg>
      )}
      <div className="rs-scl__head">
        <div className="rs-scl__bar rs-viewer__chip" data-sculpt-ui onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="rs-scl__grp" role="group" aria-label="What one finger does">
            <button className={`rs-btn rs-btn--ghost${mode === 'sculpt' ? ' is-on' : ''}`} aria-pressed={mode === 'sculpt'} title="Dragging shapes the clay" onClick={() => setMode('sculpt')}>Sculpt</button>
            <button className={`rs-btn rs-btn--ghost${mode === 'view' ? ' is-on' : ''}`} aria-pressed={mode === 'view'} title="Dragging turns the clay around (a right-drag does this too)" onClick={() => setMode('view')}>Move view</button>
          </div>
          <select className="rs-scl__brush" aria-label="Brush" value={String(params.brush)} onChange={(e) => ed.setParams(nodeId, { brush: e.target.value })}>
            {BRUSH_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className="rs-btn rs-btn--ghost" disabled={!strokes.length} title="Take back the last stroke" onClick={undo}>Undo stroke</button>
        </div>
        {hint && <div className="rs-scl__hint rs-viewer__chip" role="status">{hint}</div>}
      </div>
    </div>
  );
}
