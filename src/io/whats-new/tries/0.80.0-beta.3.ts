import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b3-mic-button',
    version: '0.80.0-beta.3',
    title: 'Mic button on a phone',
    steps: [
      'The Microphone starts switched off so nothing listens until you want it. Select it and press B (or tap Bypass on its header) to switch it on.',
      'Tap Mic in the bottom bar and allow the microphone.',
      'Speak.',
    ],
    expect: 'The Microphone node says "Listening" and you hear yourself.',
    where: 'phone',
    nodes: [
      { id: 'mic', type: 'microphone', label: 'Microphone', off: true },
      { id: 'sound', type: 'audio-out', label: 'Audio Output', params: { enabled: false } },
    ],
    wires: ['mic.audio>sound.audio'],
    focus: 'mic',
  },
  {
    id: 'b3-color-size-from',
    version: '0.80.0-beta.3',
    title: 'Color takes its size from a picture',
    steps: [
      'Select the Color node and open Show all inputs.',
      'Look at the Color\'s Picture output: the Noise is already wired into Size from.',
    ],
    expect: 'The Color gives a picture the same size as the noise.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise' },
      { id: 'color', type: 'color', label: 'Color', params: { color: [1, 0.4, 0.3, 1] } },
    ],
    wires: ['noise>color.size'],
    focus: 'color',
  },
  {
    id: 'b3-stack-portrait',
    version: '0.80.0-beta.3',
    title: 'Color over a tall clip',
    steps: [
      'Select the Media In node and drop a tall (portrait) picture or clip on it.',
      'Select Stack Layers and set Top size to Fit inside.',
    ],
    expect: 'The orange color covers the whole clip, not just a wide band across the middle.',
    nodes: [
      { id: 'src', type: 'media-in', label: 'Drop a tall clip here' },
      { id: 'tint', type: 'solid', label: 'Orange', params: { color: [1, 0.5, 0.2, 0.6] } },
      { id: 'move', type: 'transform', label: 'Transform' },
      { id: 'stack', type: 'stack', label: 'Stack Layers', params: { fit: 'contain' } },
    ],
    wires: ['tint>move', 'src>stack.images', 'move>stack.images'],
    focus: 'stack',
  },
];
