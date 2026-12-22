/**
 * Crowd Cameras rooms are made as soon as the node exists (added by hand, from a template or by a one-step setup), so its Image shows
 * the big QR code at once without anyone opening the inspector. A room is made once per node: after "End room" the node waits
 * for the "Make a new room" button instead of making another by itself. An old project's room is taken up again when its key is still known.
 *
 * Rooms are also closed again: when no node refers to a room any more (the node was deleted, or another project was opened) the room is
 * closed after a short grace, so that Undo of a delete brings the same room back. A room only exists as long as its node does.
 */
import { ROOM_GRACE_MS, roomsToClose } from '../../io/crowd-compose';
import type { NodeInstance } from '../../engine/types';
import type { AppCtx } from './context';
import { roomGen, roomHeld } from './roomHold';

export const CROWD_NODE_TYPE = 'crowd-cameras';

/** Every Crowd Cameras node of a graph, also the ones inside groups. */
export function crowdNodes(nodes: NodeInstance[]): NodeInstance[] {
  const out: NodeInstance[] = [];
  for (const n of nodes) {
    if (n.type === CROWD_NODE_TYPE) out.push(n);
    else if (Array.isArray(n.params?.nodes)) out.push(...crowdNodes(n.params.nodes as NodeInstance[]));
  }
  return out;
}

/** A copy of a Crowd Cameras node (also inside a copied group) must not share the room of the original: it starts without one, a fresh room is made for it. */
export function withoutRoom<T extends { type: string; params: Record<string, unknown> }>(n: T): T {
  if (n.type === CROWD_NODE_TYPE) return { ...n, params: { ...n.params, session: '', pick: '' } };
  if (n.type === 'screen-wall') return { ...n, params: { ...n.params, session: '' } };
  const inner = n.params?.nodes;
  if (Array.isArray(inner) && inner.some((x) => x && typeof x === 'object')) return { ...n, params: { ...n.params, nodes: inner.map((x) => (x && typeof x === 'object' ? withoutRoom(x as T) : x)) } };
  return n;
}

export function installCrowdRooms(app: Pick<AppCtx, 'ed' | 'io'>): () => void {
  const { ed, io } = app;
  const tried = new Set<string>();
  /** rooms of nodes this installer has seen, and since when each one has had no node */
  const owned = new Set<string>();
  const since = new Map<string, number>();
  let project = ed.state.activeProject;
  let epoch = 0;

  const referenced = (): Set<string> => new Set(crowdNodes(ed.state.graph.nodes).map((n) => String(n.params.session ?? '')).filter(Boolean));

  const closeRoom = (room: string) => {
    io.crowd.close(room);
    owned.delete(room);
    since.delete(room);
    for (const k of [...tried]) if (k.endsWith(`|${room}`)) tried.delete(k); // an Undo later makes a new room instead of waiting for a dead one
  };

  const reconcile = (now = Date.now(), all = false) => {
    const refs = referenced();
    for (const room of all ? [...owned].filter((r) => !refs.has(r)) : roomsToClose(owned, refs, since, now, ROOM_GRACE_MS)) closeRoom(room);
    if (all) for (const room of refs) since.delete(room);
  };

  const sync = () => {
    if (ed.state.activeProject !== project) {
      // another project was opened: its rooms are not ours any more, and nothing started for the old one may land in the new one
      project = ed.state.activeProject;
      epoch++;
      tried.clear();
      reconcile(Date.now(), true);
    }
    for (const n of crowdNodes(ed.state.graph.nodes)) {
      const session = String(n.params.session ?? '');
      if (session) owned.add(session);
    }
    for (const n of ed.state.graph.nodes) {
      if (n.type !== CROWD_NODE_TYPE || n.bypass) continue; // switched off (a file's node waiting for a yes): no room, no relay contact
      const session = String(n.params.session ?? '');
      const key = `${n.id}|${session}`;
      if (tried.has(key)) continue;
      tried.add(key);
      if (roomHeld(n.id)) continue; // Forget relay is making this node's room itself
      if (session && io.crowd.open(session)) continue;
      const policy = n.params.policy === 'all' ? 'all' : 'ask';
      // A shared or imported project never makes a room by itself at an address somebody else typed: only this person's own relay
      // (the one they set up) or this page's own stand-in (dev server) is used; the panel offers "Make a new room" for anything else.
      const own = String(n.params.relay ?? '').trim();
      const mine = io.crowd.remembered();
      if (io.crowd.hint(own || mine) === 'make') continue;
      const myEpoch = epoch;
      const gen = roomGen(n.id);
      // the remembered address is written into the node's own, visible "Relay address" (never read behind its back)
      const relay = own || mine;
      io.crowd
        .create({ relay })
        .then((room) => {
          const stillThere = myEpoch === epoch && gen === roomGen(n.id) && crowdNodes(ed.state.graph.nodes).some((x) => x.id === n.id);
          owned.add(room);
          if (!stillThere) {
            closeRoom(room); // the node was deleted (or the project closed) while the room was being made
            return;
          }
          io.crowd.setPolicy(room, policy);
          tried.add(`${n.id}|${room}`);
          ed.setParams(n.id, { session: room, pick: '', ...(relay && !own ? { relay } : {}) });
        })
        .catch(() => undefined); // the inspector panel shows the reason and a "Try again" button
    }
    reconcile();
  };
  sync();
  const unsub = ed.store.subscribe(sync);
  const timer = setInterval(() => reconcile(), 2000);
  return () => {
    unsub();
    clearInterval(timer);
    for (const room of [...owned]) closeRoom(room);
  };
}
