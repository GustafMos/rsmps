/**
 * Writing many settings at once (a Room Set Look) to a node with parts: each value goes into the wired part that holds it, the rest
 * onto the node. Numbered parts (Room Decor) take one used slot each in wire order; missing ones are added, surplus ones removed (one
 * that also feeds another node is only unwired). Pure, on one graph level.
 */
import type { Registry } from '../../engine/define';
import { PARTS_PORT } from '../../engine/lib/part-port';
import type { AnyNodeDef, GraphDoc, NodeInstance } from '../../engine/types';
import { addPart, wiredParts } from './parts-setup';

export function setThroughParts(g: GraphDoc, registry: Registry, targetId: string, patch: Record<string, unknown>): GraphDoc {
  const target = g.nodes.find((n) => n.id === targetId);
  if (!target) return g;
  const types = new Set(
    g.edges.filter((e) => e.to.node === targetId && e.to.port === PARTS_PORT).map((e) => g.nodes.find((n) => n.id === e.from.node)?.type ?? ''),
  );
  const rest = { ...patch };
  let next = g;
  const write = (id: string, values: Record<string, unknown>) => {
    next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...structuredClone(values) } } : n)) };
  };
  for (const type of types) {
    const def = registry.get(type) as AnyNodeDef | undefined;
    if (def?.partOf !== target.type) continue;
    const parts: NodeInstance[] = wiredParts(g, targetId, type).filter((n) => !n.bypass);
    if (!parts.length) continue;
    const slots = def.partSlots;
    if (!slots) {
      const mine = Object.fromEntries(Object.keys(def.params).filter((k) => k in patch).map((k) => [k, patch[k]]));
      for (const part of parts) write(part.id, mine);
      for (const k of Object.keys(mine)) delete rest[k];
      continue;
    }
    const [first] = Object.keys(slots[0]);
    if (!(slots[0][first] in patch)) continue;
    const usual = Object.fromEntries(Object.entries(def.params as Record<string, { default?: unknown }>).map(([k, p]) => [k, p.default]));
    const items = slots
      .filter((s) => patch[s[first]] !== undefined && patch[s[first]] !== usual[first])
      .map((s) => Object.fromEntries(Object.entries(s).map(([own, k]) => [own, patch[k] ?? usual[own]])));
    // (with no part left the node's own slots would show again, so one stays, empty)
    if (!items.length) items.push(usual);
    items.forEach((item, i) => {
      let id = parts[i]?.id;
      if (!id) {
        const made = addPart(next, registry, targetId, type);
        next = made.graph;
        id = made.nodeId;
      }
      write(id, item);
    });
    for (const part of parts.slice(items.length)) {
      const shared = next.edges.some((e) => e.from.node === part.id && e.to.node !== targetId);
      next = {
        ...next,
        nodes: shared ? next.nodes : next.nodes.filter((n) => n.id !== part.id),
        edges: next.edges.filter((e) => (shared ? !(e.from.node === part.id && e.to.node === targetId) : e.from.node !== part.id && e.to.node !== part.id)),
      };
    }
    for (const s of slots) for (const k of Object.values(s)) delete rest[k];
  }
  write(targetId, rest);
  return next;
}
