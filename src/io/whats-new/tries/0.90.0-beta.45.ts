import type { Try, TrySpec } from '../types';

const ball = (): TrySpec => ({ id: 'obj', type: 'object-3d', label: '3D Object', at: [0, 0], params: { shape: 'sphere' } });
const bigCloud = (): TrySpec => ({ id: 'pts', type: 'to-points', label: 'To Points', at: [340, 0], params: { from: 'model', where: 'surface', count: 200_000 } });
const out = (x: number): TrySpec => ({ id: 'out', type: 'image-out', label: 'Output', at: [x, 0], params: { enabled: false } });

export const TRIES: Try[] = [
  {
    id: 'b90-45-fast-selections',
    version: '0.90.0-beta.45',
    title: 'Fast selections on points',
    steps: [
      'Press play. Part of a ball of 200,000 points trembles.',
      'Select Group Points and drag Radius up and down while it plays.',
      'Drag Centre X to move the trembling patch.',
    ],
    expect: 'The trembling patch follows as you drag, and playback stays smooth.',
    nodes: [
      ball(),
      bigCloud(),
      { id: 'grp', type: 'select-points', label: 'Group Points', at: [680, 0], params: { rule: 'ball' } },
      { id: 'jit', type: 'jitter-points', label: 'Jitter', at: [1020, 0], params: { amount: 0.15, onlySelected: true, everyFrame: true } },
      { id: 'draw', type: 'draw-points', label: 'Draw Points', at: [1360, 0] },
      out(1700),
    ],
    wires: ['obj.model>pts.model', 'pts>grp', 'grp>jit', 'jit>draw', 'draw>out'],
    focus: 'grp',
  },
  {
    id: 'b90-45-expression-big',
    version: '0.90.0-beta.45',
    title: 'Point Expression on big clouds',
    steps: [
      'Press play. A ball of 200,000 points ripples and changes colour.',
      'Select Point Expression and change 0.2 to 0.5 in Lines to run, then tap outside the box.',
    ],
    expect: 'The bumps get deeper straight away and playback stays smooth.',
    nodes: [
      ball(),
      bigCloud(),
      {
        id: 'pf', type: 'point-formula', label: 'Point Expression', at: [680, 0],
        params: {
          formula: '_n = noise(x * 3, y * 3, z * 3 + sin(phase * tau))\n_push = 1 + _n * 0.2\nx = x * _push\ny = y * _push\nz = z * _push\nr = 0.5 + 0.5 * sin(_n * 6 + phase * tau)\ng = 0.5 + 0.5 * sin(_n * 6 + 2 + phase * tau)\nb = 0.5 + 0.5 * sin(_n * 6 + 4 + phase * tau)',
        },
      },
      { id: 'draw', type: 'draw-points', label: 'Draw Points', at: [1020, 0] },
      out(1360),
    ],
    wires: ['obj.model>pts.model', 'pts>pf', 'pf>draw', 'draw>out'],
    focus: 'pf',
  },
  {
    id: 'b90-45-wire-dots-phone',
    version: '0.90.0-beta.45',
    title: 'Wires end on their dots on a phone',
    where: 'phone',
    steps: [
      'Open Graph and zoom in on the wire from Noise into Blur.',
      'Look at the wire from the Gradient into Mask on CRT Basic.',
      'Wire Noise into Image on CRT Basic yourself.',
    ],
    expect: 'Every wire ends in the middle of its dot, and the Mask wire ends on the Mask dot, not down at a setting.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise', at: [0, 0] },
      { id: 'blur', type: 'blur', label: 'Blur', at: [340, 0] },
      { id: 'grad', type: 'gradient', label: 'Gradient', at: [0, 360] },
      { id: 'crt', type: 'crt', label: 'CRT Basic', at: [340, 360] },
      out(680),
    ],
    wires: ['noise>blur', 'grad>crt.mask', 'blur>out'],
    focus: 'crt',
  },
  {
    id: 'b90-45-phone-notes',
    version: '0.90.0-beta.45',
    title: 'Send notes from a phone',
    where: 'phone',
    steps: [
      'Press Add a note on this try and write something. Leave Works and Broken unmarked.',
      'Press Send results.',
      'If the GitHub box is empty or shows old text, clear it and paste.',
    ],
    expect: 'Your note is in the GitHub box.',
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-45-relay-forget',
    version: '0.90.0-beta.45',
    title: 'Forget your relay',
    steps: [
      'Select a Screen Wall that uses your own Cloudflare relay (or Crowd Cameras).',
      'At the top of its panel, look at the relay address and press Forget.',
    ],
    expect: 'The address goes away. The desktop app shows a new QR code; the web version shows the setup steps again.',
    nodes: [],
    wires: [],
  },
];
