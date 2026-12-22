import { describe, expect, it } from 'vitest';
import { rational } from './fcpxml';
import { readEditList } from './index';

const doc = (spine: string) => `<fcpxml version="1.11"><resources>
<format id="r0" frameDuration="1001/30000s"/>
<asset id="a" name="city" src="file:///m/city.mov" start="100s" hasVideo="1" hasAudio="1"/>
<asset id="b" name="song" src="file:///m/song.wav" hasAudio="1"/>
<asset id="c" name="park" src="file:///m/park.mov" hasVideo="1"/>
</resources><project name="p"><sequence format="r0"><spine>${spine}</spine></sequence></project></fcpxml>`;
const read = (spine: string) => readEditList(doc(spine), 'a.fcpxml');
const rows = (l: ReturnType<typeof read>) => l.clips.map((c) => [c.kind, c.source, c.track, c.start, c.in, c.duration]);

describe('FCPXML', () => {
  it('reads rational times', () => {
    expect([rational('1001/30000s'), rational('5s'), rational('0s')]).toEqual([1001 / 30000, 5, 0]);
    expect(rational('1/0s')).toBeNaN();
  });
  it('places connected clips in the parent own time, on lanes above and below', () => {
    const l = read(`<gap offset="0s" duration="10s"/>
<asset-clip ref="a" offset="10s" start="105s" duration="4s">
  <asset-clip ref="c" lane="2" offset="106s" duration="2s"/>
  <asset-clip ref="c" lane="-1" offset="105s" duration="1s"/>
  <asset-clip ref="b" lane="-1" offset="107s" duration="1s"/>
</asset-clip>`);
    expect(rows(l)).toEqual([
      ['video', 'park.mov', 0, 10, 0, 1],
      ['video', 'city.mov', 1, 10, 5, 4],
      ['video', 'park.mov', 2, 11, 0, 2],
      ['audio', 'city.mov', 0, 10, 5, 4],
      ['audio', 'song.wav', 1, 12, 0, 1],
    ]);
    expect(l.clips[1].link).toBe(l.clips[3].link);
    expect(l.fps).toBeCloseTo(29.97, 2);
  });
  it('follows implied offsets, clip contents, secondary spines, auditions and srcEnable', () => {
    const l = read(`<asset-clip ref="a" srcEnable="video" start="100s" duration="2s"/>
<clip name="box" duration="3s" start="1s">
  <video ref="c" offset="0s" duration="10s"><audio ref="b" lane="-1" offset="0s" duration="10s"/></video>
  <spine lane="1" offset="2s"><asset-clip ref="c" offset="0s" duration="1s"/><asset-clip ref="c" offset="1s" duration="1s"/></spine>
</clip>
<audition><asset-clip ref="c" duration="1s"/><asset-clip ref="a" duration="9s"/></audition>`);
    expect(rows(l)).toEqual([
      ['video', 'city.mov', 0, 0, 0, 2],
      ['video', 'park.mov', 0, 2, 1, 3],
      ['video', 'park.mov', 0, 5, 0, 1],
      ['video', 'park.mov', 1, 3, 0, 1],
      ['video', 'park.mov', 1, 4, 0, 1],
      ['audio', 'song.wav', 0, 2, 1, 3],
    ]);
  });
  it('reads levels, speed, disabled and fades at a gap', () => {
    const l = read(`<asset-clip ref="a" start="100s" duration="2s" enabled="0"><adjust-volume amount="-6dB"/><adjust-blend amount="0.5"/></asset-clip>
<asset-clip ref="c" duration="2s" start="0s"><timeMap><timept time="0s" value="0s"/><timept time="10s" value="20s"/></timeMap></asset-clip>
<gap duration="1s"/>
<transition name="Cross Dissolve" duration="1s"/>
<asset-clip ref="c" duration="2s" start="3s"><timeMap><timept time="0s" value="0s"/><timept time="1s" value="1s"/><timept time="2s" value="4s"/></timeMap></asset-clip>`);
    const [v1, v2, v3, a1] = l.clips;
    expect([v1.level, v1.mute, a1.mute]).toEqual([0.5, true, true]);
    expect(a1.level).toBeCloseTo(0.501, 3);
    expect([v2.speed, v3.speed, v3.start, v3.fadeIn]).toEqual([2, 1, 4.5, 1]);
    expect(l.notes).toEqual(['1 changing speed did not come across; that clip plays at normal speed']);
  });
  it('leaves out titles, compounds and multicams with a count, keeping the rest in place', () => {
    const l = read(`<title offset="0s" duration="1s"/><title duration="1s"/><ref-clip ref="x" duration="1s"/><mc-clip ref="y" duration="1s"/>
<asset-clip ref="c" duration="1s"><marker start="0s" value="m"/></asset-clip>`);
    expect(l.clips.map((c) => c.start)).toEqual([4]);
    expect(l.notes.sort()).toEqual(['1 compound clip was left out', '1 marker was left out', '1 multicam clip was left out', '2 titles were left out']);
  });
  it('survives very deep nesting and huge numbers', () => {
    expect(() => read('<clip duration="1s">'.repeat(500) + '</clip>'.repeat(500))).toThrow(/too big/);
    expect(() => read(`<asset-clip ref="c" offset="${'9'.repeat(400)}s" duration="1e999s"/>`)).toThrow();
  });
});
