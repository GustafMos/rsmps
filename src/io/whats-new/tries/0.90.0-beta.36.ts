import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-36-fill-cache-still',
    version: '0.90.0-beta.36',
    title: 'Fill cache skips a still picture',
    steps: [
      'Switch Fill cache on in the playback bar.',
      'Read the text beside it.',
      'Set Evolution per loop on the Noise to 1 and look again.',
    ],
    expect: 'With a still picture it says "Nothing moves here: it is one picture, so there is nothing to cache" and does no work. Once the Noise moves, it caches the frames as before.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise (still)', params: { evolution: 0 } },
      { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['noise>out'],
    focus: 'out',
  },
];
