import type { Try } from '../types';

export const TRIES: Try[] = [
  // Neural cloth, part 1
  {
    id: 'b90-30-neural-cloth',
    version: '0.90.0-beta.30',
    title: 'Neural cloth on a flag',
    steps: [
      'Look at the Flag: it is set to Solver Neural at Quality Phone, with Advanced settings open. It says "Neural needs a 0.5 MB download" until the file is there.',
      'First time only: press Download Neural solver under Solver and wait. Until it is there the flag keeps moving with XPBD and says so.',
      'Wait while the node counts frames ("Neural · simulating ..."). When it says "Neural · done", press play.',
      'Set Solver back to XPBD to compare: same flag, rougher folds, and it works out live.',
    ],
    expect: 'The flag shows finer, more natural folds, and the line on the node reads "Neural · done". After that, scrubbing and playing cost nothing.',
    nodes: [
      { id: 'sky', type: 'gradient', at: [0, 0], label: 'Your picture here', params: { angle: 0 } },
      { id: 'flag', type: 'flag', at: [390, 0], label: 'Neural flag', params: { wind: 3, width: 2.2, solver: 'neural', quality: 'phone' } },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['sky>flag.color', 'flag>out'],
    focus: 'flag',
  },
  // Projection mapping, part 1
  {
    id: 'b90-30-corner-pin',
    version: '0.90.0-beta.30',
    title: 'Corner Pin: fit a picture to a wall',
    steps: [
      'Click Corner Pin. Four handles sit on the corners of the picture.',
      'Drag handle 1 to a new spot. The grid follows with true perspective.',
      'Click a handle and press the arrow keys to nudge it one pixel.',
      'Tick Show Guides. A grid and corner marks are drawn into the picture.',
    ],
    expect: 'The Test Pattern grid is pinned to a skewed four-corner shape and follows every corner you drag. With Show Guides on, the grid and corner marks are drawn into the picture.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test pattern', params: { pattern: 'grid' } },
      { id: 'pin', type: 'corner-pin', at: [390, 0], label: 'Drag the corners', params: { corners: [[0.08, 0.06], [0.94, 0.1], [0.9, 0.92], [0.06, 0.88]] } },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>pin', 'pin>out'],
    focus: 'pin',
  },
  {
    id: 'b90-30-mesh-warp',
    version: '0.90.0-beta.30',
    title: 'Mesh Warp: bend over a curve',
    steps: [
      'Click Mesh Warp. A grid of points sits on the picture.',
      'Drag a point in the middle.',
      'Change Columns and Rows to add or remove points (up to 12 by 12).',
      'Switch the interpolation between smooth and straight and watch the bend change.',
    ],
    expect: 'The checkerboard bends smoothly around the point you drag. With straight lines between points the bend has corners.',
    nodes: [
      { id: 'pic', type: 'pattern', at: [0, 0], label: 'Checkerboard', params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
      { id: 'warp', type: 'mesh-warp', at: [390, 0], label: 'Drag the points' },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>warp', 'warp>out'],
    focus: 'warp',
  },
  {
    id: 'b90-30-edge-blend',
    version: '0.90.0-beta.30',
    title: 'Edge Blend: fade an overlap',
    steps: [
      'Click Edge Blend. Show Guides is on and Right fades 15 percent.',
      'Raise Left. The left edge fades to black too.',
      'Look at the lines: one marks the end of each blend zone, a fainter one its middle.',
    ],
    expect: 'The white picture fades to black at the edges you set, and lines mark where each blend zone ends.',
    nodes: [
      { id: 'white', type: 'test-pattern', at: [0, 0], label: 'Full white', params: { pattern: 'white' } },
      { id: 'blend', type: 'edge-blend', at: [390, 0], label: 'Fade the edges', params: { right: 15, guides: true } },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['white>blend', 'blend>out'],
    focus: 'blend',
  },
  {
    id: 'b90-30-test-pattern',
    version: '0.90.0-beta.30',
    title: 'Test Pattern for a projector',
    steps: [
      'Click Test Pattern. It starts as an Alignment Grid.',
      'Change Pattern to Color Bars, then Grey Ramp, Full White and Pixel Check.',
      'On the Alignment Grid, change Cell and Line to make the grid finer or thicker.',
    ],
    expect: 'The picture changes through the five patterns: grid, color bars, grey ramp, plain white and a pixel check.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test pattern', params: { pattern: 'grid' } },
      { id: 'out', type: 'image-out', at: [390, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>out'],
    focus: 'chart',
  },
  {
    id: 'b90-30-add-corner-pin',
    version: '0.90.0-beta.30',
    title: 'Add Corner Pin in one step',
    steps: [
      'Click Output and open Do more in the inspector.',
      'Press Add Corner Pin. A Corner Pin appears on the wire into the Output, with handles on the picture.',
      'Press undo. The Corner Pin goes away in one step.',
    ],
    expect: 'One Corner Pin is added between the picture and the Output, wired, with its four handles on the picture. Undo removes it.',
    nodes: [
      { id: 'pic', type: 'pattern', at: [0, 0], label: 'Pattern', params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
      { id: 'out', type: 'image-out', at: [390, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>out'],
    focus: 'out',
  },
  // Projection mapping, part 2: displays
  {
    id: 'b90-30-displays',
    version: '0.90.0-beta.30',
    title: 'Two Outputs on two displays',
    where: 'computer',
    steps: [
      'Open the Outputs panel. Each Output has a Display row; nothing is open yet.',
      'Pick the display for each row, then press Start all displays. One window opens per Output.',
      'Press Identify to see each display\'s number for a moment.',
      'Press Blackout, then Stop all.',
    ],
    expect: 'One window per Output, each on its own display with its own picture (noise on the left, a shape on the right). Blackout turns them black; Stop all closes them.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Left picture' },
      { id: 'left', type: 'image-out', at: [390, 0], label: 'Projector left', params: { enabled: false, sendTo: [{ id: 'd1', kind: 'display', on: false }] } },
      { id: 'shape', type: 'shape', at: [0, 260], label: 'Right picture', params: { kind: 'star', width: 0.6, height: 0.6 } },
      { id: 'right', type: 'image-out', at: [390, 260], label: 'Projector right', params: { enabled: false, sendTo: [{ id: 'd1', kind: 'display', on: false }] } },
    ],
    wires: ['noise>left', 'shape>right'],
    focus: 'left',
  },
];
