import { describe, expect, it } from 'vitest';
import type { NodeInstance } from '../../engine/types';
import { touchRoomEdits } from './touchRooms';

const wall = (id: string, session: string): NodeInstance => ({ id, type: 'screen-wall', x: 0, y: 0, params: { session } });
const touch = (id: string, room: string): NodeInstance => ({ id, type: 'screen-touch', x: 0, y: 0, params: { room } });

describe('touchRoomEdits', () => {
  it('never gives a room to a Screen Touch that has none (it is wired, or says so), and never takes one away', () => {
    const last = new Map<string, string>();
    expect(touchRoomEdits([wall('w', ''), touch('t', '')], last)).toEqual([]);
    expect(touchRoomEdits([wall('w', 'r1'), touch('t', '')], last)).toEqual([]);
    expect(touchRoomEdits([wall('w', 'r1'), touch('t', 'r9')], new Map())).toEqual([]);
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
