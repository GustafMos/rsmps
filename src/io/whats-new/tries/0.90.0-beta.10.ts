import type { Try, TrySpec } from '../types';
import { TRIES as BETA7 } from './0.90.0-beta.7';
import { TRIES as BETA8 } from './0.90.0-beta.8';

/** Reused graphs: sand and water (beta.7) and the ball through sand (beta.8). */
const SAND_WATER = BETA7.find((t) => t.id === 'b90-7-liquid-surface')!;
const BALL_SAND = BETA8.find((t) => t.id === 'b90-8-ball-through-sand')!;

const REARRANGE = {
  nodes: <TrySpec[]>[
    { id: 'pic', at: [0, 0], type: 'gradient', label: 'Pixels from', params: { angle: 40, colors: [[0.1, 0.05, 0.35, 1], [0.9, 0.12, 0.55, 1], [1, 0.72, 0.2, 1], [0.15, 0.8, 0.9, 1]] } },
    { id: 'sky', at: [0, 520], type: 'gradient', label: 'Sky', params: { angle: 90, colors: [[0.02, 0.03, 0.12, 1], [0.08, 0.1, 0.3, 1]] } },
    { id: 'star', at: [0, 1040], type: 'shape', label: 'Star', params: { kind: 'star', sides: 5, sharpness: 0.5, width: 0.9, height: 0.9, fill: [1, 0.82, 0.25, 1] } },
    { id: 'target', at: [340, 760], type: 'merge', label: 'Make this picture', params: { mode: 'normal' } },
    { id: 'move', at: [680, 300], type: 'rearrange-pixels', label: 'Rearrange Pixels' },
    { id: 'out', at: [1020, 300], type: 'image-out', label: 'Output', params: { enabled: false } },
  ],
  wires: ['sky>target.background', 'star>target.foreground', 'pic>move.from', 'target>move.into', 'move>out'],
};

export const TRIES: Try[] = [
  {
    id: 'b90-10-rearrange',
    version: '0.90.0-beta.10',
    title: 'Turn one picture into another',
    steps: [
      'Press play. The pixels of the rainbow picture fly across, push past each other and settle into a gold star.',
      'Click Rearrange Pixels and move Stay near home up to 0.8: the change gets gentle, pixels travel less.',
      'Swap the pictures: wire your own picture into Pixels from and another into Make this picture.',
    ],
    expect: "A crowd of pixels moving and settling into the star, with no gaps anywhere in the picture at any moment. The finished star uses only the rainbow picture's colours.",
    nodes: REARRANGE.nodes,
    wires: REARRANGE.wires,
    focus: 'out',
  },
  {
    id: 'b90-10-rearrange-paths',
    version: '0.90.0-beta.10',
    title: 'Other ways for the pixels to travel',
    steps: [
      'Click Rearrange Pixels and tick Advanced settings.',
      'Change Path from Crowd to Swirl, then Arc, then Straight, and press play each time.',
      'Set Path back to Crowd and move Pushing to 0, then to 1.',
    ],
    expect: 'Each path moves the pixels differently but always ends on the same star. Pushing 0 makes pixels slide through each other; 1 makes them jostle more.',
    nodes: REARRANGE.nodes,
    wires: REARRANGE.wires,
    focus: 'out',
  },
  {
    ...SAND_WATER,
    id: 'b90-10-leave-and-return',
    version: '0.90.0-beta.10',
    title: 'Leave the app and come back',
    steps: [
      'Click Simulate Materials and press Cache simulation.',
      'While it works, switch to another app for a bit (or lock the phone).',
      'Come back to RSMPS and look at Simulate Materials.',
    ],
    expect: 'It says "Continuing at frame N of M" and carries on from there instead of starting over. Frames the cache already had are still there.',
  },
  {
    ...BALL_SAND,
    id: 'b90-10-rest-when-still',
    version: '0.90.0-beta.10',
    title: 'Rest when still',
    steps: [
      'Press play and let the ball roll through the sand once.',
      'Click Simulate Materials, tick Advanced settings and turn on Rest when still.',
      'Play again and watch the parts of the pile the ball does not touch.',
    ],
    expect: 'The ball still pushes the sand aside as before. Sand that has settled stays put, and playing feels lighter on the graphics card.',
  },
];
