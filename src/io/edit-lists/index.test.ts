import { describe, expect, it } from 'vitest';
import { EditListError, LIMITS, looksLikeEditList, readEditList } from './index';

describe('reading an edit list', () => {
  it('knows the file names', () => {
    expect(['a.EDL', 'a.xml', 'a.fcpxml', 'a.otio', 'a.mov'].map(looksLikeEditList)).toEqual([true, true, true, true, false]);
  });
  it('goes by content and says plainly what is wrong', () => {
    for (const bad of ['', 'hello', '<html></html>', '{"a":1}', '<xmeml></xmeml>', '<fcpxml/>']) {
      expect(() => readEditList(bad, 'a.edl')).toThrow(EditListError);
    }
    expect(() => readEditList('x'.repeat(LIMITS.maxChars + 1), 'a.edl')).toThrow(/too big/);
  });
  it('refuses more clips than it can hold', () => {
    const text = Array.from({ length: LIMITS.maxClips + 1 }, () => '001 aa V C 00:00:00:00 00:00:01:00 00:00:00:00 00:00:01:00').join('\n');
    expect(() => readEditList(text, 'a.edl')).toThrow(/too big/);
  });
});
