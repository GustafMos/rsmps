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
  {
    id: 'b81-2-preview-full',
    version: '0.81.0-beta.2',
    title: 'Preview Full stays Full on play',
    steps: [
      'Open Settings, then Performance, and set Preview quality to Full.',
      'Press play on the timeline.',
      'Look at the pill in the corner of the viewer.',
    ],
    expect: 'The viewer says Preview 100% while it plays and does not drop to 35%. If your graphics card really runs out of memory it says so in plain words and goes back to Full when you pick a quality or press play again.',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
  },
];
