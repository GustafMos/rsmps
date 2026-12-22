/**
 * One edit written in all four formats (24 fps): city 0-4 s from 2 s, a 1 s dissolve centred on 4 s into park 4-8 s from 3 s, a gap,
 * boat 10-12 s from 1 s with stereo sound, and bird 5-7 s on a second video track. All four must give the same timeline.
 */
import { describe, expect, it } from 'vitest';
import { readEditList, type EditList } from './index';

const EDL = `TITLE: reference
FCM: NON-DROP FRAME
001  city     V     C        00:00:02:00 00:00:05:12 00:00:00:00 00:00:03:12
* FROM CLIP NAME: city.mov
002  city     V     C        00:00:05:12 00:00:05:12 00:00:03:12 00:00:03:12
002  park     V     D    024 00:00:02:12 00:00:07:00 00:00:03:12 00:00:08:00
* FROM CLIP NAME: city.mov
* TO CLIP NAME: park.mov
003  bird     V2    C        00:00:00:00 00:00:02:00 00:00:05:00 00:00:07:00
* FROM CLIP NAME: bird.mov
004  boat     AA/V  C        00:00:01:00 00:00:03:00 00:00:10:00 00:00:12:00
* FROM CLIP NAME: boat.mov
`;

const file = (id: string, name: string, audio = false) =>
  `<file id="${id}"><name>${name}</name><pathurl>file://localhost/C%3a/clips/${name}</pathurl><media><video/>${audio ? '<audio/>' : ''}</media></file>`;
const item = (id: string, name: string, start: number, end: number, inF: number, outF: number, ref: string) =>
  `<clipitem id="${id}"><name>${name}</name><start>${start}</start><end>${end}</end><in>${inF}</in><out>${outF}</out>${ref}</clipitem>`;
const FCP7 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5"><sequence><name>reference</name><rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate><media>
<video>
  <track>
    ${item('v1', 'city.mov', 0, -1, 48, 156, file('f1', 'city.mov'))}
    <transitionitem><start>84</start><end>108</end><alignment>center</alignment><effect><name>Cross Dissolve</name></effect></transitionitem>
    ${item('v2', 'park.mov', -1, 192, 60, 168, file('f2', 'park.mov'))}
    ${item('v3', 'boat.mov', 240, 288, 24, 72, file('f4', 'boat.mov', true))}
  </track>
  <track>${item('v4', 'bird.mov', 120, 168, 0, 48, file('f3', 'bird.mov'))}</track>
</video>
<audio>
  <track>${item('a1', 'boat.mov', 240, 288, 24, 72, '<file id="f4"/>')}</track>
  <track>${item('a2', 'boat.mov', 240, 288, 24, 72, '<file id="f4"/>')}</track>
</audio>
</media></sequence></xmeml>`;

const asset = (id: string, name: string, audio = false) =>
  `<asset id="${id}" name="${name}" start="0s" hasVideo="1"${audio ? ' hasAudio="1"' : ''}><media-rep kind="original-media" src="file:///clips/${name}"/></asset>`;
const FCPXML = `<fcpxml version="1.10">
<resources><format id="r0" frameDuration="1/24s"/>${asset('r1', 'city.mov')}${asset('r2', 'park.mov')}${asset('r3', 'bird.mov')}${asset('r4', 'boat.mov', true)}</resources>
<library><event><project name="reference"><sequence format="r0" tcStart="3600s"><spine>
  <asset-clip ref="r1" name="city.mov" offset="3600s" start="2s" duration="4s"/>
  <transition name="Cross Dissolve" offset="7207/2s" duration="1s"/>
  <asset-clip ref="r2" name="park.mov" offset="3604s" start="3s" duration="4s">
    <asset-clip ref="r3" name="bird.mov" lane="1" offset="4s" duration="2s"/>
  </asset-clip>
  <gap offset="3608s" duration="2s"/>
  <asset-clip ref="r4" name="boat.mov" offset="3610s" start="1s" duration="2s"/>
</spine></sequence></project></event></library>
</fcpxml>`;

const t = (s: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value: s * 24, rate: 24 });
const tr = (start: number, duration: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: t(start), duration: t(duration) });
const clip = (name: string, start: number, duration: number) => ({
  OTIO_SCHEMA: 'Clip.2',
  name,
  source_range: tr(start, duration),
  media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', target_url: `file:///clips/${name}`, available_range: tr(0, 60) } },
  active_media_reference_key: 'DEFAULT_MEDIA',
});
const gap = (duration: number) => ({ OTIO_SCHEMA: 'Gap.1', source_range: tr(0, duration) });
const track = (kind: string, children: unknown[]) => ({ OTIO_SCHEMA: 'Track.1', kind, children });
const OTIO = JSON.stringify({
  OTIO_SCHEMA: 'Timeline.1',
  name: 'reference',
  tracks: {
    OTIO_SCHEMA: 'Stack.1',
    children: [
      track('Video', [clip('city.mov', 2, 4), { OTIO_SCHEMA: 'Transition.1', transition_type: 'SMPTE_Dissolve', in_offset: t(0.5), out_offset: t(0.5) }, clip('park.mov', 3, 4), gap(2), clip('boat.mov', 1, 2)]),
      track('Video', [gap(5), clip('bird.mov', 0, 2)]),
      track('Audio', [gap(10), clip('boat.mov', 1, 2)]),
      track('Audio', [gap(10), clip('boat.mov', 1, 2)]),
    ],
  },
});

const rows = (l: EditList) => l.clips.map((c) => [c.kind, c.source, c.track, c.start, c.in, c.duration, c.speed, c.fadeIn, c.fadeOut, c.link ? 'linked' : '']);

const EXPECTED = [
  ['video', 'city.mov', 0, 0, 2, 4.5, 1, 0, 0, ''],
  ['video', 'park.mov', 0, 3.5, 2.5, 4.5, 1, 0, 0, ''],
  ['video', 'boat.mov', 0, 10, 1, 2, 1, 0, 0, 'linked'],
  ['video', 'bird.mov', 1, 5, 0, 2, 1, 0, 0, ''],
  ['audio', 'boat.mov', 0, 10, 1, 2, 1, 0, 0, 'linked'],
];

describe('the same edit in four formats', () => {
  for (const [format, text] of [['EDL', EDL], ['Final Cut Pro 7 XML', FCP7], ['FCPXML', FCPXML], ['OTIO', OTIO]] as const) {
    it(format, () => {
      const l = readEditList(text, 'reference.txt', { fps: 24 });
      expect(l.format).toBe(format);
      expect(l.title).toBe('reference');
      expect(l.fps).toBe(format === 'EDL' ? null : 24);
      expect(l.notes).toEqual([]);
      expect(rows(l)).toEqual(EXPECTED);
      expect(l.sources.map((s) => s.name).sort()).toEqual(['bird.mov', 'boat.mov', 'city.mov', 'park.mov']);
      expect(l.sources.find((s) => s.key === 'boat.mov')!.kind).toBe('video');
    });
  }
});
