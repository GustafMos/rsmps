/**
 * Licence keys for paid plugin packs (Gumroad). Pure: the network call takes a `fetch` so tests can fake it.
 * The key is a gate, not DRM: JavaScript cannot be truly locked. The key is sent to api.gumroad.com and nowhere else,
 * and is never put in a project file or a share link.
 */
export const GUMROAD_VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
/** Look again at most this often while online. */
export const RECHECK_MS = 7 * 24 * 3600 * 1000;
/** Keep working this long after the last good check while offline. */
export const GRACE_MS = 30 * 24 * 3600 * 1000;

export type FetchLike = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; credentials?: 'omit'; referrerPolicy?: 'no-referrer' }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** What is stored per pack on this device. */
export interface LicenceRecord {
  key: string;
  /** when a check last said the key is good (ms since 1970); 0 = never */
  lastGood: number;
  /** the buyer's email with only its first letter and domain kept (a***@example.com) */
  email?: string;
  uses?: number;
  /** set when the last check said the key is refunded, disputed, disabled or not known */
  revoked?: string;
}

export type Verdict =
  | { ok: true; email?: string; uses?: number }
  | { ok: false; reason: 'invalid' | 'revoked' | 'network'; message: string };

export function maskEmail(email: unknown): string | undefined {
  if (typeof email !== 'string') return undefined;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return undefined;
  return `${email[0]}***${email.slice(at)}`;
}

/** Ask Gumroad about a key. `countUse` is true only the first time on this device. Never throws. */
export async function verifyKey(fetchFn: FetchLike, productId: string, key: string, countUse: boolean): Promise<Verdict> {
  const body = new URLSearchParams({ product_id: productId, license_key: key.trim(), increment_uses_count: countUse ? 'true' : 'false' }).toString();
  let status = 0;
  let data: unknown;
  try {
    const res = await fetchFn(GUMROAD_VERIFY_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, credentials: 'omit', referrerPolicy: 'no-referrer' });
    status = res.status;
    data = await res.json();
  } catch {
    // no answer at all (offline, blocked, not JSON): the key is not judged
    if (status === 0 || status >= 500) return { ok: false, reason: 'network', message: 'Could not reach the licence server. Check your connection and try again.' };
    data = null;
  }
  if (status === 429 || status === 408) return { ok: false, reason: 'network', message: 'The licence server is busy right now. Try again in a minute.' };
  if (status >= 500) return { ok: false, reason: 'network', message: 'The licence server is not answering right now. Try again later.' };
  const d = (data && typeof data === 'object' ? data : {}) as { success?: unknown; purchase?: Record<string, unknown>; uses?: unknown };
  if (d.success !== true) return { ok: false, reason: 'invalid', message: 'That key was not accepted. Check it for typos, and that it is the key for this plugin.' };
  const p = d.purchase ?? {};
  const bad = (k: string) => !!p[k];
  if (bad('refunded') || bad('chargebacked') || (bad('disputed') && !bad('dispute_won'))) return { ok: false, reason: 'revoked', message: 'This key was refunded or disputed, so the plugin is switched off.' };
  if (bad('subscription_ended_at') || bad('subscription_cancelled_at') || bad('subscription_failed_at')) return { ok: false, reason: 'revoked', message: 'The membership for this key has ended or failed, so the plugin is switched off.' };
  if (p.license_disabled === true) return { ok: false, reason: 'revoked', message: 'This key was disabled, so the plugin is switched off.' };
  return { ok: true, email: maskEmail(p.email), uses: typeof d.uses === 'number' ? d.uses : undefined };
}

export type LicenceState = 'needs-key' | 'ok' | 'due' | 'check-needed' | 'revoked';

/** Where a pack stands now. `due`: works, but should be checked when online. `check-needed`: offline too long, the pack does not run. */
export function licenceState(rec: LicenceRecord | undefined, now: number): LicenceState {
  if (!rec?.key) return 'needs-key';
  if (rec.revoked) return 'revoked';
  if (!rec.lastGood) return 'check-needed';
  const age = now - rec.lastGood;
  if (age > GRACE_MS || age < -3600_000) return 'check-needed'; // a clock set far back does not buy more time
  return age > RECHECK_MS ? 'due' : 'ok';
}

/** May the pack's code run right now? */
export const mayRun = (s: LicenceState): boolean => s === 'ok' || s === 'due';

/** Apply a verdict to the stored record. A network failure changes nothing (the grace time keeps counting). */
export function applyVerdict(rec: LicenceRecord, v: Verdict, now: number): LicenceRecord {
  if (v.ok) return { key: rec.key, lastGood: now, email: v.email ?? rec.email, uses: v.uses ?? rec.uses };
  if (v.reason === 'network') return rec;
  return { ...rec, lastGood: 0, revoked: v.message };
}

/** Gumroad product ids of the plugins the app's maker sells. A pack shows the Official badge only when it says so AND its product is listed here. */
export const OFFICIAL_PRODUCTS: readonly string[] = [
  'F1HqA-CU_QR1RSzH_JDmNA==', // RSMPS Tabletop
];
