/**
 * The running part of a Blender-style transform key (G / M, R, S): grabs the keyboard and the mouse until the user is done.
 * Moving the mouse changes the value live, X / Y / Z lock an axis, typing sets an exact number, Enter or a left click keeps it,
 * Esc or a right click puts everything back. The adapter (3D handles, 2D Transform node) knows how to write the value; this file
 * knows nothing about the object. The whole operation is ONE undo step (ed.beginHold) and a cancel leaves no trace (endHold(true)).
 */
import { viewerWindows } from './viewerWindows';
import type { Editor } from '../store/editor';
import { parseTyped, toggleLock, typeKey, type Axis, type OpInfo, type OpKind } from './xformKeys';

export interface OpFrame {
  mouse: { x: number; y: number };
  axis: Axis | null;
  /** The typed number, or null while the mouse decides. */
  typed: number | null;
}
export interface OpResult {
  value: string;
  note?: string;
  /** The axis that really applies (a 3D Size ignores axes), for the hint and the coloured line. Default: the one asked for. */
  axis?: Axis | null;
}
export interface OpAdapter {
  /** Write the value for this frame; the keyboard and mouse state are all in `f`. */
  apply(f: OpFrame): OpResult;
  /** May this axis key be used? */
  axis(a: Axis): { ok: true } | { ok: false; note: string };
}

/** Where the mouse is, always (a key press has no position of its own). */
const mouse = { x: NaN, y: NaN };
const trackMouse = (e: MouseEvent) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
};
/** Follow the mouse in this window too (the Viewer's pop-out window). Returns the undo. */
export function watchMouseIn(win: Window): () => void {
  win.addEventListener('pointermove', trackMouse, { capture: true, passive: true });
  win.addEventListener('mousemove', trackMouse, { capture: true, passive: true });
  return () => {
    win.removeEventListener('pointermove', trackMouse, true);
    win.removeEventListener('mousemove', trackMouse, true);
  };
}
if (typeof window !== 'undefined') watchMouseIn(window);
export const lastMouse = (): { x: number; y: number } | null => (Number.isFinite(mouse.x) ? { x: mouse.x, y: mouse.y } : null);

export interface KeyOpArgs {
  ed: Pick<Editor, 'beginHold' | 'endHold'>;
  kind: OpKind;
  adapter: OpAdapter;
  /** The axis lock shared with the tool bar's axis button. */
  lock: { get(): Axis | null; set(a: Axis | null): void };
  /** Where the mouse was when the key was pressed. */
  start: { x: number; y: number };
  onInfo(i: OpInfo | null): void;
  /** The operation has ended (done or cancelled). */
  onEnd?(cancelled: boolean): void;
}

/** Starts the operation. Returns `stop(cancel)`, which ends it (used when the object goes away). */
export function runKeyOp(a: KeyOpArgs): (cancel?: boolean) => void {
  // every operation starts free; the tool bar's lock is shown while it runs and put back after
  const before = a.lock.get();
  let axis: Axis | null = null;
  if (before) a.lock.set(null);
  let typed = '';
  let note: string | undefined;
  let pos = { ...a.start };
  let done = false;
  a.ed.beginHold();

  const apply = () => {
    const r = a.adapter.apply({ mouse: pos, axis, typed: parseTyped(typed) });
    a.onInfo({ kind: a.kind, axis: r.axis === undefined ? axis : r.axis, typed, value: r.value, note: note ?? r.note });
  };

  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const wins = viewerWindows();
  const finish = (cancel: boolean) => {
    if (done) return;
    done = true;
    for (const w of wins) {
      w.removeEventListener('keydown', key, true);
      w.removeEventListener('pointermove', move, true);
      w.removeEventListener('pointerdown', down, true);
    }
    a.lock.set(before);
    a.ed.endHold(cancel);
    a.onInfo(null);
    a.onEnd?.(cancel);
    // the click that ended the operation must not also select, drag or open a menu
    const late = ['pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu', 'dblclick'] as const;
    for (const w of wins) for (const t of late) w.addEventListener(t, swallow, true);
    setTimeout(() => wins.forEach((w) => late.forEach((t) => w.removeEventListener(t, swallow, true))), 300);
  };
  const key = (e: KeyboardEvent) => {
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    swallow(e);
    if (e.key === 'Escape') return finish(true);
    if (e.key === 'Enter') return finish(false);
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const k = e.key.toLowerCase();
    if (plain && (k === 'x' || k === 'y' || k === 'z')) {
      const want = toggleLock(axis, k);
      const ok = want ? a.adapter.axis(want) : { ok: true as const };
      if (ok.ok) {
        axis = want;
        note = undefined;
        a.lock.set(axis);
      } else note = ok.note;
      return apply();
    }
    if (!plain) return;
    const next = typeKey(typed, e.key);
    if (next === null) return;
    typed = next;
    note = undefined;
    // typing a distance with no axis chosen means "along X" (Blender does the same for a typed move)
    if (a.kind === 'move' && !axis && typed) {
      axis = 'x';
      a.lock.set('x');
    }
    apply();
  };
  const move = (e: PointerEvent) => {
    pos = { x: e.clientX, y: e.clientY };
    apply();
  };
  const down = (e: PointerEvent) => {
    swallow(e);
    if (e.button === 0) finish(false);
    else if (e.button === 2) finish(true);
  };
  for (const w of wins) {
    w.addEventListener('keydown', key, true);
    w.addEventListener('pointermove', move, true);
    w.addEventListener('pointerdown', down, true);
  }
  apply();
  return (cancel = true) => finish(cancel);
}
