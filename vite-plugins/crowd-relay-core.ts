/**
 * The framework-free core of the Crowd Cameras / Screen Wall relay: same paths and messages as the Cloudflare Worker (crowd-relay/),
 * rooms kept in memory. Used by the Vite dev plugin (vite-plugins/crowd-relay.ts) and by the desktop app's built-in relay
 * (desktop/phone/service.mjs, bundled by desktop/scripts/bundle-modules.mjs).
 *
 *  - POST /api/rooms (kind 'cameras' or 'wall'), GET /api/ice (STUN only), GET /api/health, WebSocket /api/rooms/<room>/ws,
 *    GET /j/<room> (the phone page), GET /w/<room> (the Screen Wall page). `?old=1` is not supported.
 *
 * `handle` answers only these paths and returns false for everything else (the caller decides: next middleware or 404).
 */
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { AUTH_TIMEOUT_MS, CLOSE, ROOM_IDLE_MS, isRoomCode, isRoomKind, type RoomKind } from '../crowd-relay/shared/protocol';
import { MAX_TITLE, Room, newKey, newRoomCode, type Peer } from '../crowd-relay/shared/room';

const MAX_BODY = 2048;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };

export const STUN_SERVERS = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export interface CrowdRelayOptions {
  /** The HTML of the phone page (`join`) or the Screen Wall page (`wall`); `url` is the request path (for the dev server's HTML transform). */
  readPage: (page: 'join' | 'wall', url: string) => Promise<string>;
  /** Built-in relay of the desktop app: health says so, and /api/ice returns STUN servers (the dev stand-in returns none). */
  builtIn?: boolean;
  version?: string;
}

export interface CrowdRelay {
  /** Answer a request for one of the relay's paths. Returns false (and writes nothing) when the path is not the relay's. */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  /** Take a WebSocket upgrade for /api/rooms/<room>/ws. Returns false (touching nothing) for any other path. */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  /** Rooms alive now and how many have their operator connected (the desktop app keeps its port open while an operator is there). */
  stats(): { rooms: number; operators: number };
  /** Drop every room and socket. */
  close(): void;
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Read a small request body; null when it is bigger than MAX_BODY. */
function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((done) => {
    let text = '';
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        done(null);
        req.destroy();
      } else text += c.toString('utf8');
    });
    req.on('end', () => done(text));
    req.on('error', () => done(null));
  });
}

export function isRelayPath(path: string): boolean {
  return path.startsWith('/api/') || path.startsWith('/j/') || path.startsWith('/w/');
}

export function createCrowdRelay(opts: CrowdRelayOptions): CrowdRelay {
  const rooms = new Map<string, Room>();
  const rnd = (n: number) => new Uint8Array(randomBytes(n));
  const find = (code: string): Room | undefined => {
    const r = rooms.get(code);
    if (r && r.expired(Date.now())) {
      rooms.delete(code);
      return undefined;
    }
    return r;
  };
  const timer = setInterval(() => {
    for (const [code, r] of rooms) if (r.expired(Date.now())) rooms.delete(code);
  }, 60_000);
  timer.unref?.();

  const route = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    const path = url.pathname;
    try {
      if (path.startsWith('/j/') || path.startsWith('/w/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 404, { error: 'not found' });
        const html = await opts.readPage(path.startsWith('/w/') ? 'wall' : 'join', req.url ?? path);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
        res.end(req.method === 'HEAD' ? undefined : html);
        return;
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS);
        res.end();
        return;
      }
      if (path === '/api/health') return reply(res, 200, { ok: true, version: opts.version ?? 'dev', features: ['wall'], turn: false, ...(opts.builtIn ? { builtIn: true } : {}) });
      if (path === '/api/ice' && req.method === 'GET') {
        if (!isRoomCode(url.searchParams.get('room') ?? '')) return reply(res, 400, { error: 'bad room' });
        return reply(res, 200, { iceServers: opts.builtIn ? STUN_SERVERS : [], turn: false }); // STUN only, also for turn=1
      }
      if (path === '/api/rooms' && req.method === 'POST') {
        const text = await readBody(req);
        if (text === null) return reply(res, 413, { error: 'too big' });
        let title = '';
        let kind: RoomKind = 'cameras';
        if (text.trim()) {
          try {
            const v = JSON.parse(text);
            if (v && typeof v.title === 'string') title = v.title.slice(0, MAX_TITLE);
            if (v && v.kind !== undefined) {
              if (!isRoomKind(v.kind)) return reply(res, 400, { error: 'bad kind' });
              kind = v.kind;
            }
          } catch {
            return reply(res, 400, { error: 'bad json' });
          }
        }
        const code = newRoomCode(rnd);
        const key = newKey(rnd);
        const now = Date.now();
        rooms.set(code, new Room({ code, key, info: { title }, idleSince: now, kind }));
        return reply(res, 200, { room: code, key, expiresAt: now + ROOM_IDLE_MS, kind });
      }
      reply(res, 404, { error: 'not found' });
    } catch (err) {
      if (!res.headersSent) reply(res, 500, { error: opts.builtIn || !(err instanceof Error) ? 'error' : err.message }); // no file paths for phones on the network
      else res.end();
    }
  };

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const onSocket = (ws: WebSocket, code: string, url: URL) => {
    const peer: Peer = {
      send: (t) => {
        if (ws.readyState === ws.OPEN) ws.send(t);
      },
      close: (c, r) => ws.close(c, r),
    };
    const room = find(code);
    if (!room) return ws.close(CLOSE.unknownRoom, 'unknown room');
    if (url.searchParams.get('role') === 'op') {
      room.awaitOperator(peer); // the key comes as the first message
      const t = setTimeout(() => room.authTimeout(peer), AUTH_TIMEOUT_MS);
      ws.on('close', () => clearTimeout(t));
    } else if (url.searchParams.get('role') === 'screen') room.openScreen(peer, Date.now());
    else room.openPhone(peer, Date.now());
    ws.on('message', (data, isBinary) => {
      if (isBinary) return ws.close(CLOSE.badMessage, 'bad message');
      room.message(peer, data.toString(), Date.now());
    });
    ws.on('close', () => room.disconnect(peer, Date.now()));
    ws.on('error', () => ws.close());
  };

  return {
    handle(req, res) {
      const url = new URL(req.url ?? '/', 'http://x');
      if (!isRelayPath(url.pathname)) return false;
      void route(req, res, url);
      return true;
    },
    upgrade(req, socket, head) {
      const url = new URL(req.url ?? '/', 'http://x');
      const m = /^\/api\/rooms\/([^/]+)\/ws$/.exec(url.pathname);
      if (!m) return false; // Vite's own HMR socket (and anything else) is handled elsewhere
      wss.handleUpgrade(req, socket, head, (ws) => onSocket(ws, m[1], url));
      return true;
    },
    stats() {
      let operators = 0;
      for (const [code, r] of rooms) {
        if (r.expired(Date.now())) rooms.delete(code);
        else if (r.hasOperator()) operators++;
      }
      return { rooms: rooms.size, operators };
    },
    close() {
      clearInterval(timer);
      for (const c of wss.clients) c.terminate();
      wss.close();
      rooms.clear();
    },
  };
}
