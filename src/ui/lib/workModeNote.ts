import type { AnyNodeDef, NodeInstance } from '../../engine/types';
import { bestNote, liveNote } from '../../engine/lib/work-mode';
import { abilitiesWithChoice, effectiveWorkMode, liveNoteApplies, madeForNote } from '../../engine/lib/project-abilities';
import { useApp, useEd } from '../store/context';

/** `addLive`: a made-for-live note, so the inspector can offer "Add Go live to the Output". */
export type WorkNote = { kind: 'live' | 'best' | 'madefor'; text: string; addLive?: boolean };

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
    // A live note only shows when the project was set to making a file or an Output's live row is off: a new Output saves a file by
    // default, and a webcam must not nag every such project.
    const wantsLive = !!def.madeFor?.includes('live') && !liveNoteApplies(s.graph);
    const made = wantsLive ? null : madeForNote(def.madeFor, abilitiesWithChoice(s.graph, app.io.registry));
    if (made) return `m:${def.madeFor?.length === 1 && def.madeFor[0] === 'live' ? 'L' : ''}${made}`;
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
  if (key[0] === 'm' && key[2] === 'L') return { kind: 'madefor', text: key.slice(3), addLive: true };
  const kind = key[0] === 'm' ? 'madefor' : key[0] === 'l' ? 'live' : 'best';
  return { kind, text: key.slice(2) };
}
