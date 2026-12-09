import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b5-picture-fit',
    version: '0.80.0-beta.5',
    title: 'Picture fit for colors',
    steps: [
      'Select Color Cycle. Its colors are set to My colors, and two tall, narrow pictures fill the first two rows.',
      'Open Advanced settings and change Picture fit: Stretch, Fill, crop the rest, Fit inside, clear edges.',
    ],
    expect: 'Stretch bends the pictures to the frame. Fill keeps their shape and crops the rest. Fit inside keeps their shape and leaves the uncovered area clear, so the original shows through.',
    nodes: [
      { id: 'base', type: 'gradient', label: 'Picture to recolor', params: { colors: [[0, 0, 0], [1, 1, 1]] } },
      { id: 'dots', type: 'pattern', label: 'Dots', params: { kind: 'dots' } },
      { id: 'narrow', type: 'resize', label: 'Tall and narrow', params: { mode: 'exact', width: 200, height: 720 } },
      { id: 'cycle', type: 'color-cycle', label: 'Color Cycle', params: { look: 'custom', palette: [[1, 0.2, 0.3], [0.2, 0.5, 1]], bands: 2, hard: false } },
    ],
    wires: ['base>cycle', 'dots>narrow', 'narrow>cycle.stop1', 'narrow>cycle.stop2'],
    focus: 'cycle',
  },
];
