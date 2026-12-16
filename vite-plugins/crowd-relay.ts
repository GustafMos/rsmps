/**
 * Vite plugin: a local stand-in for the Crowd Cameras relay (crowd-relay/), same paths and messages, rooms kept in memory.
 *  - POST /api/rooms (kind 'cameras' or 'wall'), GET /api/ice (no servers), GET /api/health, WebSocket /api/rooms/<room>/ws, GET /j/<room> (the phone page),
 *    GET /w/<room> (the Screen Wall page). `?old=1` is not supported: tests that need an old relay start their own tiny server.
 * Works in plain `npm run dev` and, through the https front of phone-link.ts, in `npm run dev:lan` (so phones can use it).
 */
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { AUTH_TIMEOUT_MS, CLOSE, ROOM_IDLE_MS, isRoomCode, isRoomKind, type RoomKind } from '../crowd-relay/shared/protocol';
import { MAX_TITLE, Room, newKey, newRoomCode, type Peer } from '../crowd-relay/shared/room';

const MAX_BODY = 2048;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };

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

export function crowdRelay(): Plugin {
  return {
    name: 'rsmps-crowd-relay',
    configureServer(server) {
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
      server.httpServer?.on('close', () => clearInterval(timer));

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const path = url.pathname;
        if (!path.startsWith('/api/') && !path.startsWith('/j/') && !path.startsWith('/w/')) return next();
        try {
          if (path.startsWith('/j/') || path.startsWith('/w/')) {
            const wallPage = path.startsWith('/w/');
            const html = await readFile(resolve(server.config.root, wallPage ? 'crowd-relay/phone/wall.html' : 'crowd-relay/phone/index.html'), 'utf8');
            const out = await server.transformIndexHtml(wallPage ? '/wall.html' : '/crowd.html', html, req.originalUrl);
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
            res.end(out);
            return;
          }
          if (req.method === 'OPTIONS') {
            res.writeHead(204, CORS);
            res.end();
            return;
          }
          if (path === '/api/health') return reply(res, 200, { ok: true, version: 'dev', features: ['wall'], turn: false });
          if (path === '/api/ice' && req.method === 'GET') {
            if (!isRoomCode(url.searchParams.get('room') ?? '')) return reply(res, 400, { error: 'bad room' });
            return reply(res, 200, { iceServers: [], turn: false }); // STUN only, also for turn=1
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
          reply(res, 500, { error: err instanceof Error ? err.message : 'error' });
        }
      });

      const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
      const handle = (ws: WebSocket, code: string, url: URL) => {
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

      server.httpServer?.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const m = /^\/api\/rooms\/([^/]+)\/ws$/.exec(url.pathname);
        if (!m) return; // Vite's own HMR socket (and anything else) is handled elsewhere
        wss.handleUpgrade(req, socket, head, (ws) => handle(ws, m[1], url));
      });
    },
  };
}
