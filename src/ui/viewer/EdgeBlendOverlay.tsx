import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { BLEND_SIDES, hitLine, linePos, nudgedPct, pctAt, TAB, type BlendSide } from './edgeBlendHandles';
import { toFrame } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

const LABEL: Record<BlendSide, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };
const isH = (s: BlendSide) => s === 'left' || s === 'right';

/**
 * Four lines on the picture for Edge Blend, one per side, each at the inner end of that side's blend zone (at 0% on the picture's edge).
 * Drag a line (or its grab tab) to set that side's percent: ONE undo step per drag. With a line touched, the arrow keys nudge it by 0.5%
 * (Shift: 5%). It writes the node's own settings only.
 */
export function EdgeBlendOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [last, setLast] = useState<BlendSide>('right');
  const [drag, setDrag] = useState<BlendSide | null>(null);

  const num = (k: string) => Math.min(100, Math.max(0, Number(params?.[k]) || 0));
  const pcts: Record<BlendSide, number> = { left: num('left'), right: num('right'), top: num('top'), bottom: num('bottom') };
  const live = useRef(pcts);
  live.current = pcts;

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

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const v = nudgedPct(last, live.current[last], e.key, e.shiftKey);
      if (v === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      ed.setParam(nodeId, last, v);
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last, nodeId]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const start = (e: ReactPointerEvent, side: BlendSide) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const r0 = stage.current?.getBoundingClientRect();
    if (!r0 || !r0.width) return;
    // a touch on the line itself picks the nearest line (two lines can sit on top of each other at 0% and 100%)
    const from = toFrame(e.clientX, e.clientY, r0);
    const picked = hitLine(from, r0.width, r0.height, live.current, TAB / 2) ?? side;
    const pick = picked === side || Math.abs(linePos(picked, live.current[picked]) - (isH(picked) ? from[0] : from[1])) < Math.abs(linePos(side, live.current[side]) - (isH(side) ? from[0] : from[1])) ? side : picked;
    // keep the gap between the finger and the line, so the line does not jump
    const gap = linePos(pick, live.current[pick]) - (isH(pick) ? from[0] : from[1]);
    setLast(pick);
    setDrag(pick);
    ed.beginHold();
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      ed.setParam(nodeId, pick, pctAt(pick, (isH(pick) ? p[0] : p[1]) + gap));
    }, (_ev, cancelled) => {
      setDrag(null);
      ed.endHold(cancelled);
    });
  };

  // where each tab sits along its line: the middle, moved apart from the opposite side's tab when the two lines are close together
  const along = (s: BlendSide): number => {
    const opp: BlendSide = s === 'left' ? 'right' : s === 'right' ? 'left' : s === 'top' ? 'bottom' : 'top';
    const across = isH(s) ? rect.w : rect.h;
    if (Math.abs(linePos(s, pcts[s]) - linePos(opp, pcts[opp])) * across >= TAB) return 0.5;
    const d = (TAB / 2 + 2) / (isH(s) ? rect.h : rect.w);
    return s === 'left' || s === 'top' ? 0.5 - d : 0.5 + d;
  };

  const help = 'Drag a line to set how far that edge fades into the picture. The line sits where the fade ends. Touch a line, then press the arrow keys to nudge it by half a percent (Shift for five).';
  const fmt = (v: number) => `${Math.round(v * 10) / 10}%`;

  return (
    <div ref={root} className={`rs-giz rs-eblend${drag ? ' is-busy' : ''}`} data-busy={drag ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        {BLEND_SIDES.map((s) => {
          const pos = linePos(s, pcts[s]);
          const h = isH(s);
          const x1 = h ? rect.l + pos * rect.w : rect.l;
          const x2 = h ? x1 : rect.l + rect.w;
          const y1 = h ? rect.t : rect.t + pos * rect.h;
          const y2 = h ? rect.t + rect.h : y1;
          const on = drag === s;
          const sel = last === s;
          const a = along(s);
          const cx = h ? x1 : rect.l + a * rect.w;
          const cy = h ? rect.t + a * rect.h : y1;
          // the shaded zone from the picture edge to the line
          const zone = pcts[s] > 0
            ? (h ? { x: s === 'left' ? rect.l : x1, y: rect.t, width: Math.abs(x1 - (s === 'left' ? rect.l : rect.l + rect.w)), height: rect.h }
              : { x: rect.l, y: s === 'top' ? rect.t : y1, width: rect.w, height: Math.abs(y1 - (s === 'top' ? rect.t : rect.t + rect.h)) })
            : null;
          const stroke = on ? 'var(--accent, #58c4dd)' : undefined;
          const tw = h ? 10 : 30;
          const th = h ? 30 : 10;
          return (
            <g key={s} data-eb={s} data-selected={sel ? '1' : '0'} data-active={on ? '1' : '0'}>
              {zone && <rect {...zone} fill="#000" opacity={0.18} pointerEvents="none" />}
              <line className="rs-giz__line rs-giz__line--under" x1={x1} y1={y1} x2={x2} y2={y2} pointerEvents="none" />
              <line className="rs-giz__line" x1={x1} y1={y1} x2={x2} y2={y2} pointerEvents="none" style={{ stroke, strokeWidth: on ? 2 : sel ? 1.5 : 1.25 }} />
              <g className="rs-giz__h" data-nodrag onPointerDown={(e) => start(e, s)}>
                <title>{`${LABEL[s]}: drag to set how far the ${LABEL[s].toLowerCase()} edge fades`}</title>
                {/* the whole line can be grabbed (a thin strip), and the tab is a 40 px target */}
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={22} pointerEvents="stroke" />
                <rect x={cx - TAB / 2} y={cy - TAB / 2} width={TAB} height={TAB} fill="transparent" pointerEvents="all" />
                <rect x={cx - tw / 2} y={cy - th / 2} width={tw} height={th} rx={4} className={`rs-giz__knob${on || sel ? '' : ' rs-giz__knob--point'}`} pointerEvents="none" style={on ? { fill: 'var(--accent, #58c4dd)' } : undefined} />
              </g>
              {on && (
                <text className="rs-giz__label" x={h ? cx + (s === 'left' ? 14 : -14) : cx} y={h ? cy - 22 : cy + (s === 'top' ? 24 : -16)} textAnchor={h ? (s === 'left' ? 'start' : 'end') : 'middle'} style={{ fill: 'var(--accent, #58c4dd)', fontSize: 13 }}>
                  {LABEL[s]} {fmt(pcts[s])}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <HelpButton text={help} />
            <span className="rs-giz__note" role="status">Drag the lines</span>
          </div>
        </div>
      </InDock>
    </div>
  );
}
