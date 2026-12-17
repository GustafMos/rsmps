import { describe, expect, it } from 'vitest';
import type { NodeInstance } from '../../engine/types';
import { wallChoices } from './screenTouchChoices';

const wall = (id: string, session: string, label?: string): NodeInstance => ({ id, type: 'screen-wall', x: 0, y: 0, params: { session }, ...(label ? { label } : {}) });

describe('Screen Touch: the Screen Wall dropdown', () => {
  it('lists the walls of the project by name, and the chosen one is the value', () => {
    const c = wallChoices([wall('a', 'room1', 'Table'), wall('b', 'room2')], 'room2');
    expect(c.options.map((o) => o.label)).toEqual(['Table', 'Screen Wall']);
    expect(c.value).toBe('room2');
    expect(c.walls).toHaveLength(2);
  });
  it('numbers walls that share a name', () => {
    expect(wallChoices([wall('a', 'r1'), wall('b', 'r2')], 'r1').options.map((o) => o.label)).toEqual(['Screen Wall 1', 'Screen Wall 2']);
  });
  it('asks for a pick when nothing is chosen, and says so when the room belongs to no wall here', () => {
    expect(wallChoices([wall('a', 'r1')], '').options[0]).toMatchObject({ label: 'Pick a Screen Wall…', disabled: true });
    const gone = wallChoices([wall('a', 'r1')], 'other');
    expect(gone.options[0]).toMatchObject({ value: 'other', disabled: true });
    expect(gone.options[0].label).toMatch(/not in this project/);
  });
  it('a wall without a room yet cannot be picked', () => {
    const c = wallChoices([wall('a', '')], '');
    expect(c.options.find((o) => o.label.includes('Screen Wall'))).toMatchObject({ disabled: true });
    expect(c.walls).toHaveLength(0);
  });
});
