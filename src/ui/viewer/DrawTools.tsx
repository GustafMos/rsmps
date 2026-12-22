/**
 * Drawing on the picture with a Draw node: the tool row (in the bar under the picture on a phone), the layer that takes the strokes
 * and shows them until the rendered frame arrives, and the box handles of the Move tool. The maths is in drawLogic.ts.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { MAX_ITEMS, type Item, type RGBA } from '../../engine/lib/drawing/model';
import { setParam } from '../../engine/graph';
import type { ImageValue } from '../../engine/types';
import { ColorPopover } from '../components/ColorPicker';
import { Icon, type IconName } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { NumberField } from '../components/NumberField';
import { parseHex } from '../lib/colorMath';
import { hexOf, isTypingTarget, trackPointer } from '../lib/drag';
import { getRecentColors } from '../lib/recentColors';
import { drivenParams } from '../lib/xform3d';
import { useApp, useEd } from '../store/context';
import { isDriven } from './box2d';
import { drawMatrix, draws, duplicate, gestureItem, invert, layerFrame, readDrawing, reorder, restyle, storedItem, type Brush, type DrawTool, type Point, type Restyle } from './drawLogic';
import { drawStore, setDraw, useDraw } from './drawStore';
import { MoveTool } from './PickTool';
import { keyedSettings, paramsWithKeys } from './keyedHandles';
import { HelpButton, InDock, useIsPhone } from './toolDock';
import './draw.css';

const TOOLS: { id: DrawTool; label: string; icon: IconName; key: string }[] = [
  { id: 'pen', label: 'Pen', icon: 'brush', key: 'p' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser', key: 'e' },
  { id: 'line', label: 'Line', icon: 'line', key: 'l' },
  { id: 'rect', label: 'Rectangle', icon: 'rect', key: 'r' },
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse', key: 'o' },
  { id: 'move', label: 'Move', icon: 'move', key: 'v' },
];

/** A pen has been used: from then on one finger moves the picture. */
let penSeen = false;

/** "Show the drawing": the Draw node is selected, the viewer shows something else. */
export function ShowDrawingButton({ fullId }: { fullId: string }) {
  const { ed } = useApp();
  return (
    <InDock>
      <div className="rs-draw__bar rs-viewer__chip" data-nodrag data-nomenu onPointerDown={(e) => e.stopPropagation()}>
        <button className="rs-btn" onClick={() => ed.setViewed(fullId)} title="Show this Draw node in the viewer, so you can draw on it">Show the drawing</button>
      </div>
    </InDock>
  );
}

/** Where the Draw node's picture lies on the viewed one, and its own shape in pixels. */
function useDrawFrame(nodeId: string, fullId: string, stack: string | undefined, width: number, height: number) {
  const { ed, io } = useApp();
  const fit = useEd((s) => s.level.nodes.find((n) => n.id === stack)?.params.fit);
  const source = useEd((s) => s.level.edges.find((e) => e.to.node === nodeId && e.to.port === 'reference')?.from.node);
  const sourceParams = useEd((s) => s.level.nodes.find((n) => n.id === source)?.params);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // through a Stack the drawing may have another shape than the picture: with "Size from" wired, ask the engine
  useEffect(() => {
    if (!stack || !source) return setSize(null);
    let live = true;
    void io
      .evaluate(ed.state.graph, fullId, {
        port: 'image',
        proxy: 0.25,
        use: async (v) => {
          const image = v as ImageValue | null;
          if (live && image) setSize({ w: image.width, h: image.height });
        },
      })
      .catch(() => undefined);
    return () => void (live = false);
  }, [stack, source, sourceParams, ed, io, fullId]);
  return useMemo(() => {
    // (with nothing wired into "Size from" a layer is rendered at the Stack's own size)
    if (!stack || !size) return { fw: width, fh: height, x: 0, y: 0, w: 1, h: 1 };
    return { fw: size.w, fh: size.h, ...layerFrame(fit ?? 'contain', size.w, size.h, width, height) };
  }, [stack, size, fit, width, height]);
}

interface Props {
  nodeId: string;
  fullId: string;
  stack?: string;
  stage: RefObject<HTMLDivElement | null>;
  box: RefObject<HTMLDivElement | null>;
  width: number;
  height: number;
  /** Fit the picture again (the tool row's height changed). */
  refit: () => void;
}

export function DrawTools({ nodeId, fullId, stack, stage, box, width, height, refit }: Props) {
  const { ed, io } = useApp();
  const { tool } = useDraw();
  const def = io.registry.get('draw')!;
  const frame = useDrawFrame(nodeId, fullId, stack, width, height);
  const cancel = useRef<(() => boolean) | null>(null); // ends the running stroke or drag; true when there was one
  const pick = usePicked(nodeId, tool);
  const picking = useRef(pick);
  picking.current = pick;

  // the keys, while the mouse is over the picture: they win over the app's own shortcuts
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let over = el.matches(':hover');
    const enter = () => (over = true);
    const leave = () => (over = false);
    const key = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector('.rs-dlg')) return;
      const k = e.key.toLowerCase();
      const p = picking.current;
      // while strokes are picked these are theirs (with the mouse over the picture), never the node's
      const onPicked =
        over && p.ids.length && !e.altKey && !document.querySelector('.rs-menu') && !(e.target as Element).closest?.('.rs-cp, [role="dialog"]')
          ? e.ctrlKey || e.metaKey
            ? k === 'd' && p.duplicate
            : k === 'delete' || k === 'backspace'
              ? p.remove
              : k === 'escape' && p.none
          : false;
      if (onPicked) {
        if (!cancel.current?.() && !(e.repeat && k !== 'escape')) onPicked();
      } else if (e.ctrlKey || e.metaKey) return;
      // Escape drops the running stroke; everything else only with the mouse over the picture
      else if (!(k === 'escape' && cancel.current?.())) {
        const t = TOOLS.find((x) => x.key === k);
        if (!over) return;
        else if (k === 'alt') return e.preventDefault(); // held to erase: not the browser's menu
        else if (e.altKey) return;
        else if (k === '[' || k === ']') p.width(Math.min(0.3, Math.max(0.001, p.shownWidth() * (k === '[' ? 0.8 : 1.25))));
        else if (t) setDraw({ tool: t.id });
        else return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    window.addEventListener('keydown', key, true);
    return () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      window.removeEventListener('keydown', key, true);
    };
  }, [box]);

  return (
    <>
      {tool === 'move' ? (
        <MoveTool nodeId={nodeId} def={def} stage={stage} frame={frame} picked={pick.ids} setPicked={pick.set} cancel={cancel} />
      ) : (
        <Strokes nodeId={nodeId} stage={stage} frame={frame} cancel={cancel} />
      )}
      <InDock>
        <ToolRow nodeId={nodeId} box={box} refit={refit} pick={pick} />
      </InDock>
    </>
  );
}

export type Frame = { fw: number; fh: number; x: number; y: number; w: number; h: number };

const newId = (i = 0) => `d${Date.now().toString(36)}${i.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/**
 * The strokes picked with the Move tool (UI state, by item id), and what the tool row and the keys do to them. Dropped with the node
 * (DrawTools is keyed by it) and with the tool; ids that the drawing no longer has are dropped.
 */
function usePicked(nodeId: string, tool: DrawTool) {
  const { ed } = useApp();
  const [all, set] = useState<string[]>([]);
  const raw = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params.items);
  const scale = useEd((s) => Number(s.level.nodes.find((n) => n.id === nodeId)?.params.scale ?? 1)) || 1;
  const items = useMemo(() => readDrawing(raw), [raw]);
  const chosen = useMemo(() => (all.length ? items.filter((i) => all.includes(i.id)) : []), [items, all]);
  useEffect(() => {
    if (chosen.length !== all.length) set(chosen.map((i) => i.id));
  }, [chosen, all]);
  useEffect(() => set([]), [tool]);
  const ids = tool === 'move' ? chosen.map((i) => i.id) : [];

  const write = (next: (list: Item[], ids: Set<string>) => Item[], key?: string) => {
    const node = ed.state.level.nodes.find((n) => n.id === nodeId);
    if (node) ed.commitLevel(setParam(ed.level, nodeId, 'items', next(readDrawing(node.params.items), new Set(ids))), key);
  };
  const style = (how: Restyle, key?: string) => {
    if (!ids.length) return;
    const s = drawStore.get();
    write((list, sel) => restyle(list, sel, how, { color: s.color, width: s.width / scale }), key && `draw-pick:${key}:${ids.join()}`);
  };
  /** Short-side units, as the tool row shows it: the first picked line's width, else the pen's. */
  const shownWidth = () => {
    const w = chosen.find((i) => i.stroke)?.width;
    return ids.length && w !== undefined ? w * scale : drawStore.get().width;
  };
  return {
    ids,
    set,
    items: ids.length ? chosen : [],
    shownWidth,
    color: (color: RGBA) => {
      setDraw({ color });
      style({ color }, 'color');
    },
    width: (width: number) => {
      setDraw({ width });
      style({ width: width / scale }, 'width');
    },
    fill: (fill: boolean) => {
      setDraw({ fill });
      style({ fill });
    },
    duplicate: () => {
      const made = duplicate(readDrawing(ed.state.level.nodes.find((n) => n.id === nodeId)?.params.items), new Set(ids), 0.03 / scale, newId);
      if (!made) return ed.toast('This drawing is full. Add another Draw node.', 'info');
      write(() => made.items);
      set(made.ids);
    },
    order: (to: 'front' | 'back') => write((list, sel) => reorder(list, sel, to)),
    remove: () => {
      write((list, sel) => list.filter((i) => !sel.has(i.id)));
      set([]);
    },
    none: () => set([]),
  };
}
type Picked = ReturnType<typeof usePicked>;

/** Draws an item given in frame pixels, opaque (its see-through amount is applied to the whole of it afterwards). */
function paintItem(ctx: CanvasRenderingContext2D, item: Item, scale: number): void {
  const color = item.stroke ?? item.fill;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = color ? hexOf(color) : '#fff';
  for (const { p, w, closed } of item.subs) {
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      if (p.length === 2) ctx.lineTo(p[0] + 0.01, p[1]);
      if (closed) ctx.closePath();
    };
    if (item.erase) {
      // a thin outline of what goes
      const width = item.width ?? 0;
      path();
      const ring = (extra: number, style: string) => {
        ctx.lineWidth = Math.max(0.5, width + extra / scale);
        ctx.strokeStyle = style;
        ctx.stroke();
      };
      ring(3, '#000');
      ring(1, '#fff');
      ctx.globalCompositeOperation = 'destination-out';
      ring(-1.5, '#000');
      ctx.globalCompositeOperation = 'source-over';
      continue;
    }
    if (item.fill) {
      path();
      ctx.fill();
    }
    if (!item.stroke) continue;
    if (!w) {
      path();
      ctx.lineWidth = item.width ?? 0;
      ctx.stroke();
      continue;
    }
    for (let i = 0; i < w.length; i++) {
      const j = Math.min(i + 1, w.length - 1);
      ctx.lineWidth = (item.width ?? 0) * (0.25 + (0.75 * (w[i] + w[j])) / 2);
      ctx.beginPath();
      ctx.moveTo(p[i * 2], p[i * 2 + 1]);
      ctx.lineTo(p[j * 2] + 0.01, p[j * 2 + 1]);
      ctx.stroke();
    }
  }
}

/** The layer over the picture that takes the strokes. */
function Strokes({ nodeId, stage, frame, cancel }: { nodeId: string; stage: RefObject<HTMLDivElement | null>; frame: Frame; cancel: RefObject<(() => boolean) | null> }) {
  const { ed, io } = useApp();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const running = useRef<Item | null>(null);
  const waiting = useRef<{ item: Item; after: number; until: number }[]>([]); // committed, not yet on the screen
  const raf = useRef(0);
  const at = useRef(frame);
  at.current = frame;

  /** The frame's place on the screen right now (the viewer's zoom and pan included). */
  const screen = () => {
    const r = stage.current?.getBoundingClientRect();
    const f = at.current;
    return r && r.width ? { left: r.left + f.x * r.width, top: r.top + f.y * r.height, width: f.w * r.width, height: f.h * r.height } : null;
  };

  const paint = () => {
    const cv = canvas.current;
    const o = root.current?.getBoundingClientRect();
    const r = screen();
    if (!cv || !o || !r) return;
    const dpr = cv.ownerDocument.defaultView?.devicePixelRatio || 1;
    const w = Math.round(o.width * dpr);
    const h = Math.round(o.height * dpr);
    if (cv.width !== w || cv.height !== h) (cv.width = w), (cv.height = h);
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    const tmp = (scratch.current ??= cv.ownerDocument.createElement('canvas'));
    for (const item of [...waiting.current.map((x) => x.item), ...(running.current ? [running.current] : [])]) {
      if (tmp.width !== w || tmp.height !== h) (tmp.width = w), (tmp.height = h);
      const t = tmp.getContext('2d')!;
      t.setTransform(1, 0, 0, 1, 0, 0);
      t.clearRect(0, 0, w, h);
      const sx = (r.width / at.current.fw) * dpr;
      t.setTransform(sx, 0, 0, (r.height / at.current.fh) * dpr, (r.left - o.left) * dpr, (r.top - o.top) * dpr);
      t.save();
      t.beginPath();
      t.rect(0, 0, at.current.fw, at.current.fh);
      t.clip();
      paintItem(t, item, sx / dpr);
      t.restore();
      ctx.globalAlpha = (item.stroke ?? item.fill)?.[3] ?? 1;
      ctx.drawImage(tmp, 0, 0);
    }
  };

  // a finished stroke stays until the rendered picture carries it, so it never blinks away
  const settle = () => {
    cancelAnimationFrame(raf.current);
    const left = waiting.current.filter((x) => io.player.presented() <= x.after && performance.now() < x.until);
    const changed = left.length !== waiting.current.length;
    waiting.current = left;
    if (changed) paint();
    if (left.length) raf.current = requestAnimationFrame(settle);
  };

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      cancel.current?.();
      cancel.current = null;
    },
    [cancel],
  );

  const hover = (e: { clientX: number; clientY: number; pointerType: string }) => {
    const c = cursor.current;
    const r = screen();
    const o = root.current?.getBoundingClientRect();
    if (!c || !r || !o) return;
    const s = drawStore.get();
    const d = Math.max(4, s.width * Math.min(at.current.fw, at.current.fh) * (r.width / at.current.fw));
    c.style.display = e.pointerType === 'touch' ? 'none' : 'block';
    c.style.width = c.style.height = `${d}px`;
    c.style.transform = `translate(${e.clientX - o.left - d / 2}px, ${e.clientY - o.top - d / 2}px)`;
  };

  const down = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return; // the middle button moves the picture
    if (e.pointerType === 'pen') penSeen = true;
    if (!draws(e.pointerType, penSeen)) {
      if (running.current) e.stopPropagation(); // a palm under a drawing pen moves nothing
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    if (running.current || e.button > 0) return;
    (root.current?.ownerDocument.activeElement as HTMLElement | null)?.blur();
    const s = drawStore.get();
    const tool: DrawTool = e.altKey ? 'eraser' : s.tool;
    const { fw, fh } = at.current;
    const brush: Brush = { tool, color: s.color, width: s.width * Math.min(fw, fh), fill: s.fill, smooth: s.smooth };
    const pen = e.pointerType === 'pen';
    const points: Point[] = [];
    const id = newId();
    const t0 = e.timeStamp;
    let shift = e.shiftKey;
    let item: Item | null = null;
    let perPx = 1; // frame pixels per screen pixel
    const add = (ev: { clientX: number; clientY: number; pressure: number }) => {
      const r = screen();
      if (!r) return;
      perPx = at.current.fw / r.width;
      const q: Point = { x: ((ev.clientX - r.left) / r.width) * at.current.fw, y: ((ev.clientY - r.top) / r.height) * at.current.fh, ...(pen ? { w: ev.pressure || 0.5 } : {}) };
      const last = points[points.length - 1];
      if (!last || Math.hypot(q.x - last.x, q.y - last.y) >= 0.5 * perPx) points.push(q);
    };
    const show = () => {
      item = gestureItem(points, brush, id, shift, 4 * perPx);
      running.current = item;
      paint();
    };
    const end = (commit: boolean) => {
      running.current = null;
      cancel.current = null;
      if (commit && item) save(item, brush, perPx);
      paint();
    };
    add(e.nativeEvent);
    show();
    running.current ??= { id, subs: [{ p: [] }] }; // a shape with no size yet is a running stroke too
    const stop = trackPointer(
      e.nativeEvent,
      (ev) => {
        const all = ev.getCoalescedEvents?.() ?? [];
        for (const one of all.length ? all : [ev]) add(one);
        shift = ev.shiftKey;
        hover(ev);
        show();
      },
      (ev, cancelled) => {
        // a second finger (viewerTouch.ts ends the first one's gesture): a stroke that had hardly begun is dropped
        const pinch = cancelled && ev && !ev.isTrusted && ev.type === 'pointercancel' && ev.timeStamp - t0 > 200;
        end(!cancelled || !!pinch);
      },
    );
    cancel.current = () => {
      item = null;
      stop();
      end(false);
      return true;
    };
  };

  const save = (item: Item, brush: Brush, perPx: number) => {
    const node = ed.state.level.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const def = io.registry.get('draw')!;
    const keyed = keyedSettings(ed.level, nodeId, def);
    const params = paramsWithKeys(ed.level, nodeId, def, keyed, ed.keyClock());
    const back = invert(drawMatrix(params, at.current.fw, at.current.fh));
    if (!back) return ed.toast('Size is 0: nothing can be drawn. Set Size back to 1.', 'info');
    const wires = ed.level.edges.filter((e) => e.to.node === nodeId && !keyed.has(e.to.port)).map((e) => e.to.port);
    if (isDriven(['x', 'y', 'scale', 'rotation'], drivenParams(def, wires))) ed.toast('Position, Size or Rotation is wired, so strokes can land beside your pen. Unwire it while you draw.', 'info');
    const raw = node.params.items;
    const base = Array.isArray(raw) ? raw : [];
    if (base.length >= MAX_ITEMS) return ed.toast('This drawing is full. Add another Draw node.', 'info');
    if (Number(params.drawn) < 1) ed.toast('Drawn is below 1, so the newest strokes are not showing yet.', 'info');
    waiting.current.push({ item, after: io.player.presented(), until: performance.now() + 1500 });
    ed.commitLevel(setParam(ed.level, nodeId, 'items', [...base, storedItem(item, brush, back, 0.6 * perPx)]));
    settle();
  };

  return (
    <div
      ref={root}
      className="rs-draw"
      data-draw
      data-nomenu
      onPointerDown={down}
      onPointerMove={hover}
      onPointerLeave={() => cursor.current && (cursor.current.style.display = 'none')}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <canvas ref={canvas} />
      <div ref={cursor} className="rs-draw__cursor" />
    </div>
  );
}

const HELP = 'Draw on the picture. Two fingers zoom and slide it. Once you use a pen, one finger slides too. Fill closes and fills what you draw. Move drags, sizes and turns the whole drawing. With Move, tap one stroke to move only that one; tap empty picture to let go. Color, Width and Fill then change it, and ⋯ duplicates, reorders or deletes it.';
const KEYS = ' Keys over the picture: P E L R O V pick a tool, [ and ] change the width, hold Shift for 45° lines, squares and circles, hold Alt to erase. With Move: Shift + tap picks more than one, Delete removes, Ctrl/Cmd + D duplicates, Escape lets go.';

function ToolRow({ nodeId, box, refit, pick }: { nodeId: string; box: RefObject<HTMLDivElement | null>; refit: () => void; pick: Picked }) {
  const { ed } = useApp();
  const phone = useIsPhone();
  const bar = useRef<HTMLDivElement>(null);
  const fit = useRef(refit);
  fit.current = refit;
  // on a desktop the row lies across the top of the viewer: the fitted picture makes room for it
  useEffect(() => {
    const el = box.current;
    const row = bar.current;
    if (!el || !row || phone) return;
    const ro = new ResizeObserver(() => {
      el.dataset.inset = String(row.offsetHeight);
      fit.current();
    });
    ro.observe(row);
    return () => {
      ro.disconnect();
      delete el.dataset.inset;
      fit.current();
    };
  }, [box, phone]);
  const pen = useDraw();
  const { tool, smooth } = pen;
  // with strokes picked the row shows theirs, and changes them
  const some = pick.items.length > 0;
  const color = (some && (pick.items[0].stroke ?? pick.items[0].fill)) || pen.color;
  const width = pick.shownWidth();
  const fill = some ? pick.items.every((i) => i.fill) : pen.fill;
  const short = useEd((s) => Math.min(s.graph.project.width, s.graph.project.height));
  const blank = useEd((s) => {
    const items = s.level.nodes.find((n) => n.id === nodeId)?.params.items;
    return Array.isArray(items) && !items.length;
  });
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const recent = getRecentColors()
    .filter((c) => hexOf(c) !== hexOf(color))
    .slice(0, 3);
  const css = (c: readonly number[]) => ({ ['--c' as string]: hexOf(c) });
  const button = (t: (typeof TOOLS)[number]) => (
    <button key={t.id} className={`rs-btn rs-btn--ghost rs-draw__tool${tool === t.id ? ' is-on' : ''}`} aria-pressed={tool === t.id} aria-label={t.label} title={t.id === 'move' ? 'Move (V): the whole drawing, or tap one stroke' : `${t.label} (${t.key.toUpperCase()})`} onClick={() => setDraw({ tool: t.id })}>
      <Icon name={t.icon} size={18} />
    </button>
  );
  const swatch = (
    <button className="rs-draw__swatch" aria-label="Color" title="Color" style={css(color)} onClick={(e) => setPicker(e.currentTarget)} />
  );
  const widthField = (
    <div className="rs-draw__width">
      <NumberField label="Width" unit="px" integer value={Math.max(1, Math.round(width * short))} min={1} max={Math.round(short * 0.3)} softMax={Math.round(short * 0.1)} step={1} defaultValue={Math.round(0.012 * short)} onChange={(v) => pick.width(v / short)} title="Line width in pixels of the project ([ and ])" />
    </div>
  );
  const shape = TOOLS.slice(2).find((t) => t.id === tool);
  const fillButton = (
    <button className={`rs-btn rs-btn--ghost${fill ? ' is-on' : ''}`} aria-pressed={fill} title="Fill: close and fill what you draw; rectangles and ellipses are filled instead of outlined" onClick={() => pick.fill(!fill)}>Fill</button>
  );
  const more: MenuItem[] = [
    ...(some
      ? [
          { label: 'Duplicate', icon: 'copy' as const, onClick: () => pick.duplicate() },
          { label: 'Bring to front', onClick: () => pick.order('front') },
          { label: 'Send to back', onClick: () => pick.order('back') },
          { label: 'Delete', icon: 'trash' as const, onClick: pick.remove },
          { label: 'Select none', onClick: pick.none },
        ]
      : []),
    { label: 'Smooth lines', checked: smooth, hint: 'Rounds off what you draw with the Pen and Eraser', onClick: () => setDraw({ smooth: !smooth }) },
    { label: 'Clear drawing', icon: 'trash', disabled: blank, reason: 'Nothing is drawn', onClick: () => ed.commitLevel(setParam(ed.level, nodeId, 'items', [])) },
    ...(phone ? [{ label: 'How to draw', icon: 'help' as const, hint: HELP }] : []),
  ];
  return (
    <div ref={bar} className="rs-draw__bar rs-viewer__chip" data-nodrag data-nomenu onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {(phone ? TOOLS.slice(0, 2) : TOOLS).map(button)}
      {swatch}
      {widthField}
      {/* a phone has no room for every tool: the shapes and Move fold into one button that shows the one in use */}
      {phone && (
        <MenuButton
          className={`rs-btn rs-btn--ghost rs-draw__tool${shape ? ' is-on' : ''}`}
          ariaLabel="Shapes and Move"
          title="Line, Rectangle, Ellipse, Move"
          items={TOOLS.slice(2).map((t) => ({ label: t.label, icon: t.icon, checked: tool === t.id, onClick: () => setDraw({ tool: t.id }) }))}
        >
          <Icon name={shape?.icon ?? 'rect'} size={18} />
          <Icon name="chevronUp" size={10} />
        </MenuButton>
      )}
      {fillButton}
      {!phone &&
        recent.map((c) => (
          <button key={hexOf(c)} className="rs-draw__swatch rs-draw__swatch--recent" aria-label={`Color ${hexOf(c)}`} title="Used before" style={css(c)} onClick={() => pick.color([...parseHex(hexOf(c))!.rgb, color[3]] as RGBA)} />
        ))}
      {!phone && <HelpButton label="How to draw" text={HELP + KEYS} />}
      <MenuButton className="rs-btn rs-btn--ghost rs-btn--icon" ariaLabel="More drawing actions" title="Clear drawing, smooth lines" items={more}>
        <Icon name="more" size={18} />
      </MenuButton>
      {picker && <ColorPopover anchor={picker} value={color} onChange={(v) => pick.color([v[0], v[1], v[2], v[3]])} onClose={() => setPicker(null)} />}
    </div>
  );
}
