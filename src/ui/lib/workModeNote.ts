import type { AnyNodeDef, NodeInstance } from '../../engine/types';
import { bestNote, liveNote } from '../../engine/lib/work-mode';
import { abilitiesWithChoice, effectiveWorkMode, madeForNote } from '../../engine/lib/project-abilities';
import { useApp, useEd } from '../store/context';

export type WorkNote = { kind: 'live' | 'best' | 'madefor'; text: string };

/**
 * The one note line a node shows because of what the project is for. The project's uses come from the graph (its outputs), unless the
 * project says it by hand (`workMode`): see `effectiveWorkMode`.
 * 1. "Made for ...": the node is made for something this project does not do (only when the project does something already).
 * 2. Live: a warning sentence when the node will not keep up live; Making a file: what the final High quality render raises it to.
 * Text only: it changes nothing in the graph. `fullId` is the node's path id (processes use it). Never two lines: the first that applies wins.
 */
export function useWorkModeNote(node: NodeInstance | undefined, def: AnyNodeDef | undefined, fullId: string): WorkNote | null {
  const app = useApp();
  const relevant = !!def && (!!def.heavy || !!def.process || !!def.madeFor);
  const key = useEd((s) => {
    if (!node || !def || !relevant) return '';
    const made = madeForNote(def.madeFor, abilitiesWithChoice(s.graph, app.io.registry));
    if (made) return `m:${made}`;
    const mode = effectiveWorkMode(s.graph, app.io.registry);
    if (mode === 'live') {
      const t = liveNote(node, def, def.process ? app.io.processes.status(s.graph, fullId) : null);
      return t ? `l:${t}` : '';
    }
    if (mode === 'render') {
      const t = bestNote(node, def);
      return t ? `b:${t}` : '';
    }
    return '';
  });
  if (!key) return null;
  const kind = key[0] === 'm' ? 'madefor' : key[0] === 'l' ? 'live' : 'best';
  return { kind, text: key.slice(2) };
}
