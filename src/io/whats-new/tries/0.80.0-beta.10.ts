import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b10-walk-phone',
    version: '0.80.0-beta.10',
    title: 'Walk Controls on a phone',
    steps: [
      'Phone only: skip this on a computer. Select the Walk Controls node.',
      'In the settings, press Walking: start.',
      'Use the joystick to move and drag the picture to look.',
      'Tap the x on the Walking chip to stop.',
    ],
    expect: 'The picture opens full size with the joystick in the corner, and nothing covers it. After you stop, the spot you walked to is kept.',
    nodes: [
      { id: 'walk', type: 'walk-controls', label: 'Walk Controls' },
      { id: 'obj', type: 'object-3d', label: '3D Object' },
    ],
    wires: ['walk.camera>obj.camera'],
    focus: 'walk',
  },
];
