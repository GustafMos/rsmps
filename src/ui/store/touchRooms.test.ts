import { describe, expect, it } from 'vitest';
import type { NodeInstance } from '../../engine/types';
import { touchRoomEdits } from './touchRooms';

const wall = (id: string, session: string): NodeInstance => ({ id, type: 'screen-wall', x: 0, y: 0, params: { session } });
const touch = (id: string, room: string): NodeInstance => ({ id, type: 'screen-touch', x: 0, y: 0, params: { room } });

describe('touchRoomEdits', () => {
  it('a Screen Touch with no room listens to the only wall once it has a room', () => {
    const last = new Map<string, string>();
    expect(touchRoomEdits([wall('w', ''), touch('t', '')], last)).toEqual([]); // the wall has no room yet
    expect(touchRoomEdits([wall('w', 'r1'), touch('t', '')], last)).toEqual([{ id: 't', room: 'r1' }]);
  });
  it('never takes a choice away from a Screen Touch that has a room, and does not guess between two walls', () => {
    expect(touchRoomEdits([wall('w', 'r1'), touch('t', 'r9')], new Map())).toEqual([]);
    expect(touchRoomEdits([wall('w', 'r1'), wall('v', 'r2'), touch('t', '')], new Map())).toEqual([]);
  });
  it('follows a wall whose room was replaced', () => {
    const last = new Map<string, string>();
    touchRoomEdits([wall('w', 'r1'), wall('v', 'r2'), touch('t', 'r1'), touch('u', 'r2')], last);
    expect(touchRoomEdits([wall('w', 'r5'), wall('v', 'r2'), touch('t', 'r1'), touch('u', 'r2')], last)).toEqual([{ id: 't', room: 'r5' }]);
    expect(touchRoomEdits([wall('w', 'r5'), wall('v', 'r2'), touch('t', 'r5'), touch('u', 'r2')], last)).toEqual([]);
  });
  it('forgets walls that are gone', () => {
    const last = new Map<string, string>();
    touchRoomEdits([wall('w', 'r1')], last);
    touchRoomEdits([], last);
    expect(last.size).toBe(0);
  });
});
