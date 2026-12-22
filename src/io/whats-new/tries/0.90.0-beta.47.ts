import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-47-cover-kit',
    version: '0.90.0-beta.47',
    title: 'Make an album cover kit in one step',
    steps: [
      'Right-click Cover (on a phone, long-press), Set up in one step, Make a cover kit.',
      'Press Export (2) and save the zip.',
      'Select Web page and press Export website.',
    ],
    expect: 'The first zip holds a 3000 x 3000 cover picture and a square 6 second loop video. The second zip is a web page with the moving cover on it.',
    nodes: [{ id: 'cover', type: 'noise', label: 'Cover', params: { evolution: 1.5 } }],
    wires: [],
    focus: 'cover',
  },
];
