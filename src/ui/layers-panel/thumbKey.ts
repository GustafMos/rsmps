import type { GraphDoc } from '../../engine/types';

/** A short key of everything that can change a node's picture: it and its upstream nodes (not where they sit) and their wires. */
export function upstreamKey(g: GraphDoc, node: string): string {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const queue = [node];
  let text = `${g.project.width}x${g.project.height}`;
  while (queue.length) {
    const id = queue.pop()!;
    const n = byId.get(id);
    if (!n || seen.has(id)) continue;
    seen.add(id);
    const { x: _x, y: _y, collapsed: _c, label: _l, ...rest } = n;
    text += JSON.stringify(rest);
    for (const e of g.edges) {
      if (e.to.node !== id) continue;
      text += `${e.from.node}.${e.from.port}>${e.to.port};`;
      queue.push(e.from.node);
    }
  }
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}:${text.length}`;
}
