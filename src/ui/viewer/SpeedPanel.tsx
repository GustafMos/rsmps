import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { nodeAtPath } from '../../engine/group';
import type { PerfSnapshot } from '../../io/perf';
import { Icon } from '../components/Icon';
import { OwnerDocContext, useOwnerDoc, useOwnerWin } from '../lib/ownerDoc';
import { openWindow, popOutHint } from '../panels/popupWindow';
import { SHELL, forwardShortcuts, mirrorStyles } from '../panels/PopoutWindow';
import { revealNodes } from '../store/media';
import { createStore, useSelector } from '../store/createStore';
import { useApp, usePlayer } from '../store/context';
import { POPUP_BLOCKED } from '../store/panels';
import { useViewport } from '../responsive/viewport';
import { bindSpeedOpen, perfStore, usePerfSnapshot } from './PerfOverlay';
import { rollUp, rowName, speedSentence, speedTone } from './speedText';
import { SPEED_FOLDED_W, SPEED_HEAD_H, SPEED_PANEL_W, SPEED_POS_KEY, clampSpeedPos, parseSpeedPos, type SpeedPanelPos } from './speedPanelPos';

type App = ReturnType<typeof useApp>;

/** The Speed panel: off by default, never saved. `gpu` = the "Include graphics card time" switch. */
export const speedStore = createStore<{ open: boolean; gpu: boolean }>({ open: false, gpu: false });
bindSpeedOpen(() => speedStore.get().open);

/** Where the panel was dragged to and whether it is folded: remembered between visits. */
function loadPos(): SpeedPanelPos {
  try {
    return parseSpeedPos(typeof localStorage === 'undefined' ? null : localStorage.getItem(SPEED_POS_KEY));
  } catch {
    return parseSpeedPos(null);
  }
}
export const speedPosStore = createStore<SpeedPanelPos>(loadPos());
function setPos(next: SpeedPanelPos): void {
  speedPosStore.set(next);
  try {
    localStorage.setItem(SPEED_POS_KEY, JSON.stringify(next));
  } catch {
    /* private mode: it just is not remembered */
  }
}

/** The window the panel is popped out into (never remembered). */
const speedPopup = createStore<{ win: Window | null; note: string | null }>({ win: null, note: null });
const POPUP_NAME = 'rsmps-speed';

function closeSpeedPopup(): void {
  const { win } = speedPopup.get();
  speedPopup.set({ win: null, note: null });
  try {
    if (win && !win.closed) win.close();
  } catch {
    /* already gone */
  }
}

/** Open or close the panel. The player measures only while the panel (or the Performance readout) is on, and the graphics card wait only while its switch is on. */
export function setSpeedPanel(io: App['io'], open: boolean): void {
  const { gpu } = speedStore.get();
  speedStore.set({ open, gpu });
  if (!open) closeSpeedPopup();
  io.player.setPerf(open || perfStore.get().on);
  io.player.setMeasureGpu(open && gpu);
}

function setGpu(io: App['io'], gpu: boolean): void {
  speedStore.set({ open: true, gpu });
  io.player.setMeasureGpu(gpu);
}

const fmt = (ms: number) => (ms < 10 ? ms.toFixed(1) : String(Math.round(ms)));

/** The pop-out window's document (a portal target), kept styled like the main page. Closing the window calls `onGone`. */
function usePopupRoot(win: Window | null, onGone: () => void): { doc: Document; el: HTMLElement } | null {
  const [root, setRoot] = useState<{ doc: Document; el: HTMLElement } | null>(null);
  const goneRef = useRef(onGone);
  goneRef.current = onGone;
  useEffect(() => {
    if (!win) {
      setRoot(null);
      return;
    }
    const doc = win.document;
    doc.open();
    doc.write(SHELL('RSMPS – Speed'));
    doc.close();
    const stopStyles = mirrorStyles(win);
    const stopKeys = forwardShortcuts(win);
    const el = doc.getElementById('rs-popout-root');
    if (!el) {
      goneRef.current();
      return;
    }
    let gone = false;
    const bye = () => {
      if (gone) return;
      gone = true;
      goneRef.current();
    };
    win.addEventListener('pagehide', bye);
    const timer = window.setInterval(() => {
      if (win.closed) bye();
    }, 500);
    setRoot({ doc, el });
    return () => {
      window.clearInterval(timer);
      stopStyles();
      stopKeys();
      try {
        win.removeEventListener('pagehide', bye);
      } catch {
        /* already gone */
      }
      setRoot(null);
    };
  }, [win]);
  return root;
}

/** The default place: top-left of the picture. Follows the picture when the layout changes. */
function useViewerCorner(): { x: number; y: number } {
  const [c, setC] = useState({ x: 8, y: 8 });
  const doc = useOwnerDoc();
  const ownWin = useOwnerWin();
  useLayoutEffect(() => {
    const measure = () => {
      const r = doc.querySelector('.rs-viewer')?.getBoundingClientRect();
      if (!r) return;
      const next = { x: Math.round(r.left) + 8, y: Math.round(r.top) + 8 };
      setC((o) => (o.x === next.x && o.y === next.y ? o : next));
    };
    measure();
    ownWin.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const v = doc.querySelector('.rs-viewer');
    if (ro && v) ro.observe(v);
    const t = window.setInterval(measure, 600); // the side columns can be dragged without a window resize
    return () => {
      ownWin.removeEventListener('resize', measure);
      ro?.disconnect();
      window.clearInterval(t);
    };
  }, [doc, ownWin]);
  return c;
}

function useWindowSize(): { w: number; h: number } {
  const w = useOwnerWin();
  const [s, setS] = useState({ w: w.innerWidth, h: w.innerHeight });
  useEffect(() => {
    const on = () => setS({ w: w.innerWidth, h: w.innerHeight });
    on();
    w.addEventListener('resize', on);
    return () => w.removeEventListener('resize', on);
  }, [w]);
  return s;
}

export function SpeedPanel() {
  const app = useApp();
  const { io, ed } = app;
  const { open, gpu } = useSelector(speedStore, (s) => s);
  const snap: PerfSnapshot | null = usePerfSnapshot(io, open || perfStore.get().on);
  const lastTimings = usePlayer((s) => s.timings);
  const pos = useSelector(speedPosStore, (s) => s);
  const popup = useSelector(speedPopup, (s) => s.win);
  const popupNote = useSelector(speedPopup, (s) => s.note);
  const vp = useViewport();
  const win = useWindowSize();
  const ownWin = useOwnerWin();
  const corner = useViewerCorner();
  const panel = useRef<HTMLDivElement>(null);
  const nameOf = useMemo(
    () => (id: string) => {
      const n = nodeAtPath(ed.state.graph, id);
      return n ? n.label || io.registry.get(n.type)?.title || n.type : id;
    },
    [ed, io],
  );
  const [, bump] = useState(0);
  useEffect(() => {
    if (open) bump((n) => n + 1);
  }, [open]);
  const popupRoot = usePopupRoot(open ? popup : null, () => closeSpeedPopup());

  const touch = vp.cls === 'phone' || vp.coarse;
  const popped = !!popup && !touch;
  const folded = pos.folded && !popped;
  const width = folded ? SPEED_FOLDED_W : SPEED_PANEL_W;

  const placed = (() => {
    const base = pos.x !== null && pos.y !== null ? { x: pos.x, y: pos.y } : corner;
    return clampSpeedPos(base.x, base.y, width, win.w, win.h);
  })();

  const drag = useRef<{ id: number; dx: number; dy: number; x: number; y: number } | null>(null);
  const onHeadDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (touch || popped || e.button !== 0 || (e.target as Element).closest('button')) return;
      const el = panel.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      drag.current = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, x: r.left, y: r.top };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [touch, popped],
  );
  const onHeadMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      const el = panel.current;
      if (!d || d.id !== e.pointerId || !el) return;
      const p = clampSpeedPos(e.clientX - d.dx, e.clientY - d.dy, el.offsetWidth, ownWin.innerWidth, ownWin.innerHeight);
      d.x = p.x;
      d.y = p.y;
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.style.maxHeight = `${Math.max(SPEED_HEAD_H, ownWin.innerHeight - p.y - 8)}px`;
    },
    [ownWin],
  );
  const onHeadUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    setPos({ ...speedPosStore.get(), x: Math.round(d.x), y: Math.round(d.y) });
  }, []);

  const popOut = () => {
    // the window must be asked for inside this click
    const left = Math.max(0, window.screenX + Math.max(40, window.outerWidth - 340 - 60));
    void openWindow({ name: POPUP_NAME, width: 340, height: 420, left, top: Math.max(0, window.screenY + 90) }).then((o) => {
      if (!o) ed.toast(POPUP_BLOCKED, 'error');
      else speedPopup.set({ win: o.win, note: o.note });
    });
  };

  if (!open) return null;

  // while playing: the average over the last moments; paused: what the last picture cost
  const playingAvg = snap && snap.playing && snap.window.frames > 0;
  const rows = rollUp(playingAvg ? snap!.window.nodeAvg.map((n) => [n.id, n.ms] as const) : lastTimings).filter((r) => r.ms > 0).slice(0, 5);
  const reached = playingAvg ? Math.round(snap!.window.shownPerSecond) : null;
  const headline = reached === null ? 'Not playing' : `${reached} ${reached === 1 ? 'picture' : 'pictures'} per second`;
  const sub = snap ? `Your project asks for ${Math.round(snap.projectFps)} pictures per second.` : '';

  const close = () => setSpeedPanel(io, false);
  const putBack = () => closeSpeedPopup();
  const floating = !touch && !popped;

  const card = (
    <div
      ref={panel}
      className={`rs-speed${floating ? ' rs-speed--fixed' : ''}${popped ? ' rs-speed--popped' : ''}${folded ? ' is-folded' : ''}`}
      data-nodrag
      data-speed-panel
      role="region"
      aria-label="Speed"
      style={floating ? { left: placed.x, top: placed.y, width, maxHeight: Math.max(SPEED_HEAD_H, win.h - placed.y - 8) } : undefined}
    >
      <div
        className="rs-speed__head"
        data-draggable={floating ? 'true' : undefined}
        onPointerDown={onHeadDown}
        onPointerMove={onHeadMove}
        onPointerUp={onHeadUp}
        onPointerCancel={onHeadUp}
        onDoubleClick={(e) => {
          if (!floating || (e.target as Element).closest('button')) return;
          setPos({ ...speedPosStore.get(), x: null, y: null });
        }}
        title={floating ? 'Drag to move. Double-click to put it back in the corner.' : undefined}
      >
        <strong>Speed</strong>
        {folded && <span className="rs-speed__note rs-num" data-speed-fps>{headline}</span>}
        <span className="rs-speed__spacer" />
        {!popped && (
          <button
            className="rs-btn rs-btn--icon rs-btn--ghost rs-speed__ic"
            onClick={() => setPos({ ...speedPosStore.get(), folded: !pos.folded })}
            aria-expanded={!pos.folded}
            aria-label={pos.folded ? 'Unfold the speed panel' : 'Fold the speed panel to one line'}
            title={pos.folded ? 'Show the whole panel' : 'Fold to one line'}
          >
            <Icon name={pos.folded ? 'chevronDown' : 'chevronUp'} size={14} />
          </button>
        )}
        {!touch && !popped && (
          <button className="rs-btn rs-btn--icon rs-btn--ghost rs-speed__ic" onClick={popOut} aria-label="Pop out the speed panel into its own window" title={popOutHint()}>
            <Icon name="popout" size={14} />
          </button>
        )}
        {popped && (
          <button className="rs-btn rs-btn--ghost" onClick={putBack} title="Close the window and show the panel on the picture again">
            <Icon name="restore" size={14} /> Put back
          </button>
        )}
        <button className="rs-btn rs-btn--ghost" onClick={close} aria-label="Close the speed panel">Close</button>
      </div>
      {popped && popupNote && <p className="rs-speed__say">{popupNote}</p>}
      {!folded && (
        <>
          <div className="rs-speed__big rs-num" data-speed-fps>{headline}</div>
          {sub && <div className="rs-speed__sub">{sub}</div>}
          {snap && <p className="rs-speed__say" data-speed-say>{speedSentence(snap, nameOf, rows[0], { measuring: gpu, nodeSum: playingAvg ? snap!.window.nodeAvg.reduce((a, n) => a + n.ms, 0) : undefined })}</p>}
          <div className="rs-speed__title">{playingAvg ? 'Slowest effects (average per picture)' : 'Slowest effects (last picture)'}</div>
          {rows.length === 0 ? (
            <div className="rs-speed__sub">Nothing has been drawn yet.</div>
          ) : (
            <ul className="rs-speed__list">
              {rows.map((r, i) => (
                <li key={r.id}>
                  <button className="rs-speed__row" onClick={() => revealNodes(app, [r.id])} title="Show this node in the graph">
                    <span className="rs-speed__name">{rowName(r.id, nameOf)}</span>
                    <span className={`rs-speed__ms rs-num rs-speed__ms--${speedTone(r.ms, i === 0)}`}>{fmt(r.ms)} ms</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="rs-speed__switch">
            <input type="checkbox" checked={gpu} onChange={(e) => setGpu(io, e.target.checked)} />
            <span>Include graphics card time</span>
          </label>
          <div className="rs-speed__sub">{gpu ? 'Each effect now waits for the graphics card, so playback is a little slower while this is on.' : 'Off: the times show the work the page does, and miss work the graphics card does afterwards.'}</div>
        </>
      )}
    </div>
  );

  if (popped) return popupRoot ? createPortal(<OwnerDocContext.Provider value={popupRoot.doc}>{card}</OwnerDocContext.Provider>, popupRoot.el) : null;
  // on a mouse screen the panel lives on the page itself, so it can leave the picture; on a phone it stays in place
  return floating ? createPortal(card, document.body) : card;
}
