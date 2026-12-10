import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b14-fire-next-to-sound',
    version: '0.80.0-beta.14',
    title: 'Fire stays smooth next to sound',
    steps: [
      'Press the play button on the timeline and let the project loop once.',
      'Watch the bar under the timeline while it plays.',
      'Let it loop a second time. Nothing here uses the sound node, so it stays switched off.',
    ],
    expect: 'The bar under the timeline turns green, and the second loop of the fire plays smoothly instead of starting over and lagging.',
    nodes: [
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D' },
      { id: 'tone', type: 'oscillator', label: 'Tone (off)', off: true, at: [0, 340] },
      { id: 'levels', type: 'audio-level', label: 'Sound to Numbers', at: [300, 340] },
    ],
    wires: ['tone.audio>levels.audio'],
    focus: 'fire',
  },
  {
    id: 'b14-one-try-at-a-time',
    version: '0.80.0-beta.14',
    title: 'One try at a time',
    steps: [
      'Look at the graph: only this try is on it, with an Output at the end.',
      'Press Next in the list.',
    ],
    expect: 'The graph now shows only the next try, with its own Output, and the viewer shows that Output.',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
  },
];
