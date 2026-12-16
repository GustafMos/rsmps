import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { isFalloffShape } from '../../engine/lib/falloff';
import { anyCage, type Cage } from '../../engine/lib/warp3d';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { FalloffCircle } from './FalloffCircle';
import { trackFalloffRadius, useFalloffKey } from './falloffTool';
import { orbitStore } from './orbitStore';
import { viewFields } from './orbitView';
import { HelpButton, InDock, useIsPhone } from './toolDock';
import {
  arrowStep, cagePairs, cageParam, falloffPixels, handleSize, layerOf, liveCamera, lensFor, moveInDepth, moveInPlane, nudgeInPlane, placeCage, pointOf, sameSize, displaceCage,
} from './meshWarp3dMath';
import { useMeshWarp3dHandles } from './meshWarp3dRead';
import { toFrame } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

const HELP = 'Drag a point to move it in the plane you are looking at. Turn on Orbit view to look around and pull points in depth. Depth: while it is on, dragging a point up pushes it away and down pulls it towards you, without orbiting. Proportional Edit (O) pulls the points near it along; the wheel or a two-finger pinch changes how far it reaches while you drag. Select a point and press the arrow keys to nudge it (Shift for ten). Points may fold over the picture: that is the point.';

/**
 * Handles for Mesh Warp 3D: one round handle per cage point, placed with the camera the picture is drawn with (built-in, wired, or the viewer's
 * Orbit view). A drag moves the point in the view plane through its own depth; Depth mode moves it along the camera's forward axis. Nothing is
 * limited. Proportional Edit pulls neighbours by their 3D distance. ONE undo step per drag. Writes only the node's own `cage` setting.
 */
export function MeshWarp3dOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const cageWired = useEd((s) => s.level.edges.some((e) => e.to.node === nodeId && e.to.port === 'points'));
  const read = useMeshWarp3dHandles(nodeId);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [depth, setDepth] = useState(false);
  const [ring, setRing] = useState<{ x: number; y: number; r: number } | null>(null);
  const phone = useIsPhone();
  const orbitOn = orbitStore.get().on;

  const h = read?.handles ?? null;
  // the cage on screen: the node's own setting when it fits what was drawn (so a drag shows at once), else what was drawn; an empty setting is the rest cage
  const cage: Cage | null = useMemo(() => {
    if (!h) return null;
    const own = anyCage(params?.cage);
    if (!own) return h.rest as Cage;
    return sameSize(own, h.cage) ? own : (h.cage as Cage);
  }, [h, params?.cage]);
  const camera = h ? liveCamera(h.camera, read!.orbit, orbitOn ? orbitStore.get().cam : null, viewFields) : null;
  const lens = h && camera ? lensFor(camera, h.width, h.height) : null;

  const soft = params?.soft === true;
  const softRadius = Math.min(6, Math.max(0.1, Number(params?.softRadius) || 1.5));
  const softShape = isFalloffShape(params?.softShape) ? params.softShape : 'smooth';
  const live = useRef({ cage, lens, soft, softRadius, softShape, depth, wired: cageWired, h });
  live.current = { cage, lens, soft, softRadius, softShape, depth, wired: cageWired, h };

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof Rect)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const toggleSoft = () => ed.setParam(nodeId, 'soft', !live.current.soft);
  useFalloffKey(toggleSoft, !cageWired);

  const write = (c: Cage) => ed.setParam(nodeId, 'cage', cageParam(c));
  const count = cage ? cage.cols * cage.rows * cage.layers : 0;
  const selIdx = Math.min(sel, Math.max(0, count - 1));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { cage: c, lens: l, wired } = live.current;
      const step = arrowStep(e.key, e.shiftKey);
      if (!step || !c || !l || wired) return;
      const to = nudgeInPlane(l, pointOf(c, selIdx), step.dx, step.dy);
      if (!to) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      write(displaceCage(c, selIdx, to, live.current.soft ? live.current.softRadius : 0, live.current.softShape));
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selIdx, nodeId]);

  if (!rect || !h || !cage || !lens) return <div ref={root} className="rs-giz" />;

  const placed = placeCage(lens, cage);
  const pairs = cagePairs(cage);
  const per = cage.cols * cage.rows;
  const sp = (i: number) => ({ x: rect.l + placed[i].x * rect.w, y: rect.t + placed[i].y * rect.h });
  const hit = handleSize(placed, pairs, rect.w, rect.h);
  const fade = (i: number) => (cage.layers > 1 ? 1 - 0.55 * (layerOf(cage, i) / (cage.layers - 1)) : 1);

  const start = (e: ReactPointerEvent, i: number) => {
    const now = live.current;
    if (now.wired || !now.cage || !now.lens || (e.button !== 0 && e.pointerType === 'mouse')) return;
    e.stopPropagation();
    e.preventDefault();
    setSel(i);
    const r0 = stage.current?.getBoundingClientRect();
    if (!r0 || !r0.width) return;
    const g0 = toFrame(e.clientX, e.clientY, r0);
    const grab = { x: g0[0], y: g0[1] };
    const cage0 = now.cage;
    const lens0 = now.lens;
    const p0 = pointOf(cage0, i);
    const useSoft = now.soft;
    const ringAt = (c: Cage) => {
      const q = placeCage(lens0, c)[i];
      setRing({ x: rect.l + q.x * rect.w, y: rect.t + q.y * rect.h, r: falloffPixels(lens0, pointOf(c, i), live.current.softRadius, rect.w, rect.h) });
    };
    ed.beginHold();
    setBusy(true);
    if (useSoft) ringAt(cage0);
    const stopRadius = useSoft ? trackFalloffRadius(() => live.current.softRadius, (r) => ed.setParam(nodeId, 'softRadius', Number(r.toFixed(3))), { min: 0.1, max: 6 }, e.nativeEvent) : () => {};
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const f = toFrame(ev.clientX, ev.clientY, r);
      const to = live.current.depth ? moveInDepth(lens0, p0, grab.y, f[1]) : moveInPlane(lens0, p0, grab, { x: f[0], y: f[1] });
      if (!to) return;
      const next = displaceCage(cage0, i, to, useSoft ? live.current.softRadius : 0, live.current.softShape);
      write(next);
      if (useSoft) ringAt(next);
    }, (_ev, cancelled) => {
      stopRadius();
      setBusy(false);
      setRing(null);
      ed.endHold(cancelled);
    });
  };
  const reset = () => {
    ed.setParam(nodeId, 'cage', []);
    setSel(0);
  };

  const note = cageWired ? 'Points come from the wire' : depth ? 'Depth: drag a point up or down' : orbitOn ? 'Drag a point in this view' : 'Drag the points';
  const help = `${HELP}${orbitOn ? '' : ' Turn on Orbit view to look around and pull points in depth.'}`;

  return (
    <div ref={root} className={`rs-giz rs-warp rs-warp3d${busy ? ' is-busy' : ''}`} data-kind="mesh-warp-3d" data-busy={busy ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        {!cageWired && pairs.map(([a, b], k) => {
          if (!placed[a].visible || !placed[b].visible) return null;
          const A = sp(a);
          const B = sp(b);
          const o = Math.min(fade(a), fade(b));
          const d = `M${A.x.toFixed(1)} ${A.y.toFixed(1)}L${B.x.toFixed(1)} ${B.y.toFixed(1)}`;
          return (
            <g key={k} pointerEvents="none" opacity={o}>
              <path className="rs-giz__line rs-giz__line--under" d={d} style={{ strokeWidth: 2.5 }} />
              <path className="rs-giz__line" d={d} style={{ strokeWidth: 1 }} />
            </g>
          );
        })}
        {ring && soft && <FalloffCircle cx={ring.x} cy={ring.y} r={ring.r} />}
        {!cageWired && placed.map((q, i) => {
          if (!q.visible) return null;
          const c = sp(i);
          const on = i === selIdx;
          return (
            <g key={i} className="rs-giz__h" data-nodrag data-warp3d={i} data-layer={Math.floor(i / per)} data-selected={on ? '1' : '0'} transform={`translate(${c.x} ${c.y})`} opacity={on ? 1 : fade(i)} onPointerDown={(e) => start(e, i)}>
              <title>Drag to move</title>
              <circle className="rs-giz__hit" r={hit / 2} />
              <circle className="rs-giz__knob" r={on ? 6 : 4.5} style={on ? { fill: 'var(--accent)', stroke: '#fff' } : undefined} />
            </g>
          );
        })}
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <HelpButton text={help} />
            {/* on a phone the row is tight: the hint is left out (the pressed Depth button shows the mode) so Orbit view stays in reach */}
            {(!phone || cageWired) && <span className="rs-giz__note" role="status">{note}</span>}
            {!cageWired && (
              <>
                <button
                  className={`rs-btn rs-btn--ghost${depth ? ' is-on' : ''}`}
                  data-testid="warp3d-depth"
                  aria-pressed={depth}
                  title="Depth: drag a point up to push it away, down to pull it towards you."
                  style={phone ? { minWidth: 40, height: 40 } : undefined}
                  onClick={() => setDepth((d) => !d)}
                >
                  Depth
                </button>
                <button
                  className={`rs-btn rs-btn--ghost${soft ? ' is-on' : ''}`}
                  data-testid="warp-soft"
                  aria-pressed={soft}
                  aria-label="Proportional Edit"
                  title="Proportional Edit (O): dragging a point softly pulls the points near it along."
                  style={phone ? { width: 40, height: 40, minWidth: 40, padding: 0 } : undefined}
                  onClick={toggleSoft}
                >
                  {phone ? (
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <circle cx="11" cy="11" r="9" strokeDasharray="3 3" />
                      <circle cx="11" cy="11" r="2.5" fill="currentColor" />
                    </svg>
                  ) : (
                    'Proportional Edit'
                  )}
                </button>
                <button className="rs-btn rs-btn--ghost" data-testid="warp3d-reset" title="Put every point back where it started." onClick={reset}>Reset</button>
              </>
            )}
          </div>
        </div>
      </InDock>
    </div>
  );
}
