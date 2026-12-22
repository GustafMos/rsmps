import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-51-draw',
    version: '0.90.0-beta.51',
    title: 'Draw on the picture',
    steps: [
      'Select Draw and press Draw on the picture. Your first line replaces the sample.',
      'Draw a few lines. Change the color and Width, then rub something out with the Eraser.',
      'Try Rectangle and Ellipse, with Fill on and off (on a phone they are behind the shape button).',
      'Zoom in with two fingers or the mouse wheel and draw a small detail.',
      'Pick Move and drag, size and turn the drawing.',
    ],
    expect: 'Lines appear right under your finger, pen or mouse and stay where you drew them, sharp when you zoom in. Undo takes back one stroke at a time.',
    nodes: [
      { id: 'draw', type: 'draw', label: 'Draw' },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['draw>out'],
    focus: 'draw',
  },
  {
    id: 'b90-51-draw-layer',
    version: '0.90.0-beta.51',
    title: 'Draw over a picture',
    steps: ['Select Poster and press Open layers.', 'Press + Layer, Drawing.', 'Draw on the picture.', 'Lower the Opacity of the Drawing layer, then tap its eye twice.'],
    expect: 'The pen is ready as soon as the layer is there, and your lines sit on top of the picture.',
    nodes: [
      { id: 'bg', type: 'gradient', label: 'Background', params: { angle: 90 } },
      { id: 'circle', type: 'shape', label: 'Circle', params: { kind: 'ellipse', fill: [1, 0.55, 0.25, 1], width: 0.6, height: 0.6 } },
      { id: 'st', type: 'stack', label: 'Poster' },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['bg>st.images', 'circle>st.images', 'st>out'],
    focus: 'st',
  },
  {
    id: 'b90-51-draws-itself',
    version: '0.90.0-beta.51',
    title: 'A drawing that draws itself',
    steps: ['Press Play.', 'Stop, select Draw and draw a few lines on the picture.', 'Press Play again.'],
    expect: 'The lines appear one after the other, in the order they were drawn.',
    nodes: [
      { id: 'time', type: 'time', label: 'Clock' },
      { id: 'draw', type: 'draw', label: 'Draw' },
    ],
    wires: ['time.phase>draw.drawn'],
    focus: 'draw',
  },
  {
    id: 'b90-51-svg',
    version: '0.90.0-beta.51',
    title: 'SVG in and out',
    steps: ['Select Draw and press Save SVG.', 'Open the saved file in a browser or a drawing program.', 'Press Import SVG and pick that file, or a logo of your own.', 'Drag a corner of the box to make it bigger.'],
    expect: 'The saved file looks like the picture. Imported shapes land on the drawing with the Move box around them, and stay sharp at any size.',
    nodes: [{ id: 'draw', type: 'draw', label: 'Draw' }],
    wires: [],
    focus: 'draw',
  },
];
