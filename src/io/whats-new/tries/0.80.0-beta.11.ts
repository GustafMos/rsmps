import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b11-image-to-3d-model',
    version: '0.80.0-beta.11',
    title: 'Image to 3D in a 3D Scene',
    steps: [
      'Look at the 3D Scene node: the orange star (Image to 3D) and the blue ball (3D Object) stand in one picture.',
      'Select the Image to 3D node and drag Rotate Y. The star turns inside the scene.',
      'Drag Thickness (in the settings) up and down: the star gets thicker and thinner.',
      'Add a new Image to 3D from the node menu, wire any picture into it and press Put in a 3D Scene in its settings.',
    ],
    expect: 'The star and the ball are in one scene and hide behind each other correctly. The star keeps its picture on the front and back with colored walls. Put in a 3D Scene adds the scene and wires the star in for you.',
    nodes: [
      { id: 'star', type: 'shape', params: { kind: 'star', sides: 5, width: 0.8, height: 0.8 }, label: 'Picture' },
      { id: 'pic3d', type: 'image-to-3d', params: { depth: 0.4, rotX: 10, rotY: 30 }, label: 'Image to 3D' },
      { id: 'ball', type: 'object-3d', params: { shape: 'sphere', posX: 1.6, posY: -0.3, objectScale: 0.5, colorMode: 'override', baseColor: [0.25, 0.5, 1, 1] }, label: '3D Object' },
      { id: 'scene', type: 'scene-3d', label: '3D Scene' },
    ],
    wires: ['star>pic3d', 'pic3d.model>scene.models', 'ball.model>scene.models'],
    focus: 'scene',
  },
];
