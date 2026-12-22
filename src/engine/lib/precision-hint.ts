import { GRADE_FRAME_LABEL } from './grade-setup';
import type { GraphDoc, NodeInstance } from '../types';

/** The first node (leftmost, then topmost) of a frame called "Grade" that holds this node, or undefined. Used for the High precision hint. */
export function firstNodeOfGradeFrame(g: GraphDoc | undefined, nodeId?: string): NodeInstance | undefined {
  if (!g) return undefined;
  const frames = new Set((g.frames ?? []).filter((f) => f.label === GRADE_FRAME_LABEL).map((f) => f.id));
  if (!frames.size) return undefined;
  const byFrame = new Map<string, NodeInstance>();
  for (const n of g.nodes) {
    if (!n.frame || !frames.has(n.frame)) continue;
    const cur = byFrame.get(n.frame);
    if (!cur || n.x < cur.x || (n.x === cur.x && n.y < cur.y)) byFrame.set(n.frame, n);
  }
  if (!nodeId) return [...byFrame.values()][0];
  return [...byFrame.values()].find((n) => n.id === nodeId);
}

/** Should the node show the "Turn on High precision" line? Only the first node of a Grade frame, only while off, only when the device can do it. */
export function showGradePrecisionHint(g: GraphDoc | undefined, nodeId: string, high: boolean, support: 'checking' | 'yes' | 'no'): boolean {
  return !high && support === 'yes' && firstNodeOfGradeFrame(g, nodeId) !== undefined;
}
