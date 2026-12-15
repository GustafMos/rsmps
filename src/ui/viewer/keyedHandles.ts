/**
 * Handles on a setting that a Keyframes / Color Keyframes / Motion Path node feeds (the Key button made that wire): the handle stays
 * live, shows what the keys give at the play head, and a drag sets the key at the play head (the same path as the inspector).
 * Any other wire (Animate, Math, Beat Detector...) still blocks the handle.
 */
import type { AnyNodeDef } from '../../engine/types';
import type { GraphDoc } from '../../engine/types';
import { findKeying, keyKindOf, valueAt, type Clock } from '../lib/keying';
import type { Params } from './box2d';

/** The settings of this node that are wired from a key node (keyable settings only). */
export function keyedSettings(g: GraphDoc, nodeId: string, def: AnyNodeDef): Set<string> {
  const out = new Set<string>();
  for (const e of g.edges) {
    if (e.to.node !== nodeId || out.has(e.to.port)) continue;
    const p = (def.params as Record<string, never>)[e.to.port];
    if (p && keyKindOf(def.id, p) && findKeying(g, nodeId, e.to.port)) out.add(e.to.port);
  }
  return out;
}

/** The node's settings as the handles should see them: keyed ones show what the keys give at the play head. */
export function paramsWithKeys(g: GraphDoc, nodeId: string, def: AnyNodeDef, keyed: ReadonlySet<string>, clock: Clock): Params {
  const node = g.nodes.find((n) => n.id === nodeId);
  const out: Params = {};
  for (const [k, p] of Object.entries(def.params as Record<string, { default: unknown }>)) {
    out[k] = keyed.has(k) ? (valueAt(g, nodeId, k, clock, g.project.loop) ?? node?.params[k] ?? p.default) : (node?.params[k] ?? p.default);
  }
  return out;
}

interface Writer {
  setParams(nodeId: string, patch: Record<string, unknown>, key?: string): void;
  keySetting(nodeId: string, key: string, value?: unknown, opts?: { quiet?: boolean; coalesce?: string }): string | null;
}
/** Write a handle's patch: keyed settings get a key at the play head, the rest are set normally. */
export function writeHandlePatch(ed: Writer, nodeId: string, patch: Record<string, unknown>, keyed: ReadonlySet<string>, what: string): void {
  const plain: Record<string, unknown> = {};
  // one coalesce key for the whole drag, so keyed and plain writes in turn stay ONE undo step
  const coalesce = `h2d:${nodeId}:${what}`;
  for (const [k, v] of Object.entries(patch)) {
    if (keyed.has(k)) ed.keySetting(nodeId, k, v, { quiet: true, coalesce });
    else plain[k] = v;
  }
  if (Object.keys(plain).length) ed.setParams(nodeId, plain, coalesce);
}
