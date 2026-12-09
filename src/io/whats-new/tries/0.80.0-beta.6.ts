import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b6-frame-rate-change',
    version: '0.80.0-beta.6',
    title: 'Frame rate up and back down',
    steps: [
      'Press Play. The pattern flows at the project frame rate.',
      'Open Project settings and set the frame rate to 120, then back to 24.',
    ],
    expect: 'After going back, playback is as smooth and sharp as before the change.',
    nodes: [{ id: 'flow', type: 'noise', label: 'Flowing noise', params: { scale: 160, evolution: 4 } }],
    wires: [],
    focus: 'flow',
  },
];
