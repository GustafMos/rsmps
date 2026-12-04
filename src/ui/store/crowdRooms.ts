/**
 * Crowd Cameras rooms are made as soon as the node exists (added by hand, from a template or by a one-step setup), so its Image shows
 * the big QR code at once without anyone opening the inspector. A room is made once per node: after "End room" the node waits
 * for the "Make a new room" button instead of making another by itself. An old project's room is taken up again when its key is still known.
 */
import type { AppCtx } from './context';

export const CROWD_NODE_TYPE = 'crowd-cameras';

export function installCrowdRooms(app: Pick<AppCtx, 'ed' | 'io'>): () => void {
  const { ed, io } = app;
  const tried = new Set<string>();
  const sync = () => {
    for (const n of ed.state.graph.nodes) {
      if (n.type !== CROWD_NODE_TYPE) continue;
      const session = String(n.params.session ?? '');
      const key = `${n.id}|${session}`;
      if (tried.has(key)) continue;
      tried.add(key);
      if (session && io.crowd.open(session)) continue;
      const policy = n.params.policy === 'all' ? 'all' : 'ask';
      io.crowd
        .create({ relay: String(n.params.relay ?? '') })
        .then((room) => {
          io.crowd.setPolicy(room, policy);
          tried.add(`${n.id}|${room}`);
          ed.setParams(n.id, { session: room, pick: '' });
        })
        .catch(() => undefined); // the inspector panel shows the reason and a "Try again" button
    }
  };
  sync();
  return ed.store.subscribe(sync);
}
