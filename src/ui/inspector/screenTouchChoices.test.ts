import { describe, expect, it } from 'vitest';
import type { NodeInstance } from '../../engine/types';
import { wallChoices } from './screenTouchChoices';

const wall = (id: string, session: string, label?: string): NodeInstance => ({ id, type: 'screen-wall', x: 0, y: 0, params: { session }, ...(label ? { label } : {}) });

describe('Screen Touch: the Screen Wall dropdown', () => {
  it('lists the walls beside the node by name, and the wired one is the value', () => {
    const c = wallChoices([wall('a', 'room1', 'Table'), wall('b', 'room2')], { wired: true, wallId: 'b', room: '' });
    expect(c.options.map((o) => o.label)).toEqual(['Table', 'Screen Wall']);
    expect(c.value).toBe('b');
    expect(c.walls).toHaveLength(2);
  });
  it('an older node follows the wall with its room', () => {
    expect(wallChoices([wall('a', 'room1'), wall('b', 'room2')], { room: 'room2' }).value).toBe('b');
  });
  it('numbers walls that share a name', () => {
    expect(wallChoices([wall('a', 'r1'), wall('b', 'r2')], { room: 'r1' }).options.map((o) => o.label)).toEqual(['Screen Wall 1', 'Screen Wall 2']);
  });
  it('asks for a pick when nothing is chosen, and says so when what it follows is not listed', () => {
    expect(wallChoices([wall('a', 'r1')], { room: '' }).options[0]).toMatchObject({ label: 'Pick a Screen Wall…', disabled: true });
    const gone = wallChoices([wall('a', 'r1')], { room: 'other' });
    expect(gone.options[0]).toMatchObject({ value: gone.value, disabled: true });
    expect(gone.options[0].label).toMatch(/not in this project/);
    const elsewhere = wallChoices([wall('a', 'r1')], { wired: true, wallId: 'outside', room: '' });
    expect(elsewhere.options[0]).toMatchObject({ value: elsewhere.value, label: 'Wired from elsewhere', disabled: true });
  });
  it('a wall without a room yet can be picked: the wire needs none', () => {
    const c = wallChoices([wall('a', '')], { room: '' });
    expect(c.options.find((o) => o.label === 'Screen Wall')).toEqual({ value: 'a', label: 'Screen Wall' });
  });
});
