import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'r-fire-headings',
    version: '0.80.0',
    title: 'Clearer headings on fire and blast',
    steps: [
      'Select the Smoke & Fire 3D node and look at the first heading in its settings.',
      'Select the Explosion 3D node and look at its first heading.',
    ],
    expect: 'On Smoke & Fire 3D the heading says Source. On Explosion 3D it says Position. Neither says Where any more.',
    nodes: [
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D' },
      { id: 'blast', type: 'explosion-3d', label: 'Explosion 3D', at: [0, 340] },
    ],
    wires: [],
    focus: 'fire',
  },
  {
    id: 'r-steady-3d-view',
    version: '0.80.0',
    title: 'Turning one object keeps the view steady',
    steps: [
      'Look at the 3D Scene: the orange star (Image to 3D) and the blue ball stand in one picture.',
      'Select the Image to 3D node and slowly drag Rotate Y from side to side.',
      'Watch the blue ball and the edges of the picture while you drag.',
    ],
    expect: 'Only the star turns. The view does not jump or zoom, and the blue ball stays where it is.',
    nodes: [
      { id: 'star', type: 'shape', params: { kind: 'star', sides: 5, width: 0.8, height: 0.8 }, label: 'Picture' },
      { id: 'pic3d', type: 'image-to-3d', params: { depth: 0.4, rotX: 10, rotY: 30 }, label: 'Image to 3D' },
      { id: 'ball', type: 'object-3d', params: { shape: 'sphere', posX: 1.6, posY: -0.3, objectScale: 0.5, colorMode: 'override', baseColor: [0.25, 0.5, 1, 1] }, label: '3D Object' },
      { id: 'scene', type: 'scene-3d', label: '3D Scene' },
    ],
    wires: ['star>pic3d', 'pic3d.model>scene.models', 'ball.model>scene.models'],
    focus: 'scene',
  },
  {
    id: 'r-live-trail-keeps-going',
    version: '0.80.0',
    title: 'Live trail keeps its trail',
    steps: [
      'Press Play and let the project run past the end so it loops.',
      'Watch the tunnel of rings as it passes the loop point.',
      'Open the project settings and switch on Keep going, then watch again.',
    ],
    expect: 'The trail carries on across the loop point and with Keep going. It does not empty out and start again.',
    nodes: [
      { id: 'ring', type: 'shape', label: 'Ring', params: { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] } },
      { id: 'fb', type: 'feedback', label: 'Feedback', params: { live: true, memory: 24, zoom: 1.03, rotate: 1 } },
    ],
    wires: ['ring>fb'],
    focus: 'fb',
  },
  {
    id: 'r-fluid-phone-friendly',
    version: '0.80.0',
    title: 'Fluid 2D is lighter',
    steps: [
      'Look at the Fluid 2D settings: Quality starts at Phone-friendly.',
      'Press Play and watch how smoothly the smoke moves.',
      'Pick Normal or High to compare, then go back to Phone-friendly.',
    ],
    expect: 'Phone-friendly plays smoothly and does less work every frame than before. Normal and High look finer but are heavier.',
    nodes: [{ id: 'fluid', type: 'fluid-2d', label: 'Fluid 2D' }],
    wires: [],
    focus: 'fluid',
  },
  {
    id: 'r-animal-pose-skips-same',
    version: '0.80.0',
    title: 'Animal Pose skips unchanged pictures',
    steps: [
      'Select the Media In node and drop a picture of a cat or dog on it.',
      'Press Play with the picture on screen and watch the skeleton.',
      'In a Live project, look at the Animal Pose node: if your browser runs it without the graphics card, a note on the node says so.',
    ],
    expect: 'The skeleton stays steady on a still picture without redoing the work each frame. If your browser runs it without the graphics card, the node says so plainly.',
    nodes: [
      { id: 'src', type: 'media-in', label: 'Drop a cat or dog here' },
      { id: 'pose', type: 'animal-pose', label: 'Animal Pose' },
    ],
    wires: ['src>pose'],
    focus: 'pose',
  },
];
