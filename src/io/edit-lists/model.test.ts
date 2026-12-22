import { describe, expect, it } from 'vitest';
import { baseName, finish, join, newClip, Notes, type RawClip } from './model';

const c = (p: Partial<RawClip>): RawClip => newClip({ kind: 'video', source: 'city.mov', track: 0, start: 0, in: 0, duration: 2, name: 'city', ...p });
const done = (clips: RawClip[]) =>
  finish({ format: 'EDL', title: 't', fps: null, clips, sources: new Map([['city.mov', { key: 'city.mov', name: 'city.mov', kind: 'unknown' }]]), notes: new Notes() }, 25);

describe('dissolves', () => {
  it('shortens the incoming side when there is not enough source before its in point', () => {
    const a = c({ duration: 4 });
    const b = c({ start: 4, in: 0.2, duration: 4 });
    join(a, b, 3.5, 4.5);
    expect(a.duration).toBe(4.5);
    expect([b.start, b.in, b.duration]).toEqual([3.8, 0, 4.2]);
  });
  it('fades when there is one neighbour', () => {
    const a = c({ duration: 4 });
    join(a, undefined, 3, 4);
    expect([a.duration, a.fadeOut]).toEqual([4, 1]);
    const b = c({ start: 5, in: 2, duration: 2 });
    join(undefined, b, 5, 6);
    expect([b.start, b.in, b.fadeIn]).toEqual([5, 2, 1]);
  });
});

describe('finishing', () => {
  it('keeps one of a stereo pair and renumbers the tracks', () => {
    const l = done([c({ kind: 'audio', track: 2 }), c({ kind: 'audio', track: 3 }), c({ kind: 'audio', track: 5, start: 9 }), c({ track: 4 })]);
    expect(l.clips.map((x) => [x.kind, x.track])).toEqual([['video', 0], ['audio', 0], ['audio', 1]]);
  });
  it('links sound to the picture only when in sync, several sounds to one picture', () => {
    const l = done([c({ duration: 10 }), c({ kind: 'audio', duration: 3 }), c({ kind: 'audio', track: 1, start: 5, in: 5 }), c({ kind: 'audio', track: 2, start: 3, in: 1 })]);
    const [v, a, b, off] = l.clips;
    expect([a.link, b.link, off.link]).toEqual([v.link, v.link, undefined]);
    expect(v.link).toBeTruthy();
  });
  it('drops empty and impossible clips', () => {
    expect(done([c({ duration: 0 }), c({ start: 1e300 }), c({ duration: NaN }), c({ in: Infinity })]).clips).toEqual([]);
  });
});

describe('names and notes', () => {
  it('keeps only the file name', () => {
    expect(baseName('file://localhost/C%3a/a%20folder/city%20one.mov', true)).toBe('city one.mov');
    expect(baseName('C:\\shots\\park.mov')).toBe('park.mov');
    expect(baseName('file:///x/a%2F..%2Fbad%zz.mov', true)).not.toContain('/');
  });
  it('says each thing once with a count', () => {
    const n = new Notes();
    n.add('title');
    n.add('title');
    n.transition('Edge Wipe', 'a');
    n.transition('Edge Wipe', 'a');
    n.transition('Clock Wipe', 'b');
    n.transition('Cross Fade ( 0dB)', 'c');
    expect(n.lines()).toEqual(['2 titles were left out', '2 wipes came in as cross-dissolves']);
  });
});
