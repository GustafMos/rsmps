import { describe, expect, it } from 'vitest';
import { inputSocketType } from './wireTypes';

describe('inputSocketType', () => {
  const def = { inputs: { src: { type: 'image' } }, outputs: {}, params: { tint: { type: 'color' }, amt: { type: 'number' }, label: { type: 'text' } } } as never;
  it('reads real inputs, then param sockets', () => {
    expect(inputSocketType(def, 'src')).toBe('image');
    expect(inputSocketType(def, 'tint')).toBe('color');
    expect(inputSocketType(def, 'amt')).toBe('number');
    expect(inputSocketType(def, 'label')).toBeNull();
    expect(inputSocketType(undefined, 'x')).toBeNull();
  });
});
