import type { Registry } from '../../engine/define';
import { paramSocketType } from '../../engine/define';
import { defOf } from '../../engine/group';
import type { AnyNodeDef, Edge, NodeInstance, SocketType } from '../../engine/types';

/** Socket type shown at the input end of a wire: a real input, else the param / bundle / motion socket behind the port. */
export function inputSocketType(def: AnyNodeDef | undefined, port: string): SocketType | null {
  if (!def) return null;
  const inp = (def.inputs as Record<string, { type: SocketType }> | undefined)?.[port];
  return inp?.type ?? paramSocketType(def, port);
}

/** The socket types at both ends of a wire. `mixed` wires are drawn as a blend from the output colour to the input colour. */
export function wireTypes(registry: Registry, byId: ReadonlyMap<string, NodeInstance>, e: Edge): { out: SocketType; in: SocketType; mixed: boolean } {
  const from = byId.get(e.from.node);
  const to = byId.get(e.to.node);
  const out: SocketType = (from && defOf(registry, from)?.outputs[e.from.port]?.type) || 'image';
  const inn: SocketType = (to && inputSocketType(defOf(registry, to), e.to.port)) || out;
  return { out, in: inn, mixed: out !== inn };
}
