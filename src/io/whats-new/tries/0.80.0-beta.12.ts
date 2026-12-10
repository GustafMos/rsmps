import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b12-straight-wires',
    version: '0.80.0-beta.12',
    title: 'Straight wires with right-angle turns',
    steps: [
      'Open Settings (the gear in the top bar), then Appearance, and find Wires.',
      'Pick Straight, then look at the wire from Noise to Blur.',
      'Drag the Gradient node in the middle up and down.',
      'Switch back to Curved if you like, and look again.',
    ],
    expect: 'With Straight, the wire runs only in horizontal and vertical lines with sharp corners, and goes around the Gradient node. While you drag it the wire slips under it; when you let go, the wire goes around it in its new spot. Curved wires bend smoothly as before.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise', at: [0, 0] },
      { id: 'grad', type: 'gradient', label: 'Gradient (in the way)', at: [300, 0] },
      { id: 'blur', type: 'blur', label: 'Blur', at: [600, 0] },
    ],
    wires: ['noise>blur'],
    focus: 'blur',
  },
];
