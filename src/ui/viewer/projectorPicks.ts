import { useEffect, useState } from 'react';
import type { ImageValue, ProjectorPicks } from '../../engine/types';
import { useApp, useEd } from '../store/context';

/**
 * What a Projector Camera knows for its editors: the model's edges and corners in world space, the solved camera and the errors (the node's
 * hidden Picks output, evaluated on the side so nothing is wired). Read again after every change to the project. Null while there is no model
 * wired or nothing has come back yet.
 */
export function useProjectorPicks(nodeId: string): ProjectorPicks | null {
  const { io, ed } = useApp();
  const graph = useEd((s) => s.graph);
  const [picks, setPicks] = useState<ProjectorPicks | null>(null);
  useEffect(() => {
    let dead = false;
    const t = window.setTimeout(() => {
      io.evaluate(graph, ed.fullId(nodeId), { port: 'picks', seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 })
        .then((v) => { if (!dead) setPicks(((v as ImageValue | null)?.projector as ProjectorPicks | undefined) ?? null); })
        .catch(() => { if (!dead) setPicks(null); });
    }, 40);
    return () => { dead = true; window.clearTimeout(t); };
  }, [graph, io, ed, nodeId]);
  return picks;
}
