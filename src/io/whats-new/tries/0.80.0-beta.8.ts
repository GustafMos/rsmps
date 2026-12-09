import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b8-graphics-recover',
    version: '0.80.0-beta.8',
    title: 'The viewer recovers by itself',
    steps: [
      'Select the 3D Modeler node. It shows its edges and points.',
      'Tap a face, then drag the yellow arrow or press Extrude a few times. Pull faces around for a minute.',
    ],
    expect: 'The viewer keeps drawing and the handles keep working. If the graphics card ever reports an error, the picture comes back within a moment instead of staying frozen.',
    nodes: [{ id: 'model', type: 'modeler-3d', label: '3D Modeler' }],
    wires: [],
    focus: 'model',
  },
];
