import { describe, expect, it } from 'vitest';
import { readEditList } from './index';

const file = '<file id="f"><name>city.mov</name><duration>240</duration><rate><timebase>24</timebase></rate><pathurl>file://localhost/C%3a/a/city%20a.mov</pathurl><media><video/><audio/></media></file>';
const item = (id: string, start: number, end: number, inF: number, outF: number, more = '', ref = '<file id="f"/>') =>
  `<clipitem id="${id}"><name>c</name><start>${start}</start><end>${end}</end><in>${inF}</in><out>${outF}</out>${ref}${more}</clipitem>`;
const doc = (video: string, audio = '', extra = '') =>
  `<xmeml version="4"><project><children><sequence><name>s</name><rate><timebase>24</timebase></rate>${extra}<media><video><track>${video}</track></video><audio>${audio}</audio></media></sequence></children></project></xmeml>`;
const read = (text: string) => readEditList(text, 'a.xml');
const transition = (start: number, end: number, alignment: string) => `<transitionitem><start>${start}</start><end>${end}</end><alignment>${alignment}</alignment><effect><name>Cross Dissolve</name></effect></transitionitem>`;

describe('Final Cut Pro 7 XML', () => {
  it('works out -1 edges at fades from and to black', () => {
    const l = read(doc(transition(0, 24, 'start-black') + item('a', -1, -1, 24, 96, '', file) + transition(48, 72, 'end-black')));
    expect(l.clips[0]).toMatchObject({ start: 0, in: 1, duration: 3, fadeIn: 1, fadeOut: 1, source: 'city a.mov' });
  });
  it('reads links, disabled clips, levels, keyframes and a file defined once', () => {
    const link = '<link><linkclipref>a</linkclipref></link><link><linkclipref>b</linkclipref></link>';
    const level = (id: string, pid: string, body: string) => `<filter><effect><effectid>${id}</effectid><parameter><parameterid>${pid}</parameterid>${body}</parameter></effect></filter>`;
    const l = read(
      doc(
        item('a', 0, 48, 0, 48, link + level('opacity', 'opacity', '<value>50</value>'), file),
        `<track>${item('b', 24, 72, 100, 148, link + level('audiolevels', 'level', '<value>0.25</value>'))}</track>` +
          `<track><enabled>FALSE</enabled>${item('c', 100, 124, 0, 24, level('audiolevels', 'level', '<keyframe/>'))}</track>`,
      ),
    );
    const [v, a, b] = l.clips;
    expect([v.level, a.level, b.level, b.mute]).toEqual([0.5, 0.25, 1, true]);
    // out of sync, but the file says they belong together
    expect(a.link).toBe(v.link);
    expect(v.link).toBeTruthy();
    expect(l.notes).toEqual(['1 volume or opacity change over time was left out']);
  });
  it('reads constant speed written either way, and reverse', () => {
    const remap = (speed: number, reverse = 'FALSE') =>
      `<filter><effect><effectid>timeremap</effectid><parameter><parameterid>speed</parameterid><value>${speed}</value></parameter><parameter><parameterid>reverse</parameterid><value>${reverse}</value></parameter></effect></filter>`;
    const l = read(doc(item('a', 0, 48, 24, 120, remap(200), file) + item('b', 48, 96, 12, 60, remap(200)) + item('c', 96, 144, 24, 72, remap(100, 'TRUE')) + item('d', 144, 168, 48, 72, remap(0))));
    expect(l.clips.map((c) => [c.speed, c.in, c.duration])).toEqual([[2, 1, 2], [2, 1, 2], [-1, 9, 2], [0, 2, 1]]);
  });
  it('leaves out generators, nested sequences and markers, and says so', () => {
    const l = read(
      doc(
        `<generatoritem><name>Text</name><start>0</start><end>24</end></generatoritem><clipitem><start>24</start><end>48</end><sequence id="n"/></clipitem>${item('a', 48, 72, 0, 24, '<marker><in>1</in></marker>', file)}`,
        '',
        '<marker><name>m</name><in>5</in></marker>',
      ),
    );
    expect(l.clips.map((c) => c.start)).toEqual([2]);
    expect(l.notes.sort()).toEqual(['1 nested sequence was left out', '1 title was left out', '2 markers were left out']);
  });
  it('uses each clip its own rate for in and out', () => {
    const l = read(doc(item('a', 0, 24, 50, 75, '<rate><timebase>25</timebase></rate>', file)));
    expect([l.clips[0].in, l.clips[0].duration, l.fps]).toEqual([2, 1, 24]);
  });
  it('copes with a long chain of links and a cut off file', () => {
    const items = Array.from({ length: 5000 }, (_, i) => item(`i${i}`, i, i + 1, 0, 1, `<link><linkclipref>i${i + 1}</linkclipref></link>`, i ? '<file id="f"/>' : file)).join('');
    expect(read(doc(items)).clips).toHaveLength(5000);
    expect(() => read(doc(items).slice(0, 500))).toThrow(/damaged|cut off/);
  });
});
