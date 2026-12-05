/**
 * What the player presses while a game plays (pure mapping and combining, plus the one live value set the Controller node reads).
 * The Game page's driver (ui/viewer/GameDriver.tsx) turns keys, a gamepad and the on-screen stick into `GameControls` and publishes
 * them with `setGameControls`; the signal router answers `host.signal('game.controls', name)` from `readGameControl`.
 */

export const GAME_SIGNAL = 'game.controls';

export interface GameControls {
  /** -1 (left) .. 1 (right). */
  steer: number;
  /** -1 (brake, reverse) .. 1 (forward). */
  gas: number;
  /** A free stick, -1 .. 1 (stickY up is positive). */
  stickX: number;
  stickY: number;
  /** 0 or 1. */
  a: number;
  b: number;
  c: number;
}

export const NO_CONTROLS: Readonly<GameControls> = Object.freeze({ steer: 0, gas: 0, stickX: 0, stickY: 0, a: 0, b: 0, c: 0 });
export const CONTROL_NAMES = Object.keys(NO_CONTROLS) as (keyof GameControls)[];

const clamp1 = (v: number): number => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Keys held, by `KeyboardEvent.code`-like lower-case names ("arrowleft", "a", "space", "shift"). */
export function controlsFromKeys(held: ReadonlySet<string>): GameControls {
  const has = (...k: string[]) => k.some((x) => held.has(x));
  const steer = (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0);
  const gas = (has('arrowup', 'w') ? 1 : 0) - (has('arrowdown', 's') ? 1 : 0);
  return { steer, gas, stickX: steer, stickY: gas, a: has('space', ' ', 'enter') ? 1 : 0, b: has('shift', 'x') ? 1 : 0, c: has('z', 'c') ? 1 : 0 };
}

/** The parts of a Gamepad this needs (standard mapping). */
export interface PadLike {
  axes: ArrayLike<number>;
  buttons: ArrayLike<{ pressed: boolean; value: number }>;
}

const DEAD = 0.15;
const dead = (v: number): number => (Math.abs(v) < DEAD ? 0 : clamp1((Math.abs(v) - DEAD) / (1 - DEAD)) * Math.sign(v));

/** Standard gamepad: left stick or d-pad steers, right trigger / A button is gas, left trigger reverses, A and B are buttons. */
export function controlsFromPad(pad: PadLike | null | undefined): GameControls {
  if (!pad) return { ...NO_CONTROLS };
  const btn = (i: number): number => {
    const b = pad.buttons[i];
    return b ? (b.value > 0 ? b.value : b.pressed ? 1 : 0) : 0;
  };
  const sx = dead(pad.axes[0] ?? 0);
  const sy = dead(-(pad.axes[1] ?? 0));
  const dpadX = btn(15) - btn(14);
  const dpadY = btn(12) - btn(13);
  const steer = Math.abs(dpadX) > Math.abs(sx) ? dpadX : sx;
  const stickGas = Math.abs(dpadY) > Math.abs(sy) ? dpadY : sy;
  const triggerGas = btn(7) - btn(6);
  const gas = Math.abs(triggerGas) > Math.abs(stickGas) ? triggerGas : btn(0) > Math.abs(stickGas) ? btn(0) : stickGas;
  return { steer: clamp1(steer), gas: clamp1(gas), stickX: clamp1(steer), stickY: clamp1(stickGas), a: btn(0) > 0.5 ? 1 : 0, b: btn(1) > 0.5 ? 1 : 0, c: btn(2) > 0.5 ? 1 : 0 };
}

/** Several sources at once: for each number the one with the largest magnitude wins (buttons: any pressed). */
export function combineControls(sources: readonly Partial<GameControls>[]): GameControls {
  const out: GameControls = { ...NO_CONTROLS };
  for (const s of sources) {
    for (const k of CONTROL_NAMES) {
      const v = s[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (Math.abs(v) > Math.abs(out[k])) out[k] = k === 'a' || k === 'b' || k === 'c' ? (v > 0.5 ? 1 : 0) : clamp1(v);
    }
  }
  return out;
}

/** The on-screen stick: offset from its centre in pixels, radius in pixels. Right and up are positive. */
export function controlsFromStick(dx: number, dy: number, radius: number): Partial<GameControls> {
  const m = Math.hypot(dx, dy);
  const k = m > radius ? radius / m : 1;
  const x = clamp1((dx * k) / radius);
  const y = clamp1((-dy * k) / radius);
  return { steer: x, gas: y, stickX: x, stickY: y };
}

let live: GameControls = { ...NO_CONTROLS };
let playing = false;

/** Publish the values (and whether a game plays). While no game plays every name reads 0. */
export function setGameControls(c: GameControls, isPlaying = true): void {
  live = c;
  playing = isPlaying;
}
export function clearGameControls(): void {
  live = { ...NO_CONTROLS };
  playing = false;
}
export function readGameControl(name: string): number {
  if (!playing) return 0;
  return (live as unknown as Record<string, number>)[name] ?? 0;
}
