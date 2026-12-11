import type { Try, TrySpec } from '../types';

const LOOP = {
  nodes: <TrySpec[]>[
    { id: 'ring', type: 'shape', label: 'Ring', at: [0, 0], params: { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] } },
    { id: 'fb', type: 'feedback', label: 'Feedback', at: [340, 0], params: { live: false, memory: 24, zoom: 1.03, rotate: 1 } },
    { id: 'blur', type: 'blur', label: 'Blur', at: [340, 560], params: { radius: 3 } },
    { id: 'hue', type: 'color-adjust', label: 'Hue shift', at: [680, 560], params: { hue: 12 } },
    { id: 'out', type: 'image-out', label: 'Output', at: [1020, 0], params: { enabled: false } },
  ],
  wires: ['ring>fb', 'fb.lastResult>blur', 'blur>hue', 'hue>fb.loopBack', 'fb>out'],
};

export const TRIES: Try[] = [
  {
    id: 'b90-11-feedback-loop',
    version: '0.90.0-beta.11',
    title: 'Feedback that loops through effects',
    steps: [
      'Press play. The ring leaves a trail that gets softer and shifts colour every frame.',
      'Look at the wires: Last result goes into Blur and Hue shift and comes back into Loop back.',
      'Move Hue shift or Blur Radius while it plays, then add any effect into that chain.',
      'Select Feedback, unwire Loop back and use Do more, Loop through an effect to set it up again in one click.',
    ],
    expect: 'A rainbow, blurry tunnel that builds up from the ring. With Loop on the loop plays round without a jump at the seam.',
    nodes: LOOP.nodes,
    wires: LOOP.wires,
    focus: 'out',
  },
  {
    id: 'b90-11-my-nodes',
    version: '0.90.0-beta.11',
    title: 'Save a group to My nodes',
    steps: [
      'Select Blur and Hue shift together and group them (right-click, Group).',
      'Right-click the group and choose Save as node. Give it a name and press Save.',
      'Open Add: your node is at the top under My nodes. Add it to the graph.',
      'In My nodes, open the menu on your entry to Rename, Share or Delete it.',
    ],
    expect: 'The saved node shows under My nodes and adds a working copy of the group. Changing the copy never changes the saved one, and Delete has an Undo.',
    nodes: <TrySpec[]>[
      { id: 'ring', type: 'shape', label: 'Ring', at: [0, 0], params: { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] } },
      { id: 'blur', type: 'blur', label: 'Blur', at: [340, 0], params: { radius: 8 } },
      { id: 'hue', type: 'color-adjust', label: 'Hue shift', at: [680, 0], params: { hue: 90 } },
      { id: 'out', type: 'image-out', label: 'Output', at: [1020, 0], params: { enabled: false } },
    ],
    wires: ['ring>blur', 'blur>hue', 'hue>out'],
    focus: 'out',
  },
];
