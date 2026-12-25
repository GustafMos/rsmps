/**
 * Moves "Fall and steer": up and down is page scrolling (13 metres for each window height, a fling that runs out, a weighty
 * spring), sideways steers. The lane is relative to where it was and stays when the finger lifts; a mouse resting over the
 * picture steers by where it is. A tap does not move anything (it is counted in `taps`). The fall by itself goes on while a
 * finger is down, at half speed just after the start.
 *
 * A section is 17 metres, `autoFall` sections a second is the fall by itself.
 */
import { wrap } from '../../engine/lib/fall/pace';
import type { Mode, ModeHost, ModePress } from './mode';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Metres in a section, and metres for one window height of scrolling. */
const SECTION = 17;
const SCREEN = 13;
/** Where the first section starts, metres fallen (Free Fall's Opening scene). */
const LEAD = 2.5;
/** The spring behind the scroll. */
const K = 42;
const C = 2 * Math.sqrt(K) * 0.92;
/** Seconds in which a fling slows to a third. */
const FLING = 0.45;
/** A window width of sideways drag moves the lane this far (-1..1 is the whole road). */
const ACROSS = 2.6;

export function steerMode(host: ModeHost): Mode {
  const { opts, view } = host;
  host.jump(0);
  /** Where the scroll stands, sections; the picture follows it on a spring. */
  let want = host.position;
  let wrote = host.position;
  let v = 0;
  let fling = 0;
  let lane = 0;
  let base = 0;
  let axis: 'x' | 'y' | null = null;
  let lastY = 0;
  let trail: { at: number; y: number }[] = [];
  const now = () => view.performance?.now() ?? Date.now();
  const sectionPx = () => (view.innerHeight * SECTION) / SCREEN;
  const bound = (s: number) => (opts.loop ? s : clamp(s, 0, opts.sections - 0.001));
  const scroll = (sections: number) => {
    want = bound(want + sections);
  };
  /** Somebody else put the page somewhere (a test, a jump). */
  const follow = () => {
    if (Math.abs(host.position - wrote) > 1e-9) {
      want = wrote = host.position;
      v = fling = 0;
    }
  };
  const put = (s: number) => {
    host.position = s;
    wrote = host.position;
  };
  const spring = (dt: number, to: number) => {
    let s = host.position;
    if (opts.still) {
      v = 0;
      return put(to);
    }
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      v += ((to - s) * K - v * C) * h;
      s += v * h;
    }
    put(s);
  };

  return {
    drags: true,
    closes: false,
    tap: { ms: 600, far: 10 },
    step(dt) {
      follow();
      if (!opts.still) {
        const metres = wrap(host.position, Math.max(1, opts.sections)) * SECTION + LEAD;
        scroll(opts.autoFall * dt * (metres > 9 && metres < 20 ? 0.5 : 1));
        if (!host.pressed && fling) {
          scroll(fling * dt);
          fling *= Math.exp(-dt / FLING);
          if (Math.abs(fling) < 0.01) fling = 0;
        }
      }
      spring(dt, want);
    },
    down(p) {
      follow();
      base = lane;
      axis = null;
      fling = 0;
      lastY = p.y;
      trail = [{ at: now(), y: p.y }];
      // (a finger on a moving page stops it where the finger is)
      if (p.touch) want = host.position;
    },
    move(p: ModePress) {
      if (!axis) {
        if (p.far <= 8) return;
        // a mouse drag only steers: the wheel scrolls
        axis = !p.touch || Math.abs(p.cx - p.x) > Math.abs(p.cy - p.y) ? 'x' : 'y';
        host.acted();
      }
      if (axis === 'x') lane = clamp(base + ((p.cx - p.x) / view.innerWidth) * ACROSS, -1, 1);
      else {
        scroll((lastY - p.cy) / sectionPx());
        lastY = p.cy;
        const at = now();
        trail.push({ at, y: p.cy });
        while (trail.length > 2 && at - trail[0].at > 100) trail.shift();
      }
    },
    up(p) {
      if (axis === 'y' && !opts.still && p.touch) {
        const a = trail[0];
        const b = trail[trail.length - 1];
        // (a finger that stopped before it lifted throws nothing)
        if (b.at > a.at && now() - b.at < 80) fling = clamp((a.y - b.y) / ((b.at - a.at) / 1000), -8000, 8000) / sectionPx();
      }
      axis = null;
    },
    hover(x) {
      lane = clamp((x / view.innerWidth - 0.5) * 2.1, -1, 1);
    },
    tilt(gamma) {
      if (view.innerWidth < view.innerHeight) lane = clamp(gamma / 28, -1, 1);
    },
    wheel(_dx, dy) {
      fling = 0;
      scroll(dy / sectionPx());
      host.acted();
    },
    key(key, down) {
      const by = { ArrowUp: -40, ArrowDown: 40, PageUp: -0.875, PageDown: 0.875, ' ': 0.875 }[key];
      if (by === undefined && key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
      if (down) {
        if (by === undefined) lane = clamp(lane + (key === 'ArrowLeft' ? -0.35 : 0.35), -1, 1);
        else scroll((Math.abs(by) < 1 ? by * view.innerHeight : by) / sectionPx());
        host.acted();
      }
      return true;
    },
    go(position) {
      follow();
      want = bound(position);
      fling = 0;
      host.acted();
    },
    park(goal) {
      follow();
      fling = 0;
      want = goal;
      // far away: there at once, the picture only swings round
      if (Math.abs(goal - host.position) * SECTION > 9 || opts.still) {
        host.jump(goal);
        wrote = host.position;
        v = 0;
      }
    },
    parkStep(dt) {
      spring(dt, want);
    },
    closed() {
      want = host.position;
      fling = 0;
    },
    reset() {
      axis = null;
      fling = 0;
    },
    signals: () => ({ lane }),
  };
}
