import type { Try, TrySpec } from '../types';

const layers = (): TrySpec[] => [
  { id: 'sky', type: 'gradient', label: 'Sky', at: [0, 0] },
  { id: 'clouds', type: 'noise', label: 'Clouds', at: [0, 440] },
  { id: 'word', type: 'text', label: 'Word', at: [300, 440], params: { text: 'HELLO', weight: 900 } },
  { id: 'st', type: 'stack', label: 'Poster', at: [600, 0] },
];
const wires = ['sky>st.images', 'clouds>st.images', 'word>st.images'];

export const TRIES: Try[] = [
  {
    id: 'b90-52-layer-mask',
    version: '0.90.0-beta.52',
    title: 'Hide part of a layer',
    steps: [
      'Select Poster and press Open layers.',
      'Tap Clouds, press Mask and pick Paint it. Paint over the picture.',
      'Press Mask again and pick Invert.',
      'Press Mask, Replace with, Shape. Drag the shape on the picture.',
      'Press Mask, Remove mask.',
    ],
    expect: 'The sky shows where you painted. Invert swaps what is shown. The small picture beside Clouds is its mask. After Remove mask the clouds are whole again.',
    nodes: layers(),
    wires,
    focus: 'st',
  },
  {
    id: 'b90-52-group',
    version: '0.90.0-beta.52',
    title: 'Pack layers together',
    steps: [
      'Select Poster and press Open layers.',
      'Tap Word, press the three dots and pick Group with layer below.',
      'Change the Opacity of the group.',
      'Press Open to see the layers inside, then the arrow to go back.',
      'Press the three dots and pick Ungroup.',
    ],
    expect: 'The picture does not change when you group. The Opacity fades the word and the clouds together. Ungroup brings back the separate layers.',
    nodes: layers(),
    wires,
    focus: 'st',
  },
  {
    id: 'b90-52-rain-walk',
    version: '0.90.0-beta.52',
    title: 'Walk around the rain',
    steps: ['Press Play.', 'Drag on the picture a little to the side with the middle mouse button. On a phone, press Orbit view and drag with one finger.', 'Press Scene camera to go back.'],
    expect: 'The near shape stands out in front of the background and rain falls between them. There is no black hole behind it. Scene camera brings back the first picture.',
    nodes: [
      { id: 'floor', type: 'gradient', label: 'Floor', params: { angle: 90, colors: [[0, 0, 0, 1], [0.45, 0.45, 0.45, 1]] } },
      { id: 'thing', type: 'shape', label: 'Near thing', params: { kind: 'ellipse', y: 0.55, width: 0.55, height: 0.3, fill: [0.85, 0.85, 0.85, 1] } },
      { id: 'both', type: 'merge', label: 'Scene and depth' },
      { id: 'rain', type: 'rain-on-depth', label: 'Rain' },
    ],
    wires: ['floor>both.background', 'thing>both.foreground', 'both>rain.image', 'both>rain.depth'],
    focus: 'rain',
  },
  {
    id: 'b90-52-one-menu-bar',
    version: '0.90.0-beta.52',
    title: 'One menu bar',
    steps: ['This is for the desktop app. Look at the menus and press Alt.', 'Open View and choose Zoom in, then Actual size.', 'Open File and choose Phone link.'],
    expect: 'There is one row of menus and Alt brings up no second one. The app grows and goes back. Settings opens on Phone & network. On a Mac the menus are in the bar at the top of the screen.',
    nodes: [],
    wires: [],
  },
];
