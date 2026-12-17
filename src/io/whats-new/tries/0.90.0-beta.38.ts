import type { Try, TrySpec } from '../types';

const wallNodes = (): TrySpec[] => [
  { id: 'pic', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
  { id: 'wall', type: 'screen-wall', at: [320, 0], label: 'Screen Wall', off: true },
  { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
];

export const TRIES: Try[] = [
  {
    id: 'b90-38-speed-panel-move',
    version: '0.90.0-beta.38',
    title: 'Move, fold and pop out the Speed panel',
    steps: [
      'Open the Speed panel from the viewer’s "..." menu.',
      'Drag it by its title row to another place.',
      'Fold it to one line, then pop it out into its own window.',
    ],
    expect: 'The panel goes where you drag it, folds to one line, and opens in its own window.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise', params: { evolution: 2 } },
      { id: 'glow', type: 'bloom', at: [320, 0], label: 'Bloom' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['noise>glow', 'glow>out'],
    focus: 'glow',
  },
  {
    id: 'b90-38-wires-keep-glowing',
    version: '0.90.0-beta.38',
    title: 'Wires keep glowing, also past a bypass',
    steps: ['Press Play and wait through two loops.', 'Look at the wires around Pixelate, which is switched off.'],
    expect: 'The wires keep their glow and moving dots for as long as it plays. At the switched-off Pixelate they are dimmed and dashed in their own colour, and the dots still move through it.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise', params: { evolution: 2 } },
      { id: 'pix', type: 'pixelate', at: [320, 0], label: 'Pixelate (switched off)', off: true },
      { id: 'glow', type: 'bloom', at: [640, 0], label: 'Bloom' },
      { id: 'out', type: 'image-out', at: [960, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['noise>pix', 'pix>glow', 'glow>out'],
    focus: 'glow',
  },
  {
    id: 'b90-38-wall-wired-display',
    version: '0.90.0-beta.38',
    title: 'Screen Wall on a wired display',
    steps: [
      'Select Screen Wall and press Add a wired display.',
      'Press Start: a window opens with a code.',
      'Press Place by hand on it and drag it on the picture.',
    ],
    expect: 'The window switches from its code to its part of the picture and follows as you move it.',
    nodes: wallNodes(),
    wires: ['pic>wall', 'wall>out'],
    focus: 'wall',
  },
  {
    id: 'b90-38-wall-place-by-hand',
    version: '0.90.0-beta.38',
    title: 'Screen Wall: Place by hand',
    steps: ['Select Screen Wall and press Add a screen by hand.', 'Drag its body, then the round handle, then a corner tab.'],
    expect: 'It moves, turns (snapping at 90 degrees) and changes size, keeping its shape.',
    nodes: wallNodes(),
    wires: ['pic>wall', 'wall>out'],
    focus: 'wall',
  },
  {
    id: 'b90-38-wall-pass-along',
    version: '0.90.0-beta.38',
    title: 'Screen Wall screens pass the picture on',
    steps: [
      'In Screen Wall’s Advanced settings set Routing to Pass along.',
      'Switch Screen Wall on and join it from 6 browser tabs or devices.',
      'Look at the screen list.',
    ],
    expect: 'Some rows say "via Screen N" with a delay: those screens get the picture from another screen.',
    nodes: wallNodes(),
    wires: ['pic>wall', 'wall>out'],
    focus: 'wall',
  },
  {
    id: 'b90-38-mesh-warp-force-pull',
    version: '0.90.0-beta.38',
    title: 'Mesh Warp: pull past a fold',
    steps: ['Proportional Edit is on. Drag a middle point far across the points beside it.', 'Drag it back.'],
    expect: 'The point follows your finger all the way, the points in its way move ahead of it and nothing overlaps. Dragging back puts them where they were.',
    nodes: [
      { id: 'pic', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
      { id: 'warp', type: 'mesh-warp', at: [320, 0], label: 'Mesh Warp', params: { soft: true, softRadius: 0.25 } },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>warp', 'warp>out'],
    focus: 'warp',
  },
];
