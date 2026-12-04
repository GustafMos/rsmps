import { beforeEach, describe, expect, it } from 'vitest';
import { androidFlavour, hideSupportLinks, parseFlavour, resetFlavourCache } from './android';

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('android flavour', () => {
  beforeEach(() => resetFlavourCache());
  it('parses the query', () => {
    expect(parseFlavour('?app=play')).toBe('play');
    expect(parseFlavour('?x=1&app=apk')).toBe('apk');
    expect(parseFlavour('?app=other')).toBeNull();
    expect(parseFlavour('')).toBeNull();
  });
  it('is null on the plain web', () => {
    expect(androidFlavour({ search: '', store: store() })).toBeNull();
    expect(androidFlavour({ search: '', store: null })).toBeNull();
  });
  it('remembers the flavour after the query is gone', () => {
    const s = store();
    expect(androidFlavour({ search: '?app=play', store: s })).toBe('play');
    expect(androidFlavour({ search: '', store: s })).toBe('play');
  });
  it('a new query replaces the remembered one', () => {
    const s = store();
    androidFlavour({ search: '?app=play', store: s });
    expect(androidFlavour({ search: '?app=apk', store: s })).toBe('apk');
    expect(androidFlavour({ search: '', store: s })).toBe('apk');
  });
  it('ignores junk in storage and a broken storage', () => {
    const s = store();
    s.setItem('rsmps.android.flavour', 'zzz');
    expect(androidFlavour({ search: '', store: s })).toBeNull();
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(androidFlavour({ search: '?app=play', store: broken })).toBe('play');
    expect(androidFlavour({ search: '', store: broken })).toBeNull();
  });
  it('hides support links only for play (page location is empty under node)', () => {
    expect(hideSupportLinks()).toBe(false);
  });
});
