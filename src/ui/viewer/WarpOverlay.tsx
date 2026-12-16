import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Icon } from '../components/Icon';
import { meshKeyInfo, meshKeyPlace, meshShownAt, meshWiredFromElsewhere } from '../lib/meshKeying';
import { limitMove, meshFolds, meshFor, meshLines, regularMesh, UNIT_QUAD, validCorners, type Mesh, type Pt } from '../../engine/lib/warp';
import { isFalloffShape } from '../../engine/lib/falloff';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { HelpButton, InDock, useIsPhone } from './toolDock';
import { FalloffCircle } from './FalloffCircle';
import { trackFalloffRadius, useFalloffKey } from './falloffTool';
import { clampPt, displaceMesh, meshHitSize, nudgeOf, roundPt, toFrame, TOUCH } from './warpHandles';

type Rect = { l: number; t: number; w: number; h: number; bw: number; bh: number };

/**
 * Handles on the picture for Corner Pin (four numbered corners) and Mesh Warp (one point per mesh crossing). Drag a handle to move it
 * (ONE undo step per drag); with a handle selected the arrow keys nudge it by one picture pixel, Shift by ten. Handles may leave the
 * picture (-0.5 to 1.5). "Reset" in the tool row puts the corners / mesh back as one undo step. It writes the node's own settings only.
 */
export function WarpOverlay({ nodeId, kind, stage, width, height }: { nodeId: string; kind: 'corner-pin' | 'mesh-warp'; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const level = useEd((s) => s.level);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [sel, setSel] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [ring, setRing] = useState<Pt | null>(null); // centre of the falloff circle while dragging with Proportional Edit
  const phone = useIsPhone();
  const isPin = kind === 'corner-pin';

  // Mesh Warp keys: a Mesh Keyframes node wired into Mesh (made by the Key button) animates the mesh; the handles then show the mesh at the play head
  const keyInfo = useMemo(() => (kind === 'mesh-warp' ? meshKeyInfo(level, nodeId) : null), [level, nodeId, kind]);
  const external = kind === 'mesh-warp' && !keyInfo && meshWiredFromElsewhere(level, nodeId);
  useSyncExternalStore(
    (fn) => (keyInfo ? io.player.subscribe(fn) : () => {}),
    () => (keyInfo ? io.player.getState().seconds : 0),
  );
  const clock = ed.keyClock();
  const paramCols = Math.max(2, Math.min(12, Math.round(Number(params?.cols) || 4)));
  const paramRows = Math.max(2, Math.min(12, Math.round(Number(params?.rows) || 4)));
  const smooth = params?.smooth !== 'linear';
  const corners = validCorners(params?.corners) ?? UNIT_QUAD;
  const mesh = isPin ? regularMesh(2, 2) : keyInfo ? meshShownAt(keyInfo, clock) : meshFor(params?.mesh, paramCols, paramRows);
  const cols = isPin ? 2 : mesh[0].length;
  const rows = isPin ? 2 : mesh.length;
  const keyPlace = keyInfo ? meshKeyPlace(keyInfo, clock) : null;
  const soft = !isPin && params?.soft === true;
  const softRadius = Math.min(1.5, Math.max(0.05, Number(params?.softRadius) || 0.6));
  const softShape = isFalloffShape(params?.softShape) ? params.softShape : 'smooth';
  // what the keyboard and the drag see, always the latest
  const live = useRef({ corners, mesh, soft, softRadius, softShape, smooth, keyed: !!keyInfo, external });
  live.current = { corners, mesh, soft, softRadius, softShape, smooth, keyed: !!keyInfo, external };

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

  const toggleSoft = () => ed.setParam(nodeId, 'soft', !live.current.soft);
  useFalloffKey(toggleSoft, !isPin);
  const count = isPin ? 4 : cols * rows;
  const selIdx = Math.min(sel, count - 1);
  const pointAt = (i: number): Pt => (isPin ? live.current.corners[i] : live.current.mesh[Math.floor(i / cols)][i % cols]);
  /** Writes one moved handle to the node's own setting. */
  const writePoint = (i: number, p: Pt) => {
    const q = roundPt(clampPt(p));
    const next = live.current.corners.map((c, k) => (k === i ? q : roundPt(c)));
    ed.setParam(nodeId, 'corners', next);
  };
  /**
   * Mesh Warp: point `i` goes by `d` from `from` (the mesh when the move began); with Proportional Edit the points near it follow. The result
   * never folds the picture over itself (limitMove): the point stops at the limit.
   */
  /** Mesh Warp: write a mesh. Keyed: it becomes the key at the play head (replaces the key there, else a new one), quietly, like a keyed handle. */
  const writeMesh = (next: Mesh) => {
    if (live.current.keyed) ed.keyMesh(nodeId, next, height / Math.max(1, width), { quiet: true, coalesce: `warp:${nodeId}` });
    else ed.setParam(nodeId, 'mesh', next);
  };
  const moveMesh = (from: Mesh, i: number, d: Pt, radius: number) => {
    const cur = live.current.mesh;
    const smooth = live.current.smooth;
    const wanted = displaceMesh(from, i, d, soft ? radius * width : 0, width, height, live.current.softShape);
    let next = limitMove(cur, wanted, smooth).map((row) => row.map((c) => roundPt(c)));
    if (meshFolds(next, smooth) && !meshFolds(cur, smooth)) next = cur.map((row) => row.map((c) => roundPt(c)));
    writeMesh(next);
    return next;
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || live.current.external) return;
      const by = nudgeOf(e.key, e.shiftKey, width, height);
      if (!by) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ed.beginHold();
      if (isPin) writePoint(selIdx, [pointAt(selIdx)[0] + by[0], pointAt(selIdx)[1] + by[1]]);
      else moveMesh(live.current.mesh, selIdx, by, live.current.softRadius);
      ed.endHold();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selIdx, nodeId, width, height, cols, rows, kind]);

  if (!rect) return <div ref={root} className="rs-giz" />;

  const sp = (p: Pt) => ({ x: rect.l + p[0] * rect.w, y: rect.t + p[1] * rect.h });
  const start = (e: ReactPointerEvent, i: number) => {
    if (live.current.external || (e.button !== 0 && e.pointerType === 'mouse')) return;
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
    const mesh0 = live.current.mesh;
    const useSoft = !isPin && live.current.soft;
    if (useSoft) setRing(at);
    // the wheel or a two-finger pinch changes the falloff radius while a point is held
    const stopRadius = useSoft ? trackFalloffRadius(() => live.current.softRadius, (r) => ed.setParam(nodeId, 'softRadius', Number(r.toFixed(3))), { min: 0.05, max: 1.5 }, e.nativeEvent) : () => {};
    let last: Pt = at;
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !r.width) return;
      const p = toFrame(ev.clientX, ev.clientY, r);
      last = [p[0] + gap[0], p[1] + gap[1]];
      if (isPin) return writePoint(i, last);
      const m = moveMesh(mesh0, i, [last[0] - at[0], last[1] - at[1]], live.current.softRadius);
      if (useSoft) setRing(m[Math.floor(i / cols)][i % cols]);
    }, (_ev, cancelled) => {
      stopRadius();
      setBusy(false);
      setRing(null);
      ed.endHold(cancelled);
    });
  };
  const reset = () => {
    if (isPin) ed.setParam(nodeId, 'corners', UNIT_QUAD.map((p) => [...p]));
    else if (keyInfo) ed.keyMesh(nodeId, regularMesh(cols, rows), height / Math.max(1, width)); // keyed: only the key at the play head goes back to a regular grid
    else ed.setParam(nodeId, 'mesh', []);
    setSel(0);
  };
  const keyNow = () => ed.keyMesh(nodeId, live.current.mesh, height / Math.max(1, width));
  const jump = (seconds: number | null) => { if (seconds !== null) io.player.seek(seconds); };

  let outline: string;
  let handles: { p: Pt; label: string | null }[];
  let hit = TOUCH;
  if (isPin) {
    outline = `${corners.map((c, i) => `${i ? 'L' : 'M'}${sp(c).x.toFixed(1)} ${sp(c).y.toFixed(1)}`).join('')}Z`;
    handles = corners.map((p, i) => ({ p, label: String(i + 1) }));
  } else {
    const segs = external ? new Float32Array(0) : meshLines(mesh, smooth, 4);
    const d: string[] = [];
    for (let i = 0; i < segs.length; i += 4) {
      const a = sp([segs[i], segs[i + 1]]);
      const b = sp([segs[i + 2], segs[i + 3]]);
      d.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }
    outline = d.join('');
    handles = external ? [] : mesh.flat().map((p) => ({ p, label: null }));
    hit = meshHitSize(mesh, rect.w, rect.h);
  }
  const help = isPin
    ? 'Drag the four numbered corners onto the corners of the surface. Select a corner and press the arrow keys to nudge it by one pixel (Shift for ten). Corners can go outside the picture.'
    : 'Drag any point to bend the picture. Points stop before the picture would fold over itself. Switch on Proportional Edit (or press O) to pull the points near a dragged point along softly; the wheel or a two-finger pinch changes how far it reaches while you drag. Select a point and press the arrow keys to nudge it by one pixel (Shift for ten). Use Columns and Rows in the settings for more points. Press Key to animate the mesh: move the play-head and drag the points, and each new shape is saved as a key.';

  return (
    <div ref={root} className={`rs-giz rs-warp${busy ? ' is-busy' : ''}`} data-kind={kind} data-busy={busy ? '1' : ''}>
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <path className="rs-giz__line rs-giz__line--under" d={outline} pointerEvents="none" style={isPin ? undefined : { strokeWidth: 3 }} />
        <path className="rs-giz__line" d={outline} pointerEvents="none" style={isPin ? undefined : { strokeWidth: 1.25 }} />
        {ring && soft && <FalloffCircle cx={sp(ring).x} cy={sp(ring).y} r={softRadius * rect.w} />}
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
            <span className="rs-giz__note" role="status">{isPin ? 'Drag the corners' : external ? 'Points come from the wire' : keyPlace ? (keyPlace.count === 0 ? 'No keys yet' : keyPlace.here >= 0 ? `Key ${keyPlace.here + 1} of ${keyPlace.count}` : 'Between keys') : 'Drag the points'}</span>
            {!isPin && !external && (
              <button
                className={`rs-btn rs-btn--ghost rs-warp__key${keyPlace ? (keyPlace.here >= 0 ? ' is-here' : ' is-keyed') : ''}`}
                data-testid="warp-key"
                aria-label={keyPlace ? (keyPlace.here >= 0 ? 'Update the key here' : 'Add a key here') : 'Key the mesh'}
                title={keyPlace ? 'Save the shape shown now as a key at the play head.' : 'Animate the mesh: adds a Mesh Keyframes node with the shape shown now as the first key.'}
                onClick={keyNow}
              >
                <Icon name="diamond" size={14} />
                <span>Key</span>
              </button>
            )}
            {keyPlace && keyPlace.count > 0 && (
              <>
                <button className="rs-btn rs-btn--ghost" data-testid="warp-key-prev" aria-label="Previous key" title="Go to the previous key" disabled={keyPlace.prev === null} onClick={() => jump(keyPlace.prev)}><Icon name="chevronLeft" size={14} /></button>
                <button className="rs-btn rs-btn--ghost" data-testid="warp-key-next" aria-label="Next key" title="Go to the next key" disabled={keyPlace.next === null} onClick={() => jump(keyPlace.next)}><Icon name="chevronRight" size={14} /></button>
                <button className="rs-btn rs-btn--ghost" data-testid="warp-key-delete" aria-label="Delete key" title="Delete the key at the play head" disabled={keyPlace.here < 0} onClick={() => ed.deleteMeshKey(nodeId)}>{phone ? <Icon name="trash" size={14} /> : 'Delete key'}</button>
              </>
            )}
            {!isPin && !external && (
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
            )}
            {!external && <button className="rs-btn rs-btn--ghost" data-testid="warp-reset" title={isPin ? 'Put the four corners back on the corners of the picture.' : keyInfo ? 'Put the key at the play head back on a regular grid.' : 'Put every point back on a regular grid.'} onClick={reset}>Reset</button>}
          </div>
        </div>
      </InDock>
    </div>
  );
}
