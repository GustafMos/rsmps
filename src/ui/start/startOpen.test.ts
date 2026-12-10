import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissStart, featureStore, newBlankTab, showStartAgain } from '../store/features';
import { agoText } from './StartScreen';

describe('start page latch', () => {
  beforeEach(() => showStartAgain());

  it('dismissStart latches and showStartAgain clears it', () => {
    expect(featureStore.get().startDismissed).toBe(false);
    dismissStart();
    expect(featureStore.get().startDismissed).toBe(true);
    showStartAgain();
    expect(featureStore.get().startDismissed).toBe(false);
  });

  it('a new blank tab resets the latch before the tab is made', async () => {
    dismissStart();
    const newProjectTab = vi.fn(() => {
      expect(featureStore.get().startDismissed).toBe(false);
      return Promise.resolve();
    });
    await newBlankTab({ newProjectTab });
    expect(newProjectTab).toHaveBeenCalledTimes(1);
  });
});

describe('agoText', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  it('speaks in plain words', () => {
    expect(agoText(now - 20_000, now)).toBe('Just now');
    expect(agoText(now - 5 * 60_000, now)).toBe('5 minutes ago');
    expect(agoText(now - 2 * 3600_000, now)).toBe('2 hours ago');
    expect(agoText(now - 26 * 3600_000, now)).toBe('Yesterday');
    expect(agoText(now - 4 * 86400_000, now)).toBe('4 days ago');
  });
});
