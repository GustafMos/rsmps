import type { AnyNodeDef, ParamDef } from '../types';

/** The group heading that also marks a setting as advanced (older nodes used it before the flag existed). */
export const ADVANCED_GROUP = 'Advanced';

/** A setting that shows only when the node's "Advanced settings" box is ticked. */
export function isAdvancedParam(def: Pick<ParamDef, 'advanced' | 'group'> | undefined): boolean {
  return !!def && (def.advanced === true || def.group === ADVANCED_GROUP);
}

/** True when the node has at least one advanced setting (then the inspector offers the box). */
export function hasAdvanced(def: Pick<AnyNodeDef, 'params'> | undefined): boolean {
  return !!def && Object.values(def.params as Record<string, ParamDef>).some((p) => isAdvancedParam(p));
}

/** The advanced settings whose value differs from the default (what the box's label counts). Settings with no stored value count as default. */
export function changedAdvanced(def: Pick<AnyNodeDef, 'params'>, params: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [k, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    if (!isAdvancedParam(p) || p.type === 'json') continue;
    const v = params[k];
    if (v === undefined) continue;
    if (JSON.stringify(v) !== JSON.stringify((p as { default?: unknown }).default)) out.push(k);
  }
  return out;
}

/**
 * The given settings (all of them when `keys` is left out) with the Advanced flag set, to spread into a node's `params` over a shared
 * set that is only advanced in this node: `{ ...SPECK_PARAMS, ...markAdvanced(SPECK_PARAMS) }`.
 */
export function markAdvanced<T extends Record<string, object>, K extends keyof T = keyof T>(p: T, keys?: readonly K[]): { [Q in K]: T[Q] & { advanced: true } } {
  const out: Record<string, object> = {};
  for (const k of keys ?? (Object.keys(p) as K[])) out[k as string] = { ...p[k], advanced: true };
  return out as { [Q in K]: T[Q] & { advanced: true } };
}
