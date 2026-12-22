import type { Try } from '../types';

const clip = (id: string, source: number, start: number, name: string) => ({ id, kind: 'video', source, track: 0, start, in: 0, duration: 2.75, fadeIn: 0, fadeOut: 0, level: 1, name });

export const TRIES: Try[] = [
  {
    id: 'b90-44-drop-on-timeline',
    version: '0.90.0-beta.44',
    title: 'Drop files on the Media Timeline',
    where: 'computer',
    steps: [
      'Select Media Timeline and press Open editor.',
      'Drag a video from your computer onto the V1 track, to the right of the clip. A thin line shows where it will land.',
      'Drag a picture from your computer onto the Media Timeline node on the graph. It is added at the end.',
      'Press Undo once: the last drop is gone, with its node and wire.',
    ],
    expect: 'Each file becomes a clip with its own node wired into the timeline. A video with sound also shows one sound clip below on A1.',
    nodes: [
      { id: 'a', type: 'gradient', label: 'Picture one' },
      { id: 'tl', type: 'media-timeline', label: 'Media Timeline', params: { edit: { clips: [clip('c0', 0, 0, 'Gradient')] } } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['a>tl.clips', 'tl>out'],
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
  {
    id: 'b90-44-fit-to-loop',
    version: '0.90.0-beta.44',
    title: 'Fit an edit to the loop',
    steps: [
      'Select Media Timeline and press Open editor. A faint line marks every 2 seconds: the loop.',
      'Press Fit to loop (on a phone it is in the "..." menu). The length reads 3 loops.',
      'Drag the right edge of the second clip further right. It snaps to the loop lines, and the length follows in whole loops.',
    ],
    expect: 'The project is always a whole number of loops long, and the editor shows how many.',
    nodes: [
      { id: 'a', type: 'gradient', label: 'Picture one' },
      { id: 'b', type: 'noise', label: 'Picture two' },
      { id: 'tl', type: 'media-timeline', label: 'Media Timeline', params: { edit: { clips: [clip('c0', 0, 0, 'Gradient'), clip('c1', 1, 2.75, 'Noise')] } } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['a>tl.clips', 'b>tl.clips', 'tl>out'],
    focus: 'tl',
    project: { loopLength: 2, duration: 6, loop: true },
  },
  {
    id: 'b90-44-sound-crossfade',
    version: '0.90.0-beta.44',
    title: 'Sound crossfades in a transition',
    steps: [
      'Select Media Timeline and press Open editor.',
      'Press Add clip, then Import from device..., pick a video with sound and tap it in the list. Do the same with a second one.',
      'Press the + on the cut between the two videos and pick Add transition.',
      'Drag the right edge of the block to make it longer.',
      'Press play from a little before the transition and listen.',
    ],
    expect: 'Across the transition the first sound fades out while the second fades in, with no click or jump.',
    nodes: [
      { id: 'tl', type: 'media-timeline', label: 'Media Timeline', params: { setsLength: true } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
      { id: 'spk', type: 'audio-out', label: 'Audio Output', params: { enabled: false } },
    ],
    wires: ['tl>out', 'tl.audio>spk.audio'],
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
  {
    id: 'b90-44-transition-template',
    version: '0.90.0-beta.44',
    title: 'Template with a transition built in',
    steps: [
      'Open File, then New from template… (on a phone: More, then New from template…).',
      'In the Video tab, pick Cut with a custom transition.',
      'Press play and watch across the cut at 3 seconds.',
    ],
    expect: 'Two clips on a Media Timeline, and a growing circle opens from the first picture into the second.',
    nodes: [],
    wires: [],
  },
];
