/**
 * Parts: a big node's settings handed out to small single-purpose nodes (docs/ENGINE.md, "The Parts wire"). A part node has the SAME
 * ParamDef objects as its target, no inputs and one output `part`; the target takes any number of them on `parts` (lib/part-port.ts).
 * The big node keeps every setting, so saved projects stay as they were.
 */
import { defineNode, type Registry } from '../define';
import type { AnyNodeDef, NodeGuide, ParamDef, ParamSchema } from '../types';
import { isAdvancedParam } from './advanced';
import { stableStringify } from './stable-json';

export interface PartSpec {
  id: string;
  title: string;
  /** The word on the target's "+" button. */
  button: string;
  /** Which of the target's settings it holds (under the same names). */
  keys?: readonly string[];
  /**
   * Instead of `keys`, for a part that is ONE item of several numbered ones (Room Decor): per slot, its own setting -> the target's.
   * Several wire in and the target's `partValues` numbers them (`slotValues`, lib/part-merge.ts). Its values go out under slot 1's names.
   */
  slots?: readonly Record<string, string>[];
  /** What differs from the target's ParamDef in the part's own setting (a plain label, another start). */
  own?: Record<string, Partial<ParamDef>>;
  description: string;
  keywords: string[];
  guide: NodeGuide;
  /** What the target is taken to be set to when a setting's `visibleIf` asks about one this part does not hold. */
  context?: Record<string, unknown>;
  /** Settings whose usual value in the part is another one, so that adding the part shows something. */
  defaults?: Record<string, unknown>;
  /** Set on the target when the part is added (not by "Split into parts"): what its settings need to count. */
  sets?: Record<string, unknown>;
  /** Only while this holds for the target's settings is the part offered and are its settings kept off the target. */
  when?: (target: Record<string, unknown>) => boolean;
  /** The node's own line once it is wired. */
  summary?: (params: Record<string, unknown>) => string;
}

/** target type -> setting -> the part that holds it (filled by `definePart`). */
const HOLDERS = new Map<string, Map<string, PartSpec>>();

export function definePart(target: AnyNodeDef, spec: PartSpec): AnyNodeDef {
  const all = target.params as Record<string, ParamDef>;
  // a part whose every setting is advanced would open empty: there they are its ordinary ones
  const names: Record<string, string> = spec.slots?.[0] ?? Object.fromEntries((spec.keys ?? []).map((k) => [k, k]));
  const plain = Object.values(names).every((k) => isAdvancedParam(all[k]));
  const params: Record<string, ParamDef> = {};
  const held = HOLDERS.get(target.id) ?? new Map<string, PartSpec>();
  HOLDERS.set(target.id, held);
  for (const [own, key] of Object.entries(names)) {
    if (!all[key]) throw new Error(`Part "${spec.id}": "${target.id}" has no setting "${key}"`);
    const change = { ...(plain ? { advanced: false } : {}), ...spec.own?.[own], ...(spec.defaults && own in spec.defaults ? { default: spec.defaults[own] } : {}) };
    let p = Object.keys(change).length ? ({ ...all[key], ...change } as ParamDef) : all[key];
    const cond = p.visibleIf;
    // (the part's own settings win over what is assumed, so a condition on one of them still works)
    if (spec.context && cond) p = { ...p, visibleIf: (mine: Record<string, unknown>) => cond({ ...spec.context, ...mine }) } as ParamDef;
    params[own] = p;
  }
  for (const slot of spec.slots ?? [names]) for (const key of Object.values(slot)) held.set(key, spec);
  return defineNode({
    id: spec.id,
    title: spec.title,
    category: target.category,
    description: spec.description,
    keywords: spec.keywords,
    guide: spec.guide,
    partOf: target.id,
    partLabel: spec.button,
    partSlots: spec.slots,
    partContext: spec.context,
    partSets: spec.sets,
    partWhen: spec.when,
    inputs: {},
    outputs: { part: { type: 'part', label: 'Part' } },
    params: params as ParamSchema,
    // (`out:part` is told only by the node face and the phone list)
    summary: (p, wired) => (wired && !wired.has('out:part') ? `wire Part into ${target.title}` : (spec.summary?.(p as Record<string, unknown>) ?? `part of ${target.title}`)),
    render(ctx) {
      const values: Record<string, unknown> = {};
      for (const [own, key] of Object.entries(names)) values[key] = (ctx.params as Record<string, unknown>)[own];
      return { part: { kind: 'part' as const, of: target.id, part: spec.id, values } };
    },
  }) as unknown as AnyNodeDef;
}

/** The part types of a node type, in the order they are registered. */
export const partsOf = (registry: Pick<Registry, 'list'>, target: string): AnyNodeDef[] => registry.list().filter((d) => d.partOf === target);

export const isDefaultSetting = (p: ParamDef, value: unknown): boolean => value === undefined || stableStringify(value) === stableStringify((p as { default?: unknown }).default);

/**
 * Whether the target keeps this setting out of sight: it belongs to a part, and either still is at its usual value (the part is where
 * it is set) or a wired part decides it. A changed one from an older project stays. `wired` holds `part:<type>` for each wired part.
 */
export function hiddenByPart(target: string, key: string, p: ParamDef, value: unknown, wired?: ReadonlySet<string>, params?: Record<string, unknown>): boolean {
  const part = HOLDERS.get(target)?.get(key);
  if (!part || wired?.has(key)) return false;
  if (wired?.has(`part:${part.id}`)) return true;
  return isDefaultSetting(p, value) && (!part.when || !params || part.when(params));
}
