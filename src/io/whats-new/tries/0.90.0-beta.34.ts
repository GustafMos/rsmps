import type { Try } from '../types';


export const TRIES: Try[] = [
  // Edge Blend: 100% and draggable edges (PR 348)
  {
    id: 'b90-34-edge-blend-drag',
    version: '0.90.0-beta.34',
    title: 'Edge Blend: drag the edges',
    steps: ['Drag the right line on the picture inwards.', 'In the Inspector set Left to 100.'],
    expect: 'The fade follows the line as you drag, a label shows the percent, and Left goes all the way to 100%.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
      { id: 'blend', type: 'edge-blend', at: [320, 0], label: 'Edge Blend' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>blend', 'blend>out'],
    focus: 'blend',
  },
  // Mesh Warp: no folding + Proportional Edit (PR 348)
  {
    id: 'b90-34-mesh-warp-proportional',
    version: '0.90.0-beta.34',
    title: 'Mesh Warp: no folding, Proportional Edit',
    steps: [
      'Drag a middle point far past its neighbour. It stops before the picture folds.',
      'Switch Proportional Edit on (or press O) and drag a point again.',
      'While dragging, use the mouse wheel or pinch with two fingers to change the radius.',
    ],
    expect: 'The picture never folds over itself. With Proportional Edit the points near the one you drag follow softly, inside the circle.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
      { id: 'warp', type: 'mesh-warp', at: [320, 0], label: 'Mesh Warp' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>warp', 'warp>out'],
    focus: 'warp',
  },
  // Mesh Keyframes (PR 348)
  {
    id: 'b90-34-mesh-keyframes',
    version: '0.90.0-beta.34',
    title: 'Mesh Warp keyframes',
    steps: ['Press Key at the start.', 'Move the play-head to the middle and drag a point.', 'Press play.'],
    expect: 'A Mesh Keyframes node appears, wired into the Mesh Warp, and the picture warps over time and loops without a jump.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
      { id: 'warp', type: 'mesh-warp', at: [320, 0], label: 'Mesh Warp' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>warp', 'warp>out'],
    focus: 'warp',
  },
  // Mesh Warp 3D (PR 349)
  {
    id: 'b90-34-mesh-warp-3d',
    version: '0.90.0-beta.34',
    title: 'Mesh Warp 3D: fold a picture',
    steps: [
      'Drag a point on the picture.',
      'Press Depth and drag a point up or down.',
      'Turn on Orbit view and drag on empty space to look from the side.',
    ],
    expect: 'The picture bends, the pulled point comes towards you, and from the side you see the sheet folded in depth.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern', params: { pattern: 'bars' } },
      { id: 'fold', type: 'mesh-warp-3d', at: [320, 0], label: 'Mesh Warp 3D', params: { cols: 4, rows: 4 } },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>fold.image', 'fold>out'],
    focus: 'fold',
  },
  {
    id: 'b90-34-mesh-warp-3d-keys',
    version: '0.90.0-beta.34',
    title: 'Mesh Warp 3D keyframes',
    steps: ['Press Key at the start.', 'Move the play-head to the middle, press Depth and pull a point.', 'Press play.'],
    expect: 'A Mesh Keyframes node wired into Cage. The sheet moves in depth and loops without a jump.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern', params: { pattern: 'bars' } },
      { id: 'fold', type: 'mesh-warp-3d', at: [320, 0], label: 'Mesh Warp 3D', params: { cols: 4, rows: 4 } },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>fold.image', 'fold>out'],
    focus: 'fold',
  },
  {
    id: 'b90-34-continue-in-3d',
    version: '0.90.0-beta.34',
    title: 'Continue in 3D',
    steps: ['Drag a point on the picture.', 'Open Do more in the Inspector and press Continue in 3D.', 'Undo.'],
    expect: 'The same warped picture, now a Mesh Warp 3D with the same points. Undo brings the Mesh Warp back.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test Pattern' },
      { id: 'warp', type: 'mesh-warp', at: [320, 0], label: 'Mesh Warp' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>warp', 'warp>out'],
    focus: 'warp',
  },
];
