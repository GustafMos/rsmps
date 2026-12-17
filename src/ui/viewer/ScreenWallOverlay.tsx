import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { readScreens, screenAt, withQuad, type Quad, type WallScreen } from '../../engine/lib/wall-layout';
import type { Pt } from '../../engine/lib/warp';
import { selectWallScreen, useWallScreen } from '../inspector/wallSelect';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { roundPt, toFrame, TOUCH } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

/**
 * The screens of a Screen Wall on the picture, for tidying by hand: tap a screen to select it; its four corners show handles (drag one to
 * place that corner) and dragging inside moves the whole screen. ONE undo step per drag. The outlines and numbers themselves are drawn into
 * the picture by the node (Show Screens); with that off, thin outlines are drawn here so the screens can still be found.
 */
export function ScreenWallOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const sel = useWallScreen(nodeId);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const list = readScreens(params?.screens);
  const guides = params?.guides !== false;
  const live = useRef({ list, sel });
  live.current = { list, sel };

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

  if (!rect) return <div ref={root} className="rs-giz" />;

  const sp = (p: Pt) => ({ x: rect.l + p[0] * rect.w, y: rect.t + p[1] * rect.h });
  const poly = (pts: readonly Pt[]) => `${pts.map((c, i) => `${i ? 'L' : 'M'}${sp(c).x.toFixed(1)} ${sp(c).y.toFixed(1)}`).join('')}Z`;
  const replace = (id: string, next: (s: WallScreen) => WallScreen) => ed.setParam(nodeId, 'screens', live.current.list.map((s) => (s.id === id ? next(s) : s)));

  const startCorner = (e: ReactPointerEvent, id: string, i: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const r0 = stage.current?.getBoundingClientRect();
    const s0 = live.current.list.find((s) => s.id === id);
    if (!r0 || !r0.width || !s0) return;
    const from = toFrame(e.clientX, e.clientY, r0);
    const gap: Pt = [s0.quad[i][0] - from[0], s0.quad[i][1] - from[1]];
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      const q = roundPt([p[0] + gap[0], p[1] + gap[1]]);
      replace(id, (s) => withQuad(s, s.quad.map((c, k) => (k === i ? q : c)) as Quad));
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
    const from = toFrame(e.clientX, e.clientY, r0);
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
      const p = toFrame(ev.clientX, ev.clientY, r);
      const dx = p[0] - from[0];
      const dy = p[1] - from[1];
      if (!started) {
        if (Math.hypot(dx * r.width, dy * r.height) < 3) return;
        started = true;
        ed.beginHold();
        setBusy(true);
      }
      replace(hit, () => withQuad(base, base.quad.map((c) => roundPt([c[0] + dx, c[1] + dy])) as Quad));
    }, (_ev, cancelled) => {
      if (!started) return;
      setBusy(false);
      ed.endHold(cancelled);
    });
  };

  const current = list.find((s) => s.id === sel && s.on && s.found !== false) ?? null;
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
        {current && current.quad.map((p, i) => {
          const c = sp(p);
          return (
            <g key={i} className="rs-giz__h" data-nodrag data-warp={i} data-selected="1" transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => startCorner(e, current.id, i)}>
              <title>{`Corner ${i + 1}: drag to move`}</title>
              <circle className="rs-giz__hit" r={TOUCH / 2} />
              <circle className="rs-giz__knob" r={8.5} />
              <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#111" pointerEvents="none">{i + 1}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
