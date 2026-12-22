import { describe, expect, it } from 'vitest';
import { modelerLayout } from './modelerLayout';

describe('modeler bar placement', () => {
  it('docks under the picture in small viewers and always on a phone', () => {
    expect(modelerLayout(false, 900, 700)).toBe('over');
    expect(modelerLayout(false, 440, 460)).toBe('dock');
    expect(modelerLayout(false, 320, 700)).toBe('dock');
    expect(modelerLayout(false, 386, 317)).toBe('short');
    expect(modelerLayout(true, 372, 640)).toBe('phone');
    expect(modelerLayout(true, 372, 260)).toBe('none');
  });
});
