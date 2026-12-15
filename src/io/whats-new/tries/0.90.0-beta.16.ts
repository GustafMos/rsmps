import type { Try, TrySpec } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-16-workspace',
    version: '0.90.0-beta.16',
    title: '3D workspace',
    steps: [
      'Double-click the 3D Scene (phone: select it and press the 3D workspace button).',
      'Tap the sphere in the list or in the picture.',
      'Drag the Move handle.',
      'Switch to Turn and drag.',
      'Press Esc to go back to the graph.',
    ],
    expect: 'The workspace opens full size with the three objects listed. The sphere moves and turns. Back in the graph the sphere\'s Position and Rotation have changed, and Undo puts it back.',
    nodes: <TrySpec[]>[
      { id: 'cam', type: 'camera', label: 'Camera', at: [0, 0], params: { rig: 'orbit', elevation: 10, distance: 6, fov: 40 } },
      { id: 'cube', type: 'object-3d', label: 'Cube', at: [340, -700], params: { shape: 'cube', posX: -1.6, objectScale: 0.8 } },
      { id: 'ball', type: 'object-3d', label: 'Sphere', at: [340, 0], params: { shape: 'sphere', posX: 0, objectScale: 0.9 } },
      { id: 'ring', type: 'object-3d', label: 'Torus', at: [340, 700], params: { shape: 'torus', posX: 1.6, objectScale: 0.8 } },
      { id: 'scene', type: 'scene-3d', label: '3D Scene', at: [700, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1040, 0], params: { enabled: false } },
    ],
    wires: [
      'cam.camera>cube.camera', 'cam.camera>ball.camera', 'cam.camera>ring.camera',
      'cube.model>scene.models', 'ball.model>scene.models', 'ring.model>scene.models',
      'scene>out',
    ],
    focus: 'scene',
  },
];
