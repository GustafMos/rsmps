/**
 * Touches on a Screen Wall page (pure: no DOM, no timers; the page feeds it pointer events and the time).
 * Every finger gets a small id 0..9 (reused after it lifts), and the page sends {t:'touch', p:[{id, x, y, down}]} (shared/protocol.ts):
 * at once when a finger goes down or up (a lift is never held back), moves at most TOUCH_MOVES_PER_SEC a second, and held fingers again
 * every TOUCH_HEARTBEAT_MS (a still finger sends no move, and the operator forgets a finger it has not heard of for TOUCH_STALE_MS).
 */
import { MAX_TOUCH_POINTS, TOUCH_HEARTBEAT_MS, TOUCH_MOVES_PER_SEC, type TouchPoint } from '../shared/wall';

const MOVE_GAP_MS = 1000 / TOUCH_MOVES_PER_SEC;
const clamp01 = (v: number): number => (v > 1 ? 1 : v < 0 ? 0 : v);

interface Finger { id: number; x: number; y: number; dirty: boolean }

/** 0..1 of the page for a pointer at (clientX, clientY), or null when the page has no size or a number is not finite. */
export function normalizeTouch(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }): { x: number; y: number } | null {
  if (![clientX, clientY, box.left, box.top, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) return null;
  return { x: clamp01((clientX - box.left) / box.width), y: clamp01((clientY - box.top) / box.height) };
}

export class TouchCollector {
  private fingers = new Map<number, Finger>();
  private byPointer = new Map<number, number>();
  private lifted: TouchPoint[] = [];
  private lastSent = -Infinity;

  /** Fingers down now. */
  get active(): number {
    return this.fingers.size;
  }

  /** A pointer went down: the message to send now (null when all ten ids are taken). */
  down(pointer: number, x: number, y: number, now: number): TouchPoint[] | null {
    if (this.byPointer.has(pointer)) return this.move(pointer, x, y, now);
    let id = 0;
    while (id < MAX_TOUCH_POINTS && this.fingers.has(id)) id++;
    if (id >= MAX_TOUCH_POINTS) return null;
    this.byPointer.set(pointer, id);
    this.fingers.set(id, { id, x: clamp01(x), y: clamp01(y), dirty: true });
    return this.flush(now, false);
  }

  /** A pointer moved: the message to send now, or null when it is too soon (`tick` sends it later). */
  move(pointer: number, x: number, y: number, now: number): TouchPoint[] | null {
    const f = this.finger(pointer);
    if (!f) return null;
    f.x = clamp01(x);
    f.y = clamp01(y);
    f.dirty = true;
    return now - this.lastSent >= MOVE_GAP_MS ? this.flush(now, false) : null;
  }

  /** A pointer lifted (or was cancelled): the message to send now, always. */
  up(pointer: number, now: number): TouchPoint[] | null {
    const f = this.finger(pointer);
    if (!f) return null;
    this.byPointer.delete(pointer);
    this.fingers.delete(f.id);
    this.lifted.push({ id: f.id, x: f.x, y: f.y, down: false });
    return this.flush(now, false);
  }

  /** Call every ~33 ms while a finger is down: sends a move that was held back, or repeats the held fingers when nothing was sent for a while. */
  tick(now: number): TouchPoint[] | null {
    if ([...this.fingers.values()].some((f) => f.dirty) || this.lifted.length) {
      if (now - this.lastSent >= MOVE_GAP_MS || this.lifted.length) return this.flush(now, false);
      return null;
    }
    if (this.fingers.size && now - this.lastSent >= TOUCH_HEARTBEAT_MS) return this.flush(now, true);
    return null;
  }

  /** Every finger lifts (the picture went away, the page was hidden): the message to send now. */
  releaseAll(now: number): TouchPoint[] | null {
    for (const f of this.fingers.values()) this.lifted.push({ id: f.id, x: f.x, y: f.y, down: false });
    this.fingers.clear();
    this.byPointer.clear();
    return this.flush(now, false);
  }

  private finger(pointer: number): Finger | undefined {
    const id = this.byPointer.get(pointer);
    return id === undefined ? undefined : this.fingers.get(id);
  }

  /** Lifts first, then the changed fingers (or all of them, for a heartbeat); at most MAX_TOUCH_POINTS entries. */
  private flush(now: number, all: boolean): TouchPoint[] | null {
    const out: TouchPoint[] = this.lifted.splice(0).slice(0, MAX_TOUCH_POINTS);
    const lifts = new Set(out.map((p) => p.id));
    for (const f of this.fingers.values()) {
      if ((all || f.dirty) && !lifts.has(f.id) && out.length < MAX_TOUCH_POINTS) out.push({ id: f.id, x: f.x, y: f.y, down: true });
      f.dirty = false;
    }
    if (!out.length) return null;
    this.lastSent = now;
    return out;
  }
}
