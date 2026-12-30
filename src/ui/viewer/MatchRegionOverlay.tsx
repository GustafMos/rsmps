import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { clipSeconds, itemsUpstream, wiresInto } from '../../engine/graph';
import { flattenGraph } from '../../engine/group';
import { hasRegion, pictureSources, referenceIndex, referenceList } from '../../engine/nodes/time/match-cut.node';
import type { ImageValue } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { toImage, type Params, type ScreenRect, type V2 } from './box2d';
import { CROP_CORNERS, cropCursor, cropHandleAt, cropMovePatch, cropPatch, cropRectOf, type CropHandle } from './cropBox';
import { isCoarse } from './GizmoShapes';
import { useShell } from '../responsive/shellStore';
import { endPick, startPick } from './matchPick';
import { HelpButton, InDock, useIsPhone } from './toolDock';

/** A drag shorter than this (screen px, either way) is a tap: it draws nothing and keeps the box there was. */
const MIN_DRAG = 12;

/**
 * Match Cut, "Draw pattern": the box on the reference picture. Drag on the picture to draw it; corners resize it, dragging inside
 * moves it (the crop frame's maths). The row under the picture (phone) picks which picture, and Done goes back. One undo step per drag.
 */
export function MatchRegionOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const app = useApp();
  const { ed, io } = app;
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const root = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number; l: number; t: number; bw: number; bh: number } | null>(null);
  const [busy, setBusy] = useState(false);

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

  const graph = useEd((s) => s.graph);
  // the reference picture: what is wired into Pictures, looked up in the flattened graph (wires may come from outside a group)
  const view = flattenGraph(graph);
  const fullId = ed.fullId(nodeId);
  const wires = wiresInto(view.graph, view.alias.get(fullId) ?? fullId, 'pictures');
  const sources = pictureSources(
    wires.length,
    (w) => itemsUpstream(view.graph, ed.registry, wires[w].from.node),
    (w, i) => clipSeconds(view.graph, ed.registry, wires[w].from.node, i, (a) => io.library.assetInfo(a)),
  );
  const list = referenceList(sources, Number(node?.params.frameStep ?? 0.5), graph.project.duration);
  const at = referenceIndex(Number(node?.params.refPicture ?? 1), list.length);
  const shown = list[at];
  const from = shown && wires[shown.w]?.from;
  // its size (the box is kept as fractions of it): drawn once, small
  const [size, setSize] = useState<{ key: string; w: number; h: number } | null>(null);
  const key = from ? `${from.node}:${from.port}:${shown.i}:${shown.t}` : '';
  useEffect(() => {
    if (!from) return;
    void io.evaluate(ed.state.graph, from.node, {
      port: from.port,
      item: shown.i,
      seconds: shown.t,
      proxy: 0.25,
      use: async (v) => {
        const img = v as ImageValue | null;
        if (img) setSize({ key, w: img.width, h: img.height });
      },
    }).catch(() => undefined);
  }, [key, io, ed]);

  if (!node) return <div ref={root} className="rs-giz" />;
  const drawn = hasRegion(node.params);
  const params: Params = { position: node.params.regionPos ?? [0, 0], size: node.params.regionSize ?? [0, 0] };
  const dims = { w: Math.max(1, size?.w ?? 1), h: Math.max(1, size?.h ?? 1) };

  /** Where the whole reference picture lies on the stage (it is fitted inside the frame), on screen. */
  const onStage = (r: ScreenRect): ScreenRect => {
    const k = Math.min(r.width / dims.w, r.height / dims.h);
    return { left: r.left + (r.width - dims.w * k) / 2, top: r.top + (r.height - dims.h * k) / 2, width: dims.w * k, height: dims.h * k };
  };
  const picture = (): ScreenRect => onStage(stage.current!.getBoundingClientRect());
  const img = (ev: { clientX: number; clientY: number }, r: ScreenRect): V2 => toImage({ x: ev.clientX, y: ev.clientY }, r, dims);
  const write = (patch: Record<string, unknown>) => {
    const p = patch as { position?: unknown; size?: unknown };
    ed.setParams(nodeId, { ...(p.position ? { regionPos: p.position } : {}), ...(p.size ? { regionSize: p.size } : {}) }, `match-region:${nodeId}`);
  };
  const begin = (e: ReactPointerEvent, onMove: (ev: PointerEvent) => void, keep: (ev: PointerEvent) => boolean = () => true) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    ed.beginHold();
    setBusy(true);
    trackPointer(e.nativeEvent, onMove, (ev, cancelled) => {
      setBusy(false);
      ed.endHold(cancelled || !keep(ev));
    });
  };
  const draw = (e: ReactPointerEvent) => {
    const start = img(e, picture());
    const clamp = (p: V2): V2 => ({ x: Math.min(dims.w, Math.max(0, p.x)), y: Math.min(dims.h, Math.max(0, p.y)) });
    const a = clamp(start);
    const far = (ev: PointerEvent) => Math.abs(ev.clientX - e.clientX) >= MIN_DRAG && Math.abs(ev.clientY - e.clientY) >= MIN_DRAG;
    const r4 = (v: number) => Number(v.toFixed(4));
    let made = false;
    begin(e, (ev) => {
      made ||= far(ev);
      if (!made) return;
      const b = clamp(img(ev, picture()));
      write({ position: [r4(Math.min(a.x, b.x) / dims.w), r4(Math.min(a.y, b.y) / dims.h)], size: [r4(Math.abs(b.x - a.x) / dims.w), r4(Math.abs(b.y - a.y) / dims.h)] });
    }, far);
  };
  const handle = (e: ReactPointerEvent, h: CropHandle) => {
    const g = img(e, picture());
    if (h === 'move') return begin(e, (ev) => {
      const p = img(ev, picture());
      write(cropMovePatch(params, { x: p.x - g.x, y: p.y - g.y }, dims));
    });
    const c0 = cropHandleAt(cropRectOf(params, dims), h);
    begin(e, (ev) => {
      const p = img(ev, picture());
      write(cropPatch(params, h, { x: p.x + c0.x - g.x, y: p.y + c0.y - g.y }, dims));
    });
  };
  const step = (by: number) => ed.setParams(nodeId, { refPicture: ((at + by + list.length) % list.length) + 1, regionSize: [0, 0] });

  let svg = null;
  if (rect && size && size.key === key) {
    const s = onStage(rect);
    const x = s.left - rect.left + rect.l;
    const y = s.top - rect.top + rect.t;
    const k = s.width / dims.w;
    const c = cropRectOf(params, dims);
    const box = { x: x + c.x0 * k, y: y + c.y0 * k, w: (c.x1 - c.x0) * k, h: (c.y1 - c.y0) * k };
    svg = (
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <rect className="rs-subject__area" data-draw data-nomenu data-testid="match-region-area" x={x} y={y} width={s.width} height={s.height} onPointerDown={draw} onDoubleClick={(e) => e.stopPropagation()} />
        {drawn && (
          <>
            <path className="rs-crop__dim" d={`M${x},${y}h${s.width}v${s.height}h${-s.width}z M${box.x},${box.y}h${box.w}v${box.h}h${-box.w}z`} fillRule="evenodd" pointerEvents="none" />
            <rect className="rs-b2d__body rs-giz__h" data-nodrag data-draw data-nomenu data-testid="match-region-box" x={box.x} y={box.y} width={box.w} height={box.h} onPointerDown={(e) => handle(e, 'move')}>
              <title>Drag to move the box</title>
            </rect>
            <rect className="rs-giz__line rs-giz__line--under" x={box.x} y={box.y} width={box.w} height={box.h} pointerEvents="none" />
            <rect className="rs-giz__line rs-b2d__edge" x={box.x} y={box.y} width={box.w} height={box.h} pointerEvents="none" />
            {CROP_CORNERS.map((h) => {
              const p = cropHandleAt(c, h);
              return (
                <g key={h} className="rs-giz__h rs-crop__h" data-nodrag data-draw data-nomenu data-testid={`match-region-${h}`} transform={`translate(${x + p.x * k} ${y + p.y * k})`} style={{ cursor: cropCursor(h) }} onPointerDown={(e) => handle(e, h)}>
                  <circle className="rs-giz__hit" r={isCoarse() ? 22 : 12} />
                  <rect className="rs-giz__knob" x={-4} y={-4} width={8} height={8} />
                </g>
              );
            })}
          </>
        )}
      </svg>
    );
  }

  return (
    <div ref={root} className={`rs-giz rs-b2d rs-crop rs-subject${busy ? ' is-busy' : ''}`}>
      {svg}
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip" data-testid="match-region-bar">
            {list.length > 1 && (
              <>
                <button className="rs-btn rs-btn--icon" onClick={() => step(-1)} aria-label="Previous picture">‹</button>
                <span className="rs-giz__note rs-num" role="status">{at + 1} / {list.length}</span>
                <button className="rs-btn rs-btn--icon" onClick={() => step(1)} aria-label="Next picture">›</button>
              </>
            )}
            {/* only until there is a box: a phone's row has no room to spare */}
            {!drawn && <span className="rs-giz__note" role="status">Drag a box</span>}
            <HelpButton text="Drag a box around the pattern you want found: a shape, a thing, a detail. Drag a corner to resize it, drag inside to move it. The arrows pick which picture to draw on. Then press Done." />
            <button className={`rs-btn${drawn ? ' rs-btn--primary' : ''}`} onClick={() => endPick(app)}>Done</button>
          </div>
        </div>
      </InDock>
    </div>
  );
}

/** Custom region with no box yet: the next step, right by the picture. */
export function DrawPatternButton({ nodeId }: { nodeId: string }) {
  const app = useApp();
  const phone = useIsPhone();
  const tab = useShell((s) => s.tab);
  return (
    <InDock>
      <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
        <button className="rs-btn rs-btn--primary rs-b2d__movethis" data-testid="draw-pattern" onClick={() => startPick(app, nodeId, phone ? tab : null)}>
          Draw pattern
        </button>
      </div>
    </InDock>
  );
}
