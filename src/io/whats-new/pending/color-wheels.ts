import type { Try } from '../types';

/**
 * Waiting for the next beta: the 0.9 release thread moves this into tries/<version>.ts and sets the real version.
 * Until then it is not in ALL_TRIES (pending/color-wheels.test.ts builds it on its own).
 */
export const COLOR_WHEELS_TRY: Try = {
  id: 'b-color-wheels',
  version: '0.81.0-beta.2',
  title: 'Color wheels you drag with a finger',
  steps: [
    'Select Color Wheels. Four wheels appear in the panel: Shadows, Midtones, Highlights and Everything.',
    'In Shadows, press anywhere on the wheel and drag toward blue: the dark side of the picture turns blue.',
    'In Highlights, drag toward orange: the bright side warms up. The dot moves with your finger, it does not jump under it.',
    'Drag the Brightness bar under a wheel to make that part darker or brighter.',
    'Double-tap a wheel to put its dot back in the middle, or press Reset all wheels.',
  ],
  expect: 'The picture changes while you drag. Each wheel tints only its part of the picture, and one Undo takes back a whole drag.',
  nodes: [
    { id: 'grad', type: 'gradient', label: 'Dark to bright', params: { kind: 'linear', angle: 0, colors: [[0.05, 0.05, 0.05], [0.55, 0.55, 0.55], [0.95, 0.95, 0.95]] } },
    { id: 'wheels', type: 'color-wheels', label: 'Color Wheels' },
  ],
  wires: ['grad>wheels'],
  focus: 'wheels',
};
