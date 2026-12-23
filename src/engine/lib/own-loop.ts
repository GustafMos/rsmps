/**
 * An animation on a loop of its own (its own length and speed, whatever the length of the project): the settings and the maths shared by
 * the Repeat node (nodes/time/repeat.node.ts) and the Loop Group (group.ts, nodes/time/own-loop.node.ts).
 */
import type { ParamDef, SocketType } from '../types';
import { mod } from './util-time';

/** Run-on length: with Keep running upstream sees a "project" this long that never loops (the player's run-on mode does the same). */
export const RUN_ON = 1e7;

export interface LoopSettings {
  length: number;
  speed: number;
  keepRunning: boolean;
  start: number;
  /** Starts over every `length` real seconds at any speed. Missing (nodes saved before it) = false: speed also shortens the loop. */
  holdLength?: boolean;
}

/** The moment (seconds) inside the wired animation for project time `t`. Pure: the node and its tests share it. */
export function repeatTime(t: number, p: LoopSettings): number {
  const x = t * p.speed + p.start;
  if (p.keepRunning) return Math.max(0, x);
  const at = mod(x, contentSeconds(p));
  // held at another speed a time can fall exactly between two frames: float noise must not round it one way on one pass and the other on the next
  return p.holdLength && p.speed !== 1 ? Math.round(at * 1e9) / 1e9 : at;
}

/** How many seconds of the animation one loop covers: the length, times the speed when the loop length is held. */
export const contentSeconds = (p: LoopSettings): number => Math.max(0.1, p.length) * (p.holdLength ? p.speed : 1);

/** Real seconds between two restarts (not for Keep running). */
export const restartSeconds = (p: LoopSettings): number => (p.holdLength ? p.length : p.length / p.speed);

/**
 * What to pull the looped input with at project time `t`.
 *
 * Hold loop length: one restart covers `length * speed` seconds of the animation, and what is wired in must close on itself inside that, so it
 * is told the project is `length * speed / n` long (n = the speed rounded, at least 1) and plays that n times. The time it is given runs on
 * over all n passes, so footage covers the whole `length * speed`.
 * With n > 1 and a pass that is not a whole number of frames, `fps` lets the time be stretched by under half a frame per pass, so every pass
 * ends on a frame and the restart shows no jump.
 */
export function loopPull(t: number, p: LoopSettings, fps?: number): { seconds: number; duration: number; loop: boolean } {
  const seconds = repeatTime(t, p);
  if (p.keepRunning) return { seconds, duration: RUN_ON, loop: false };
  if (!p.holdLength) return { seconds, duration: p.length, loop: true };
  const n = Math.max(1, Math.round(p.speed));
  const duration = contentSeconds(p) / n;
  const frames = duration * (fps ?? 0);
  const whole = Math.max(1, Math.round(frames));
  const uneven = n > 1 && frames > 0 && Math.abs(frames - whole) > 1e-6;
  return { seconds: uneven ? (seconds * whole) / frames : seconds, duration, loop: true };
}

export const loopSummary = (p: LoopSettings): string => `${p.keepRunning ? 'keeps running' : `every ${Math.round(restartSeconds(p) * 100) / 100} s`} · ${Math.round(p.speed * 100) / 100}×`;

export const OWN_LOOP_PARAMS = {
  length: { type: 'number', default: 4, min: 0.1, max: 3600, step: 0.1, unit: 's', label: 'Loop length', hint: 'How many seconds until it starts over.' },
  speed: { type: 'number', default: 1, min: 0.05, max: 16, step: 0.05, label: 'Speed', hint: '1 = normal, 2 = twice as fast.' },
  keepRunning: { type: 'bool', default: false, label: 'Keep running', hint: 'Never starts over: the animation just keeps going.' },
  start: { type: 'number', default: 0, min: -3600, max: 3600, step: 0.1, unit: 's', label: 'Start at', advanced: true, hint: 'Begin this many seconds into the animation.' },
  // `absent: false`: a node saved before this setting keeps the old timing (speed also shortened its loop)
  holdLength: { type: 'bool', default: true, absent: false, label: 'Hold loop length', advanced: true, hint: 'On: starts over every Loop length seconds at any speed. Off: a faster speed also starts over sooner.' },
} as const satisfies Record<keyof LoopSettings, ParamDef>;

/** The Loop Group's params and the setting each one is. */
export const LOOP_GROUP_KEYS = { loopSeconds: 'length', loopSpeed: 'speed', loopRun: 'keepRunning', loopStart: 'start', loopHold: 'holdLength' } as const satisfies Record<string, keyof LoopSettings>;

/** A stored setting cut to its range; undefined when it is not one. */
export function cleanLoopValue(key: keyof LoopSettings, v: unknown): number | boolean | undefined {
  const def = OWN_LOOP_PARAMS[key];
  if (def.type === 'bool') return typeof v === 'boolean' ? v : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(def.max, Math.max(def.min, v)) : undefined;
}

/**
 * A Loop Group's settings from its params (`read` gives the value under a group param name). A missing one is what a saved group without it
 * meant (`absent`), which for Hold loop length is off, not the default of a new one.
 */
export function loopSettingsOf(read: (groupKey: keyof typeof LOOP_GROUP_KEYS) => unknown): LoopSettings {
  return Object.fromEntries(
    Object.entries(LOOP_GROUP_KEYS).map(([group, key]) => {
      const def: ParamDef = OWN_LOOP_PARAMS[key];
      return [key, cleanLoopValue(key, read(group as keyof typeof LOOP_GROUP_KEYS)) ?? def.absent ?? def.default];
    }),
  ) as unknown as LoopSettings;
}

/** A group's loop params checked in place (files from outside): bad values are dropped, numbers cut to their range. */
export function cleanLoopParams(params: Record<string, unknown>): void {
  for (const [group, key] of Object.entries(LOOP_GROUP_KEYS)) {
    if (!(group in params)) continue;
    const v = cleanLoopValue(key, params[group]);
    if (v === undefined) delete params[group];
    else params[group] = v;
  }
}

/** Sockets the Loop Group puts on its own loop with an internal node. Sound and MIDI are looped by the audio engine instead (audio/loop-doc.ts). */
export const LOOP_TYPES: readonly SocketType[] = ['number', 'image', 'mask', 'palette', 'color', 'vector', 'motion', 'regions', 'camera', 'material', 'sdf', 'water', 'blast', 'body', 'face', 'model', 'terrain', 'track', 'blocks', 'crowd', 'ragdoll', 'path', 'sky', 'animal', 'letters', 'points', 'curve', 'plane', 'surface'];
