/**
 * One Durable Object per room. Uses the WebSocket Hibernation API: sockets stay open while the object sleeps, so an idle room costs
 * nothing. Who is who (operator / phone id / name) is kept on each socket with serializeAttachment, and the room's own state
 * (key, title, counters) in storage, so the Room (shared/room.ts) can be rebuilt after every wake-up.
 */
import { AUTH_TIMEOUT_MS, type RoomKind } from '../shared/protocol';
import { Room, type Peer, type RoomState } from '../shared/room';
import type { Env } from './worker';

type Attachment = { role: 'op' } | { role: 'op-pending' } | { role: 'phone'; id: string; name: string; client?: string };

export class CrowdRoom {
  private room: Room | null = null;
  private peers = new Map<WebSocket, Peer>();

  constructor(private state: DurableObjectState, _env: Env) {
    void state.blockConcurrencyWhile(async () => {
      const saved = await state.storage.get<RoomState>('room');
      if (!saved) return;
      const room = new Room(saved);
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (!a) continue;
        if (a.role === 'op') room.restoreOperator(this.peer(ws));
        else if (a.role === 'op-pending') this.awaitKey(room, this.peer(ws));
        else room.restorePhone(a.id, this.peer(ws), a.name, a.client);
      }
      this.room = room;
    });
  }

  private peer(ws: WebSocket): Peer {
    let p = this.peers.get(ws);
    if (!p) {
      p = { send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) };
      this.peers.set(ws, p);
    }
    return p;
  }

  /** An operator socket must send {t:'auth', key} soon: wait for it, then close the socket. */
  private awaitKey(room: Room, peer: Peer): void {
    room.awaitOperator(peer);
    setTimeout(() => room.authTimeout(peer), AUTH_TIMEOUT_MS);
  }

  private async save(): Promise<void> {
    const room = this.room;
    if (!room) return;
    if (room.closed) {
      this.room = null;
      await this.state.storage.deleteAll();
      return;
    }
    await this.state.storage.put('room', room.state());
    await this.state.storage.setAlarm(room.expiresAt(Date.now()) + 1000);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/init') {
      if (this.room) return new Response('exists', { status: 409 });
      const b = (await request.json()) as { code: string; key: string; title: string; kind?: RoomKind };
      this.room = new Room({ code: b.code, key: b.key, info: { title: b.title }, idleSince: Date.now(), kind: b.kind });
      await this.save();
      return new Response('ok');
    }

    if (url.pathname === '/exists') return new Response(null, { status: this.room && !this.room.expired(Date.now()) ? 204 : 404 });

    const pair = new WebSocketPair();
    const server = pair[1];
    this.state.acceptWebSocket(server);
    const peer = this.peer(server);
    const room = this.room;
    const now = Date.now();
    if (!room || room.expired(now)) {
      peer.close(4404, 'unknown room');
    } else if (url.searchParams.get('role') === 'op') {
      server.serializeAttachment({ role: 'op-pending' } satisfies Attachment);
      this.awaitKey(room, peer);
    } else {
      const id = url.searchParams.get('role') === 'screen' ? room.openScreen(peer, now) : room.openPhone(peer, now);
      if (id) {
        server.serializeAttachment({ role: 'phone', id, name: '' } satisfies Attachment);
        await this.save();
      }
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const room = this.room;
    if (!room) return ws.close(4404, 'unknown room');
    const peer = this.peer(ws);
    if (typeof message !== 'string') return ws.close(4400, 'bad message');
    const wasOperator = !room.idOf(peer);
    room.message(peer, message, Date.now());
    if (wasOperator) {
      if (room.isOperator(peer)) ws.serializeAttachment({ role: 'op' } satisfies Attachment); // authenticated
      await this.save(); // operator arrived / room title / close
      return;
    }
    const id = room.idOf(peer);
    const name = id === undefined ? undefined : room.phoneName(id);
    if (id !== undefined && name !== undefined) ws.serializeAttachment({ role: 'phone', id, name, client: room.phoneClient(id) } satisfies Attachment);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000, reason);
    } catch {
      /* already closed */
    }
    await this.gone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.gone(ws);
  }

  private async gone(ws: WebSocket): Promise<void> {
    const peer = this.peers.get(ws);
    this.peers.delete(ws);
    if (!peer || !this.room) return;
    const wasOperator = !this.room.idOf(peer);
    this.room.disconnect(peer, Date.now());
    if (wasOperator) await this.save();
  }

  /** Fires when the operator has been away for a while: forget the room. */
  async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    if (room.expired(now)) {
      room.closeAll(now);
      this.room = null;
      await this.state.storage.deleteAll();
    } else {
      await this.state.storage.setAlarm(room.expiresAt(now) + 1000);
    }
  }
}

