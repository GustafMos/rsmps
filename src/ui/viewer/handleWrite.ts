/**
 * What one drag of the 3D handles writes (XformGizmo.tsx), for settings that are plain, animated with keys, or driven by another wire:
 *
 *   - plain: the node's own setting;
 *   - keyed (Keyframes...): a key at the play head;
 *   - driven by another number / vector wire: an offset in an Add node on top of the wire (engine/lib/offset-setup.ts).
 *
 * Keys and offsets move by how far the handle has moved since the drag began (never to the handle's absolute value), so a value that
 * changes on its own meanwhile is not written back. Every write of one drag uses the same coalesce key: ONE undo step.
 */
import type { AnyNodeDef } from '../../engine/types';
import { ensureOffset, type OffsetTarget } from '../../engine/lib/offset-setup';
import { valueAt } from '../lib/keying';
import type { Editor } from '../store/editor';
import type { Params } from './box2d';

export interface Drag {
  /** The values the handle started from (what it showed). */
  used: Params;
  keyed: ReadonlySet<string>;
  offsets: ReadonlySet<string>;
  /** What the keys give at the play head when the drag started. */
  base: Record<string, number>;
  targets: Map<string, OffsetTarget>;
  /** The settings this drag has really changed. */
  moved: Set<string>;
}

export function startDrag(ed: Editor, nodeId: string, shown: Params, keyed: ReadonlySet<string>, offsets: ReadonlySet<string>): Drag {
  const base: Record<string, number> = {};
  for (const k of keyed) {
    const v = valueAt(ed.level, nodeId, k, ed.keyClock(), ed.state.graph.project.loop) ?? shown[k];
    if (typeof v === 'number') base[k] = v;
  }
  return { used: { ...shown }, keyed, offsets, base, targets: new Map(), moved: new Set() };
}

const round = (v: number): number => Math.round(v * 10000) / 10000;
/** Differences up to half of the last digit a handle writes (rotation 0.1, everything else 0.001) are no movement. */
const still = (key: string, delta: number): boolean => Math.abs(delta) <= (key.startsWith('rot') ? 0.051 : 0.00051);

/**
 * Write a handle's patch. `def` is the dragged node's definition. Returns the settings that are shown from the drag itself (those behind
 * a wire, whose new value the engine has not answered yet).
 */
export function writeDrag(ed: Editor, nodeId: string, def: AnyNodeDef, drag: Drag, patch: Record<string, unknown>, what: string): Record<string, number> {
  const plain: Record<string, unknown> = {};
  const behind: Record<string, number> = {};
  for (const [k, v] of Object.entries(patch)) {
    const special = drag.keyed.has(k) || drag.offsets.has(k);
    if (!special || typeof v !== 'number') {
      plain[k] = v;
      continue;
    }
    const delta = v - Number(drag.used[k] ?? 0);
    if (!drag.moved.has(k) && still(k, delta)) continue;
    drag.moved.add(k);
    if (drag.keyed.has(k)) {
      const p = (def.params as Record<string, { min?: number; max?: number }>)[k];
      const next = Math.min(p?.max ?? Infinity, Math.max(p?.min ?? -Infinity, (drag.base[k] ?? Number(drag.used[k])) + delta));
      ed.keySetting(nodeId, k, round(next), { quiet: true, coalesce: what });
      continue;
    }
    let target = drag.targets.get(k);
    if (!target) {
      let added: string | null = null;
      ed.editLevel((g) => {
        const made = ensureOffset(g, ed.registry, nodeId, k);
        if (!made) return g;
        target = made.target;
        added = made.added;
        return made.graph;
      }, what);
      if (!target) continue;
      drag.targets.set(k, target);
      if (added) ed.toast(`${added} added: your drag is an offset on top of the wire.`, 'info');
    }
    ed.setParams(target.node, { [target.param]: round(target.base + delta) }, what);
    behind[k] = v;
  }
  if (Object.keys(plain).length) ed.setObjectPose(nodeId, plain, what);
  return behind;
}
