/**
 * TurnBudget: one Durable Object (idFromName('turn-budget')) that keeps the book of TURN credentials handed out, so the relay can
 * never hand out enough to leave Cloudflare's free tier (rules in ../shared/turn-budget.ts). SQLite-backed; every call is one
 * request, and a Durable Object runs them one at a time, so two phones cannot both take the last slot.
 *   POST /reserve {room, cap}  -> {ok, id?, usedGB, capped?}   writes a row only when granted
 *   POST /release {id}         -> {ok}                           removes a row (Cloudflare failed after reserving)
 *   GET  /usage                -> {usedGB}                       read only
 */
import { GB_PER_GRANT, PRUNE_MS, decideGrant, usedGB, type Grant } from '../shared/turn-budget';
import type { Env } from './worker';

export class TurnBudget {
  constructor(private state: DurableObjectState, _env: Env) {
    state.storage.sql.exec('CREATE TABLE IF NOT EXISTS grants (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL, room TEXT NOT NULL, gb REAL NOT NULL)');
  }

  private rows(): Grant[] {
    return this.state.storage.sql.exec('SELECT t, room, gb FROM grants').toArray() as unknown as Grant[];
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const now = Date.now();
    const out = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
    if (path === '/usage') return out({ usedGB: usedGB(this.rows(), now) });
    let body: { room?: unknown; cap?: unknown; id?: unknown } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      /* empty */
    }
    if (path === '/reserve') {
      const room = typeof body.room === 'string' ? body.room : '';
      const cap = typeof body.cap === 'number' && Number.isFinite(body.cap) ? Math.max(0, Math.min(900, body.cap)) : 0;
      this.state.storage.sql.exec('DELETE FROM grants WHERE t < ?', now - PRUNE_MS);
      const d = decideGrant(this.rows(), now, room, cap);
      if (!d.ok) return out({ ok: false, capped: true, usedGB: d.usedGB });
      const id = this.state.storage.sql.exec('INSERT INTO grants (t, room, gb) VALUES (?, ?, ?) RETURNING id', now, room, GB_PER_GRANT).one().id;
      return out({ ok: true, id, usedGB: d.usedGB + GB_PER_GRANT });
    }
    if (path === '/release') {
      if (typeof body.id === 'number') this.state.storage.sql.exec('DELETE FROM grants WHERE id = ?', body.id);
      return out({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }
}
