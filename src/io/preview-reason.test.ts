import { describe, expect, it } from 'vitest';
import { previewReason, type PreviewFacts } from './preview-reason';

const base: PreviewFacts = { shown: 0.25, mode: 'auto', ceiling: 0.25, memoryCap: 1, memoryLevel: null, playing: true, live: false, lean: false, pixelSize: 1 };
const why = (f: Partial<PreviewFacts>) => previewReason({ ...base, ...f });

describe('previewReason', () => {
  it('none at full size', () => {
    expect(why({ shown: 1, ceiling: 1 })).toBeNull();
    expect(why({ shown: 0.25, pixelSize: 4 })).toBeNull();
    expect(why({ shown: 0.25, playing: false })).toBeNull(); // about to be drawn again
  });
  it('viewer: as fine as the viewer can show', () => {
    expect(why({})).toBe('viewer');
    expect(why({ lean: true, mode: 1 })).toBe('viewer');
  });
  it('speed: coarser than the viewer could show', () => {
    expect(why({ shown: 0.25, ceiling: 0.5 })).toBe('speed');
    expect(why({ shown: 0.5, ceiling: 1 })).toBe('speed');
    expect(why({ shown: 0.25, ceiling: 1, live: true, playing: false })).toBe('speed');
  });
  it('memory: the cap or an out-of-memory step holds it down', () => {
    expect(why({ shown: 0.25, ceiling: 1, mode: 1, memoryCap: 0.25 })).toBe('memory');
    expect(why({ shown: 0.25, ceiling: 1, memoryLevel: 0.25 })).toBe('memory');
    expect(why({ shown: 0.25, ceiling: 1, mode: 0.25, memoryCap: 0.49 })).toBe('chosen'); // the cap is not what limits it
  });
  it('chosen: the fixed Preview quality, paused or playing', () => {
    expect(why({ shown: 0.5, mode: 0.5 })).toBe('chosen');
    expect(why({ shown: 0.5, mode: 0.5, playing: false })).toBe('chosen');
    expect(why({ shown: 0.75, mode: 0.75, deviceDefault: true })).toBe('device'); // a phone's default is not "your choice"
  });
});
