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
}

/** The moment (seconds) inside the wired animation for project time `t`. Pure: the node and its tests share it. */
export function repeatTime(t: number, p: LoopSettings): number {
  const x = t * p.speed + p.start;
  return p.keepRunning ? Math.max(0, x) : mod(x, Math.max(0.1, p.length));
}

/** What to pull the looped input with at project time `t`. */
export const loopPull = (t: number, p: LoopSettings) => ({ seconds: repeatTime(t, p), duration: p.keepRunning ? RUN_ON : p.length, loop: !p.keepRunning });

export const loopSummary = (p: LoopSettings): string => `${p.keepRunning ? 'keeps running' : `every ${Math.round(p.length * 100) / 100} s`} · ${Math.round(p.speed * 100) / 100}×`;

export const OWN_LOOP_PARAMS = {
  length: { type: 'number', default: 4, min: 0.1, max: 3600, step: 0.1, unit: 's', label: 'Loop length', hint: 'How many seconds until it starts over.' },
  speed: { type: 'number', default: 1, min: 0.05, max: 16, step: 0.05, label: 'Speed', hint: '1 = normal, 2 = twice as fast. The loop length stays the same.' },
  keepRunning: { type: 'bool', default: false, label: 'Keep running', hint: 'Never starts over: the animation just keeps going.' },
  start: { type: 'number', default: 0, min: -3600, max: 3600, step: 0.1, unit: 's', label: 'Start at', advanced: true, hint: 'Begin this many seconds into the animation.' },
} as const satisfies Record<keyof LoopSettings, ParamDef>;

/** The Loop Group's params and the setting each one is. */
export const LOOP_GROUP_KEYS = { loopSeconds: 'length', loopSpeed: 'speed', loopRun: 'keepRunning', loopStart: 'start' } as const satisfies Record<string, keyof LoopSettings>;

/** A stored setting cut to its range; undefined when it is not one. */
export function cleanLoopValue(key: keyof LoopSettings, v: unknown): number | boolean | undefined {
  const def = OWN_LOOP_PARAMS[key];
  if (def.type === 'bool') return typeof v === 'boolean' ? v : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(def.max, Math.max(def.min, v)) : undefined;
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

/** Sockets the Loop Group puts on its own loop: everything but sound and MIDI (those follow the transport). */
export const LOOP_TYPES: readonly SocketType[] = ['number', 'image', 'mask', 'palette', 'color', 'vector', 'motion', 'regions', 'camera', 'material', 'sdf', 'water', 'blast', 'body', 'face', 'model', 'terrain', 'track', 'blocks', 'crowd', 'ragdoll', 'path', 'sky', 'animal', 'letters', 'points', 'curve', 'plane'];
