import type { AnyNodeDef, NodeInstance } from '../../engine/types';
import { bestNote, liveNote } from '../../engine/lib/work-mode';
import { useApp, useEd } from '../store/context';

/**
 * The note a node shows because of the project's "How you'll use this project" choice (`workMode`):
 * Live: a warning sentence when the node will not keep up live; Making a file: what the final High quality render raises it to.
 * Text only: it changes nothing in the graph. `fullId` is the node's path id (processes use it).
 */
export function useWorkModeNote(node: NodeInstance | undefined, def: AnyNodeDef | undefined, fullId: string): { kind: 'live' | 'best'; text: string } | null {
  const app = useApp();
  const relevant = !!def && (!!def.heavy || !!def.process);
  const text = useEd((s) => {
    if (!node || !def || !relevant) return '';
    const mode = s.graph.project.workMode;
    if (mode === 'live') return liveNote(node, def, def.process ? app.io.processes.status(s.graph, fullId) : null) ?? '';
    if (mode === 'render') return bestNote(node, def) ?? '';
    return '';
  });
  const mode = useEd((s) => s.graph.project.workMode);
  if (!text || (mode !== 'live' && mode !== 'render')) return null;
  return { kind: mode === 'live' ? 'live' : 'best', text };
}
