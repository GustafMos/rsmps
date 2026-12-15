import { describe, expect, it } from 'vitest';
import { paramHintText } from './paramHint';

describe('paramHintText', () => {
  it('is the hint when there are no plain words', () => expect(paramHintText({ hint: 'Does a thing.' })).toBe('Does a thing.'));
  it('ends with "Also called" when the setting has plain words', () => {
    expect(paramHintText({ hint: 'Does a thing.', aka: ['Soft edge', 'Feather'] })).toBe('Does a thing. Also called: Soft edge, Feather.');
  });
  it('works without a hint', () => expect(paramHintText({ aka: ['Soft edge'] })).toBe('Also called: Soft edge.'));
  it('is empty with neither', () => expect(paramHintText({})).toBeUndefined());
});
