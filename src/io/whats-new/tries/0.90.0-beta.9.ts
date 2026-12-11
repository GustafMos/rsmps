import type { Try } from '../types';
import { TRIES as BETA7 } from './0.90.0-beta.7';

/** The sand and water graph of the beta.7 try, reused to show catching up. */
const SAND_WATER = BETA7.find((t) => t.id === 'b90-7-liquid-surface')!;

const SCENE = {
  nodes: [
    { id: 'sky', type: 'gradient', label: 'Sky', params: { angle: 90 } },
    { id: 'ball', type: 'object-3d', label: 'Ball', params: { shape: 'sphere', objectScale: 1.2, posX: -0.9, posY: 0.1, baseColor: [0.9, 0.5, 0.3, 1] } },
    { id: 'box', type: 'object-3d', label: 'Box', params: { shape: 'cube', objectScale: 0.8, posX: 1.1, posY: -0.2, rotX: 20, rotY: 30, baseColor: [0.4, 0.6, 0.9, 1] } },
    { id: 'cam', type: 'camera', label: 'Camera', params: { rig: 'orbit', elevation: 10, distance: 6, fov: 40 } },
    { id: 'add1', type: 'merge', label: 'Add the ball', params: { mode: 'normal' } },
    { id: 'add2', type: 'merge', label: 'Add the box', params: { mode: 'normal' } },
  ],
  wires: ['sky>add1.background', 'ball>add1.foreground', 'cam.camera>ball.camera', 'cam.camera>box.camera', 'add1>add2.background', 'box>add2.foreground'],
};

const CHAIN = {
  nodes: [
    { id: 'depth', type: 'depth-estimate', label: 'Guess how far away things are' },
    { id: 'normals', type: 'normal-map', label: 'Which way each part faces', params: { source: 'depth' } },
    { id: 'facing', type: 'facing-mask', label: 'Facing Mask: pick the direction', params: { facing: 'down', width: 120, softness: 40 } },
    { id: 'glow', type: 'glow', label: 'Glow only there', params: { from: 'whole', size: 60, strength: 4, colorFrom: 'pick', color: [1, 0.7, 0.3, 1] } },
    { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
  ],
  wires: ['add2>depth', 'depth.depth>normals.image', 'normals>facing.normals', 'add2>glow', 'facing.mask>glow.mask', 'glow>out'],
};

export const TRIES: Try[] = [
  {
    id: 'b90-9-undersides',
    version: '0.90.0-beta.9',
    title: 'Glow on the undersides only',
    steps: [
      'Look at the picture: an orange ball and a blue box on a sunset sky, with a warm glow under each of them.',
      'Click Facing Mask. Facing says Down: it picks the parts of the picture that face down.',
      'Click Normal Map. Height from says Depth map: it works out which way each part faces from the guessed distances of Depth from Picture.',
      'Click Glow and look at its Mask socket. The wire from Facing Mask is why the glow shows only on those parts.',
    ],
    expect: 'A warm glow under the ball and the box and nowhere else. The tops and sides of both stay without glow.',
    nodes: [...SCENE.nodes, ...CHAIN.nodes],
    wires: [...SCENE.wires, ...CHAIN.wires],
    focus: 'out',
  },
  {
    id: 'b90-9-pick-a-side',
    version: '0.90.0-beta.9',
    title: 'Pick a side',
    steps: [
      'Look at the picture: a glow under the ball and the box. Click Facing Mask.',
      'Change Facing to Up. The glow moves to the tops of the ball and the box.',
      'Change Facing to Left, then to Right. The glow goes to the left or the right sides.',
      'Move Width up and down. A bigger Width takes in more of each shape.',
    ],
    expect: 'The glow follows the choice: under, on top, or on one side of each shape. Flat sky is never picked, whichever way you choose.',
    nodes: [...SCENE.nodes, ...CHAIN.nodes],
    wires: [...SCENE.wires, ...CHAIN.wires],
    focus: 'out',
  },
  {
    ...SAND_WATER,
    id: 'b90-9-catch-up',
    version: '0.90.0-beta.9',
    title: 'Jump ahead without freezing',
    steps: [
      'Look at the sand and the water at the start. Do not press play yet.',
      'Drag the playhead to the very end of the timeline.',
      'Watch Simulate Materials: it says "Catching up · frame k of N" while the finished frames step forward, and the rest of the app keeps answering.',
      'Press play and let it run a while. The phone should stay cool and the page should keep responding.',
    ],
    expect: 'No freeze when you jump ahead: the picture steps forward to the end with a "Catching up" note on the node, and playing does not keep the graphics card at full load.',
  },
];
