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
  {
    id: 'b10-fragment-grid',
    version: '0.80.0-beta.10',
    title: 'Fragment Grid: cut a picture into tiles',
    steps: [
      'Select the Fragment Grid node.',
      'Drag Squeeze and Grid shift X and watch the word repeat in steps.',
      'Change Edges to Triangles, then turn up Rotate tiles.',
      'Set Random motion to 0.5 and Speed to 2, then press Play.',
    ],
    expect: 'The word is cut into tiles that repeat it in jagged steps. With Speed on, the tiles sway and the loop closes without a jump.',
    nodes: [
      { id: 'word', type: 'text', label: 'Text', params: { text: 'FRAG\nMENT', fontSize: 400, weight: 900, lineHeight: 1, color: [0, 0, 0, 1] } },
      { id: 'frag', type: 'fragment-grid', label: 'Fragment Grid' },
    ],
    wires: ['word>frag'],
    focus: 'frag',
  },
];
