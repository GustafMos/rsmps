import type { AnyNodeDef, NodeInstance, ParamDef, ProjectSettings } from '../../engine/types';
import { clockOf } from '../../engine/lib/clock';
import { isPerSecond, rateKey } from '../../engine/lib/rate-clock';
import { convertRate } from './loopSync';

/** The per loop / per second state of one setting, and the edit that switches it. Null for a setting without the choice. */
export function rateSwitch(def: AnyNodeDef, node: NodeInstance, key: string, project: () => ProjectSettings): { perSecond: boolean; patch: (toSecond: boolean) => Record<string, unknown> | null } | null {
  const params = def.params as Record<string, ParamDef>;
  const p = params[key];
  if (p?.type !== 'number' || params[rateKey(key)]?.rateOf !== key) return null;
  const perSecond = isPerSecond(node.params, key);
  return {
    perSecond,
    patch: (toSecond) => {
      if (toSecond === perSecond) return null;
      const value = Number(node.params[key] ?? p.absent ?? p.default);
      return { [key]: convertRate(value, toSecond, clockOf(project()).loopSeconds, p.min, p.max), [rateKey(key)]: toSecond ? 'second' : 'loop' };
    },
  };
}
