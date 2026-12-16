import type { Try } from '../types';

export const TRIES: Try[] = [
  // Idea button and phone results
  {
    id: 'b90-33-idea-results',
    version: '0.90.0-beta.33',
    title: 'Idea button and phone results',
    steps: [
      'Look at the picture: a small moving pattern.',
      'In the test panel, mark this try Idea.',
      'Write a wish in the note box, for example "I would like a slower pattern".',
      'Press Send results.',
    ],
    expect: 'The GitHub page opens with your note in it, marked as an Idea, with the try title, the app version, your browser and GPU.',
    nodes: [
      { id: 'moving', type: 'noise', at: [0, 0], label: 'Moving picture', params: { scale: 380, octaves: 3, evolution: 2 } },
      { id: 'out', type: 'image-out', at: [390, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['moving>out'],
    focus: 'moving',
  },
  // Do more on phone
  {
    id: 'b90-33-do-more-phone',
    version: '0.90.0-beta.33',
    title: 'Do more on a phone',
    steps: [
      'On a phone, select the Output node.',
      'Open the Inspector and tap Do more at the top.',
      'Look right under the tabs: Add Corner Pin is the first thing there.',
    ],
    expect: 'On a phone the Settings and Do more tabs sit at the top and Do more starts right under them, with Add Corner Pin in view without scrolling.',
    nodes: [
      { id: 'moving', type: 'noise', at: [0, 0], label: 'Moving picture', params: { scale: 380, octaves: 3, evolution: 2 } },
      { id: 'out', type: 'image-out', at: [390, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['moving>out'],
    focus: 'out',
  },
];
