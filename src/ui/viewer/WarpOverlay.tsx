import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { meshFor, meshLines, regularMesh, UNIT_QUAD, validCorners, type Pt } from '../../engine/lib/warp';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock } from './toolDock';
import { clampPt, meshHitSize, nudgeOf, nudgePt, roundPt, toFrame, TOUCH } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

/**
 * Handles on the picture for Corner Pin (four numbered corners) and Mesh Warp (one point per mesh crossing). Drag a handle to move it
 * (ONE undo step per drag); with a handle selected the arrow keys nudge it by one picture pixel, Shift by ten. Handles may leave the
 * picture (-0.5 to 1.5). "Reset" in the tool row puts the corners / mesh back as one undo step. It writes the node's own settings only.
 */
export function WarpOverlay({ nodeId, kind, stage, width, height }: { nodeId: string; kind: 'corner-pin' | 'mesh-warp'; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [sel, setSel] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const isPin = kind === 'corner-pin';

  const cols = Math.max(2, Math.min(12, Math.round(Number(params?.cols) || 4)));
  const rows = Math.max(2, Math.min(12, Math.round(Number(params?.rows) || 4)));
  const smooth = params?.smooth !== 'linear';
  const corners = validCorners(params?.corners) ?? UNIT_QUAD;
  const mesh = isPin ? regularMesh(2, 2) : meshFor(params?.mesh, cols, rows);
  // what the keyboard and the drag see, always the latest
  const live = useRef({ corners, mesh });
  live.current = { corners, mesh };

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

  const count = isPin ? 4 : cols * rows;
  const selIdx = Math.min(sel, count - 1);
  const pointAt = (i: number): Pt => (isPin ? live.current.corners[i] : live.current.mesh[Math.floor(i / cols)][i % cols]);
  /** Writes one moved handle to the node's own setting. */
  const writePoint = (i: number, p: Pt) => {
    const q = roundPt(clampPt(p));
    if (isPin) {
      const next = live.current.corners.map((c, k) => (k === i ? q : roundPt(c)));
      ed.setParam(nodeId, 'corners', next);
    } else {
      const next = live.current.mesh.map((row, r) => row.map((c, k) => (r * cols + k === i ? q : roundPt(c))));
      ed.setParam(nodeId, 'mesh', next);
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const by = nudgeOf(e.key, e.shiftKey, width, height);
      if (!by) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      writePoint(selIdx, nudgePt(pointAt(selIdx), by));
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selIdx, nodeId, width, height, cols, rows, kind]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const sp = (p: Pt) => ({ x: rect.l + p[0] * rect.w, y: rect.t + p[1] * rect.h });
  const start = (e: ReactPointerEvent, i: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    setSel(i);
    const r0 = stage.current?.getBoundingClientRect();
    if (!r0 || !r0.width) return;
    // keep the gap between the finger and the handle's centre, so the handle does not jump
    const from = toFrame(e.clientX, e.clientY, r0);
    const at = pointAt(i);
    const gap: Pt = [at[0] - from[0], at[1] - from[1]];
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      writePoint(i, [p[0] + gap[0], p[1] + gap[1]]);
    }, (_ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled);
    });
  };
  const reset = () => {
    if (isPin) ed.setParam(nodeId, 'corners', UNIT_QUAD.map((p) => [...p]));
    else ed.setParam(nodeId, 'mesh', []);
    setSel(0);
  };

  let outline: string;
  let handles: { p: Pt; label: string | null }[];
  let hit = TOUCH;
  if (isPin) {
    outline = `${corners.map((c, i) => `${i ? 'L' : 'M'}${sp(c).x.toFixed(1)} ${sp(c).y.toFixed(1)}`).join('')}Z`;
    handles = corners.map((p, i) => ({ p, label: String(i + 1) }));
  } else {
    const segs = meshLines(mesh, smooth, 4);
    const d: string[] = [];
    for (let i = 0; i < segs.length; i += 4) {
      const a = sp([segs[i], segs[i + 1]]);
      const b = sp([segs[i + 2], segs[i + 3]]);
      d.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }
    outline = d.join('');
    handles = mesh.flat().map((p) => ({ p, label: null }));
    hit = meshHitSize(mesh, rect.w, rect.h);
  }
  const help = isPin
    ? 'Drag the four numbered corners onto the corners of the surface. Select a corner and press the arrow keys to nudge it by one pixel (Shift for ten). Corners can go outside the picture.'
    : 'Drag any point to bend the picture. Select a point and press the arrow keys to nudge it by one pixel (Shift for ten). Use Columns and Rows in the settings for more points.';

  return (
    <div ref={root} className={`rs-giz rs-warp${busy ? ' is-busy' : ''}`} data-kind={kind} data-busy={busy ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <path className="rs-giz__line rs-giz__line--under" d={outline} pointerEvents="none" style={isPin ? undefined : { strokeWidth: 3 }} />
        <path className="rs-giz__line" d={outline} pointerEvents="none" style={isPin ? undefined : { strokeWidth: 1.25 }} />
        {handles.map((h, i) => {
          const c = sp(h.p);
          const on = i === selIdx;
          return (
            <g key={i} className="rs-giz__h" data-nodrag data-warp={i} data-selected={on ? '1' : '0'} transform={`translate(${c.x} ${c.y})`} onPointerDown={(e) => start(e, i)}>
              <title>{isPin ? `Corner ${i + 1}: drag to move` : 'Drag to move'}</title>
              <circle className="rs-giz__hit" r={hit / 2} />
              {h.label ? (
                <>
                  <circle className="rs-giz__knob" r={9} style={on ? { fill: '#fff' } : undefined} />
                  <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#000" pointerEvents="none">{h.label}</text>
                </>
              ) : (
                <circle className="rs-giz__knob" r={on ? 6 : 4.5} style={on ? { fill: '#fff' } : undefined} />
              )}
            </g>
          );
        })}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <HelpButton text={help} />
            <span className="rs-giz__note" role="status">{isPin ? 'Drag the corners' : 'Drag the points'}</span>
            <button className="rs-btn rs-btn--ghost" data-testid="warp-reset" title={isPin ? 'Put the four corners back on the corners of the picture.' : 'Put every point back on a regular grid.'} onClick={reset}>Reset</button>
          </div>
        </div>
      </InDock>
    </div>
  );
}
