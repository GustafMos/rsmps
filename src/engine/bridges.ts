/**
 * Bridges: the node that turns one wire kind into another, so that a wire that does not fit can be fixed with one click
 * ("A sound cannot go into a picture input." + "Add Audio Level between").
 *
 * Pure data and pure functions, no UI and no GPU. The UI (wire drag, tap-to-wire) asks `bridgeFor` and, when it gets a node
 * id, adds that node and both wires in one undo step. A bridge never needs a second bridge: its input takes `from` as it is
 * (or through a rulebook conversion, see conversions.ts) and its first output is already `to` (or converts into it).
 */
import { canConnect } from './define';
import type { Registry } from './define';
import type { AnyNodeDef, InputDef, SocketType } from './types';

/**
 * Curated pairs where one node is the obvious answer. Key = `from>to`. Every id must exist and have a matching input and first output
 * (tested). Pairs the rulebook already converts (mask -> picture, color -> picture ...) are not listed: they do not need a bridge.
 */
export const BRIDGES: Readonly<Record<string, string>> = {
  'image>mask': 'image-to-mask',
  'image>points': 'to-points',
  'points>image': 'draw-points',
  'audio>number': 'audio-level',
  'mask>regions': 'regions-from-mask',
  'regions>mask': 'regions-to-mask',
  'regions>image': 'region-overlay',
  'path>mask': 'polygon-mask',
  'sdf>image': 'sdf-render',
  'model>image': 'scene-3d',
  'midi>audio': 'synth',
  'image>regions': 'find-objects',
};

const inputsOf = (d: AnyNodeDef) => Object.entries(d.inputs as Record<string, InputDef>);
const firstOutput = (d: AnyNodeDef) => (Object.values((d.outputs ?? {}) as Record<string, { type: SocketType }>)[0]);

/** The first input of `def` that takes a wire of kind `from`, or null. */
export function bridgeInput(def: AnyNodeDef, from: SocketType): string | null {
  const ins = inputsOf(def);
  return (ins.find(([, i]) => i.type === from) ?? ins.find(([, i]) => canConnect(from, i.type)))?.[0] ?? null;
}

/** True when `def` turns `from` into `to` directly: an input takes `from`, the first output gives `to`. */
export function isBridge(def: AnyNodeDef, from: SocketType, to: SocketType): boolean {
  const out = firstOutput(def);
  return !!out && canConnect(out.type, to) && bridgeInput(def, from) !== null;
}

/**
 * The node type id that best turns `from` into `to`, or null. First the curated table, then a search: a simple node (at most two
 * inputs, nothing else required) whose first output is exactly `to`, preferring ones that take `from` as is, non-heavy ones, and
 * the fewest inputs.
 */
export function bridgeFor(registry: Registry, from: SocketType, to: SocketType): string | null {
  if (from === to) return null;
  const curated = BRIDGES[`${from}>${to}`];
  if (curated && registry.get(curated)) return curated;
  let best: { id: string; score: number } | null = null;
  for (const def of registry.list()) {
    if (def.category === 'output' || def.hidden) continue;
    const out = firstOutput(def);
    if (!out || out.type !== to) continue;
    const ins = inputsOf(def);
    if (ins.length === 0 || ins.length > 2) continue;
    const port = bridgeInput(def, from);
    if (!port) continue;
    if (ins.some(([p, i]) => p !== port && i.required)) continue;
    const exact = ins.some(([, i]) => i.type === from);
    const score = (exact ? 0 : 10) + (def.heavy ? 20 : 0) + ins.length;
    if (!best || score < best.score) best = { id: def.id, score };
  }
  return best?.id ?? null;
}
