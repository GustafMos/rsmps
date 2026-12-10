import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { NodeInstance, ParamDef } from '../../engine/types';
import { useApp } from '../store/context';
import { clampPuck, colorToPuck, hueDiscStops, movePuck, puckToColor, type Puck } from './colorWheelMath';
import './color-wheels.css';

type AnyDef = { params: Record<string, unknown> };

/** The four wheels, in the order a newcomer thinks of them: the dark parts, the middle, the bright parts, everything. */
export const WHEELS = [
  { id: 'lift', title: 'Shadows', sub: 'Lift', color: 'liftColor', master: 'liftMaster', what: 'the dark parts' },
  { id: 'gamma', title: 'Midtones', sub: 'Gamma', color: 'gammaColor', master: 'gammaMaster', what: 'the middle tones' },
  { id: 'gain', title: 'Highlights', sub: 'Gain', color: 'gainColor', master: 'gainMaster', what: 'the bright parts' },
  { id: 'offset', title: 'Everything', sub: 'Offset', color: 'offsetColor', master: 'offsetMaster', what: 'the whole picture' },
] as const;
type Wheel = (typeof WHEELS)[number];

/** The settings the wheels replace in the generic list (their sockets stay on the node). */
export const WHEEL_PARAM_KEYS: ReadonlySet<string> = new Set(WHEELS.flatMap((w) => [w.color, w.master]));
const NEUTRAL = [0.5, 0.5, 0.5, 1];
const HUES = hueDiscStops();
const TAP_MS = 350;

function useDoubleTap(onDouble: () => void) {
  const last = useRef({ t: 0, x: 0, y: 0 });
  return {
    /** Call on pointerup of a press that did not move. */
    tap(e: { clientX: number; clientY: number }) {
      const now = performance.now();
      const l = last.current;
      if (now - l.t < TAP_MS && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 30) { last.current = { t: 0, x: 0, y: 0 }; onDouble(); }
      else last.current = { t: now, x: e.clientX, y: e.clientY };
    },
  };
}

const fmt = (v: number) => (Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`);

export function ColorWheelsPanel({ node, def, wired }: { node: NodeInstance; def: AnyDef; wired: ReadonlySet<string> }) {
  const { ed } = useApp();
  const resetAll = () => {
    const patch: Record<string, unknown> = {};
    for (const w of WHEELS) { patch[w.color] = NEUTRAL; patch[w.master] = 0; }
    ed.setParams(node.id, patch, `wheels:${node.id}:all`);
  };
  const changed = WHEELS.some((w) => {
    const c = (node.params[w.color] as number[] | undefined) ?? NEUTRAL;
    return Math.hypot(colorToPuck(c).x, colorToPuck(c).y) > 1e-6 || Number(node.params[w.master] ?? 0) !== 0;
  });
  return (
    <div className="rs-insp__sec rs-cw" data-color-wheels>
      <div className="rs-cw__head">
        <div className="rs-caps">Color wheels</div>
        <button type="button" className="rs-btn rs-cw__resetall" onClick={resetAll} disabled={!changed} title="Put every wheel and bar back to the middle">Reset all wheels</button>
      </div>
      <div className="rs-cw__grid">
        {WHEELS.map((w) => <WheelView key={w.id} node={node} w={w} pdef={def.params[w.master] as ParamDef & { min?: number; max?: number; softMax?: number; step?: number }} picture={wired.has(w.color)} />)}
      </div>
    </div>
  );
}

function WheelView({ node, w, pdef, picture }: { node: NodeInstance; w: Wheel; pdef: { min?: number; max?: number; softMax?: number; step?: number }; picture: boolean }) {
  const { ed } = useApp();
  const color = (node.params[w.color] as number[] | undefined) ?? NEUTRAL;
  const alpha = color[3] ?? 1;
  const puck = colorToPuck(color);
  const master = Number(node.params[w.master] ?? 0);
  const min = pdef.min ?? -1;
  const top = pdef.softMax ?? pdef.max ?? 1;
  const max = pdef.max ?? top;
  const span = top - min;

  const writePuck = (p: Puck) => ed.setParam(node.id, w.color, puckToColor(p, alpha));
  const writeMaster = (v: number) => ed.setParam(node.id, w.master, Math.min(max, Math.max(min, Math.round(v * 1000) / 1000)));
  const resetPuck = () => ed.setParams(node.id, { [w.color]: NEUTRAL }, `wheels:${node.id}:${w.id}:puck`);
  const resetMaster = () => ed.setParams(node.id, { [w.master]: 0 }, `wheels:${node.id}:${w.id}:master`);
  const resetBoth = () => ed.setParams(node.id, { [w.color]: NEUTRAL, [w.master]: 0 }, `wheels:${node.id}:${w.id}`);
  const dblDisc = useDoubleTap(resetPuck);
  const dblBar = useDoubleTap(resetMaster);
  const dirty = Math.hypot(puck.x, puck.y) > 1e-6 || master !== 0;

  /** Relative drag: one hold = one undo step, the puck moves by the movement, never jumps to the finger. */
  const drag = (e: PointerEvent<HTMLElement>, onMove: (dx: number, dy: number, fine: boolean) => void, onTap: (e: { clientX: number; clientY: number }) => void) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const el = e.currentTarget;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    ed.beginHold();
    const mv = (ev: globalThis.PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      onMove(dx, dy, ev.shiftKey);
    };
    const up = (ev: globalThis.PointerEvent) => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      ed.endHold();
      if (!moved && ev.type === 'pointerup') onTap(ev);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const onDisc = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const start = puck;
    drag(e, (dx, dy, fine) => writePuck(movePuck(start, dx, dy, r.width / 2, fine)), dblDisc.tap);
  };
  const onDiscKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = e.shiftKey ? 0.1 : 0.02;
    const d: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] };
    if (e.key in d) { e.preventDefault(); writePuck(clampPuck({ x: puck.x + d[e.key][0], y: puck.y + d[e.key][1] })); }
    else if (e.key === 'Home' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); resetPuck(); }
  };
  const onBar = (e: PointerEvent<HTMLDivElement>) => {
    const w0 = e.currentTarget.getBoundingClientRect().width;
    const start = master;
    drag(e, (dx, _dy, fine) => writeMaster(start + (dx / Math.max(w0, 1)) * span * (fine ? 0.2 : 1)), dblBar.tap);
  };
  const onBarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = (e.shiftKey ? 0.05 : 0.01) * span;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); writeMaster(master - s); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); writeMaster(master + s); }
    else if (e.key === 'Home' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); resetMaster(); }
  };

  const zero = Math.min(1, Math.max(0, (0 - min) / span));
  const pos = Math.min(1, Math.max(0, (master - min) / span));
  const puckColor = puckToColor(puck);
  const tint = `rgb(${puckColor.slice(0, 3).map((v) => Math.round(v * 255)).join(' ')})`;

  return (
    <div className="rs-cw__wheel" data-wheel={w.id}>
      <div className="rs-cw__top">
        <div className="rs-cw__names">
          <span className="rs-cw__title">{w.title}</span>
          <span className="rs-cw__sub">{w.sub}</span>
        </div>
        <button type="button" className="rs-cw__reset" onClick={resetBoth} disabled={!dirty} aria-label={`Reset ${w.title}`} title={`Put ${w.title} back to the middle`}>Reset</button>
      </div>
      <div
        className={`rs-cw__disc${picture ? ' is-off' : ''}`}
        style={{ ['--hues' as string]: HUES }}
        role="slider"
        tabIndex={picture ? -1 : 0}
        aria-disabled={picture || undefined}
        aria-label={`${w.title} color: drag to tint ${w.what}`}
        aria-valuetext={dirty && (puck.x || puck.y) ? `tint ${Math.round(Math.hypot(puck.x, puck.y) * 100)} percent` : 'no tint'}
        title={picture ? 'A picture sets this color' : `Drag anywhere to tint ${w.what}. Double-tap to reset.`}
        onPointerDown={picture ? undefined : onDisc}
        onKeyDown={picture ? undefined : onDiscKey}
      >
        {!picture && <span className="rs-cw__puck" style={{ left: `${50 + puck.x * 50}%`, top: `${50 - puck.y * 50}%`, background: tint }} />}
      </div>
      {picture && <div className="rs-cw__note">A picture sets this color</div>}
      <div
        className="rs-cw__bar"
        role="slider"
        tabIndex={0}
        aria-label={`${w.title} brightness`}
        aria-valuemin={min}
        aria-valuemax={top}
        aria-valuenow={master}
        title={`Drag to make ${w.what} darker or brighter. Double-tap to reset.`}
        onPointerDown={onBar}
        onKeyDown={onBarKey}
      >
        <span className="rs-cw__fill" style={{ left: `${Math.min(zero, pos) * 100}%`, width: `${Math.abs(pos - zero) * 100}%` }} />
        <span className="rs-cw__tick" style={{ left: `${zero * 100}%` }} />
        <span className="rs-cw__thumb" style={{ left: `${pos * 100}%` }} />
        <span className="rs-cw__lbl">Brightness</span>
        <span className="rs-cw__val">{fmt(master)}</span>
      </div>
    </div>
  );
}
