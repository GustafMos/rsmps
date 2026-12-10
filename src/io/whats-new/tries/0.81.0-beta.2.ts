import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b81-2-cache-while-playing',
    version: '0.81.0-beta.2',
    title: 'Fire keeps caching while the loop plays',
    steps: [
      'This project is set to Live. Click Smoke & Fire 3D and change Wind, then stop touching it.',
      'Press play and let it loop.',
      'Watch the "Caching in the background" percentage in the viewer: it keeps going up while it plays (the picture may skip a frame now and then).',
      'When it reaches 100%, Simulation in the panel switches to Use cache.',
    ],
    expect: 'The percentage keeps going up while the loop plays, even on a slower graphics card. Then Simulation switches to Use cache and the fire plays smoothly.',
    nodes: [{ id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D' }],
    wires: [],
    focus: 'fire',
    project: { workMode: 'live' },
  },
];
