/**
 * Crowd Cameras relay (Cloudflare Worker). Passes small signalling messages between audience phones and the operator; never sees video.
 * The API is described in ../shared/protocol.ts. One Durable Object (CrowdRoom, see room-object.ts) holds each room.
 */
import { RELAY_VERSION, ROOM_IDLE_MS, isRoomCode, isRoomKind, type RoomKind } from '../shared/protocol';
import { MAX_TITLE, newKey, newRoomCode } from '../shared/room';

import { TTL_HOURS, parseCap } from '../shared/turn-budget';

export { CrowdRoom } from './room-object';
export { TurnBudget } from './turn-budget';

export interface Env {
  ROOMS: DurableObjectNamespace;
  /** the TURN safety cap's book (one TurnBudget object) */
  BUDGET: DurableObjectNamespace;
  ASSETS: Fetcher;
  /** optional secrets: Cloudflare TURN key (see README) */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** optional plain-text variable: TURN safety cap in GB per 30 days (0..900, default 500) */
  TURN_SAFE_GB?: string;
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

/** A TURN key is set (a placeholder such as "none" or "-", typed to get past a Deploy page, counts as not set). */
function hasTurn(env: Env): boolean {
  return (env.TURN_KEY_ID ?? '').trim().length >= 16 && (env.TURN_KEY_API_TOKEN ?? '').trim().length >= 16;
}

const budget = (env: Env) => env.BUDGET.get(env.BUDGET.idFromName('turn-budget'));

/** STUN only, or TURN when asked for, a key is set and the safety cap still has room (the cap is reserved before Cloudflare is asked). */
async function iceServers(env: Env, room: string, wantTurn: boolean): Promise<{ iceServers: unknown[]; turn: boolean; capped?: boolean }> {
  const stun = { iceServers: STUN_ONLY, turn: false };
  if (!wantTurn || !hasTurn(env)) return stun;
  let id: number;
  try {
    const r = await budget(env).fetch('https://budget/reserve', { method: 'POST', body: JSON.stringify({ room, cap: parseCap(env.TURN_SAFE_GB) }) });
    const d = (await r.json()) as { ok?: boolean; id?: number };
    if (!d.ok || typeof d.id !== 'number') return { ...stun, capped: true };
    id = d.id;
  } catch {
    return { ...stun, capped: true }; // no book, no TURN
  }
  const release = async () => {
    try {
      await budget(env).fetch('https://budget/release', { method: 'POST', body: JSON.stringify({ id }) });
    } catch {
      /* the reservation stays: it only errs on the safe side */
    }
  };
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID!.trim())}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURN_KEY_API_TOKEN!.trim()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_HOURS * 3600 })
    });
    if (!res.ok) { await release(); return stun; } // Cloudflare answers 201 on success
    const data = (await res.json()) as { iceServers?: unknown };
    const list = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : [];
    if (!list.length) { await release(); return stun; }
    return { iceServers: list, turn: true };
  } catch {
    await release();
    return stun;
  }
}

async function health(env: Env): Promise<Response> {
  const turn = hasTurn(env);
  const body: Record<string, unknown> = { ok: true, version: VERSION, features: ['wall'], turn };
  if (turn) {
    body.turnCapGB = parseCap(env.TURN_SAFE_GB);
    try {
      const r = await budget(env).fetch('https://budget/usage');
      const d = (await r.json()) as { usedGB?: number };
      if (typeof d.usedGB === 'number') body.turnUsedGB = Math.round(d.usedGB * 10) / 10;
    } catch {
      /* leave it out */
    }
  }
  return json(body);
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
      if (path === '/api/health') return health(env);
      if (path === '/api/rooms' && request.method === 'POST') return createRoom(request, env);
      if (path === '/api/ice' && request.method === 'GET') {
        const code = url.searchParams.get('room') ?? '';
        if (!isRoomCode(code)) return json({ error: 'bad room' }, 400);
        // TURN costs bandwidth: hand credentials out only for a room that exists right now
        const live = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://room/exists');
        if (live.status !== 204) return json({ error: 'unknown room' }, 404);
        return json(await iceServers(env, code, url.searchParams.get('turn') === '1'));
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

