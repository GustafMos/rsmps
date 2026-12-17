import { describe, expect, it } from 'vitest';
import { DEFAULT_CAP_GB, GB_PER_GRANT, MAX_GRANTS_PER_ROOM, WINDOW_MS, capReached, decideGrant, parseCap, usedGB, type Grant } from './turn-budget';

const NOW = 1_000_000_000_000;
const g = (ageMs: number, room = 'aaaa', gb = GB_PER_GRANT): Grant => ({ t: NOW - ageMs, room, gb });

describe('turn budget', () => {
  it('reserves 5.4 GB per grant', () => expect(GB_PER_GRANT).toBeCloseTo(5.4, 9));
  it('parses the cap', () => {
    expect(parseCap(undefined)).toBe(DEFAULT_CAP_GB);
    expect(parseCap('abc')).toBe(500);
    expect(parseCap('')).toBe(500);
    expect(parseCap('250')).toBe(250);
    expect(parseCap('5000')).toBe(900);
    expect(parseCap('-4')).toBe(0);
    expect(parseCap('Infinity')).toBe(500);
    expect(parseCap(1200)).toBe(900);
  });
  it('sums only the last 30 days', () => {
    expect(usedGB([g(1000), g(WINDOW_MS + 1), g(WINDOW_MS - 1)], NOW)).toBeCloseTo(2 * GB_PER_GRANT, 9);
  });
  it('refuses when the next grant would pass the cap', () => {
    const fits = Math.floor(100 / GB_PER_GRANT);
    const rows = Array.from({ length: fits }, (_, i) => g(1000 + i, 'r' + i));
    const more = [...rows, g(5, 'last')];
    expect(decideGrant(more, NOW, 'zzzz', fits * GB_PER_GRANT + 1)).toMatchObject({ ok: false, why: 'cap' });
    expect(decideGrant(rows, NOW, 'zzzz', fits * GB_PER_GRANT + GB_PER_GRANT)).toMatchObject({ ok: true });
  });
  it('a zero cap grants nothing', () => expect(decideGrant([], NOW, 'aaaa', 0).ok).toBe(false));
  it('limits one room to 20 grants per 30 days', () => {
    const rows = Array.from({ length: MAX_GRANTS_PER_ROOM }, (_, i) => g(1000 + i));
    expect(decideGrant(rows, NOW, 'aaaa', 900)).toMatchObject({ ok: false, why: 'room' });
    expect(decideGrant(rows, NOW, 'bbbb', 900).ok).toBe(true);
    expect(decideGrant([...rows.slice(1), g(WINDOW_MS + 5)], NOW, 'aaaa', 900).ok).toBe(true);
  });
  it('capReached', () => {
    expect(capReached(0, 500)).toBe(false);
    expect(capReached(495, 500)).toBe(true);
  });
});
