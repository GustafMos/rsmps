import { describe, expect, it } from 'vitest';
import { readEditList } from './index';

const read = (text: string, fps = 25) => readEditList(text, 'cut.edl', { fps });
const rows = (l: ReturnType<typeof read>) => l.clips.map((c) => [c.kind, c.track, c.start, c.in, c.duration]);

describe('EDL', () => {
  it('reads CRLF, tabs, a BOM, long odd reel names and junk', () => {
    const l = read('\uFEFFTITLE: odd\r\n\r\nrubbish\r\n001\tA008_C012 (x)\tV\tC\t10:00:00:00 10:00:02:00 01:00:05:00 01:00:07:00   junk\r\n');
    expect(l.title).toBe('odd');
    expect(rows(l)).toEqual([['video', 0, 5, 36000, 2]]);
    expect(l.sources[0]).toMatchObject({ name: 'A008_C012 (x)', reel: 'A008_C012 (x)', timecode: true, hour: 3600 });
  });
  it('starts at the first event when it is not near a whole hour', () => {
    expect(read('001 AX V C 00:00:00:00 00:00:01:00 10:30:00:00 10:30:01:00').clips[0].start).toBe(0);
  });
  it('keeps a gap of up to 10 s after a whole hour, not more', () => {
    const at = (tc: string) => read(`001 AX V C 00:00:00:00 00:00:01:00 ${tc} 10:59:00:00`).clips[0].start;
    expect(at('01:00:10:00')).toBe(10);
    expect(at('01:00:30:00')).toBe(0);
  });
  it('names sources by file, then clip name, then reel', () => {
    const l = read(`001 AX V C 00:00:00:00 00:00:01:00 00:00:00:00 00:00:01:00
* FROM CLIP NAME: Shot one
* SOURCE FILE: city.mov
002 AX V C 00:00:00:00 00:00:01:00 00:00:01:00 00:00:02:00
* FROM CLIP NAME: park.mov
003 tape7 V C 00:00:00:00 00:00:01:00 00:00:02:00 00:00:03:00
>>> SOURCE tape7 boat.mov
004 tape7 V C 00:00:01:00 00:00:02:00 00:00:03:00 00:00:04:00
005 AX V C 00:00:00:00 00:00:01:00 00:00:04:00 00:00:05:00
`);
    expect(l.clips.map((c) => [c.source, c.name])).toEqual([['city.mov', 'Shot one'], ['park.mov', 'park.mov'], ['boat.mov', 'boat.mov'], ['boat.mov', 'boat.mov'], ['ax', 'AX']]);
  });
  it('reads every track form and AUD lines', () => {
    const l = read(`001 a B C 00:00:00:00 00:00:01:00 00:00:00:00 00:00:01:00
002 b V C 00:00:00:00 00:00:01:00 00:00:01:00 00:00:02:00
AUD 3 4
003 c A2 C 00:00:00:00 00:00:01:00 00:00:02:00 00:00:03:00
004 d NONE C 00:00:00:00 00:00:01:00 00:00:03:00 00:00:04:00`);
    expect(l.clips.map((c) => [c.kind, c.source, c.track])).toEqual([['video', 'a', 0], ['video', 'b', 0], ['audio', 'a', 0], ['audio', 'c', 1], ['audio', 'b', 2]]);
  });
  it('turns black into fades and keys into cuts on track 2', () => {
    const l = read(`001 BL V C 00:00:00:00 00:00:00:00 00:00:00:00 00:00:00:00
001 aa V D 025 00:00:05:00 00:00:08:00 00:00:00:00 00:00:03:00
002 aa V C 00:00:08:00 00:00:08:00 00:00:03:00 00:00:03:00
002 BL V W001 025 00:00:00:00 00:00:02:00 00:00:03:00 00:00:05:00
003 bb V K 00:00:00:00 00:00:01:00 00:00:05:00 00:00:06:00`);
    expect(l.clips.map((c) => [c.source, c.track, c.duration, c.fadeIn, c.fadeOut])).toEqual([['aa', 0, 4, 1, 1], ['bb', 1, 1, 0, 0]]);
    expect(l.notes).toEqual(['1 wipe came in as a cross-dissolve', '1 key effect came in as a plain cut on the second video track']);
  });
  it('reads speed from M2 and from the source length', () => {
    const l = read(`001 aa V C 00:00:10:00 00:00:12:00 00:00:00:00 00:00:04:00
M2   aa       012.5                00:00:10:00
002 bb V C 00:00:10:00 00:00:11:00 00:00:04:00 00:00:06:00
M2 bb -025.0 00:00:10:00
003 cc V C 00:00:10:00 00:00:14:00 00:00:06:00 00:00:08:00
004 dd V C 00:00:10:00 00:00:10:01 00:00:08:00 00:00:10:00`);
    expect(l.clips.map((c) => [c.speed, c.in, c.duration])).toEqual([[0.5, 10, 4], [-1, 10, 2], [2, 10, 2], [0, 10, 2]]);
  });
  it('follows FCM drop frame changes', () => {
    const l = read(`FCM: DROP FRAME
001 aa V C 00:01:00:02 00:01:01:02 00:00:00:00 00:00:01:00
FCM: NON-DROP FRAME
002 bb V C 00:01:00:00 00:01:01:00 00:00:01:00 00:00:02:00`, 29.97);
    expect(l.fps).toBeNull();
    expect(l.clips[0].in).toBeCloseTo((1800 * 1001) / 30000, 5);
    expect(l.clips[1].in).toBeCloseTo((1800 * 1001) / 30000, 5);
  });
  it('stays quick on lines made to slow it down', () => {
    const t0 = Date.now();
    const bad = `001 x${' '.repeat(1900)}q\n`.repeat(2000);
    expect(() => read(bad)).toThrow();
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
