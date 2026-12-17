import { describe, expect, it } from 'vitest';
import { GRACE_MS, GUMROAD_VERIFY_URL, RECHECK_MS, applyVerdict, licenceState, maskEmail, verifyKey, type FetchLike } from './licence';

const reply = (status: number, body: unknown): FetchLike => async () => ({ status, json: async () => body });
const good = { success: true, uses: 1, purchase: { email: 'maria@example.com', refunded: false, disputed: false, chargebacked: false } };

describe('licence: verify with Gumroad', () => {
  it('posts the product and key as a form and accepts a good key', async () => {
    const seen: { url: string; body: string }[] = [];
    const f: FetchLike = async (url, init) => { seen.push({ url, body: init.body }); return { status: 200, json: async () => good }; };
    const v = await verifyKey(f, 'prod==', ' KEY-1 ', true);
    expect(v).toEqual({ ok: true, email: 'm***@example.com', uses: 1 });
    expect(seen[0].url).toBe(GUMROAD_VERIFY_URL);
    const form = new URLSearchParams(seen[0].body);
    expect(form.get('product_id')).toBe('prod==');
    expect(form.get('license_key')).toBe('KEY-1');
    expect(form.get('increment_uses_count')).toBe('true');
    await verifyKey(f, 'prod==', 'KEY-1', false);
    expect(new URLSearchParams(seen[1].body).get('increment_uses_count')).toBe('false');
  });
  it('rejects an unknown key (404)', async () => {
    const v = await verifyKey(reply(404, { success: false, message: 'That license does not exist' }), 'p', 'k', true);
    expect(v).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('rejects refunded, disputed, charged back, ended and failed keys as revoked', async () => {
    for (const p of [{ refunded: true }, { disputed: true }, { chargebacked: true }, { subscription_ended_at: '2026-01-01' }, { subscription_cancelled_at: '2026-01-01' }, { subscription_failed_at: '2026-01-01' }, { license_disabled: true }]) {
      const v = await verifyKey(reply(200, { success: true, purchase: { email: 'a@b.c', ...p } }), 'p', 'k', false);
      expect(v, JSON.stringify(p)).toMatchObject({ ok: false, reason: 'revoked' });
    }
    expect(await verifyKey(reply(200, { success: true, purchase: { disputed: true, dispute_won: true } }), 'p', 'k', false)).toMatchObject({ ok: true });
  });
  it('treats no answer and server errors as "could not check", never as a bad key', async () => {
    const down: FetchLike = async () => { throw new TypeError('Failed to fetch'); };
    expect(await verifyKey(down, 'p', 'k', false)).toMatchObject({ ok: false, reason: 'network' });
    expect(await verifyKey(reply(503, {}), 'p', 'k', false)).toMatchObject({ ok: false, reason: 'network' });
  });
  it('masks the email down to the first letter and the domain', () => {
    expect(maskEmail('maria@example.com')).toBe('m***@example.com');
    expect(maskEmail('nonsense')).toBeUndefined();
    expect(maskEmail(undefined)).toBeUndefined();
  });
});

describe('licence: when a pack may run', () => {
  const T = 1_800_000_000_000;
  const rec = (ago: number) => ({ key: 'k', lastGood: T - ago });
  it('needs a key first', () => expect(licenceState(undefined, T)).toBe('needs-key'));
  it('is fine for 7 days, due for a re-check after that, and stops after 30 days offline', () => {
    expect(licenceState(rec(1000), T)).toBe('ok');
    expect(licenceState(rec(RECHECK_MS + 1), T)).toBe('due');
    expect(licenceState(rec(GRACE_MS - 1000), T)).toBe('due');
    expect(licenceState(rec(GRACE_MS + 1000), T)).toBe('check-needed');
  });
  it('a clock moved far back does not stretch the grace time', () => {
    expect(licenceState({ key: 'k', lastGood: T + 10 * 24 * 3600 * 1000 }, T)).toBe('check-needed');
  });
  it('a revoked key stays off; a network failure changes nothing; a good check renews', () => {
    const r = rec(RECHECK_MS + 1);
    expect(applyVerdict(r, { ok: false, reason: 'network', message: 'x' }, T)).toBe(r);
    const revoked = applyVerdict(r, { ok: false, reason: 'revoked', message: 'refunded' }, T);
    expect(licenceState(revoked, T)).toBe('revoked');
    expect(licenceState(applyVerdict(r, { ok: true, email: 'a***@b.c' }, T), T)).toBe('ok');
  });
});

import { verifyKey as verifyKey429 } from './licence';
import { it as it429, expect as expect429 } from 'vitest';
it429('a busy licence server (429) never counts as a bad key', async () => {
  const v = await verifyKey429(async () => ({ status: 429, json: async () => ({ success: false }) }), 'p', 'k', false);
  expect429(v.ok).toBe(false);
  if (!v.ok) expect429(v.reason).toBe('network');
});
