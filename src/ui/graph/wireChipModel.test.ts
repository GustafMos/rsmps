import { describe, expect, it, vi } from 'vitest';
import { chipFor, midpointOf, wayMenuItems } from './wireChipModel';

describe('wire chip helpers', () => {
  it('only converting wires get a chip', () => {
    expect(chipFor('image', 'image')).toBeNull();
    expect(chipFor('number', 'audio')).toBeNull();
    expect(chipFor('color', 'image')?.chip).toBe('color → layer');
    expect(chipFor('image', 'color', 'average-color')?.chip).toBe('average color');
    expect(chipFor('image', 'color', 'nope')?.way.id).toBe('picture-colors');
  });
  it('midpoint is halfway by length', () => {
    expect(midpointOf([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toEqual({ x: 10, y: 0 });
    expect(midpointOf([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toEqual({ x: 5, y: 0 });
  });
  it('menu ticks the current way; the default clears the saved choice', () => {
    const info = chipFor('image', 'color', 'average-color')!;
    const setWay = vi.fn();
    const items = wayMenuItems(info, 'e1', { x: 1, y: 2 }, { setWay, insertNode: vi.fn(), titleOf: () => undefined });
    expect(items.map((i) => i.checked)).toEqual([false, true]);
    items[0].onClick!();
    expect(setWay).toHaveBeenCalledWith('e1', undefined);
    items[1].onClick!();
    expect(setWay).toHaveBeenCalledWith('e1', 'average-color');
  });
});
