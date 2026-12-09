import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b4-color-stop-rows',
    version: '0.80.0-beta.4',
    title: 'Pictures in color rows',
    steps: [
      'Select the Gradient. Its first and last color rows already use a picture each.',
      'Tap + add color and drag a wire from another node onto the new row\'s dot.',
      'In the Inspector, drag a color row to a new place.',
      'Change Blend through to Hue, around the wheel or Grainy dissolve.',
    ],
    expect: 'Each row shows the name of its picture. Moving a row takes its wire along. The gradient dissolves from one picture to the next.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise', params: { colorA: [0.05, 0.1, 0.3, 1], colorB: [0.3, 0.8, 1, 1] } },
      { id: 'bricks', type: 'pattern', label: 'Bricks', params: { kind: 'bricks' } },
      { id: 'grad', type: 'gradient', label: 'Gradient', params: { colors: [[1, 1, 1], [0.8, 0.2, 0.5], [1, 1, 1]] } },
    ],
    wires: ['noise>grad.stop1', 'bricks>grad.stop3'],
    focus: 'grad',
  },
];
