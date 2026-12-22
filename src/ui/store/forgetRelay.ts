/**
 * "Forget" on the Screen Wall / Crowd Cameras panel: the relay is removed from this browser/app (if it is the remembered one) and from every
 * node that uses it (ONE undo step), the old rooms are closed, and where a room can still be made (built-in relay, dev stand-in, another
 * remembered relay) each top-level node gets a new one.
 */
import type { NodeInstance } from '../../engine/types';
import { normalizeRelay } from '../../io/crowd-compose';
import type { AppCtx } from './context';
import { CROWD_NODE_TYPE } from './crowdRooms';
import { holdRooms, roomGen } from './roomHold';
import { clearWallError, makeWallRoom, WALL_NODE_TYPE } from './wallRooms';

interface Found {
  node: NodeInstance;
  path: string[];
}

/** Crowd Cameras and Screen Wall nodes, also inside groups, with the path of the level each one is in. */
function relayNodes(nodes: NodeInstance[], path: string[] = []): Found[] {
  return nodes.flatMap((node) => {
    if (node.type === CROWD_NODE_TYPE || node.type === WALL_NODE_TYPE) return [{ node, path }];
    return Array.isArray(node.params?.nodes) ? relayNodes(node.params.nodes as NodeInstance[], [...path, node.id]) : [];
  });
}

export async function forgetRelay(app: Pick<AppCtx, 'ed' | 'io'>, nodeId: string): Promise<void> {
  const { ed, io } = app;
  const all = relayNodes(ed.state.graph.nodes);
  const clicked = all.find((f) => f.node.id === nodeId);
  const remembered = io.crowd.remembered();
  const address = normalizeRelay(String(clicked?.node.params.relay ?? '')) || remembered;
  if (!address) return;
  const affected = all.filter(({ node }) => {
    const own = normalizeRelay(String(node.params.relay ?? ''));
    return own ? own === address : address === remembered;
  });
  const project = ed.state.activeProject;
  // taken before the first write: the installers see `session: ''` at once, and must leave these nodes to us
  const release = holdRooms(affected.map((f) => f.node.id));
  try {
    if (address === remembered) io.crowd.forgetRelay();
    ed.asOneStep(() => {
      for (const { node, path } of affected) ed.setParamsAt(path, node.id, { relay: '', session: '', ...(node.type === CROWD_NODE_TYPE ? { pick: '' } : {}) }, `forget-relay:${node.id}`);
    });
    for (const { node } of affected) {
      const old = String(node.params.session ?? '');
      if (node.type === WALL_NODE_TYPE) clearWallError(node.id);
      if (!old) continue;
      if (node.type === WALL_NODE_TYPE) io.wall.close(old);
      else io.crowd.close(old);
    }
    if (io.crowd.hint('') === 'setup') return;
    // the web version may not have asked yet whether this page is a relay itself: no relay at all means the setup steps, not an error
    if (!io.crowd.remembered() && !io.crowd.builtInAvailable() && !(await io.crowd.pickRelay(''))) return;

    let failed: unknown;
    for (const { node, path } of affected) {
      if (path.length || node.bypass) continue; // rooms are only made for top-level nodes that are switched on
      if (ed.state.activeProject !== project) break;
      try {
        if (node.type === WALL_NODE_TYPE) await makeWallRoom(app, node.id);
        else await makeCrowdRoom(app, node.id, project);
      } catch (e) {
        if (node.id === nodeId) failed = e;
      }
    }
    if (failed) throw failed;
  } finally {
    release();
  }
}

async function makeCrowdRoom({ ed, io }: Pick<AppCtx, 'ed' | 'io'>, nodeId: string, project: unknown): Promise<void> {
  const find = () => ed.state.graph.nodes.find((n) => n.id === nodeId);
  if (!find()) return;
  const relay = io.crowd.remembered(); // another relay of the person's own: written into the node's visible Relay address
  const gen = roomGen(nodeId);
  const room = await io.crowd.create({ relay });
  const n = find();
  if (!n || n.params.session || ed.state.activeProject !== project || gen !== roomGen(nodeId)) {
    io.crowd.close(room);
    return;
  }
  io.crowd.setPolicy(room, n.params.policy === 'all' ? 'all' : 'ask');
  ed.setParams(nodeId, { session: room, pick: '', ...(relay ? { relay } : {}) });
}
