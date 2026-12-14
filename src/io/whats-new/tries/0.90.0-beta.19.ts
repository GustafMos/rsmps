import type { Try, TrySpec } from '../types';

// Test-this-beta tries for "Only affect" and "Split / Join Channels". 
const sunset = [[1, 0.35, 0.2, 1], [0.25, 0.55, 1, 1]];

export const TRIES: Try[] = [
  {
    id: 'b90-19-only-affect',
    version: '0.90.0-beta.19',
    title: 'Only affect: pick which colors change',
    steps: [
      'Look at the picture: a colorful gradient, with Invert on it. Every color is flipped.',
      'Select Invert and open Only affect in the panel on the right (tap its title to open it).',
      'Under "Only change these colors" switch Green, Blue and Alpha off. Only Red stays on.',
      'Look at the node: its last line now says "Red only".',
      'Set Brightness to 0.3. Only the dark parts of the picture are changed now (the line says "Shadows only").',
    ],
    expect: 'With only Red on, the picture keeps its green and blue and only the red is flipped. With Brightness 0 to 0.3, only the dark parts change and the bright parts stay as they were. The node face tells you what is limited.',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'gradient', label: 'Picture', at: [0, 0], params: { angle: 60, colors: sunset } },
      { id: 'inv', type: 'invert', label: 'Invert', at: [340, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [680, 0], params: { enabled: false } },
    ],
    wires: ['pic>inv', 'inv>out'],
    focus: 'inv',
  },
  {
    id: 'b90-19-only-affect-mask',
    version: '0.90.0-beta.19',
    title: 'Only affect: use a mask',
    steps: [
      'Look at the picture: a gradient with a Blur on it. A circle mask is wired into the Mask socket.',
      'Select Blur and raise its Radius. Only the part inside the circle gets blurred.',
      'Open Only affect and switch Invert on. Now only the part outside the circle is blurred.',
      'Set Mix to 0.5 to blend the blur with the sharp picture.',
    ],
    expect: 'The blur appears only where the mask is white (inside the circle). Invert swaps inside and outside. The node face says "Masked" and, with Mix at 0.5, "Mix 50%".',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'gradient', label: 'Picture', at: [0, 0], params: { angle: 20, colors: [[0.95, 0.8, 0.2, 1], [0.15, 0.2, 0.6, 1]] } },
      { id: 'shape', type: 'shape', label: 'Circle', at: [0, 500], params: { kind: 'circle', width: 0.5, height: 0.5 } },
      { id: 'mask', type: 'image-to-mask', label: 'Circle as mask', at: [340, 500] },
      { id: 'blur', type: 'blur', label: 'Blur', at: [680, 250], params: { radius: 24 } },
      { id: 'out', type: 'image-out', label: 'Output', at: [1020, 250], params: { enabled: false } },
    ],
    wires: ['pic>blur', 'shape>mask', 'mask>blur.mask', 'blur>out'],
    focus: 'blur',
  },
  {
    id: 'b90-19-split-channels',
    version: '0.90.0-beta.19',
    title: 'Split and Join Channels',
    steps: [
      'Look at the picture: a gradient, taken apart by Split Channels into Red, Green, Blue and Alpha, and put back together by Join Channels.',
      'Select Blur between Split and Join (it sits on the Red wire) and raise Radius. Only the red softens.',
      'Select Split Channels and change "Split into" to "Brightness and color". The sockets are renamed.',
      'Right-click any picture wire (press and hold on a phone) and choose "Split into channels" to do the same on your own wire.',
    ],
    expect: 'With no change the picture looks exactly like the original. Blurring only the Red channel gives soft red edges while green and blue stay sharp. "Split into channels" adds the two nodes with four wires between them and the picture stays the same.',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'gradient', label: 'Picture', at: [0, 0], params: { angle: 60, colors: sunset } },
      { id: 'split', type: 'split-channels', label: 'Split Channels', at: [340, 0] },
      { id: 'blurR', type: 'blur', label: 'Blur (red only)', at: [680, -220], params: { radius: 0 } },
      { id: 'join', type: 'join-channels', label: 'Join Channels', at: [1020, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1360, 0], params: { enabled: false } },
    ],
    wires: ['pic>split.image', 'split.red>blurR', 'blurR>join.red', 'split.green>join.green', 'split.blue>join.blue', 'split.alpha>join.alpha', 'join>out'],
    focus: 'join',
  },
];
