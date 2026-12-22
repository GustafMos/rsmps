/**
 * Screen Wall touches, operator side (pure: the service and the wired windows feed it, the signal bridge reads it).
 *
 * A finger on a screen arrives as a point of the screen's page (0..1 left to right, top to bottom, crowd-relay/phone/wall-touch.ts).
 * It is turned back through the very matrix that puts the wall picture on that screen (`screenMatrix`, the one the screen's page is
 * given by `place`) into WALL space: 0..1 of the wall picture, x to the right, y down. A finger outside the wall picture, or on a screen
 * that is not in the picture, is dropped. The last step, from wall space to the picture wired into the Screen Wall (`wallFrame`: cut by
 * Fill, squeezed by Stretch), needs that picture's size and is done by the Screen Touch node, which has it on a wire.
 *
 * State per room: the fingers down now (a stable number per finger, which screen, since when), the last place of the newest finger and the
 * last tap. A finger nobody has heard of for TOUCH_STALE_MS (a screen that went away) is forgotten.
 */
import { applyH, invert3, type M3 } from '../engine/lib/warp';
import { MAX_WALL_SCREENS, screenMatrix, type WallScreen } from '../engine/lib/wall-layout';
import { MAX_TOUCH_POINTS, TOUCH_STALE_MS, type TouchPoint } from '../../crowd-relay/shared/wall';

/** A finger that lifts within this long, having moved less than TAP_MOVE of the wall, is a tap. */
export const TAP_MS = 400;
export const TAP_MOVE = 0.04;
/** How long the Tap signal stays 1 (one picture at 24 fps or more sees it). */
export const TAP_PULSE_MS = 120;

export interface TouchLayout {
  screens: readonly WallScreen[];
  /** wall width / height */
  aspect: number;
  /** the wall picture's pixels */
  pw: number;
  ph: number;
  fit: 'fill' | 'stretch';
}

/** One finger on the wall. `x` and `y` are wall space (0..1 of the wall picture). */
export interface WallFinger {
  /** a number that stays with this finger from down to up (counts up in the room) */
  id: number;
  /** the screen's number in the Screen Wall list (1-based) */
  screen: number;
  x: number;
  y: number;
  /** ms (the clock the caller passes in) of the touch down, and of the last news of it */
  since: number;
  at: number;
}

interface Tracked extends WallFinger { key: string; startX: number; startY: number; screenId: string }

/** Where on the wall a point of a screen's page lies (wall space), or null: the screen is not in the picture, its matrix is unusable, or the point is off the picture. */
export function pageToWall(screen: WallScreen, aspect: number, px: number, py: number, inverse?: M3 | null): [number, number] | null {
  if (!screen.on || screen.found === false) return null;
  const inv = inverse === undefined ? invert3(screenMatrix(screen.quad, aspect, screen.w, screen.h)) : inverse;
  if (!inv) return null;
  const [x, y] = applyH(inv, [px * screen.w, py * screen.h]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null;
  return [x, y];
}

/** Signal names the bridge answers (`wall.<room>`), besides the numbered `x.0`, `y.0`, `id.0`, `screen.0`, `age.0` of each finger. */
export const FINGER_NAMES = ['x', 'y', 'id', 'screen', 'age'] as const;

export class WallTouchState {
  private layout: TouchLayout | null = null;
  private inverse = new Map<string, M3 | null>();
  private fingers = new Map<string, Tracked>();
  private next = 1;
  private lastX = 0.5;
  private lastY = 0.5;
  private tapAt = -Infinity;

  setLayout(layout: TouchLayout): void {
    this.layout = layout;
    this.inverse.clear();
    for (const s of layout.screens.slice(0, MAX_WALL_SCREENS)) this.inverse.set(s.id, invert3(screenMatrix(s.quad, layout.aspect, s.w, s.h)));
  }

  /** Fingers of screen `screenId` (a WallScreen id), as the screen's page reported them. `now` in ms. */
  apply(screenId: string, points: readonly TouchPoint[], now: number): void {
    const layout = this.layout;
    if (!layout) return;
    const index = layout.screens.findIndex((s) => s.id === screenId);
    if (index < 0) return;
    const screen = layout.screens[index];
    for (const p of points.slice(0, MAX_TOUCH_POINTS)) {
      const key = `${screenId}:${p.id}`;
      const known = this.fingers.get(key);
      const at = p.down ? pageToWall(screen, layout.aspect, p.x, p.y, this.inverse.get(screen.id) ?? null) : null;
      if (!p.down) {
        if (known) this.lift(known, now);
        continue;
      }
      if (!at) {
        this.fingers.delete(key); // slid off the picture (or this screen has no place): that finger ends
        continue;
      }
      if (known) {
        known.x = at[0];
        known.y = at[1];
        known.at = now;
        known.screen = index + 1;
      } else {
        if (this.fingers.size >= MAX_TOUCH_POINTS * 4) continue; // a room never tracks more than this many at once
        this.fingers.set(key, { key, id: this.next++, screen: index + 1, x: at[0], y: at[1], since: now, at: now, startX: at[0], startY: at[1], screenId });
      }
    }
    this.rememberNewest(now);
  }

  /** A screen went away (left the room, or its picture was switched off): its fingers lift. */
  release(screenId: string, now: number): void {
    for (const f of [...this.fingers.values()]) if (f.screenId === screenId) this.fingers.delete(f.key);
    this.rememberNewest(now);
  }

  /** The fingers down now, oldest first (fingers not heard of for TOUCH_STALE_MS are dropped first). */
  list(now: number): WallFinger[] {
    for (const f of [...this.fingers.values()]) if (now - f.at > TOUCH_STALE_MS) this.fingers.delete(f.key);
    return [...this.fingers.values()].sort((a, b) => a.since - b.since || a.id - b.id);
  }

  private lift(f: Tracked, now: number): void {
    this.fingers.delete(f.key);
    const aspect = this.layout?.aspect ?? 1;
    const moved = Math.hypot((f.x - f.startX) * aspect, f.y - f.startY);
    if (now - f.since <= TAP_MS && moved <= TAP_MOVE * Math.max(1, aspect)) {
      this.tapAt = now;
      this.lastX = f.x;
      this.lastY = f.y;
    }
  }

  /** Where x / y stay once no finger is down. */
  private rememberNewest(now: number): void {
    const all = this.list(now);
    const lead = all[all.length - 1]; // the one that went down last of those still down
    if (lead) {
      this.lastX = lead.x;
      this.lastY = lead.y;
    }
  }

  /** The bridge: one number by name. Unknown names are 0. */
  signal(name: string, now: number): number {
    const fingers = this.list(now);
    switch (name) {
      case 'live':
        return 1;
      case 'count':
        return fingers.length;
      case 'touching':
        return fingers.length ? 1 : 0;
      case 'x':
        return fingers[fingers.length - 1]?.x ?? this.lastX;
      case 'y':
        return fingers[fingers.length - 1]?.y ?? this.lastY;
      case 'tap':
        return now - this.tapAt < TAP_PULSE_MS ? 1 : 0;
      case 'fit':
        return this.layout?.fit === 'stretch' ? 1 : 0;
      case 'pw':
        return this.layout?.pw ?? 0;
      case 'ph':
        return this.layout?.ph ?? 0;
      case 'aspect':
        return this.layout?.aspect ?? 0;
    }
    const m = /^(x|y|id|screen|age)\.(\d{1,2})$/.exec(name);
    if (!m) return 0;
    const f = fingers[Number(m[2])];
    if (!f) return 0;
    switch (m[1]) {
      case 'x':
        return f.x;
      case 'y':
        return f.y;
      case 'id':
        return f.id;
      case 'screen':
        return f.screen;
      default:
        return Math.max(0, (now - f.since) / 1000);
    }
  }
}
