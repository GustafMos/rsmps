/**
 * Walking, as plain functions (no DOM): which keys are held and how much time passed in, the Walk Controls numbers out.
 * The viewer's walk driver (viewer/WalkDriver.tsx) feeds these once per animation frame and writes the result into the node.
 */
import { forwardOf, MAX_PITCH, type WalkState } from '../../engine/lib/walk';

export interface WalkKeys {
  forward: string;
  back: string;
  left: string;
  right: string;
  up: string;
  down: string;
  run: string;
}
export const DEFAULT_KEYS: WalkKeys = { forward: 'w', back: 's', left: 'a', right: 'd', up: 'e', down: 'q', run: 'shift' };
export const RUN_FACTOR = 2.5;
/** Degrees per second the arrow keys turn the view. */
export const ARROW_TURN = 90;

/** The key parameters of a Walk Controls node, with blanks filled in by the defaults. */
export function keysOf(params: Record<string, unknown>): WalkKeys {
  const k = (name: string, fallback: string): string => {
    const v = typeof params[name] === 'string' ? (params[name] as string).trim().toLowerCase() : '';
    return v || fallback;
  };
  return {
    forward: k('kForward', DEFAULT_KEYS.forward),
    back: k('kBack', DEFAULT_KEYS.back),
    left: k('kLeft', DEFAULT_KEYS.left),
    right: k('kRight', DEFAULT_KEYS.right),
    up: k('kUp', DEFAULT_KEYS.up),
    down: k('kDown', DEFAULT_KEYS.down),
    run: k('kRun', DEFAULT_KEYS.run),
  };
}

/** The name a key goes by in the settings: letters in lower case, 'shift' / 'control' for the modifiers. */
export function keyName(e: { key: string }): string {
  const k = e.key.toLowerCase();
  return k === ' ' ? 'space' : k;
}

/** Movement wanted right now: each axis from -1 to 1 (x right, y up, z forward), and whether run is held. */
export interface Axes {
  x: number;
  y: number;
  z: number;
  /** Degrees per second of turning wanted by the arrow keys (positive: right). */
  turn: number;
  run: boolean;
}

/** Held key names → movement axes. The arrow keys always work: up / down move, left / right turn. */
export function axesFromKeys(held: ReadonlySet<string>, keys: WalkKeys): Axes {
  const on = (...names: string[]): number => (names.some((n) => held.has(n)) ? 1 : 0);
  return {
    x: on(keys.right) - on(keys.left),
    y: on(keys.up) - on(keys.down),
    z: on(keys.forward, 'arrowup') - on(keys.back, 'arrowdown'),
    turn: (on('arrowright') - on('arrowleft')) * ARROW_TURN,
    run: held.has(keys.run),
  };
}

/** Add two sets of axes (keys plus the on-screen joystick), keeping each within -1..1. */
export function mergeAxes(a: Axes, b: Partial<Axes>): Axes {
  const c = (v: number): number => Math.max(-1, Math.min(1, v));
  return { x: c(a.x + (b.x ?? 0)), y: c(a.y + (b.y ?? 0)), z: c(a.z + (b.z ?? 0)), turn: a.turn + (b.turn ?? 0), run: a.run || !!b.run };
}

export interface StepOptions {
  mode: 'walk' | 'fly';
  /** Scene units per second. */
  speed: number;
  /** Seconds since the last step. */
  dt: number;
  /** The heading and pitch of the INPUT camera (degrees): the node adds `turn` and `lookUp` to these. */
  baseYaw: number;
  basePitch: number;
}

const round = (v: number, d: number): number => {
  const m = 10 ** d;
  return Math.round(v * m) / m;
};
/** Keep an angle within -180..180 (the view is the same; the number stays small). */
export const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;

/** The view after `dt` seconds of the wanted movement and a look change of (dTurn, dLook) degrees. */
export function stepWalk(s: WalkState, axes: Axes, look: { dTurn: number; dLook: number }, o: StepOptions): WalkState {
  const turn = wrapDeg(s.turn + look.dTurn + axes.turn * o.dt);
  const pitchMax = MAX_PITCH;
  const lookUp = Math.max(-pitchMax, Math.min(pitchMax, s.lookUp + look.dLook));
  // diagonals are not faster than straight lines
  const flat = Math.hypot(axes.x, axes.z);
  const k = flat > 1 ? 1 / flat : 1;
  const dist = o.speed * (axes.run ? RUN_FACTOR : 1) * o.dt;
  const yaw = o.baseYaw + turn;
  const pitch = Math.max(-pitchMax, Math.min(pitchMax, o.basePitch + lookUp));
  // forward: along the ground when walking, along the view when flying
  const fwd = o.mode === 'fly' ? forwardOf(yaw, pitch) : forwardOf(yaw, 0);
  const yr = (yaw * Math.PI) / 180;
  const right: [number, number, number] = [Math.cos(yr), 0, -Math.sin(yr)];
  const zz = axes.z * k * dist;
  const xx = axes.x * k * dist;
  return {
    moveX: round(s.moveX + fwd[0] * zz + right[0] * xx, 4),
    moveY: round(s.moveY + fwd[1] * zz + axes.y * dist, 4),
    moveZ: round(s.moveZ + fwd[2] * zz + right[2] * xx, 4),
    turn: round(turn, 3),
    lookUp: round(lookUp, 3),
  };
}

/** Pixels dragged → degrees: dragging right turns right, dragging up looks up (the screen's y points down). */
export function lookFromDrag(dx: number, dy: number, lookSpeed: number): { dTurn: number; dLook: number } {
  return { dTurn: dx * lookSpeed, dLook: -dy * lookSpeed };
}

/** The joystick: a thumb offset (pixels from the centre, y down) in a stick of `radius` pixels → axes (x right, z forward), full tilt = run. */
export function stickAxes(dx: number, dy: number, radius: number): { x: number; z: number; mag: number } {
  const len = Math.hypot(dx, dy);
  const m = Math.min(1, len / radius);
  if (len < 1e-6) return { x: 0, z: 0, mag: 0 };
  return { x: (dx / len) * m, z: (-dy / len) * m, mag: m };
}
