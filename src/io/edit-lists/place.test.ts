import { describe, expect, it } from 'vitest';
import type { EditList, ListClip, ListSource } from './model';
import { matchFiles, placeEditList } from './place';

const clip = (p: Partial<ListClip>): ListClip => ({ kind: 'video', source: 'city.mov', track: 0, start: 0, in: 0, duration: 2, fadeIn: 0, fadeOut: 0, level: 1, speed: 1, name: 'city', ...p });
const source = (name: string, more: Partial<ListSource> = {}): ListSource => ({ key: name, name, kind: 'video', ...more });
const list = (clips: ListClip[], sources = [source('city.mov', { timecode: true })]): EditList => ({ format: 'EDL', title: 't', fps: null, clips, sources, notes: [] });
const files = (duration: number, hasAudio = true) => new Map([['city.mov', { duration, hasAudio, kind: 'video' }]]);
const ins = (l: EditList, f = files(20)) => placeEditList(l, f).clips.map((c) => c.in);

describe('placing source times', () => {
  it('leaves times that fit', () => {
    expect(ins(list([clip({ in: 0 }), clip({ in: 18.3 })]))).toEqual([0, 18.3]);
  });
  it('takes off the whole hour', () => {
    expect(ins(list([clip({ in: 3602 }), clip({ in: 3610 })]))).toEqual([2, 10]);
    // non-drop 29.97 hours are longer than 3600 s
    expect(ins(list([clip({ in: 3605.6 })], [source('city.mov', { timecode: true, hour: 3603.6 })]))[0]).toBeCloseTo(2, 6);
  });
  it('else starts at the beginning of the file and says so', () => {
    const r = placeEditList(list([clip({ in: 50000 }), clip({ in: 50003 })]), files(20));
    expect(r.clips.map((c) => c.in)).toEqual([0, 3]);
    expect(r.notes).toEqual(["city.mov: its source times do not match the file, so it starts at the file's beginning"]);
  });
  it('takes only the hour off for a missing file, and leaves known times alone', () => {
    expect(ins(list([clip({ in: 3700 })]), new Map())).toEqual([100]);
    expect(ins(list([clip({ in: 3700 })], [source('city.mov')]))).toEqual([3700]);
  });
  it('drops sound clips of a silent file', () => {
    const r = placeEditList(list([clip({}), clip({ kind: 'audio' })]), files(20, false));
    expect(r.clips).toHaveLength(1);
    expect(r.notes).toHaveLength(1);
  });
});

describe('matching files', () => {
  const media = [
    { id: '1', name: 'City.MOV', kind: 'video' },
    { id: '2', name: 'park.mp4', kind: 'video' },
    { id: '3', name: 'my_boat-ride.mov', kind: 'video' },
    { id: '4', name: 'song.wav', kind: 'audio' },
    { id: '5', name: 'twin.mov', kind: 'video' },
    { id: '6', name: 'twin.mp4', kind: 'video' },
    { id: '7', name: 'cafe\u0301.mov', kind: 'video' },
  ];
  const match = (s: ListSource) => matchFiles([s], media).get(s.key);
  it('by name, then stem, then spacing', () => {
    expect(['city.mov', 'park.mov', 'park', 'my boat ride.mov', 'caf\u00e9.mov'].map((n) => match(source(n)))).toEqual(['1', '2', '2', '3', '7']);
  });
  it('respects the kind and refuses a doubtful match', () => {
    expect(match(source('song.mov'))).toBeUndefined();
    expect(match(source('song.mov', { kind: 'audio' }))).toBe('4');
    expect(match(source('city.wav', { kind: 'audio' }))).toBe('1');
    expect(match(source('twin'))).toBeUndefined();
    expect(match(source('twin.mp4'))).toBe('6');
  });
});
