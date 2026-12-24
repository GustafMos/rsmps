/**
 * Moves "Look round": the page stays where it is and the visitor turns the camera. A drag or the wheel swings it, it runs on a
 * little and springs back inside soft ends. Sideways is `lookX` (-1..1 is 0.55 radians of turn), up and down is `lookY` (how far
 * the camera is raised, in the room's units). Arrow keys pick the thing next to the picked one and Enter opens it.
 */
import type { Mode, ModeHost, ModePress } from './mode';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Radians of turn that `lookX` 1 stands for, where the soft end is, and the soft ends of the lift. */
const YAW_FULL = 0.55;
const YAW_SOFT = 0.44;
const LIFT = { lo: -0.5, hi: 0.7, min: -0.7, max: 0.9 };

export function lookMode(host: ModeHost): Mode {
  const { opts, view } = host;
  let yaw = 0;
  let lift = 0;
  let vy = 0;
  let vl = 0;
  let lx = 0;
  let ly = 0;
  let at = 0;
  let moved = false;
  const now = () => view.performance?.now() ?? 0;
  const tall = () => view.innerWidth / view.innerHeight <= 0.8;

  /** The thing next to the picked one in this direction. */
  const next = (dx: number, dy: number): number | null => {
    const things = host.things?.() ?? [];
    if (!things.length) return null;
    const from = things.find((t) => t.item === host.picked) ?? { x: view.innerWidth / 2, y: view.innerHeight / 2 };
    if (host.picked === undefined || host.picked < 0) {
      return things.reduce((a, b) => (Math.hypot(a.x - from.x, a.y - from.y) <= Math.hypot(b.x - from.x, b.y - from.y) ? a : b)).item;
    }
    let best: number | null = null;
    let score = Infinity;
    for (const t of things) {
      const along = (t.x - from.x) * dx + (t.y - from.y) * dy;
      const off = Math.abs((t.x - from.x) * dy - (t.y - from.y) * dx);
      if (t.item !== host.picked && along > 20 && along + off * 2 < score) [score, best] = [along + off * 2, t.item];
    }
    return best;
  };

  return {
    drags: true,
    noMenu: true,
    ownsFinger: true,
    tap: { ms: Infinity, far: 9 },
    step(dt) {
      if (host.pressed) return;
      for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        yaw += vy * h;
        lift += vl * h;
        const damp = Math.exp(-h * 3.2);
        vy *= damp;
        vl *= damp;
        const y = clamp(yaw, -YAW_SOFT, YAW_SOFT);
        const l = clamp(lift, LIFT.lo, LIFT.hi);
        vy += (y - yaw) * 30 * h;
        vl += (l - lift) * 30 * h;
        if (yaw !== y) vy *= Math.exp(-h * 6);
      }
    },
    down(p: ModePress) {
      lx = p.x;
      ly = p.y;
      at = now();
      moved = false;
    },
    move(p: ModePress) {
      const dx = p.cx - lx;
      const dy = p.cy - ly;
      lx = p.cx;
      ly = p.cy;
      if (p.far <= 9) return;
      moved = true;
      host.select?.(-1);
      const t = now();
      const dt = Math.max(8, t - at) / 1000;
      const ky = (-dx / view.innerWidth) * (tall() ? 1.1 : 1.3);
      const kl = (dy / view.innerHeight) * 1.8;
      yaw = clamp(yaw + ky * (Math.abs(yaw) > YAW_SOFT ? 0.3 : 1), -YAW_FULL, YAW_FULL);
      lift = clamp(lift + kl, LIFT.min, LIFT.max);
      vy = opts.still ? 0 : clamp(ky / dt, -2.5, 2.5);
      vl = opts.still ? 0 : clamp(kl / dt, -3, 3);
      at = t;
      host.acted();
    },
    up() {
      if (moved && now() - at > 90) vy = vl = 0;
      moved = false;
    },
    wheel(dx, dy) {
      if (opts.still) return;
      vy = clamp(vy + (dx + (tall() ? 0 : dy)) * 0.0016, -1.8, 1.8);
      if (tall()) vl = clamp(vl - dy * 0.004, -3, 3);
      host.select?.(-1);
      host.acted();
    },
    key(key, down) {
      const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[key];
      if (key === 'Escape') {
        if (down) host.select?.(-1);
        return false;
      }
      if (key === 'Enter') {
        if (down && (host.picked ?? -1) >= 0) return host.open?.(host.picked!) ?? false;
        return false;
      }
      if (!dir) return false;
      if (down) {
        const item = next(dir[0], dir[1]);
        if (item !== null) host.select?.(item);
      }
      return true;
    },
    reset() {
      vy = vl = 0;
    },
    signals: () => ({ lookX: yaw / YAW_FULL, lookY: lift }),
  };
}
