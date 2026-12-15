import { describe, expect, it } from 'vitest';
import { wireWhy } from './wireWhy';

describe('wireWhy', () => {
  it('says why in plain words', () => {
    expect(wireWhy('audio', 'image')).toBe('A sound cannot go into a picture input.');
    expect(wireWhy('mask', 'audio')).toBe('A mask cannot go into a sound input.');
    expect(wireWhy('points', 'image')).toBe('Points cannot go into a picture input.');
  });
});
