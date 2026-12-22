/**
 * "Per loop / per second" for every speed setting (`unit: 'cycles'`). See docs/ENGINE.md, "Speeds: per loop or per second".
 *
 * `defineNode` gives each such param `x` a hidden companion `xRate` ('loop' | 'second'; absent = 'loop'). A node never multiplies the
 * stored number by the phase itself: it asks `rateClock`, and `cycles * phase` is then right for both meanings.
 */
import type { ParamDef, ParamSchema, TimeInfo } from '../types';

export type Rate = 'loop' | 'second';

/** The id of the companion setting of `key`. */
export const rateKey = (key: string): string => `${key}Rate`;

/** Is the setting `key` counted per second in these params? */
export const isPerSecond = (params: object, key: string): boolean => (params as Record<string, unknown>)[rateKey(key)] === 'second';

/** Does this param definition get the per loop / per second choice? */
export const takesRate = (p: Pick<ParamDef, 'type'> & { unit?: string; rate?: boolean }): boolean => p.type === 'number' && p.unit === 'cycles' && p.rate !== false;

/** The hidden companion of a speed setting. Never a row, a socket or an advanced setting. */
export function rateParamDef(of: string, label: string): ParamDef {
  return {
    type: 'enum',
    default: 'loop',
    options: [
      { value: 'loop', label: 'Per loop' },
      { value: 'second', label: 'Per second' },
    ],
    label: `${label}: counted`,
    rateOf: of,
    visibleIf: () => false,
  };
}

/** The params with the companions of every speed setting added, each right after its setting. Returns the input when there is none to add. */
export function withRateParams(params: ParamSchema): ParamSchema {
  const entries = Object.entries(params);
  if (!entries.some(([k, p]) => takesRate(p) && !(rateKey(k) in params))) return params;
  const out: Record<string, ParamDef> = {};
  for (const [k, p] of entries) {
    out[k] = p;
    if (takesRate(p) && !(rateKey(k) in params)) out[rateKey(k)] = rateParamDef(k, p.label ?? k);
  }
  return out;
}

export interface RateClock {
  /** Repetitions per master loop (per second: value x loop seconds, any fraction). */
  cycles: number;
  /** Position to multiply `cycles` by. */
  phase: number;
  /** Whether loop snapping (rounding, closing drifts) applies: never per second. */
  loop: boolean;
}

/**
 * The clock of one speed setting. Per loop: `{ value, time.phase, time.loop }`. Per second: `phase * cycles` = seconds x value,
 * so the motion runs on whatever the Loop setting. Call it only when the value is not 0, so a still node does not read the clock.
 */
export function rateClock(time: Pick<TimeInfo, 'phase' | 'seconds' | 'loopSeconds' | 'loop'>, params: object, key: string): RateClock {
  const value = (params as Record<string, number>)[key];
  if (!isPerSecond(params, key)) return { cycles: value, get phase() { return time.phase; }, get loop() { return time.loop; } };
  const L = Math.max(1e-9, time.loopSeconds);
  return { cycles: value * L, phase: time.seconds / L, loop: false };
}

/** `turns` done at this moment: `cycles * phase`. */
export const rateTurns = (c: RateClock): number => c.cycles * c.phase;

/** Words for a summary line: "2 per loop" / "0.5/s". */
export function rateText(params: object, key: string, perLoop: (v: number) => string = (v) => `${v} per loop`): string {
  const v = (params as Record<string, number>)[key];
  return isPerSecond(params, key) ? `${Math.round(v * 1000) / 1000}/s` : perLoop(v);
}
