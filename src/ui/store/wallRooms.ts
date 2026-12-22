/**
 * Screen Wall rooms, like Crowd Cameras rooms (store/crowdRooms.ts): a room is made as soon as the node exists, closed again after its
 * node is gone (Undo of a delete within the grace brings the same room back), a copied node gets no room, and a node switched off
 * (a file's node waiting for a yes) never contacts the relay.
 *
 * It is also where the live wall is driven from the node's own list (wires are the only connections: everything here reads ONE node):
 *  - a screen that joins is written into the node's `screens` (the lowest free code), a screen that comes back (same client id) is found by id;
 *  - what every screen shows and where the picture sits follows the list (hand-dragging a screen in the viewer moves it live);
 *  - the node's `wall` output is rendered into a feed canvas of the player and sent as ONE video track to every screen;
 *  - a photo from a joined phone goes the same way as a photo chosen in the panel.
 */
import { useSyncExternalStore } from 'react';
import { ROOM_GRACE_MS, roomsToClose } from '../../io/crowd-compose';
import type { NodeInstance } from '../../engine/types';
import { readAspect, readScreens, type WallScreen } from '../../engine/lib/wall-layout';
import { directMaxOf, routingOf } from '../../io/wall-tree';
import { WALL_FPS, applyJoin, pictureOf, type WallMode } from '../../io/wall-compose';
import { calibrateFromPhoto } from '../inspector/wallPhoto';
import type { AppCtx } from './context';
import { touchRoomEdits } from './touchRooms';
import { roomGen, roomHeld } from './roomHold';

export const WALL_NODE_TYPE = 'screen-wall';

/** Every Screen Wall node of a graph, also the ones inside groups. */
export function wallNodes(nodes: NodeInstance[]): NodeInstance[] {
  const out: NodeInstance[] = [];
  for (const n of nodes) {
    if (n.type === WALL_NODE_TYPE) out.push(n);
    else if (Array.isArray(n.params?.nodes)) out.push(...wallNodes(n.params.nodes as NodeInstance[]));
  }
  return out;
}

/* ------------------------------ what the person sees: mode and the last message, per node ------------------------------ */
const modes = new Map<string, WallMode>();
const notes = new Map<string, { ok: boolean; text: string }>();
const errors = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of [...listeners]) l();
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** All screens show their code (to take a photo) or the picture. Where you look, not work: no undo step. */
export function setWallMode(nodeId: string, mode: WallMode): void {
  if ((modes.get(nodeId) ?? 'picture') === mode) return;
  modes.set(nodeId, mode);
  emit();
}
export const wallModeOf = (nodeId: string): WallMode => modes.get(nodeId) ?? 'picture';
export const useWallMode = (nodeId: string): WallMode => useSyncExternalStore(subscribe, () => wallModeOf(nodeId));
/** The result of the last photo (from the panel or from a phone). */
export const useWallNote = (nodeId: string): { ok: boolean; text: string } | null => useSyncExternalStore(subscribe, () => notes.get(nodeId) ?? null);
export function setWallNote(nodeId: string, note: { ok: boolean; text: string } | null): void {
  if (note) notes.set(nodeId, note);
  else notes.delete(nodeId);
  emit();
}
/** The screen (client id) that took the last photo of a node: it is not in the photo, so it is listed as "Took the photo" until it is placed. */
const shotBy = new Map<string, string>();
export const useWallPhotoBy = (nodeId: string): string => useSyncExternalStore(subscribe, () => shotBy.get(nodeId) ?? '');
/** The "Took the photo" label of a screen goes when that screen gets a place (a photo finds it, or it is placed by hand). */
export function clearWallPhotoBy(nodeId: string, screenId: string): void {
  if (shotBy.get(nodeId) !== screenId) return;
  shotBy.delete(nodeId);
  emit();
}
/** Why the room could not be made (plain words), or ''. */
export const useWallError = (nodeId: string): string => useSyncExternalStore(subscribe, () => errors.get(nodeId) ?? '');

export function clearWallError(nodeId: string): void {
  if (errors.delete(nodeId)) emit();
}

/** A copy of a Screen Wall node must not share the room of the original. */
export function wallWithoutRoom<T extends { type: string; params: Record<string, unknown> }>(n: T): T {
  return n.type === WALL_NODE_TYPE ? { ...n, params: { ...n.params, session: '' } } : n;
}

/** Read a photo (a file or a phone's picture) and write what it found into the node: ONE undo step. Screens that were found switch to the picture. */
export async function applyWallPhoto(app: Pick<AppCtx, 'ed'>, nodeId: string, file: Blob): Promise<{ ok: boolean; text: string }> {
  const { ed } = app;
  const node = ed.state.graph.nodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, text: 'This node is gone.' };
  const list = readScreens(node.params.screens);
  try {
    const r = await calibrateFromPhoto(file, list, readAspect(node.params.aspect));
    if (!r.found) return { ok: false, text: 'No codes found. Make sure every screen shows its code and the photo is sharp.' };
    ed.setParams(nodeId, { screens: r.screens, aspect: Number(r.aspect.toFixed(4)) });
    const by = shotBy.get(nodeId);
    if (by && r.screens.some((s) => s.id === by && s.found !== false)) clearWallPhotoBy(nodeId, by);
    setWallMode(nodeId, 'picture');
    const names = r.screens.map((s, i) => (s.found === false ? i + 1 : 0)).filter(Boolean);
    const lost = names.length ? `. ${names.map((n) => `Screen ${n}`).join(', ')} ${names.length === 1 ? 'was' : 'were'} not in the photo and keep${names.length === 1 ? 's' : ''} showing ${names.length === 1 ? 'its' : 'their'} code` : '';
    return { ok: true, text: `${r.found} code${r.found === 1 ? '' : 's'} found${lost}.` };
  } catch (e) {
    return { ok: false, text: `The photo could not be read: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Make a room for a node now (the "Try again" / "Make a new room" button). Writes `session` (and the remembered relay) into the node. */
export async function makeWallRoom(app: Pick<AppCtx, 'ed' | 'io'>, nodeId: string): Promise<void> {
  const { ed, io } = app;
  const n = ed.state.graph.nodes.find((x) => x.id === nodeId);
  if (!n) return;
  const own = String(n.params.relay ?? '').trim();
  const relay = own || io.crowd.remembered();
  errors.delete(nodeId);
  emit();
  const gen = roomGen(nodeId);
  try {
    const room = await io.wall.create({ relay });
    if (gen !== roomGen(nodeId)) {
      io.wall.close(room); // the relay was forgotten while the room was being made
      return;
    }
    ed.setParams(nodeId, { session: room, ...(relay && !own ? { relay } : {}) });
  } catch (e) {
    errors.set(nodeId, e instanceof Error ? e.message : String(e));
    emit();
    throw e;
  }
}

export function installWallRooms(app: Pick<AppCtx, 'ed' | 'io'>): () => void {
  const { ed, io } = app;
  const tried = new Set<string>();
  const owned = new Set<string>();
  const since = new Map<string, number>();
  /** per room: the unsubscribers of its hello / photo hooks */
  const hooks = new Map<string, () => void>();
  /** per node: the feed canvas the stream was made from */
  const streams = new Map<string, { canvas: HTMLCanvasElement; stream: MediaStream; quality: string }>();
  /** per node: what was last handed to the service (to send only changes) */
  const pushed = new Map<string, { screens: unknown; aspect: unknown; quality: unknown; fit: unknown; routing: unknown; directMax: unknown; mode: WallMode; room: string }>();
  let project = ed.state.activeProject;
  let epoch = 0;
  /** each wall's room as last seen: a Screen Touch follows its wall when the room changes (touchRooms.ts) */
  const lastRooms = new Map<string, string>();

  const referenced = (): Set<string> => new Set(wallNodes(ed.state.graph.nodes).map((n) => String(n.params.session ?? '')).filter(Boolean));

  const unhook = (room: string) => {
    hooks.get(room)?.();
    hooks.delete(room);
  };
  const closeRoom = (room: string) => {
    unhook(room);
    owned.delete(room); // before closing: closing tells the service's listeners, which call sync again
    since.delete(room);
    io.wall.close(room);
    for (const k of [...tried]) if (k.endsWith(`|${room}`)) tried.delete(k);
  };

  const reconcile = (now = Date.now(), all = false) => {
    const refs = referenced();
    for (const room of all ? [...owned].filter((r) => !refs.has(r)) : roomsToClose(owned, refs, since, now, ROOM_GRACE_MS)) closeRoom(room);
    if (all) for (const room of refs) since.delete(room);
  };

  /** Listen to a room for one node: screens that join, photos from a phone. */
  const hook = (nodeId: string, room: string) => {
    if (hooks.has(room)) return;
    const offHello = io.wall.onHello(room, (join) => {
      const node = wallNodes(ed.state.graph.nodes).find((n) => n.params.session === room);
      if (!node) return;
      const r = applyJoin(readScreens(node.params.screens), join);
      if (r.changed) ed.setParams(node.id, { screens: r.list }, `wall-join:${node.id}`);
    });
    const offPhoto = io.wall.onPhoto(room, (photo) => {
      const node = wallNodes(ed.state.graph.nodes).find((n) => n.params.session === room);
      if (!node) return;
      if (photo.client) {
        shotBy.set(node.id, photo.client);
        emit();
      }
      void applyWallPhoto(app, node.id, new Blob([photo.bytes as BlobPart], { type: photo.kind === 'png' ? 'image/png' : 'image/jpeg' })).then((res) => setWallNote(node.id, res));
    });
    hooks.set(room, () => {
      offHello();
      offPhoto();
    });
  };

  /** Hand the node's list, picture size and mode to the service (only when something changed), and keep the feed + stream going. */
  const drive = (n: NodeInstance) => {
    const room = String(n.params.session ?? '');
    if (!room || n.bypass) return;
    const v = io.wall.room(room);
    if (!v) return;
    hook(n.id, room);
    const mode = wallModeOf(n.id);
    const last = pushed.get(n.id);
    if (!last || last.room !== room || last.screens !== n.params.screens || last.aspect !== n.params.aspect || last.quality !== n.params.quality || last.fit !== n.params.fit || last.routing !== n.params.routing || last.directMax !== n.params.directMax || last.mode !== mode) {
      pushed.set(n.id, { screens: n.params.screens, aspect: n.params.aspect, quality: n.params.quality, fit: n.params.fit, routing: n.params.routing, directMax: n.params.directMax, mode, room });
      const aspect = readAspect(n.params.aspect);
      const size = pictureOf(n.params, aspect);
      io.wall.apply(room, { screens: readScreens(n.params.screens), aspect, pw: size.width, ph: size.height, mode, fit: n.params.fit === 'stretch' ? 'stretch' : 'fill', routing: routingOf(n.params.routing), directMax: directMaxOf(n.params.directMax) });
    }
    // the picture: only while somebody is in the room (nothing renders for an empty wall)
    const want = v.screens.length > 0;
    const quality = String(n.params.quality ?? '1920');
    const who = `wall:${n.id}`;
    if (want) {
      io.player.setNodeFeed(n.id, true, who, Number(quality) || 1920, 'wall');
      const canvas = io.player.nodeFeedCanvas(n.id, 'wall');
      const have = streams.get(n.id);
      if (canvas && (!have || have.canvas !== canvas)) {
        let stream: MediaStream | null = null;
        try {
          stream = canvas.captureStream(WALL_FPS);
        } catch {
          stream = null;
        }
        if (stream) {
          streams.set(n.id, { canvas, stream, quality });
          io.wall.setStream(room, stream, quality);
        }
      } else if (have && have.quality !== quality) {
        have.quality = quality;
        io.wall.setStream(room, have.stream, quality);
      }
    } else if (streams.has(n.id)) {
      streams.delete(n.id);
      io.wall.setStream(room, null, quality);
      io.player.setNodeFeed(n.id, false, who, undefined, 'wall');
    }
  };

  let syncing = false;
  const sync = () => {
    if (syncing) return; // the service tells us about its own changes while we are changing it
    syncing = true;
    try {
      syncOnce();
    } finally {
      syncing = false;
    }
  };
  const syncOnce = () => {
    if (ed.state.activeProject !== project) {
      project = ed.state.activeProject;
      epoch++;
      tried.clear();
      reconcile(Date.now(), true);
    }
    for (const n of wallNodes(ed.state.graph.nodes)) {
      const session = String(n.params.session ?? '');
      if (session) owned.add(session);
    }
    for (const n of ed.state.graph.nodes) {
      if (n.type !== WALL_NODE_TYPE || n.bypass) continue; // switched off (a file's node waiting for a yes): no room, no relay contact
      const session = String(n.params.session ?? '');
      const key = `${n.id}|${session}`;
      if (tried.has(key)) continue;
      tried.add(key);
      if (roomHeld(n.id)) continue; // Forget relay is making this node's room itself
      if (session && io.wall.open(session)) continue;
      const own = String(n.params.relay ?? '').trim();
      const mine = io.crowd.remembered();
      if (io.crowd.hint(own || mine) === 'make') continue; // an address this person never used: "Make a new room" in the panel
      const myEpoch = epoch;
      const gen = roomGen(n.id);
      const relay = own || mine;
      errors.delete(n.id);
      io.wall
        .create({ relay })
        .then((room) => {
          const stillThere = myEpoch === epoch && gen === roomGen(n.id) && wallNodes(ed.state.graph.nodes).some((x) => x.id === n.id);
          owned.add(room);
          if (!stillThere) {
            closeRoom(room);
            return;
          }
          tried.add(`${n.id}|${room}`);
          ed.setParams(n.id, { session: room, ...(relay && !own ? { relay } : {}) });
        })
        .catch((e) => {
          errors.set(n.id, e instanceof Error ? e.message : String(e)); // the panel shows the reason and a "Try again" button
          emit();
        });
    }
    reconcile();
    for (const n of wallNodes(ed.state.graph.nodes)) drive(n);
    for (const e of touchRoomEdits(ed.state.graph.nodes, lastRooms)) ed.setParams(e.id, { room: e.room }, `touch-room:${e.id}`);
    // feeds of nodes that are gone stop with them (the player stops a deleted node's feed by itself); forget what we kept
    const ids = new Set(wallNodes(ed.state.graph.nodes).map((n) => n.id));
    for (const id of [...streams.keys()]) if (!ids.has(id)) streams.delete(id);
    for (const id of [...pushed.keys()]) if (!ids.has(id)) pushed.delete(id);
  };
  sync();
  const unsub = ed.store.subscribe(sync);
  const unWall = io.wall.subscribe(sync);
  const timer = setInterval(() => {
    reconcile();
    for (const n of wallNodes(ed.state.graph.nodes)) drive(n); // picks up a feed canvas that appeared after the first screen joined
    for (const [id] of streams) io.player.refreshNodeFeed(id, 'wall'); // a still picture: one frame a second, so a screen that joins later gets it
  }, 1000);
  return () => {
    unsub();
    unWall();
    clearInterval(timer);
    for (const [id] of streams) io.player.setNodeFeed(id, false, `wall:${id}`, undefined, 'wall');
    for (const room of [...owned]) closeRoom(room);
  };
}
