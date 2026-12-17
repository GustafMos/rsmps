import type { Try, TrySpec } from '../types';

const cube = (): { nodes: TrySpec[]; wires: string[] } => ({
  nodes: [
    { id: 'cube', type: 'object-3d', at: [0, 0], label: 'Cube', params: { shape: 'cube', objectScale: 0.8 } },
    { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
  ],
  wires: ['cube>out'],
});

const picInto = (type: string, label: string): { nodes: TrySpec[]; wires: string[] } => ({
  nodes: [
    { id: 'pic', type: 'test-pattern', at: [0, 0], label: 'Your picture' },
    { id: 'node', type, at: [320, 0], label },
    { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
  ],
  wires: ['pic>node', 'node>out'],
});

export const TRIES: Try[] = [
  {
    id: 'b90-39-gizmo-move',
    version: '0.90.0-beta.39',
    title: 'Move with the arrows',
    steps: [
      'Drag the red arrow: only X moves.',
      'Drag the white ring in the middle: it moves freely.',
      'Drag the small blue dot up: the cube moves away from you.',
      'On a phone, say whether the arrows and the ring are easy to hit.',
    ],
    expect: 'Thin red, green and blue arrows and a small white ring. Nothing yellow on the picture.',
    ...cube(),
    focus: 'cube',
  },
  {
    id: 'b90-39-gizmo-rotate',
    version: '0.90.0-beta.39',
    title: 'Rotate with the rings',
    steps: ['Press Rotate.', 'Drag the green ring: only Rotate Y changes.', 'Drag the white outer ring (it rolls), then drag on the cube (free turn).'],
    expect: 'Red, green and blue rings, the half behind the cube faint. Each ring turns about its own axis only.',
    ...cube(),
    focus: 'cube',
  },
  {
    id: 'b90-39-gizmo-scale',
    version: '0.90.0-beta.39',
    title: 'Scale with the small squares',
    steps: ['Press Scale.', 'Drag one small square away from the cube.'],
    expect: 'A thin circle with four small squares; dragging outwards makes the cube larger.',
    ...cube(),
    focus: 'cube',
  },
  {
    id: 'b90-39-gizmo-stretch',
    version: '0.90.0-beta.39',
    title: 'Stretch one side of a picture',
    steps: ['Drag a square in the middle of a side.', 'Drag a corner square.', 'Drag the small round handle above the box.'],
    expect: 'A side stretches only that direction, a corner scales the whole picture, the round handle rotates it. Thin outline, small squares.',
    ...picInto('transform', 'Transform'),
    focus: 'node',
  },
  {
    id: 'b90-39-crop-on-picture',
    version: '0.90.0-beta.39',
    title: 'Crop on the picture',
    steps: [
      'Drag the corners and sides of the frame, then drag inside it to slide.',
      'Press Edit crop to see the result, and again for the frame.',
      'If you can, open the Output window and check the frame is gone there.',
    ],
    expect: 'The whole picture shows with a frame you can shape and slide; Edit crop shows just the kept part and its size.',
    ...picInto('crop', 'Crop'),
    focus: 'node',
  },
];
