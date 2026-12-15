import type { Try, TrySpec } from '../types';

const out = (x: number, y = 0): TrySpec => ({ id: 'out', type: 'image-out', label: 'Output', at: [x, y], params: { enabled: false } });

export const TRIES: Try[] = [
  {
    id: 'b90-23-picture-formula',
    version: '0.90.0-beta.23',
    title: 'Picture Formula: your own effect',
    steps: [
      'Look at the viewer: Picture Formula already changes the pattern (red and blue swap in the dark parts).',
      'Click Picture Formula, then in "Lines to run" open Recipes and pick "RGB split".',
      'Move the Value 1 slider.',
      'Pick "Tearing rows" from Recipes.',
    ],
    expect: 'The colors pull apart sideways as you move Value 1, and with Tearing rows some rows of the picture slip sideways.',
    nodes: [
      { id: 'pat', type: 'pattern', label: 'Pattern', at: [0, 0] },
      { id: 'pf', type: 'picture-formula', label: 'Picture Formula', at: [340, 0] },
      out(680),
    ],
    wires: ['pat>pf', 'pf>out'],
    focus: 'pf',
  },
  {
    id: 'b90-23-picture-formula-write',
    version: '0.90.0-beta.23',
    title: 'Write your own lines',
    steps: [
      'Click Picture Formula. In "Lines to run" (on a phone tap Edit lines), tap the chips (r, =, b) to add  r = b  under the first line, then tap Done or click away.',
      'Change the text to  g = bright  and click away.',
      'Type  g = brigth  (a typo) and click away.',
    ],
    expect: 'With  g = bright  the green of each pixel follows how light it is. With the typo the picture goes back to the original, and the node and the editor say: Line 1: I don\'t know the word \'brigth\'. Did you mean bright?',
    nodes: [
      { id: 'pat', type: 'pattern', label: 'Pattern', at: [0, 0] },
      { id: 'pf', type: 'picture-formula', label: 'Picture Formula', at: [340, 0], params: { formula: 'r = 1 - r' } },
      out(680),
    ],
    wires: ['pat>pf', 'pf>out'],
    focus: 'pf',
  },
  {
    id: 'b90-23-picture-formula-two-pictures',
    version: '0.90.0-beta.23',
    title: 'Use a second picture in the lines',
    steps: [
      'Look at Picture Formula: the second picture is wired into B (tap Show all inputs on the node to see it).',
      'Open the lines: the red comes from picture B with redB(x, y).',
      'Change redB(x, y) to redB(1 - x, y) and click away.',
    ],
    expect: 'The red of picture B shows through the first picture; after the change it appears flipped left to right.',
    nodes: [
      { id: 'pat', type: 'pattern', label: 'Pattern', at: [0, 0] },
      { id: 'grad', type: 'gradient', label: 'Gradient', at: [0, 300] },
      { id: 'pf', type: 'picture-formula', label: 'Picture Formula', at: [340, 0], params: { formula: '// red comes from picture B\nr = redB(x, y)' } },
      out(680),
    ],
    wires: ['pat>pf', 'grad>pf.imageB', 'pf>out'],
    focus: 'pf',
  },
  {
    id: 'b90-23-formula-chips',
    version: '0.90.0-beta.23',
    title: 'Tap words instead of typing',
    steps: [
      'Click Point Formula and look under its lines: a row of small buttons (x, y, sin(, mix( ...).',
      'On a phone, tap Edit lines: the editor opens full screen with a Done button.',
      'Place the cursor at the end of the text and tap the buttons  y, =, y, +, sin(, x, ), then tap Done.',
    ],
    expect: 'Each tapped button adds its word where the cursor is, and the points move as soon as the line is valid.',
    nodes: [
      { id: 'grad', type: 'gradient', label: 'Gradient', at: [0, 0] },
      { id: 'pts', type: 'to-points', label: 'To Points', at: [340, 0], params: { from: 'picture', step: 8 } },
      { id: 'pf', type: 'point-formula', label: 'Point Formula', at: [680, 0] },
      out(1020),
    ],
    wires: ['grad>pts', 'pts>pf'],
    focus: 'pf',
  },
  {
    id: 'b90-23-wire-colours',
    version: '0.90.0-beta.23',
    title: 'One colour for each kind of thing',
    steps: [
      'Look at the wires: amber ones carry pictures, purple ones carry 3D, and the grey dot is a number.',
      'Find Threshold. Its Image and Mask sockets are both amber, but the Mask dot has a ring inside it. Hover it to read "Mask (one channel) · Picture family".',
      'Find Camera and 3D Object. Their wire is purple like the 3D Model wire, and the Camera dot has a ring inside it.',
      'Look at the title bars: amber for nodes that make a picture, teal for the one that makes sound, purple for 3D, near white for Output.',
    ],
    expect: 'Only a few colours on the whole graph. Same colour means same family; the mark inside a dot tells the exact kind.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise', at: [0, 0] },
      { id: 'thr', type: 'threshold', label: 'Threshold', at: [340, 0] },
      { id: 'blur', type: 'blur', label: 'Blur only the bright parts', at: [680, 0] },
      out(1020),
      { id: 'cam', type: 'camera', label: 'Camera', at: [0, 480] },
      { id: 'ball', type: 'object-3d', label: 'Ball', at: [340, 480], params: { shape: 'sphere' } },
      { id: 'scene', type: 'scene-3d', label: '3D scene', at: [680, 480] },
      { id: 'out3', type: 'image-out', label: '3D output', at: [1020, 480], params: { enabled: false } },
      { id: 'time', type: 'time', label: 'Time', at: [0, 960] },
      { id: 'osc', type: 'oscillator', label: 'Tone', at: [340, 960] },
      { id: 'sound', type: 'audio-out', label: 'Sound output', at: [680, 960], params: { enabled: false } },
    ],
    wires: ['noise>thr.image', 'noise>blur.image', 'thr.mask>blur.mask', 'blur>out', 'cam.camera>ball.camera', 'ball.model>scene.models', 'cam.camera>scene.camera', 'scene>out3', 'osc>sound'],
    focus: 'thr',
  },
];
