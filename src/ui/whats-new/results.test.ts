import { describe, expect, it } from 'vitest';
import { loadResults, resultsKey, saveResults, triedCount, withComment, withResult } from './results';
import { countResults, resultsIssueUrl, ISSUE_URL_MAX } from './issue';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('results store', () => {
  it('toggles and keeps the comment', () => {
    let r = withResult({}, 'a', 'works', 1);
    expect(r.a!.result).toBe('works');
    r = withComment(r, 'a', 'hi', 2);
    r = withResult(r, 'a', 'works', 3);
    expect(r.a).toEqual({ result: null, comment: 'hi', at: 3 });
    r = withResult(r, 'a', 'broken', 4);
    expect(r.a!.result).toBe('broken');
    expect(triedCount(r, ['a', 'b'])).toBe(1);
  });
  it('round-trips per version and survives junk', () => {
    const s = mem();
    saveResults('0.80.0-beta.9', { a: { result: 'broken', comment: 'x', at: 5 } }, s);
    expect(loadResults('0.80.0-beta.9', s).a!.result).toBe('broken');
    expect(loadResults('0.80.0-beta.10', s)).toEqual({});
    s.setItem(resultsKey('v'), '[1,2');
    expect(loadResults('v', s)).toEqual({});
  });
});

describe('issue url', () => {
  const tries = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, version: '0.80.0-beta.9', title: `Try number ${i}` }));
  it('counts and titles', () => {
    let r = withResult({}, 't0', 'works');
    r = withResult(r, 't1', 'broken');
    r = withComment(r, 't1', 'it\nfroze');
    expect(countResults(tries, r)).toEqual({ works: 1, broken: 1, untried: 10 });
    const u = new URL(resultsIssueUrl('0.80.0-beta.9', tries, r, 'GPU X', 'UA X'));
    expect(u.searchParams.get('title')).toBe('Test results for 0.80.0-beta.9: 1 work, 1 broken, 10 not tried');
    expect(u.searchParams.get('labels')).toBe('beta');
    const body = u.searchParams.get('body')!;
    expect(body).toContain('✅ 1. Try number 0 (0.80.0-beta.9)');
    expect(body).toContain('❌ 2. Try number 1 (0.80.0-beta.9)\n    it froze');
    expect(body).toContain('⏳ 3.');
    expect(body.endsWith('App: RSMPS ' + body.split('App: RSMPS ')[1])).toBe(true);
    expect(body).toContain('Browser: UA X');
    expect(body).toContain('GPU: GPU X');
  });
  it('caps the length and says so', () => {
    let r = {};
    for (const t of tries) r = withComment(withResult(r, t.id, 'broken'), t.id, 'é'.repeat(3000));
    const url = resultsIssueUrl('0.80.0-beta.9', tries, r);
    expect(url.length).toBeLessThanOrEqual(ISSUE_URL_MAX);
    expect(new URL(url).searchParams.get('body')).toContain('(shortened)');
  });
  it('holds nothing but the tries, comments and footer', () => {
    const body = new URL(resultsIssueUrl('1.0.0', tries.slice(0, 1), {}, 'g', 'u')).searchParams.get('body')!;
    expect(body.split('\n')).toEqual(['⏳ 1. Try number 0 (0.80.0-beta.9)', '', '---', expect.stringMatching(/^App: RSMPS /), 'Browser: u', 'GPU: g']);
  });
});
