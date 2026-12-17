import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { frameToWall, moveScreen, readAspect, readScreens, screenAt, screenTurn, sizeScreen, snapTurn, turnScreen, wallFrame, wallToFrame, withQuad, type Quad, type WallFrame, type WallScreen } from '../../engine/lib/wall-layout';
import { wallPictureSize } from '../../engine/lib/wall-picture';
import type { Pt } from '../../engine/lib/warp';
import { selectWallScreen, setWallFreeCorners, useWallFreeCorners, useWallScreen } from '../inspector/wallSelect';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { nudgeOf, roundPt, toFrame, TOUCH } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

const roundQuad = (s: WallScreen): WallScreen => withQuad(s, s.quad.map((p) => roundPt(p)) as Quad);
const DEG = Math.PI / 180;

/**
 * The screens of a Screen Wall on the picture, for tidying by hand: tap a screen to select it. A selected screen is dragged by its body
 * (move), turned with the round handle above its top edge (snaps to quarter turns) and sized with its corner tabs (its shape is kept).
 * "Free corners" in the tool row gives each corner back its own drag (for a screen found in a photo that is not quite right).
 * Arrow keys nudge 1 pixel of the wall picture (Shift 10); [ and ] turn by 1 degree. ONE undo step per drag.
 * The outlines and numbers are drawn into the picture by the node (Show Screens); with that off, thin outlines are drawn here.
 * The picture shown is the node's INPUT, the wall lies on it as the wall picture does (cut or squeezed to the wall's shape, `wallFrame`):
 * the node's outlines and these handles use that one mapping, and every pointer position is turned back into wall space first, so a
 * turn follows the pointer and a screen keeps its true shape on a wall of any proportion (a 4:1 wall on a 16:9 picture too).
 */
export function ScreenWallOverlay({ nodeId, stage, width, height }: { nodeId: string; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const sel = useWallScreen(nodeId);
  const freeChoice = useWallFreeCorners(nodeId);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const list = readScreens(params?.screens);
  const guides = params?.guides !== false;
  const aspect = readAspect(params?.aspect);
  const wallPx = wallPictureSize(aspect, Number(params?.quality));
  const frame = wallFrame(wallPx.width, wallPx.height, width, height, params?.fit === 'stretch' ? 'stretch' : 'fill');
  const live = useRef({ list, sel, aspect, params, frame });
  live.current = { list, sel, aspect, params, frame };
  /** A pointer position as a point of the wall (0..1 of the wall picture). */
  const toWall = (clientX: number, clientY: number, r: { left: number; top: number; width: number; height: number }): Pt => frameToWall(toFrame(clientX, clientY, r), live.current.frame);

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

  const replace = (id: string, next: (s: WallScreen) => WallScreen) => ed.setParam(nodeId, 'screens', live.current.list.map((s) => (s.id === id ? next(s) : s)));

  // arrow keys nudge the selected screen 1 pixel of the wall picture (Shift 10); [ and ] turn it by 1 degree
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { list: l, sel: id, aspect: a, params: p } = live.current;
      const s = l.find((x) => x.id === id && x.on && x.found !== false);
      if (!s) return;
      const pic = wallPictureSize(a, Number(p?.quality));
      const by = nudgeOf(e.key, e.shiftKey, pic.width, pic.height);
      const turn = e.key === '[' ? -DEG : e.key === ']' ? DEG : 0;
      if (!by && !turn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      replace(s.id, (x) => roundQuad(by ? moveScreen(x, by[0], by[1]) : turnScreen(x, turn, a)));
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const sp = (p: Pt) => { const f = wallToFrame(p, frame); return { x: rect.l + f[0] * rect.w, y: rect.t + f[1] * rect.h }; };
  const poly = (pts: readonly Pt[]) => `${pts.map((c, i) => `${i ? 'L' : 'M'}${sp(c).x.toFixed(1)} ${sp(c).y.toFixed(1)}`).join('')}Z`;
  const metric = (p: Pt): Pt => [p[0] * live.current.aspect, p[1]];

  const current = list.find((s) => s.id === sel && s.on && s.found !== false) ?? null;
  const free = freeChoice ?? (current ? current.placed !== 'hand' : true);

  /** Drag one corner on its own (Free corners on). */
  const startCorner = (e: ReactPointerEvent, id: string, i: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const r0 = stage.current?.getBoundingClientRect();
    const s0 = live.current.list.find((s) => s.id === id);
    if (!r0 || !r0.width || !s0) return;
    const from = toWall(e.clientX, e.clientY, r0);
    const gap: Pt = [s0.quad[i][0] - from[0], s0.quad[i][1] - from[1]];
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toWall(ev.clientX, ev.clientY, r);
      const q = roundPt([p[0] + gap[0], p[1] + gap[1]]);
      replace(id, (s) => withQuad(s, s.quad.map((c, k) => (k === i ? q : c)) as Quad));
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  /** Drag a corner tab: the screen gets bigger or smaller about its centre and keeps its shape. */
  const startSize = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const r0 = stage.current?.getBoundingClientRect();
    const base = live.current.list.find((s) => s.id === id);
    if (!r0 || !r0.width || !base) return;
    const a = live.current.aspect;
    const c = metric(base.quad.reduce<Pt>((acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4], [0, 0]));
    const dist = (p: Pt) => { const m = metric(p); return Math.hypot(m[0] - c[0], m[1] - c[1]); };
    const d0 = dist(toWall(e.clientX, e.clientY, r0)) || 1e-6;
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      replace(id, () => roundQuad(sizeScreen(base, dist(toWall(ev.clientX, ev.clientY, r)) / d0, a)));
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  /** Drag the round handle above the top edge: the screen turns about its centre; it snaps to 0 / 90 / 180 / 270 degrees within 4 degrees. */
  const startTurn = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const r0 = stage.current?.getBoundingClientRect();
    const base = live.current.list.find((s) => s.id === id);
    if (!r0 || !r0.width || !base) return;
    const a = live.current.aspect;
    const c = metric(base.quad.reduce<Pt>((acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4], [0, 0]));
    const angle = (p: Pt) => { const m = metric(p); return Math.atan2(m[1] - c[1], m[0] - c[0]); };
    const a0 = angle(toWall(e.clientX, e.clientY, r0));
    const t0 = screenTurn(base, a);
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const delta = angle(toWall(ev.clientX, ev.clientY, r)) - a0;
      const want = ev.altKey ? t0 + delta : snapTurn(t0 + delta);
      replace(id, () => roundQuad(turnScreen(base, want - t0, a)));
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  /** Pointer down inside a screen: select it; when it was already selected, dragging moves all of it. */
  const startScreen = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const r0 = stage.current?.getBoundingClientRect();
    if (!r0 || !r0.width) return;
    e.preventDefault();
    const from = toWall(e.clientX, e.clientY, r0);
    // overlapping screens: the one on top at this point wins, unless the selected one is hit
    const top = screenAt(live.current.list, from);
    const hit = live.current.sel === id ? id : top >= 0 ? live.current.list[top].id : id;
    selectWallScreen(nodeId, hit);
    if (live.current.sel !== hit) return;
    const base = live.current.list.find((s) => s.id === hit);
    if (!base) return;
    let started = false;
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toWall(ev.clientX, ev.clientY, r);
      const dx = p[0] - from[0];
      const dy = p[1] - from[1];
      if (!started) {
        const f = live.current.frame;
        if (Math.hypot(dx * f.sx * r.width, dy * f.sy * r.height) < 3) return;
        started = true;
        ed.beginHold();
        setBusy(true);
      }
      replace(hit, () => roundQuad(moveScreen(base, dx, dy)));
    }, (_ev, cancelled) => {
      if (!started) return;
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  // the turn handle: above the middle of the screen's top edge, pushed outwards from the centre
  let turnAt: { x: number; y: number; ex: number; ey: number } | null = null;
  if (current) {
    const q = current.quad.map(sp);
    const mx = (q[0].x + q[1].x) / 2, my = (q[0].y + q[1].y) / 2;
    const cx = q.reduce((acc, p) => acc + p.x / 4, 0), cy = q.reduce((acc, p) => acc + p.y / 4, 0);
    const dx = q[1].x - q[0].x, dy = q[1].y - q[0].y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = dy / len, ny = -dx / len;
    if (nx * (mx - cx) + ny * (my - cy) < 0) { nx = -nx; ny = -ny; }
    turnAt = { ex: mx, ey: my, x: mx + nx * (TOUCH / 2 + 10), y: my + ny * (TOUCH / 2 + 10) };
  }
  const help = 'Tap a screen to select it. Drag it to move it. Drag the round handle above it to turn it (it snaps straight). Drag a square corner to make it bigger or smaller. Arrow keys nudge it by one pixel (Shift for ten); [ and ] turn it a little. Free corners lets you move each corner on its own.';

  return (
    <div ref={root} className={`rs-giz rs-warp rs-wall-overlay${busy ? ' is-busy' : ''}`} data-kind="screen-wall" data-busy={busy ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        {list.map((s, i) => {
          if (!s.on || s.found === false) return null;
          const c = s.quad.reduce<Pt>((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
          const on = s.id === sel;
          const mid = sp(c);
          return (
            <g key={s.id} className="rs-pmap__surface" data-screen={s.id} data-selected={on ? '1' : '0'}>
              <path className="rs-pmap__hit" d={poly(s.quad)} data-nodrag onPointerDown={(e) => startScreen(e, s.id)} />
              {(on || !guides) && <path className="rs-giz__line rs-giz__line--under" d={poly(s.quad)} pointerEvents="none" />}
              {(on || !guides) && <path className="rs-giz__line" d={poly(s.quad)} pointerEvents="none" style={on ? undefined : { strokeWidth: 1.25, opacity: 0.7 }} />}
              {!guides && <text className="rs-giz__label" x={mid.x} y={mid.y + 4} textAnchor="middle" fontSize={on ? 16 : 13}>{i + 1}</text>}
            </g>
          );
        })}
        {current && turnAt && (
          <g className="rs-giz__h rs-wall__turn" data-nodrag data-wall-turn transform={`translate(${turnAt.x} ${turnAt.y})`} onPointerDown={(e) => startTurn(e, current.id)}>
            <title>Drag to turn this screen</title>
            <line x1={turnAt.ex - turnAt.x} y1={turnAt.ey - turnAt.y} x2={0} y2={0} className="rs-giz__line rs-giz__line--under" pointerEvents="none" />
            <circle className="rs-giz__hit" r={TOUCH / 2} />
            <circle className="rs-giz__knob" r={11} />
            <path d="M-5 1.5a5 5 0 1 1 1.6 3.6M-5 -3v4.5h4.5" fill="none" stroke="#000" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
          </g>
        )}
        {current && current.quad.map((p, i) => {
          const c = sp(p);
          return free ? (
            <g key={i} className="rs-giz__h" data-nodrag data-warp={i} data-selected="1" transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => startCorner(e, current.id, i)}>
              <title>{`Corner ${i + 1}: drag to move`}</title>
              <circle className="rs-giz__hit" r={TOUCH / 2} />
              <circle className="rs-giz__knob" r={8.5} />
              <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#111" pointerEvents="none">{i + 1}</text>
            </g>
          ) : (
            <g key={i} className="rs-giz__h rs-wall__size" data-nodrag data-wall-size={i} transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => startSize(e, current.id)}>
              <title>Drag to make this screen bigger or smaller</title>
              <circle className="rs-giz__hit" r={TOUCH / 2} />
              <rect className="rs-giz__knob" x={-8} y={-8} width={16} height={16} rx={3} />
            </g>
          );
        })}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip" data-wall-tools>
            <HelpButton text={help} />
            <button
              className="rs-btn rs-btn--ghost"
              data-wall-free
              aria-pressed={free}
              disabled={!current}
              title={free ? 'Each corner moves on its own. Press to size the whole screen with its corners instead (the shape stays true).' : 'Press to move each corner on its own (the shape may bend).'}
              onClick={() => setWallFreeCorners(nodeId, !free)}
            >
              Free corners
            </button>
          </div>
        </div>
      </InDock>
    </div>
  );
}
