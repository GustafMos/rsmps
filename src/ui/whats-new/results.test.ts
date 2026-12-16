import { describe, expect, it } from 'vitest';
import { loadResults, resultsKey, saveResults, snapshotOf, SNAPSHOT_MAX, triedCount, withComment, withResult, withSnapshot } from './results';
import { buildBundle, bundleFileName, bundleHasProjects } from './bundle';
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
    expect(countResults(tries, r)).toEqual({ works: 1, broken: 1, idea: 0, untried: 10 });
    const u = new URL(resultsIssueUrl('0.80.0-beta.9', tries, r, 'GPU X', 'UA X'));
    expect(u.searchParams.get('title')).toBe('Test results 0.80.0-beta.9');
    expect(u.searchParams.get('template')).toBe('test-results.md');
    expect(u.searchParams.get('labels')).toBe('beta');
    const body = u.searchParams.get('body')!;
    expect(body).toContain('**✅ Works: Try number 0** (`t0`, 0.80.0-beta.9)');
    expect(body).toContain('**❌ Broken: Try number 1** (`t1`, 0.80.0-beta.9)\n> it froze');
    expect(body).not.toContain('Try number 2');
    expect(body.endsWith('App: RSMPS ' + body.split('App: RSMPS ')[1])).toBe(true);
    expect(body).toContain('Browser: UA X');
    expect(body).toContain('GPU: GPU X');
  });
  it('caps the length and says so', () => {
    let r = {};
    for (const t of tries) r = withComment(withResult(r, t.id, 'broken'), t.id, 'é'.repeat(3000));
    const url = resultsIssueUrl('0.80.0-beta.9', tries, r);
    expect(url.length).toBeLessThanOrEqual(ISSUE_URL_MAX);
    expect(new URL(url).searchParams.get('body')).toContain('(full results in the downloaded file)');
  });
  it('lists only marked tries, Ideas included, with the running app version', () => {
    let r = withComment(withResult({}, 't3', 'idea'), 't3', 'Let me pin four corners at once');
    r = withResult(r, 't5', 'works');
    expect(countResults(tries, r)).toMatchObject({ works: 1, idea: 1, broken: 0, untried: 10 });
    const body = new URL(resultsIssueUrl('0.80.0-beta.9', tries, r, 'g', 'u', undefined, '0.90.0-beta.32')).searchParams.get('body')!;
    expect(body.split('\n')[0]).toBe('Tried 0.80.0-beta.9: 0 broken, 1 idea, 1 works, 10 not tried.');
    expect(body).toContain('**💡 Idea: Try number 3** (`t3`, 0.80.0-beta.9)\n> Let me pin four corners at once');
    expect(body).toContain('Try number 5');
    expect(body).not.toContain('Try number 0');
    expect(body).not.toMatch(/What happened|Steps|Expected/);
    expect(body).toContain('App: RSMPS 0.90.0-beta.32');
    expect(body).toContain('Browser: u');
    expect(body).toContain('GPU: g');
    expect(body.indexOf('Idea')).toBeLessThan(body.indexOf('Works'));
  });
  it('keeps the file as an optional line', () => {
    const r = withResult({}, 't0', 'broken');
    const u = (f?: string) => new URL(resultsIssueUrl('v', tries, r, 'g', 'u', f)).searchParams.get('body')!;
    expect(u('f.json')).toContain('f.json');
    expect(u()).not.toContain('f.json');
  });
  it('the Idea choice toggles like the others, is counted apart and old files still load', () => {
    let r = withResult({}, 'a', 'idea', 1);
    expect(r.a!.result).toBe('idea');
    expect(triedCount(r, ['a'])).toBe(1);
    r = withResult(r, 'a', 'idea', 2);
    expect(r.a!.result).toBeNull();
    const s = mem();
    saveResults('v', withResult({}, 'a', 'idea', 1), s);
    expect(loadResults('v', s).a!.result).toBe('idea');
    s.setItem(resultsKey('old'), JSON.stringify({ a: { result: 'works', comment: 'x', at: 1 }, b: { result: 'nonsense', comment: '', at: 1 } }));
    expect(loadResults('old', s)).toEqual({ a: { result: 'works', comment: 'x', at: 1 }, b: { result: null, comment: '', at: 1 } });
  });
});

describe('test project snapshots and the results file', () => {
  const g = (single: string) => ({ name: 'p', nodes: [{ id: 'n1' }], whatsNew: { single } });
  const tries = [
    { id: 'a', version: 'v', title: 'Try A' },
    { id: 'b', version: 'v', title: 'Try B' },
    { id: 'c', version: 'v', title: 'Try C' },
  ];
  it('keeps the project of the open try when it is marked Broken, drops it on Works', () => {
    const snap = snapshotOf(g('a'), 'a');
    expect(JSON.parse(snap!.project!).nodes[0].id).toBe('n1');
    expect(snapshotOf(g('b'), 'a')).toBeNull();
    let r = withResult({}, 'a', 'broken', 1, snap);
    expect(r.a!.project).toBe(snap!.project);
    r = withComment(r, 'a', 'note', 2); // no graph given: the saved one stays
    expect(r.a!.project).toBe(snap!.project);
    r = withResult(r, 'a', 'works', 3);
    expect(r.a!.project).toBeUndefined();
  });
  it('says so when the project is too big, and refreshes only Broken tries', () => {
    const big = { ...g('a'), pad: 'x'.repeat(SNAPSHOT_MAX) };
    expect(snapshotOf(big, 'a')).toEqual({ projectNote: 'too-big' });
    expect(withSnapshot({ a: { result: 'works', comment: '', at: 1 } }, 'a', snapshotOf(g('a'), 'a'))).toEqual({ a: { result: 'works', comment: '', at: 1 } });
  });
  it('survives a round trip through storage, and slims down when storage is full', () => {
    const s = mem();
    const r = withResult({}, 'a', 'broken', 1, snapshotOf(g('a'), 'a'));
    saveResults('v', r, s);
    expect(loadResults('v', s).a!.project).toBe(r.a!.project);
    const full = { getItem: s.getItem, setItem: (k: string, v: string) => { if (v.includes('"project"')) throw new Error('quota'); s.setItem(k, v); } };
    saveResults('w', r, full);
    expect(loadResults('w', full).a).toEqual({ result: 'broken', comment: '', at: 1, projectNote: 'too-big' });
  });
  it('bundles the version, browser, gpu, marks and the project of every Broken try, and nothing else', () => {
    let r = withResult({}, 'a', 'broken', 1, snapshotOf(g('a'), 'a'));
    r = withResult(r, 'b', 'works', 2);
    r = withComment(withResult(r, 'c', 'broken', 3), 'c', 'froze', 4);
    const b = buildBundle('0.80.0-beta.14', tries, r, 'GPU X', 'UA X', g('c'));
    expect(b).toMatchObject({ kind: 'rsmps-test-results', version: '0.80.0-beta.14', browser: 'UA X', gpu: 'GPU X' });
    expect(b.tries.map((t) => t.result)).toEqual(['broken', 'works', 'broken']);
    expect((b.tries[0]!.project as { name: string }).name).toBe('p'); // the saved one
    expect(b.tries[1]!.project).toBeUndefined();
    expect((b.tries[2]!.project as { whatsNew: { single: string } }).whatsNew.single).toBe('c'); // none saved: the open graph, as it is that try's
    expect(bundleHasProjects(b)).toBe(true);
    const none = buildBundle('v', tries, withResult({}, 'a', 'broken'), 'g', 'u', g('b'));
    expect(none.tries[0]!.note).toMatch(/No test project/);
    expect(bundleHasProjects(none)).toBe(false);
    expect(bundleFileName('0.80.0-beta.14')).toBe('rsmps-0.80.0-beta.14-test-results.json');
  });
});
