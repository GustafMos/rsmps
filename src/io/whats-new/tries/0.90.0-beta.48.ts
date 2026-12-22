import type { Try } from '../types';

export const TRIES: Try[] = [
{
  id: 'b90-48-layer-settings',
  version: '0.90.0-beta.48',
  title: 'Blend and hide layers',
  steps: [
    'Look at the picture and click Stack Layers. The panel lists three layers, each with an eye and Opacity.',
    'On the middle row, Orange tint, change Blend from Multiply to Screen.',
    'On the Top row, Circle, drag Opacity from 0.5 to 1. Then tap its eye to hide it, and tap again.',
    'The circle fades from left to right because Fade is wired into Top mask.',
    'Use the arrows to move Circle down one row. Its opacity goes with it.',
  ],
  expect: 'Each change affects only that layer, and a moved layer keeps its own Blend and Opacity.',
  nodes: [
    { id: 'bg', type: 'gradient', label: 'Background', params: { angle: 90 } },
    { id: 'tint', type: 'color', label: 'Orange tint', params: { color: [1, 0.6, 0.2, 1] } },
    { id: 'circle', type: 'shape', label: 'Circle', params: { kind: 'ellipse', fill: [0.2, 0.9, 1, 1], width: 0.7, height: 0.7 } },
    { id: 'fade', type: 'gradient', label: 'Fade', params: { angle: 0, colors: [[0, 0, 0, 1], [1, 1, 1, 1]] } },
    { id: 'st', type: 'stack', label: 'Stack Layers', params: { layers: [null, { blend: 'multiply' }, { opacity: 0.5 }] } },
    { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
  ],
  wires: ['bg>st.images', 'tint>st.images', 'circle>st.images', 'fade>st.topMask', 'st>out'],
  focus: 'st',
},
];
