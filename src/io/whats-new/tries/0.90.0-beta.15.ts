import type { Try, TrySpec } from '../types';

const out = (x: number, y = 0): TrySpec => ({ id: 'out', type: 'image-out', label: 'Output', at: [x, y], params: { enabled: false } });

export const TRIES: Try[] = [
  {
    id: 'b90-15-stamp',
    version: '0.90.0-beta.15',
    title: 'Stamp into Terrain',
    steps: [
      'Look at the Output: a rock is pressed into flat land.',
      'On Stamp into Terrain, change Join from Raise to Carve.',
      'Drag Position X to slide the stamp sideways.',
      'Raise Edge blend to melt it into the land.',
    ],
    expect: 'The rock turns into a dent when carved, moves with Position X, and its edge gets softer with Edge blend.',
    nodes: <TrySpec[]>[
      { id: 'stamp', type: 'terrain-stamp', label: 'Stamp into Terrain', at: [0, 0] },
      { id: 'land', type: 'terrain-3d', label: 'Terrain 3D', at: [340, 0] },
      out(680),
    ],
    wires: ['stamp.terrain>land.terrain', 'land>out'],
    focus: 'stamp',
  },
  {
    id: 'b90-15-stamp-model',
    version: '0.90.0-beta.15',
    title: 'Stamp your own model into hills',
    steps: [
      'Look at the Output: a cube is pressed into rolling hills, then weathered by Erosion.',
      'On 3D Object, change the shape.',
      'On Stamp into Terrain, change Size.',
    ],
    expect: 'The land shows the new shape pressed into the hills, bigger or smaller with Size.',
    nodes: <TrySpec[]>[
      { id: 'obj', type: 'object-3d', label: '3D Object', at: [0, 0], params: { shape: 'cube' } },
      { id: 'hills', type: 'terrain-hills', label: 'Hills', at: [0, 420] },
      { id: 'stamp', type: 'terrain-stamp', label: 'Stamp into Terrain', at: [340, 0] },
      { id: 'rain', type: 'terrain-erosion', label: 'Erosion', at: [680, 0] },
      { id: 'land', type: 'terrain-3d', label: 'Terrain 3D', at: [1020, 0] },
      out(1360),
    ],
    wires: ['obj.model>stamp.model', 'hills.terrain>stamp.terrain', 'stamp.terrain>rain.terrain', 'rain.terrain>land.terrain', 'land>out'],
    focus: 'stamp',
  },
];
