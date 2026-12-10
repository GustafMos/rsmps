import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'r-scene-moving-picture-order',
    version: '0.80.1',
    title: 'Moving pictures in 3D play in order',
    steps: [
      'Press Play and let the loop run twice, so the green saved-frames bar fills.',
      'Watch the turning gradient on the Image to 3D card inside the 3D Scene.',
      'Drag the play head back and forth over the timeline.',
    ],
    expect: 'The gradient keeps turning smoothly on every loop and follows the play head. It never jumps back and forth or freezes on one frame.',
    nodes: [
      { id: 'grad', type: 'gradient', params: { animate: 'rotate', cycles: 1 }, label: 'Turning gradient' },
      { id: 'pic3d', type: 'image-to-3d', params: { depth: 0.2, rotY: 25 }, label: 'Image to 3D' },
      { id: 'scene', type: 'scene-3d', label: '3D Scene' },
    ],
    wires: ['grad>pic3d', 'pic3d.model>scene.models'],
    focus: 'scene',
  },
];
