/**
 * Crowd Cameras relay (Cloudflare Worker). Passes small signalling messages between audience phones and the operator; never sees video.
 * The API is described in ../shared/protocol.ts. One Durable Object (CrowdRoom, see room-object.ts) holds each room.
 */
import { RELAY_VERSION, ROOM_IDLE_MS, isRoomCode, isRoomKind, type RoomKind } from '../shared/protocol';
import { MAX_TITLE, newKey, newRoomCode } from '../shared/room';

export { CrowdRoom } from './room-object';

export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  /** optional secrets: Cloudflare TURN key (see README) */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** optional rate limiter for making rooms (wrangler.toml [[ratelimits]]) */
  ROOM_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

const VERSION = RELAY_VERSION;
const MAX_BODY = 2048;
const STUN_ONLY = [{ urls: 'stun:stun.cloudflare.com:3478' }];

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

async function iceServers(env: Env): Promise<unknown[]> {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return STUN_ONLY;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl: 4 * 3600 }) // a show's length; a phone that reconnects asks again,
    });
    if (!res.ok) return STUN_ONLY; // Cloudflare answers 201 on success
    const data = (await res.json()) as { iceServers?: unknown };
    const list = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : [];
    return list.length ? list : STUN_ONLY;
  } catch {
    return STUN_ONLY;
  }
}

async function createRoom(request: Request, env: Env): Promise<Response> {
  if (env.ROOM_LIMIT) {
    try {
      const { success } = await env.ROOM_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
      if (!success) return json({ error: 'too many rooms, try again in a minute' }, 429);
    } catch {
      /* the limiter is optional: never block on its failure */
    }
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json({ error: 'too big' }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too big' }, 413);
  let title = '';
  let kind: RoomKind = 'cameras';
  if (text.trim()) {
    try {
      const v = JSON.parse(text);
      if (v && typeof v.title === 'string') title = v.title.slice(0, MAX_TITLE);
      if (v && v.kind !== undefined) {
        if (!isRoomKind(v.kind)) return json({ error: 'bad kind' }, 400);
        kind = v.kind;
      }
    } catch {
      return json({ error: 'bad json' }, 400);
    }
  }
  const room = newRoomCode(randomBytes);
  const key = newKey(randomBytes);
  const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
  const res = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code: room, key, title, kind }) });
  if (!res.ok) return json({ error: 'try again' }, 503);
  return json({ room, key, expiresAt: Date.now() + ROOM_IDLE_MS, kind });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (path === '/api/health') return json({ ok: true, version: VERSION, features: ['wall'] });
      if (path === '/api/rooms' && request.method === 'POST') return createRoom(request, env);
      if (path === '/api/ice' && request.method === 'GET') {
        const code = url.searchParams.get('room') ?? '';
        if (!isRoomCode(code)) return json({ error: 'bad room' }, 400);
        // TURN costs bandwidth: hand credentials out only for a room that exists right now
        const live = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://room/exists');
        if (live.status !== 204) return json({ error: 'unknown room' }, 404);
        return json({ iceServers: await iceServers(env) });
      }
      const m = /^\/api\/rooms\/([^/]+)\/ws$/.exec(path);
      if (m) {
        if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket only' }, 426);
        if (!isRoomCode(m[1])) return refusedSocket(4404, 'unknown room');
        return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
      }
      return json({ error: 'not found' }, 404);
    }

    // The phone page: /j/<room> is crowd.html (the page reads the room from its path).
    if (path.startsWith('/j/')) return env.ASSETS.fetch(new Request(new URL('/crowd.html', url), { headers: request.headers }));
    // The Screen Wall page: /w/<room> is wall.html (same idea).
    if (path.startsWith('/w/')) return env.ASSETS.fetch(new Request(new URL('/wall.html', url), { headers: request.headers }));
    return env.ASSETS.fetch(request);
  },
};

/** A WebSocket that opens and is closed at once with a code (browsers cannot read the status of a refused upgrade). */
function refusedSocket(code: number, reason: string): Response {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].close(code, reason);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

