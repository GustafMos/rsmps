/**
 * Moves "Roam": a net of things to wander in, one thing open at a time. The position says what is open (-1 nothing, from the
 * number of sections up a knot) and jumps there; the picture does the swinging itself.
 *
 * Mouse: resting on a thing opens it, leaving shuts it; a drag on the empty picture turns the view, a drag on a thing pulls it.
 * Finger: a tap opens, a tap on the open one opens its project, a tap beside shuts; a swipe pans, and what comes to rest in the
 * middle opens. The wheel and two fingers zoom. Arrows go through the things, Enter opens, Escape shuts. Until the first
 * touch a list of things opens one after another by itself.
 */
import type { Mode, ModeHost, ModePress } from './mode';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** First thing of the show after this many seconds. */
const TOUR_FIRST = 0.45;
/** A resting mouse moves over to another thing after this, and shuts after leaving after this. */
const HOVER_WAIT = 0.11;
const HOVER_LEAVE = 0.22;
const AWAY = 0.5;
/** A project closed again: its flower stays this long. */
const AFTER_PROJECT = 0.4;
/** A second tap opens the project only once the flower has had time to open. */
const OPENED = 0.2;

export function roamMode(host: ModeHost): Mode {
  const { opts, view } = host;
  const n = opts.sections;
  let time = 0;
  let focus = -1;
  let since = 0;
  let last = n - 1;
  let touched = false;
  let next = TOUR_FIRST;
  let shows = 0;
  let pend = -1;
  let pendLeft = 0;
  /** Seconds until it shuts; below 0: after a pan, the nearest opens. */
  let shut = 0;
  let yaw = 0;
  let pitch = 0;
  let vyaw = 0;
  let vpitch = 0;
  let panX = 0;
  let panY = 0;
  let vx = 0;
  let vy = 0;
  let zoom = 1;
  let want = 1;
  let grab = -1;
  let inside = false;
  let drag: { x: number; y: number; moved: boolean; item: number; onOpen: boolean } | null = null;

  const set = (item: number) => {
    if (item === focus) return;
    focus = item;
    since = time;
    if (item >= 0 && item < n) last = item;
    host.jump(item);
  };
  const user = () => {
    touched = true;
    host.acted();
  };
  const hit = (x: number, y: number) => host.hit?.(x, y) ?? -1;
  const zoomBy = (factor: number) => {
    user();
    want = clamp(want * factor, 0.75, 3);
  };
  const nearest = () => {
    let best = -1;
    let near = view.innerWidth * 0.5;
    for (const t of host.things?.() ?? []) {
      const d = Math.hypot(t.x - view.innerWidth / 2, t.y - view.innerHeight / 2);
      if (t.item < n && d < near) [near, best] = [d, t.item];
    }
    if (best >= 0) set(best);
  };
  host.jump(-1);

  return {
    drags: true,
    start: -1,
    free: true,
    noMenu: true,
    ownsFinger: true,
    tap: { ms: Infinity, far: 7 },
    step(dt) {
      time += dt;
      if (!touched && !opts.still && opts.tour?.length && time > next && host.things?.().length) {
        set(opts.tour[shows++ % opts.tour.length]);
        next = time + (opts.tourEvery || 2.9);
      }
      if (pend >= 0 && (pendLeft -= dt) <= 0) {
        set(pend);
        pend = -1;
        shut = 0;
      }
      if (shut > 0 && (shut -= dt) <= 0) {
        shut = 0;
        set(-1);
      }
      if (shut < 0 && !host.pressed && Math.hypot(vx, vy) < 60) {
        shut = 0;
        nearest();
      }
      const held = !!host.pressed;
      for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        if (!held) {
          yaw += vyaw * h;
          pitch = clamp(pitch + vpitch * h, -0.6, 0.6);
          panX += vx * h;
          panY += vy * h;
          // back towards a composed view, slowly
          yaw *= Math.exp(-0.25 * h);
          pitch *= Math.exp(-0.3 * h);
          if (want < 1.02) {
            panX *= Math.exp(-0.35 * h);
            panY *= Math.exp(-0.35 * h);
          }
        }
        const fr = Math.exp(-3.2 * h);
        vyaw *= fr;
        vpitch *= fr;
        vx *= fr * fr;
        vy *= fr * fr;
        zoom += (want - zoom) * (1 - Math.exp(-10 * h));
      }
      const most = Math.max(view.innerWidth, view.innerHeight) * 0.55 * zoom;
      panX = clamp(panX, -most, most);
      panY = clamp(panY, -most, most);
    },
    down(p: ModePress) {
      touched = true;
      inside = !p.touch;
      const under = hit(p.x, p.y);
      drag = { x: p.x, y: p.y, moved: false, item: under, onOpen: focus >= 0 && under === focus };
      grab = under;
      vyaw = vpitch = vx = vy = 0;
      pend = -1;
      shut = 0;
    },
    move(p: ModePress) {
      if (!drag) return;
      const dx = p.cx - drag.x;
      const dy = p.cy - drag.y;
      drag.x = p.cx;
      drag.y = p.cy;
      if (!drag.moved) {
        if (p.far <= 7) return;
        drag.moved = true;
        user();
        if (p.touch && (drag.item < 0 || drag.onOpen)) set(-1);
      }
      // (the thing follows by itself; a finger on the open flower pans)
      if (drag.item >= 0 && !(drag.onOpen && p.touch)) return;
      grab = -1;
      if (p.touch) {
        panX += dx;
        panY += dy;
        vx = dx * 40;
        vy = dy * 40;
        yaw += dx * 0.0016;
        vyaw = dx * 0.0016 * 30;
      } else {
        yaw += dx * 0.0042;
        pitch = clamp(pitch - dy * 0.003, -0.6, 0.6);
        vyaw = dx * 0.0042 * 40;
        vpitch = -dy * 0.003 * 40;
        set(-1);
      }
    },
    up(p: ModePress, tap: boolean, item = -1) {
      const d = drag;
      drag = null;
      grab = -1;
      if (p.touch) inside = false;
      if (!d) return;
      if (d.moved) {
        if (p.touch) shut = -1;
        return;
      }
      if (!tap) return;
      user();
      shut = 0;
      const open = d.onOpen ? focus : item;
      if (focus >= n) {
        // in a knot's view: one of its things opens its project, anything else leaves
        if (open >= 0 && open < n) return open;
        return set(open === focus ? focus : -1);
      }
      if (open < 0) return set(-1);
      if (open === focus && time - since > OPENED) return open;
      set(open);
    },
    hover(x, y) {
      inside = true;
      if (focus >= n) return;
      const under = hit(x, y);
      if (under >= 0 && under < n && under !== focus) {
        touched = true;
        shut = 0;
        if (focus < 0) {
          set(under);
          pend = -1;
        } else if (pend !== under) {
          pend = under;
          pendLeft = HOVER_WAIT;
        }
        return;
      }
      pend = -1;
      if (under === focus) shut = 0;
      else if (focus >= 0 && touched && shut <= 0) shut = HOVER_LEAVE;
    },
    leave() {
      inside = false;
      pend = -1;
      if (focus >= 0 && focus < n && touched) shut = AWAY;
    },
    wheel(_dx, dy) {
      // (unlike two fingers, the wheel shuts the flower)
      zoomBy(Math.exp(-dy * 0.0011));
      if (want > 1.02) set(-1);
    },
    pinch(ratio) {
      drag = null;
      grab = -1;
      zoomBy(ratio);
    },
    key(key, down) {
      if (key === 'Escape') {
        if (down) {
          touched = true;
          set(-1);
        }
        return false;
      }
      if (key === 'Enter') return down && focus >= 0 && focus < n ? (host.open?.(focus) ?? false) : false;
      if (!key.startsWith('Arrow')) return false;
      if (down) {
        user();
        shut = 0;
        const dir = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
        set(focus < 0 || focus >= n ? (focus < 0 ? (last + 1) % n : last) : (focus + dir + n) % n);
      }
      return true;
    },
    go(position) {
      user();
      set(((Math.floor(position + 1e-6) % n) + n) % n);
    },
    park(goal) {
      touched = true;
      shut = 0;
      pend = -1;
      set(((Math.floor(goal + 1e-6) % n) + n) % n);
    },
    parkStep(dt) {
      time += dt;
      want = 1;
      zoom += (1 - zoom) * (1 - Math.exp(-6 * dt));
      panX *= Math.exp(-6 * dt);
      panY *= Math.exp(-6 * dt);
    },
    closed() {
      shut = AFTER_PROJECT;
      vx = vy = 0;
    },
    reset() {
      drag = null;
      grab = -1;
      vyaw = vpitch = vx = vy = 0;
    },
    signals: () => ({ panX: panX / view.innerHeight, panY: panY / view.innerHeight, lookX: yaw, lookY: pitch, zoom: zoom - 1, grab, pointing: host.pressed || inside ? 1 : 0 }),
  };
}
