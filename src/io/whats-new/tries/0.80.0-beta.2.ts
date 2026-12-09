import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b2-right-click-handbook',
    version: '0.80.0-beta.2',
    title: 'Right-click menus and handbook',
    steps: [
      'Right-click (long-press on a phone) the Shape node, a wire, the empty graph, the viewer and a setting.',
      'In any menu choose What\'s this?.',
    ],
    expect: 'You get the app\'s own menu, never the browser\'s. The Node handbook opens on the page of that thing.',
    nodes: [{ id: 'shape', type: 'shape', label: 'Shape' }],
    wires: [],
    focus: 'shape',
  },
  {
    id: 'b2-key-button',
    version: '0.80.0-beta.2',
    title: 'Animate a setting with the key button',
    steps: [
      'Select the Shape. Tap the diamond beside Position X.',
      'Move the play head to 2 s, change Position X and tap the diamond again.',
      'Press Play.',
    ],
    expect: 'A Keyframes node appears, wired in, and the shape moves from the first value to the second.',
    nodes: [{ id: 'shape', type: 'shape', label: 'Shape', params: { kind: 'ellipse' } }],
    wires: [],
    focus: 'shape',
  },
  {
    id: 'b2-viewer-handles',
    version: '0.80.0-beta.2',
    title: 'Move, turn and size in the viewer',
    steps: [
      'Select the Shape and drag its box in the viewer: corners size it, the round handle turns it.',
      'Select the Noise and press Move this.',
      'Try it with a finger on a phone.',
    ],
    expect: 'The shape follows your drag. A Transform node is added after the Noise and moves it.',
    nodes: [
      { id: 'shape', type: 'shape', label: 'Shape', params: { kind: 'star' } },
      { id: 'noise', type: 'noise', label: 'Noise' },
    ],
    wires: [],
    focus: 'shape',
  },
  {
    id: 'b2-color-layers',
    version: '0.80.0-beta.2',
    title: 'Colors work as layers',
    steps: [
      'Drag the Color node\'s output onto the Noise node\'s output.',
      'Or select the Noise and add a new Color from the add menu.',
    ],
    expect: 'You get a Stack Layers with the Color on top of the Noise, the same size as the picture.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise' },
      { id: 'tint', type: 'color', label: 'Color', params: { color: [1, 0.3, 0.5, 0.5] } },
    ],
    wires: [],
    focus: 'noise',
  },
  {
    id: 'b2-wire-from-setting',
    version: '0.80.0-beta.2',
    title: 'Pull a wire out of a setting',
    steps: [
      'Select the Shape. Drag a wire from the dot of Fill color onto empty graph and let go.',
    ],
    expect: 'A Color node appears, wired into Fill color, set to the current color.',
    nodes: [{ id: 'shape', type: 'shape', label: 'Shape' }],
    wires: [],
    focus: 'shape',
  },
  {
    id: 'b2-fewer-dots',
    version: '0.80.0-beta.2',
    title: 'Nodes show fewer wire dots',
    steps: [
      'Look at the 3D Object: only a few dots show.',
      'Press Show all inputs.',
      'Drag a wire from the Noise toward the 3D Object.',
    ],
    expect: 'More inputs open. While you drag, nodes that can take the wire light up and the matching input opens as you get close.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise' },
      { id: 'obj', type: 'object-3d', label: '3D Object' },
    ],
    wires: [],
    focus: 'obj',
  },
  {
    id: 'b2-phone-editing',
    version: '0.80.0-beta.2',
    title: 'Phone: nodes and video editor',
    steps: [
      'Tap the title of a collapsed node.',
      'Open the video editor, then trim and move a clip with a finger.',
    ],
    expect: 'The node opens. The editor fits the screen and trimming and moving work.',
    where: 'phone',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
  },
];
