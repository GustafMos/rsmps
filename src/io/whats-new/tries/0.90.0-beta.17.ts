import type { Try, TrySpec } from '../types';

const sky = [[0.55, 0.7, 0.85, 1], [0.85, 0.8, 0.7, 1]];

export const TRIES: Try[] = [
  {
    id: 'b90-17-catcher',
    version: '0.90.0-beta.17',
    title: 'Catch shadows on 3D Object',
    steps: [
      'Look at the picture: a cube sits above a floor, over a gradient that stands in for your footage.',
      'Select the Floor and switch Catch shadows off. The floor turns solid.',
      'Switch Catch shadows on again. The floor goes invisible and only the shadow stays.',
      'Select the Cube and change Position Y or Position X to move it.',
    ],
    expect: 'With Catch shadows on, you see no floor, only the cube and its soft shadow lying on the gradient. The shadow follows the cube when you move it.',
    nodes: <TrySpec[]>[
      { id: 'foot', type: 'gradient', label: 'Footage stand-in', at: [0, 0], params: { angle: 90, colors: sky } },
      { id: 'cam', type: 'camera', label: 'Camera', at: [0, 600], params: { rig: 'orbit', elevation: 30, distance: 7, fov: 40 } },
      { id: 'floor', type: 'object-3d', label: 'Floor', at: [340, 300], params: { shape: 'plane', objectScale: 6, posY: -1, rotX: 0, catcher: true } },
      { id: 'cube', type: 'object-3d', label: 'Cube', at: [340, 900], params: { shape: 'cube', objectScale: 0.8, posY: 0.2 } },
      { id: 'scene', type: 'scene-3d', label: '3D Scene', at: [700, 600], params: { lightElevation: 50, lightAzimuth: 120 } },
      { id: 'over', type: 'merge', label: 'Over the footage', at: [1040, 300] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1380, 300], params: { enabled: false } },
    ],
    wires: [
      'cam.camera>floor.camera', 'cam.camera>cube.camera',
      'floor.model>scene.models', 'cube.model>scene.models',
      'foot>over.background', 'scene>over.foreground', 'over>out',
    ],
    focus: 'over',
  },
  {
    id: 'b90-17-light-wrap',
    version: '0.90.0-beta.17',
    title: 'Light Wrap',
    steps: [
      'Look at the picture: a dark shape over a bright gradient.',
      'Select Light Wrap and raise Width. The bright light bleeds in around the edge of the shape.',
      'Change Strength to 0, then to 1.',
    ],
    expect: 'The edge of the shape glows with the colours behind it, so it looks lit by the background. At Strength 0 the shape has a plain hard edge.',
    nodes: <TrySpec[]>[
      { id: 'bg', type: 'gradient', label: 'Footage stand-in', at: [0, 0], params: { angle: 40, colors: [[1, 0.75, 0.3, 1], [0.95, 0.35, 0.5, 1]] } },
      { id: 'fg', type: 'shape', label: 'Shape', at: [0, 500], params: { kind: 'circle', width: 0.5, height: 0.5, fill: [0.08, 0.08, 0.12, 1] } },
      { id: 'wrap', type: 'light-wrap', label: 'Light Wrap', at: [360, 250], params: { width: 40, strength: 1 } },
      { id: 'out', type: 'image-out', label: 'Output', at: [720, 250], params: { enabled: false } },
    ],
    wires: ['bg>wrap.background', 'fg>wrap.foreground', 'wrap>out'],
    focus: 'wrap',
  },
  {
    id: 'b90-17-match-grain',
    version: '0.90.0-beta.17',
    title: 'Match Grain',
    steps: [
      'Look at the picture: a clean shape, with a grainy gradient wired into Footage to match.',
      'Select Match Grain and look at the shape. It has the same grain as the footage stand-in.',
      'Change Amount to 0, then to 2.',
      'Unwire the footage from Footage to match. You get plain film grain.',
    ],
    expect: 'The shape carries grain like the footage: Amount 1 matches it, 0 shows the clean shape, 2 is rougher.',
    nodes: <TrySpec[]>[
      { id: 'clean', type: 'gradient', label: 'Clean footage', at: [0, 0], params: { angle: 90, colors: [[0.35, 0.45, 0.6, 1], [0.6, 0.55, 0.45, 1]] } },
      { id: 'foot', type: 'grain', label: 'Footage stand-in', at: [340, 0], params: { amount: 0.4, animated: true } },
      { id: 'shape', type: 'shape', label: 'Shape', at: [340, 500], params: { kind: 'star', sides: 5, width: 0.6, height: 0.6, fill: [0.9, 0.5, 0.2, 1] } },
      { id: 'mg', type: 'match-grain', label: 'Match Grain', at: [700, 500], params: { amount: 1, only3d: true } },
      { id: 'out', type: 'image-out', label: 'Output', at: [1040, 500], params: { enabled: false } },
    ],
    wires: ['clean>foot', 'foot>mg.reference', 'shape>mg.image', 'mg>out'],
    focus: 'mg',
  },
  {
    id: 'b90-17-model-part',
    version: '0.90.0-beta.17',
    title: 'Model Part',
    steps: [
      'Look at the picture: six cubes in a ring, one 3D Model.',
      'Select Model Part and change Part to pick a different cube.',
      'Raise Move Y and Turn Y. Only that cube moves and turns.',
      'Double-click the 3D Scene to open the 3D workspace. The parts are listed.',
      'Press Pop out on a part, move it, then press Merge back.',
    ],
    expect: 'One cube of the ring lifts and turns on its own while the other five stay put. Merge back puts a popped-out part back in the model.',
    nodes: <TrySpec[]>[
      { id: 'path', type: 'path-3d', label: 'Ring', at: [0, 0], params: { shape: 'circle', size: 3 } },
      { id: 'obj', type: 'object-3d', label: 'Cube', at: [0, 500], params: { shape: 'cube' } },
      { id: 'ring', type: 'copies-path', label: 'Six cubes', at: [340, 250], params: { count: 6, copySize: 0.5 } },
      { id: 'part', type: 'model-part', label: 'Model Part', at: [700, 250], params: { part: 2, posY: 0.8, rotY: 45 } },
      { id: 'scene', type: 'scene-3d', label: '3D Scene', at: [1040, 250] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1380, 250], params: { enabled: false } },
    ],
    wires: [
      'path.path>ring.path', 'obj.model>ring.model', 'ring.model>part.model',
      'part.part>scene.models', 'part.rest>scene.models', 'scene>out',
    ],
    focus: 'scene',
  },
];
