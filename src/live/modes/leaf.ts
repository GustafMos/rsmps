/**
 * Moves "Turn pages": the pages of a book. A finger or the mouse takes the page along (sideways, or up and down) and lets it
 * fall; the wheel holds it in the air and it falls the way it was going; keys, the edges of the picture and buttons turn one.
 * The page lands on a spring with a little overshoot. One further on than the last section is the shut back cover, one before
 * the first (-1) is the shut front cover: the book starts there and opens by itself.
 */
import { GRAB_SPOT, PART_SPOT } from '../../engine/lib/popup-book/spots';
import type { Mode, ModeHost, ModePress } from './mode';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** The spring of a page, and how long the shut book lies before it opens. */
const K = 34;
const C = 8.8;
const WAIT = 0.6;

export function leafMode(host: ModeHost): Mode {
  const { opts, view } = host;
  const lo = -1;
  const hi = opts.sections;
  let target = opts.still ? 0 : -1;
  let v = 0;
  let wrote = target;
  let age = 0;
  let opened = opts.still;
  let roll: { to: number; dir: number; still: number } | null = null;
  let drag: { from: number; p0: number; to: number; down: boolean; turning: boolean; lx: number; ly: number; at: number; vx: number; grab: boolean; part: boolean } | null = null;
  /** Down is held (or was, a moment ago): the pull tab. */
  let pulled = 0;
  let held = false;
  const now = () => view.performance?.now() ?? Date.now();
  const narrow = () => view.innerWidth / view.innerHeight < 0.82;
  const put = (p: number) => {
    host.position = p;
    wrote = host.position;
  };
  const go = (to: number) => {
    const n = Math.round(clamp(to, lo, hi));
    opened = true;
    roll = null;
    // far off: there with a flutter of pages (the book sees the jump)
    if (Math.abs(n - host.position) > 1.4) {
      host.jump(n - Math.sign(n - host.position));
      wrote = host.position;
      v = 0;
    }
    target = n;
    if (opts.still) {
      host.jump(n);
      wrote = n;
      v = 0;
    }
  };
  /** Somebody else put the page somewhere (a project closed, a test). */
  const follow = () => {
    if (Math.abs(host.position - wrote) > 1e-9) {
      wrote = host.position;
      target = Math.round(wrote);
      opened = true;
      v = 0;
      roll = null;
    }
  };
  const spring = (dt: number) => {
    let p = host.position;
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      v += (K * (target - p) - C * v) * h;
      p += v * h;
      // the covers are stiff: it bounces off them
      if (p < lo || p > hi) {
        p = clamp(p, lo, hi);
        v *= -0.2;
      }
    }
    if (Math.abs(target - p) < 0.0005 && Math.abs(v) < 0.004) {
      p = target;
      v = 0;
    }
    put(p);
  };

  return {
    drags: true,
    noMenu: true,
    tap: { ms: Infinity, far: 9 },
    bounds: { lo, hi },
    start: target,
    step(dt) {
      follow();
      age += dt;
      pulled = Math.max(0, pulled - dt);
      if (!opened && age >= WAIT) go(0);
      const p = host.position;
      if (drag?.turning) {
        const next = p + (drag.to - p) * Math.min(1, dt * 28);
        v = dt > 0 ? (next - p) / dt : 0;
        put(next);
      } else if (roll) {
        const next = p + clamp((roll.to - p) * Math.min(1, dt * 15), -6 * dt, 6 * dt);
        v = dt > 0 ? (next - p) / dt : 0;
        put(next);
        target = Math.round(clamp(next, lo, hi));
        roll.still += dt;
        // the wheel rests: the page falls the way it was going
        if (roll.still > 0.15 && Math.abs(roll.to - next) < 0.3) go(roll.dir > 0 ? Math.ceil(roll.to - 0.1) : Math.floor(roll.to + 0.1));
      } else spring(dt);
    },
    down(press: ModePress) {
      follow();
      const thing = host.hit?.(press.x, press.y) ?? -1;
      opened = true;
      roll = null;
      drag = { from: target, p0: host.position, to: host.position, down: false, turning: false, lx: press.x, ly: press.y, at: now(), vx: 0, grab: thing >= GRAB_SPOT && thing < GRAB_SPOT + 1000, part: thing >= PART_SPOT };
    },
    move(press: ModePress) {
      const d = drag;
      if (!d || d.grab) return;
      const at = now();
      if (!d.turning && press.far > 9) {
        d.turning = true;
        d.down = Math.abs(press.cy - press.y) > Math.abs(press.cx - press.x) * 1.2;
        host.acted();
      }
      d.vx = (d.down ? press.cy - d.ly : press.cx - d.lx) / Math.max(8, at - d.at);
      if (d.turning) {
        const span = d.down ? view.innerHeight * 0.4 : view.innerWidth * (narrow() ? 0.8 : 0.38);
        d.to = clamp(d.p0 - (d.down ? press.cy - press.y : press.cx - press.x) / span, Math.max(lo, d.from - 1), Math.min(hi, d.from + 1));
      }
      d.lx = press.cx;
      d.ly = press.cy;
      d.at = at;
    },
    up(press, tap) {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.turning) {
        let to = d.from;
        // (a finger that stopped before it lifted flicks nothing)
        const vx = now() - d.at < 90 ? d.vx : 0;
        if (d.p0 - d.to < -0.16 || vx < -0.35) to = d.from + 1;
        if (d.p0 - d.to > 0.16 || vx > 0.35) to = d.from - 1;
        v = clamp(-vx * 3, -5, 5);
        go(to);
        return;
      }
      if (!tap || d.grab) return;
      // the shut book opens to a tap anywhere
      if (host.position < -0.5) return go(0);
      if (host.position > hi - 0.5) return go(hi - 1);
      if (d.part) return;
      const x = press.cx / Math.max(1, view.innerWidth);
      if (x > 0.82) go(target + 1);
      else if (x < 0.18) go(target - 1);
    },
    wheel(dx, dy) {
      follow();
      const d = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
      if (!d || drag) return;
      opened = true;
      host.acted();
      const dir = Math.sign(d);
      const p = host.position;
      if (!roll || roll.dir !== dir) roll = { to: roll ? p : dir > 0 ? Math.max(p, target) : Math.min(p, target), dir, still: 0 };
      roll.to = clamp(roll.to + d / 280, Math.max(lo, p - 1.6), Math.min(hi, p + 1.6));
      roll.still = 0;
      if (opts.still) go(target + dir);
    },
    key(key, down) {
      if (key === 'ArrowDown') {
        held = down;
        if (down) {
          pulled = 0.12;
          host.acted();
        }
        return true;
      }
      const by = ({ ArrowRight: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, PageUp: -1 } as Record<string, number>)[key];
      if (by === undefined) return false;
      if (down) {
        go(target + by);
        host.acted();
      }
      return true;
    },
    turn(dir) {
      go(target + Math.sign(dir));
      host.acted();
    },
    go(position) {
      follow();
      go(position);
      host.acted();
    },
    park(goal) {
      follow();
      go(goal);
    },
    parkStep(dt) {
      spring(dt);
    },
    closed() {
      target = Math.round(host.position);
    },
    reset() {
      drag = null;
      roll = null;
      held = false;
      pulled = 0;
    },
    signals: () => ({ brake: held || pulled > 0 ? 1 : 0 }),
  };
}
