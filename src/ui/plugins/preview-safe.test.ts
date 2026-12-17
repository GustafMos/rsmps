import { describe, expect, it, vi } from 'vitest';
import { feedCanvasSafe, noGpu, startFeedSafe } from './preview-safe';

describe('Preview fails soft', () => {
  it('reports no GPU and does not start the feed', () => {
    const start = vi.fn();
    expect(noGpu({})).toBe(true);
    expect(startFeedSafe(start, {})).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });
  it('starts the feed when there is a GPU', () => {
    const start = vi.fn();
    expect(startFeedSafe(start, { gpu: {} })).toBe(true);
    expect(start).toHaveBeenCalledOnce();
  });
  it('swallows a throwing feed', () => {
    expect(startFeedSafe(() => { throw new Error('no adapter'); }, { gpu: {} })).toBe(false);
    expect(feedCanvasSafe(() => { throw new Error('x'); })).toBeNull();
    expect(feedCanvasSafe(() => 5)).toBe(5);
  });
});
