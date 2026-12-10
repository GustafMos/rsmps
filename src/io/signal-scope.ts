/**
 * Which pictures depend on live sound values. Sound analysis ("taps") in one branch must not stop frame caching or force the
 * engine to start over for an unrelated branch: wires are the only connections. Pure helper.
 */
import { upstream } from '../engine/graph';
import { PATH_SEP } from '../engine/group';
import type { GraphDoc } from '../engine/types';

/** True when a tap (an id in `taps`) feeds `nodeId` (or is it). Inside a group the wires are not followed, so it assumes the tap feeds it. */
export function feedsFromSignals(graph: GraphDoc, nodeId: string | null, taps: ReadonlySet<string>): boolean {
  if (!nodeId || taps.size === 0) return false;
  if (nodeId.includes(PATH_SEP)) return true;
  for (const id of upstream(graph, nodeId)) if (taps.has(id)) return true;
  return false;
}
