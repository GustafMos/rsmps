import { describe, expect, it } from 'vitest';
import { readEditList } from './index';

const t = (value: number, rate = 24) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate });
const range = (start: number, duration: number, rate = 24) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: t(start, rate), duration: t(duration, rate) });
const ref = (schema: string, more: object = {}) => ({ OTIO_SCHEMA: schema, ...more });
const clip = (more: object) => ({ OTIO_SCHEMA: 'Clip.1', name: '', source_range: range(0, 24), media_reference: ref('ExternalReference.1', { target_url: 'city.mov' }), ...more });
const doc = (children: unknown[], track: object = {}) =>
  JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', tracks: { OTIO_SCHEMA: 'Stack.1', children: [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children, ...track }] } });
const read = (text: string) => readEditList(text, 'a.otio');

describe('OTIO', () => {
  it('uses source times as timecodes when the file range is unknown, and mixes rates', () => {
    const l = read(doc([clip({ source_range: range(86400, 24) }), clip({ source_range: range(50, 50, 25) })]));
    expect(l.clips.map((c) => [c.start, c.in, c.duration])).toEqual([[0, 3600, 1], [1, 2, 2]]);
    expect(l.sources[0].timecode).toBe(true);
    expect(l.fps).toBe(24);
  });
  it('takes the file range when there is no source range', () => {
    const l = read(doc([clip({ source_range: null, media_reference: ref('MissingReference.1', { available_range: range(48, 72) }), name: 'park.mov' })]));
    expect(l.clips[0]).toMatchObject({ in: 0, duration: 3, source: 'park.mov' });
    expect(l.sources[0].timecode).toBeUndefined();
  });
  it('reads speed, freeze, disabled items and the track own range', () => {
    const l = read(
      doc([clip({ effects: [ref('LinearTimeWarp.1', { time_scalar: 2 })] }), clip({ effects: [ref('FreezeFrame.1')], enabled: false }), clip({})], { source_range: range(12, 48) }),
    );
    expect(l.clips.map((c) => [c.start, c.in, c.duration, c.speed, c.mute])).toEqual([[0, 1, 0.5, 2, undefined], [0.5, 0, 1, 0, true], [1.5, 0, 0.5, 1, undefined]]);
  });
  it('leaves out pictures it cannot read and fades at a lone transition', () => {
    const l = read(
      doc([
        clip({ media_reference: ref('GeneratorReference.1') }),
        clip({ media_reference: ref('ImageSequenceReference.1') }),
        { OTIO_SCHEMA: 'Transition.1', transition_type: 'Custom_Transition', name: 'Iris Wipe', in_offset: t(12), out_offset: t(0) },
        { OTIO_SCHEMA: 'Gap.1', source_range: range(0, 24) },
        clip({}),
        { OTIO_SCHEMA: 'Transition.1', transition_type: 'SMPTE_Dissolve', in_offset: t(24), out_offset: t(0) },
      ]),
    );
    expect(l.clips.map((c) => [c.start, c.fadeIn, c.fadeOut])).toEqual([[3, 0, 1]]);
    expect(l.notes.sort()).toEqual(['1 generated picture was left out', '1 image sequence was left out', '1 wipe came in as a cross-dissolve']);
  });
  it('gives a plain error for NaN, truncation and deep nesting', () => {
    expect(() => read('{"OTIO_SCHEMA": "Timeline.1", "x": NaN}')).toThrow(/damaged/);
    expect(() => read(doc([clip({})]).slice(0, 90))).toThrow(/damaged/);
    expect(() => read(`{"OTIO_SCHEMA":"Timeline.1","x":${'['.repeat(100000)}`)).toThrow(/too big/);
    expect(() => read('{"OTIO_SCHEMA":"Track.1"}')).toThrow(/no timeline/);
  });
});
