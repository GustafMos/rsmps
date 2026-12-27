import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { AnyNodeDef } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { drivenParams } from '../lib/xform3d';
import { useApp, useEd } from '../store/context';
import { shapeOutputSize } from '../../engine/lib/crop-shape';
import { HelpButton, InDock } from './toolDock';
import { isCoarse } from './GizmoShapes';
import { keyedSettings, paramsWithKeys, writeHandlePatch } from './keyedHandles';
import { toImage, toScreen, type Dims, type Params, type Ranges, type ScreenRect, type V2 } from './box2d';
import { CROP_CORNERS, CROP_SIDES, cropCaps, cropCursor, cropHandleAt, cropMovePatch, cropPatch, cropRectOf, cropSizeOf, isFullCrop, lockedRatio, resetPatch, type CropHandle } from './cropBox';
import { cropBlockedReason, setCropEditing } from './cropView';
import type { GoingOut } from './goingOut';

const hitR = (coarse: boolean) => (coarse ? 22 : 12);

/**
 * The crop frame on the picture for a Crop node (the maths is in cropBox.ts). While it is up the viewer shows the node's INPUT, so you see
 * what you cut away (Root.tsx hands the viewer a copy of the graph in which this node passes its input through; the saved project keeps
 * the real one). Corners and sides drag the edges, a drag inside slides the frame. Every drag writes the node's normal settings in the
 * mode it is in, and is ONE undo step. A setting driven by a wire is greyed and does not drag.
 * `editing` false = "Edit crop" is off or the picture is going out: the viewer shows the cropped result and only the tool row is drawn.
 */
export function CropHandles({ nodeId, fullId, def, editing, blocked, stage, width, height }: { nodeId: string; fullId: string; def: AnyNodeDef; editing: boolean; blocked: Exclude<GoingOut, null> | null; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const edges = useEd((s) => s.level.edges);
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<(ScreenRect & { l: number; t: number; bw: number; bh: number }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dims: Dims = useMemo(() => ({ w: width, h: height }), [width, height]);
  const showFrame = editing && !blocked;

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.parentElement?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { left: r.left, top: r.top, width: r.width, height: r.height, l: r.left - o.left, t: r.top - o.top, bw: o.width, bh: o.height };
      setRect((cur) => (cur && (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.25) ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const keyed = useMemo(() => keyedSettings(ed.level, nodeId, def), [ed, def, edges, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const seconds = useSyncExternalStore(
    (fn) => (keyed.size ? io.player.subscribe(fn) : () => {}),
    () => (keyed.size ? io.player.getState().seconds : 0),
  );
  const params = useMemo(() => paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock()), [ed, def, node?.params, keyed, seconds, nodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranges = def.params as unknown as Ranges;
  const driven = useMemo(() => drivenParams(def, edges.filter((e) => e.to.node === nodeId && !keyed.has(e.to.port)).map((e) => e.to.port)), [def, edges, nodeId, keyed]);
  const wired = (h: CropHandle) => cropCaps(params, h).some((n) => driven.has(n));

  // The viewer shows the cropped picture until the copy of the graph with this node passing through has been drawn: do not put the frame
  // over the wrong size. It waits for the picture size to change (or, when nothing is cut away, shows at once, or after a moment).
  const sizeKey = `${width}x${height}`;
  const armed = useRef(sizeKey);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!editing) return;
    armed.current = sizeKey;
    setLate(false);
    const t = window.setTimeout(() => setLate(true), 1500);
    return () => window.clearTimeout(t);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = showFrame && (isFullCrop(params, dims) || sizeKey !== armed.current || late);

  if (!node || !rect) return <div ref={root} className="rs-giz" />;

  const coarse = isCoarse();
  const cr = cropRectOf(params, dims);
  const sp = (p: V2): V2 => {
    const s = toScreen(p, rect, dims);
    return { x: s.x - rect.left + rect.l, y: s.y - rect.top + rect.t };
  };
  const a = sp({ x: cr.x0, y: cr.y0 });
  const b = sp({ x: cr.x1, y: cr.y1 });
  const fw = b.x - a.x;
  const fh = b.y - a.y;
  const picture = { x: rect.l, y: rect.t, w: rect.width, h: rect.height };
  const minEdge = coarse ? 72 : 48;
  const ratio = lockedRatio(params);
  // a fixed shape is sized from its corners only
  const sides = ratio ? [] : CROP_SIDES.filter((h) => ((h === 'l' || h === 'r') ? fh : fw) >= minEdge);
  const out = ratio && params.outSize !== 'cut' ? shapeOutputSize(ratio) : null;
  const size = showFrame ? (out ? { w: out.width, h: out.height } : cropSizeOf(params, dims)) : { w: width, h: height };
  const full = isFullCrop(params, dims);
  const anyWired = (['move', 'tl', 'br'] as CropHandle[]).some(wired) || (params.mode === 'margins' && ['left', 'right', 'top', 'bottom'].some((n) => driven.has(n)));
  const mouseDim = (h: string) => (busy && busy !== h ? ' is-dim' : '');

  const live = (): { r: ScreenRect; start: Params } | null => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || !r.width || !ed.state.level.nodes.some((x) => x.id === nodeId)) return null;
    return { r, start: paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock()) };
  };
  const begin = (e: ReactPointerEvent, what: string, onMove: (ev: PointerEvent, r: ScreenRect) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    setBusy(what);
    trackPointer(e.nativeEvent, (ev) => {
      const r = stage.current?.getBoundingClientRect();
      if (r && r.width) onMove(ev, r);
    }, (_ev, cancelled) => {
      setBusy(null);
      ed.endHold(cancelled);
    });
  };
  const img = (ev: { clientX: number; clientY: number }, r: ScreenRect): V2 => toImage({ x: ev.clientX, y: ev.clientY }, r, dims);
  const start = (e: ReactPointerEvent, h: CropHandle) => {
    const L = live();
    if (!L || wired(h)) return;
    const g = img(e, L.r);
    if (h === 'move') {
      begin(e, 'move', (ev, r) => {
        const p = img(ev, r);
        writeHandlePatch(ed, nodeId, cropMovePatch(L.start, { x: p.x - g.x, y: p.y - g.y }, dims), keyed, 'crop-move');
      });
      return;
    }
    // the pointer may not be exactly on the handle: keep that gap, so the edge does not jump
    const c0 = cropHandleAt(cropRectOf(L.start, dims), h);
    const gap = { x: c0.x - g.x, y: c0.y - g.y };
    begin(e, h, (ev, r) => {
      const p = img(ev, r);
      writeHandlePatch(ed, nodeId, cropPatch(L.start, h, { x: p.x + gap.x, y: p.y + gap.y }, dims, ranges), keyed, `crop-${h}`);
    });
  };
  const reset = () => {
    ed.beginHold();
    writeHandlePatch(ed, nodeId, resetPatch(params), keyed, 'crop-reset');
    ed.endHold(false);
  };

  const inner = `M${a.x},${a.y}h${fw}v${fh}h${-fw}z`;
  const dimPath = `M${picture.x},${picture.y}h${picture.w}v${picture.h}h${-picture.w}z ${inner}`;
  const T = (n: number) => ({ x: a.x + (fw * n) / 3, y: a.y + (fh * n) / 3 });
  const knob = (h: CropHandle) => {
    const at = sp(cropHandleAt(cr, h));
    const corner = h.length === 2;
    const w = wired(h);
    return (
      <g key={h} className={`rs-giz__h rs-crop__h${w ? ' is-wired' : ''}${mouseDim(h)}`} data-nodrag data-crop={h} transform={`translate(${at.x} ${at.y})`} style={w ? undefined : { cursor: cropCursor(h) }} onPointerDown={(e) => start(e, h)}>
        <title>{w ? 'Set by a wire' : corner ? 'Drag to crop from this corner' : 'Drag to crop from this side'}</title>
        <circle className="rs-giz__hit" r={hitR(coarse)} />
        <rect className="rs-giz__knob" x={corner ? -4 : -3} y={corner ? -4 : -3} width={corner ? 8 : 6} height={corner ? 8 : 6} />
      </g>
    );
  };
  const moveWired = wired('move');

  return (
    <div ref={root} className={`rs-giz rs-b2d rs-crop${busy ? ' is-busy' : ''}`} data-busy={busy ?? ''} data-ready={ready ? '1' : '0'}>
      {ready && (
        <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
          <path className="rs-crop__dim" d={dimPath} fillRule="evenodd" pointerEvents="none" />
          <rect className={`rs-b2d__body rs-giz__h${moveWired ? ' is-wired' : ''}`} x={a.x} y={a.y} width={fw} height={fh} data-nodrag data-crop="move" onPointerDown={(e) => start(e, 'move')}>
            <title>{moveWired ? 'Set by a wire' : 'Drag to slide the frame'}</title>
          </rect>
          <rect className="rs-giz__line rs-giz__line--under" x={a.x} y={a.y} width={fw} height={fh} pointerEvents="none" />
          <rect className={`rs-giz__line rs-b2d__edge${anyWired ? ' is-wired' : ''}`} x={a.x} y={a.y} width={fw} height={fh} pointerEvents="none" />
          {busy && (
            <g className="rs-crop__thirds" pointerEvents="none">
              {[1, 2].map((n) => (
                <path key={n} d={`M${T(n).x},${a.y}v${fh} M${a.x},${T(n).y}h${fw}`} />
              ))}
            </g>
          )}
          {sides.map(knob)}
          {CROP_CORNERS.map(knob)}
        </svg>
      )}
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip" data-crop-bar>
            <button
              className="rs-btn"
              aria-pressed={editing && !blocked}
              disabled={!!blocked}
              title={blocked ? cropBlockedReason(blocked) : editing ? 'Show the cropped result, without the frame' : 'Show the whole picture with a frame to drag'}
              onClick={() => setCropEditing(fullId, !editing)}
            >Edit crop</button>
            <button className="rs-btn" disabled={!showFrame || full || anyWired} title={full ? 'Nothing is cropped' : 'Show the whole picture again'} onClick={reset}>Reset</button>
            <span className="rs-giz__note rs-num" role="status" title="Size of the cropped picture" data-crop-size style={{ color: 'var(--text)' }}>{size.w} × {size.h}</span>
            <HelpButton text="Drag a corner or side of the frame to choose what to keep. Drag inside the frame to slide it. Press Edit crop to see the cropped result, and again to get the frame back. The exact numbers are in the panel." />
          </div>
        </div>
      </InDock>
    </div>
  );
}

/** A Crop node is selected but another picture is shown: one button that shows it, so its frame can sit on the picture. */
export function ViewCropButton({ nodeId }: { nodeId: string }) {
  const { ed } = useApp();
  return (
    <InDock>
      <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
        <button
          className="rs-btn rs-b2d__movethis"
          data-testid="view-crop"
          title="Shows this Crop node's picture in the viewer, with a frame you can drag to choose what to keep."
          onClick={() => ed.setViewed(ed.fullId(nodeId))}
        >
          View Crop to edit it on the picture
        </button>
      </div>
    </InDock>
  );
}
