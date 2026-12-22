import type { AnyNodeDef, ParamDef } from '../types';
import type { AudioParams } from './types';

/**
 * Resolve stored params into what a kernel sees: defaults for missing values, numbers clamped to
 * min/max (and rounded for `integer`), enums validated. Mutates and returns `out` when given
 * (the runner reuses one object per node so kernels may keep a reference).
 *
 * v1: number params wired from frame-domain number nodes are NOT applied in the stream domain;
 * the stored value is used.
 */
export function resolveParams(def: AnyNodeDef, raw: Record<string, unknown> | undefined, out: AudioParams = {}): AudioParams {
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    const v = raw?.[key];
    switch (p.type) {
      case 'number': {
        let n = typeof v === 'number' && Number.isFinite(v) ? v : p.default;
        const perSecond = p.unit === 'cycles' && raw?.[`${key}Rate`] === 'second';
        if (p.min !== undefined) n = Math.max(p.min, n);
        if (p.max !== undefined) n = Math.min(p.max, n);
        out[key] = p.integer && !perSecond ? Math.round(n) : n;
        break;
      }
      case 'bool':
        out[key] = typeof v === 'boolean' ? v : p.default;
        break;
      case 'enum':
        out[key] = typeof v === 'string' && p.options.some((o) => o.value === v) ? v : p.default;
        break;
      case 'device':
      case 'string':
        out[key] = typeof v === 'string' ? v : p.default;
        break;
      case 'assets':
        out[key] = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : p.default;
        break;
      default:
        out[key] = v === undefined ? cloneDefault(p.default) : v;
    }
  }
  return out;
}

/**
 * A copy of a parameter default (colours, vectors, lists: plain JSON). Not `structuredClone`: the AudioWorklet global scope
 * has none (Chrome throws "structuredClone is not defined"), which stopped the whole audio graph from building whenever a
 * node with a colour parameter was left on its default.
 */
export function cloneDefault<T>(v: T): T {
  if (Array.isArray(v)) return v.map(cloneDefault) as unknown as T;
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = cloneDefault(x);
    return o as T;
  }
  return v;
}
