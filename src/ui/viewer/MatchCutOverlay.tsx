import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { isCoarse } from './GizmoShapes';

/**
 * Match Cut's Position on the picture: a round handle where the pattern lands. A tap or a drag on the picture moves it (one undo step).
 * Greyed and fixed while a wire sets Position.
 */
export function MatchCutOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const wired = useEd((s) => s.level.edges.some((e) => e.to.node === nodeId && e.to.port === 'position'));
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number; bw: number; bh: number } | null>(null);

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

  if (!node || !rect) return <div ref={root} className="rs-giz" />;
  const [x, y] = (node.params.position as [number, number] | undefined) ?? [0.5, 0.5];
  const at = { x: rect.l + x * rect.w, y: rect.t + y * rect.h };
  const hit = isCoarse() ? 22 : 13;

  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0 || wired) return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    const write = (cx: number, cy: number) => {
      const r = stage.current!.getBoundingClientRect();
      const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
      ed.setParams(nodeId, { position: [clamp((cx - r.left) / r.width), clamp((cy - r.top) / r.height)] }, `match-cut:${nodeId}`);
    };
    write(e.clientX, e.clientY);
    trackPointer(
      e.nativeEvent,
      (ev) => write(ev.clientX, ev.clientY),
      (_ev, cancelled) => ed.endHold(cancelled),
    );
  };

  return (
    <div ref={root} className="rs-giz">
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <rect className="rs-subject__area" data-draw data-nomenu x={rect.l} y={rect.t} width={rect.w} height={rect.h} onPointerDown={down} onDoubleClick={(e) => e.stopPropagation()} />
        <g className="rs-giz__h" data-draw data-nomenu data-testid="match-cut-handle" transform={`translate(${at.x} ${at.y})`} onPointerDown={down} onDoubleClick={(e) => e.stopPropagation()}>
          <title>{wired ? 'Position is set by a wire' : 'Drag to move where the pattern lands'}</title>
          <circle className="rs-giz__hit" r={hit} />
          <circle className="rs-giz__line rs-giz__line--under" r={10} />
          <circle className={`rs-giz__line${wired ? ' rs-giz__line--dash' : ''}`} r={10} />
          <circle className="rs-giz__knob" r={2.5} />
        </g>
      </svg>
    </div>
  );
}
