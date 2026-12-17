/**
 * The TURN safety cap (pure rules; the Durable Object in src/turn-budget.ts only stores the rows).
 * Cloudflare TURN is free up to 1,000 GB a month and has no spending cap, so the relay refuses to hand out credentials
 * once the traffic they could carry (reserved up front, in the worst case) would pass the cap in any rolling 30 days.
 */

export const TTL_HOURS = 3;
/** Phones are capped at 1.5 Mbps (QUALITY in protocol.ts); 4 leaves margin. */
export const ASSUMED_MBPS = 4;
/** Reserved per grant: TTL_HOURS * ASSUMED_MBPS * 3600 / 8 / 1000 = 5.4 GB. */
export const GB_PER_GRANT = (TTL_HOURS * ASSUMED_MBPS * 3600) / 8 / 1000;
export const WINDOW_MS = 30 * 24 * 3600 * 1000;
export const PRUNE_MS = 31 * 24 * 3600 * 1000;
export const DEFAULT_CAP_GB = 500;
export const MAX_CAP_GB = 900;
export const MAX_GRANTS_PER_ROOM = 20;

export interface Grant {
  t: number;
  room: string;
  gb: number;
}

/** TURN_SAFE_GB: optional; not a number -> 500; clamped to 0..900 so it can never exceed the free tier. */
export function parseCap(v: unknown): number {
  if (typeof v === 'string' && v.trim() === '') return DEFAULT_CAP_GB;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_CAP_GB;
  return Math.min(MAX_CAP_GB, Math.max(0, n));
}

/** GB reserved in the rolling window ending at now. */
export function usedGB(grants: readonly Grant[], now: number): number {
  let sum = 0;
  for (const g of grants) if (g.t > now - WINDOW_MS && g.t <= now) sum += g.gb;
  return sum;
}

export type Decision = { ok: true; usedGB: number } | { ok: false; why: 'cap' | 'room'; usedGB: number };

export function decideGrant(grants: readonly Grant[], now: number, room: string, capGB: number): Decision {
  const used = usedGB(grants, now);
  const inRoom = grants.filter((g) => g.room === room && g.t > now - WINDOW_MS && g.t <= now).length;
  if (inRoom >= MAX_GRANTS_PER_ROOM) return { ok: false, why: 'room', usedGB: used };
  if (used + GB_PER_GRANT > capGB + 1e-9) return { ok: false, why: 'cap', usedGB: used };
  return { ok: true, usedGB: used };
}

/** The app's test for "paused": would one more grant fit? */
export const capReached = (used: number, cap: number): boolean => used + GB_PER_GRANT > cap + 1e-9;
