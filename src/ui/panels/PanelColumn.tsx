import { Fragment, useRef } from 'react';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import { shallowArrayEqual } from '../store/createStore';
import { MAX_WIDTH, MIN_WIDTH, setMedia, useMedia } from '../store/media';
import { Icon, type IconName } from '../components/Icon';
import { MIN_SHARE, PANEL_TITLES, closedPanels, columnPanels, resetSplit, setSplit, showsRail, usePanels, type PanelId, type PanelSide } from '../store/panels';
import { MediaRailColumn } from '../sidebar/Sidebar';
import { usePanelActions } from './usePanelActions';
import { PanelFrame } from './PanelFrame';
import './panels.css';

export const RIGHT_DEFAULT = 320;
export const RIGHT_MIN = 260;
export const RIGHT_MAX = 720;
/** Right column width limits: 260-720 px, and never more than 60% of the window so the centre keeps room. */
export function clampRight(w: number): number {
  const max = Math.max(RIGHT_MIN, Math.min(RIGHT_MAX, Math.round(window.innerWidth * 0.6)));
  return Math.round(Math.min(max, Math.max(RIGHT_MIN, w)));
}

/** The line between two stacked panels: drag to give one more room, double-click to reset. */
function Divider({ upper, lower }: { upper: PanelId; lower: PanelId }) {
  const wU = usePanels((s) => s.split[upper]);
  const wL = usePanels((s) => s.split[lower]);
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = e.currentTarget.previousElementSibling as HTMLElement | null;
    const b = e.currentTarget.nextElementSibling as HTMLElement | null;
    if (!a || !b) return;
    e.preventDefault();
    const hA = a.getBoundingClientRect().height;
    const hB = b.getBoundingClientRect().height;
    const total = wU + wL;
    const y0 = e.clientY;
    let frac = hA / (hA + hB);
    document.body.style.cursor = 'row-resize';
    trackPointer(
      e,
      (ev) => {
        frac = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, (hA + ev.clientY - y0) / (hA + hB)));
        a.style.flexGrow = String(total * frac); // live, without re-rendering the panels on every pixel
        b.style.flexGrow = String(total * (1 - frac));
      },
      () => {
        document.body.style.cursor = '';
        setSplit(upper, lower, frac);
      },
    );
  };
  const frac = wU / (wU + wL);
  return (
    <div
      className="rs-pnl__divider"
      role="separator"
      aria-orientation="horizontal"
      aria-valuemin={Math.round(MIN_SHARE * 100)}
      aria-valuemax={Math.round((1 - MIN_SHARE) * 100)}
      aria-valuenow={Math.round(frac * 100)}
      aria-label={`Resize ${upper} and ${lower}`}
      tabIndex={0}
      title="Drag to give one panel more room (double-click to reset)"
      onPointerDown={down}
      onDoubleClick={() => resetSplit(upper, lower)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setSplit(upper, lower, frac + (e.key === 'ArrowDown' ? 0.05 : -0.05));
        }
      }}
    />
  );
}

const PANEL_ICONS: Record<PanelId, IconName> = { media: 'folder', inspector: 'menu', outputs: 'export', data: 'menu', layers: 'stack' };

/** A closed panel's way back: a labelled button in a slim strip down the column's edge ("strip"), or a row under the panels still open ("row"). */
function ShowAgain({ side, ids, mode }: { side: PanelSide; ids: PanelId[]; mode: 'strip' | 'row' }) {
  const act = usePanelActions();
  return (
    <div className={`rs-pnl__again rs-pnl__again--${mode}`} data-side={side} role="group" aria-label="Closed panels">
      {ids.map((id) => (
        <button key={id} className="rs-pnl__again-btn" onClick={() => act.open(id)} title={`Show the ${PANEL_TITLES[id]} again`} aria-label={`Show the ${PANEL_TITLES[id]} again`}>
          <Icon name={mode === 'strip' ? PANEL_ICONS[id] : 'plus'} size={14} />
          <span>{mode === 'strip' ? PANEL_TITLES[id] : `Show ${PANEL_TITLES[id]}`}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The left or right column: the panels docked on that side that are open and not in their own window, stacked top to bottom with a
 * draggable line between them. With none to show the column is not drawn at all and the work area takes its room. On the left, Media
 * folded away leaves its slim rail at the window edge. The column's width has its own grip (left: the media width; right: the
 * inspector width), remembered per user.
 */
export function PanelColumn({ side }: { side: PanelSide }) {
  const { ed } = useApp();
  const ids = usePanels((s) => columnPanels(s, side), shallowArrayEqual);
  const closed = usePanels((s) => closedPanels(s, side), shallowArrayEqual);
  const rail = usePanels((s) => side === 'left' && showsRail(s));
  const weights = usePanels((s) => s.split);
  const mediaW = useMedia((s) => s.width);
  const rightPref = useEd((s) => s.prefs.rightWidth);
  const el = useRef<HTMLElement>(null);
  const width = side === 'left' ? mediaW : clampRight(rightPref ?? RIGHT_DEFAULT);
  const lo = side === 'left' ? MIN_WIDTH : RIGHT_MIN;
  const hi = side === 'left' ? MAX_WIDTH : RIGHT_MAX;
  const label = side === 'left' ? 'Resize the left panels' : 'Resize the right panels';

  const commit = (w: number) => (side === 'left' ? setMedia({ width: w }) : ed.setPrefs({ rightWidth: clampRight(w) }));
  const clampW = (w: number) => (side === 'left' ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w))) : clampRight(w));
  const grip = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const start = width;
    let w = start;
    document.body.style.cursor = 'col-resize';
    trackPointer(
      e,
      (ev) => {
        w = clampW(start + (side === 'left' ? ev.clientX - startX : startX - ev.clientX)); // the grip is on the inner edge
        if (el.current) el.current.style.width = `${w}px`; // live, without re-rendering the panels on every pixel
      },
      () => {
        document.body.style.cursor = '';
        commit(w);
      },
    );
  };

  return (
    <>
      {rail && <MediaRailColumn />}
      {ids.length === 0 && closed.length > 0 && <ShowAgain side={side} ids={closed} mode="strip" />}
      {ids.length > 0 && (
        <aside ref={el} className={`rs-col rs-${side}`} style={{ width }} data-side={side}>
          <div
            className={`rs-${side}__grip`}
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuemin={lo}
            aria-valuemax={hi}
            aria-valuenow={width}
            tabIndex={0}
            title="Drag to resize (double-click to reset)"
            onPointerDown={grip}
            onDoubleClick={() => (side === 'left' ? setMedia({ width: 264 }) : ed.setPrefs({ rightWidth: undefined }))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                const grow = (e.key === 'ArrowRight') === (side === 'left');
                commit(clampW(width + (grow ? 16 : -16)));
              }
            }}
          />
          {ids.map((id, i) => (
            <Fragment key={id}>
              {i > 0 && <Divider upper={ids[i - 1]} lower={id} />}
              <div className="rs-pnl__item" style={{ flexGrow: ids.length === 1 ? 1 : weights[id] }}>
                <PanelFrame id={id} />
              </div>
            </Fragment>
          ))}
          {closed.length > 0 && <ShowAgain side={side} ids={closed} mode="row" />}
        </aside>
      )}
    </>
  );
}
