/**
 * Moves "Drive": the page goes forward by itself and the visitor drives it. A press held in any direction is gas, a quick tap or
 * the wheel a short boost, a drag sideways steers (the lane is kept and drifts home slowly), Up / W gas, Down / S brake.
 *
 * `autoFall` is the cruise, and stands for 17 metres a second: every other speed and distance here is in those metres.
 * Gas goes to `hold` sections per second (0 = 54 metres a second). With `lengths` a longer section takes longer.
 */
import { wrap } from '../../engine/lib/fall/pace';
import { LANE_HALF, LANE_HOME, LANE_REACH } from '../../engine/lib/road/drive';
import type { Mode, ModeHost, ModePress } from './mode';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const toward = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** The lane is -1..1 for this many metres either side. */
const LANES = LANE_REACH;
/** The lane never goes past an edge of the road: it drifts home from where the car is, not from somewhere beyond. */
const inLane = (v: number) => clamp(v, (-LANE_HALF - LANE_HOME) / LANES, (LANE_HALF - LANE_HOME) / LANES);
/** A press longer than this is gas. */
const GAS_AFTER = 0.12;

export function driveMode(host: ModeHost): Mode {
  const { opts, view } = host;
  /** Sections in a metre. */
  const m = (opts.autoFall > 0 ? opts.autoFall : 0.05) / 17;
  let v = opts.still ? 0 : (opts.autoFall * 13) / 17;
  let boost = 0;
  let lane = 0;
  let base = 0;
  let gas = false;
  let brake = false;
  /** Seconds driven; before it is touched (or 9 s) it goes slower. */
  let time = 0;
  let intro = true;
  let to: number | null = null;
  let park = { from: 0, goal: 0, t: 1, T: 1 };
  const keys = new Set<string>();
  const driven = () => {
    intro = false;
    host.acted();
  };
  const length = (at = host.position) => {
    const n = Math.max(1, opts.sections);
    return opts.lengths?.[wrap(Math.floor(at), n)]?.len || 1;
  };

  return {
    drags: true,
    noMenu: true,
    closes: true,
    tap: { ms: 260, far: 12 },
    step(dt) {
      time += dt;
      if (time > 9) intro = false;
      const p = host.pressed;
      gas = (!!p && !p.link && p.age > GAS_AFTER) || keys.has('ArrowUp') || keys.has('w');
      brake = keys.has('ArrowDown') || keys.has('s');
      if (gas) driven();
      boost = Math.max(0, boost - dt * 1.4);
      const cruise = opts.still ? 0 : opts.autoFall * (intro ? 11 / 17 : 1) + boost * 30 * m;
      const target = brake ? Math.min(2 * m, cruise) : gas ? opts.hold || 54 * m : cruise;
      v += (target - v) * toward(brake ? 2.6 : gas ? 1.15 : 0.8, dt);
      if (gas || brake) to = null;
      if (to !== null) {
        host.position += (to - host.position) * (opts.still ? 1 : toward(2.6, dt));
        if (Math.abs(to - host.position) < 0.004) to = null;
      } else host.position += (v * dt) / length();
      const key = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
      if (key) lane = inLane(lane + (key * dt * 11) / LANES);
      else if (!p) lane -= lane * toward(0.35, dt);
    },
    down() {
      boost = Math.max(boost, 0.35);
      base = lane;
    },
    move(p: ModePress) {
      lane = inLane(base + (((p.cx - p.x) / Math.min(view.innerWidth, 900)) * 24) / LANES);
      if (p.far > 14) driven();
    },
    up(_p, tap) {
      if (!tap) return;
      boost = 1;
      driven();
    },
    wheel(dx, dy) {
      boost = clamp(boost + Math.abs(dy) / 500, 0, 1.3);
      lane = inLane(lane + dx / 60 / LANES);
      driven();
    },
    key(key, down) {
      const k = key.length === 1 ? key.toLowerCase() : key;
      if (!/^(Arrow(Up|Down|Left|Right)|[wasd])$/.test(k)) return false;
      if (down) {
        keys.add(k);
        driven();
      } else keys.delete(k);
      return true;
    },
    go(position) {
      to = position;
      driven();
    },
    park(goal) {
      to = null;
      boost = 0;
      intro = false;
      let from = host.position;
      if (opts.still) from = goal;
      // too far, too close or behind: arrive over the last stretch
      else if ((goal - from) * length() > 280 * m || (goal - from) * length() < 6 * m) from = goal - (34 * m) / length(goal);
      if (from !== host.position) host.jump(from);
      park = { from, goal, t: 0, T: clamp(((goal - from) * length(goal)) / (48 * m), 1.1, 2.4) };
    },
    parkStep(dt) {
      if (park.t >= 1) return;
      park.t = opts.still ? 1 : Math.min(1, park.t + dt / park.T);
      const back = park.t - 1;
      // (it runs a little past and settles back)
      host.position = park.from + (park.goal - park.from) * (1 + 2.1 * back ** 3 + 1.1 * back ** 2);
    },
    closed() {
      // it stays where it stands and drives on, slowly at first
      v = opts.still ? 0 : (opts.autoFall * 9) / 17;
      boost = lane = 0;
    },
    reset() {
      keys.clear();
      gas = brake = false;
    },
    signals: () => ({ lane, gas: gas && !host.sitting ? 1 : 0, brake: brake && !host.sitting ? 1 : 0 }),
  };
}
