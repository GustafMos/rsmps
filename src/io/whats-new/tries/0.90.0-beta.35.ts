import type { Try, TrySpec } from '../types';

/** Voronoi -> Infinite Zoom -> Merge -> Bloom -> Output, the graph the look tries share. */
const chain = (bloomOff = false): { nodes: TrySpec[]; wires: string[] } => ({
  nodes: [
    { id: 'cells', type: 'voronoi', at: [0, 0], label: 'Voronoi', params: { cycles: 1 } },
    { id: 'zoom', type: 'infinite-zoom', at: [320, 0], label: 'Infinite Zoom' },
    { id: 'mix', type: 'merge', at: [640, 0], label: 'Merge', params: { mode: 'screen', opacity: 0.6 } },
    { id: 'glow', type: 'bloom', at: [960, 0], label: 'Bloom', ...(bloomOff ? { off: true } : {}) },
    { id: 'out', type: 'image-out', at: [1280, 0], label: 'Output', params: { enabled: false } },
  ],
  wires: ['cells>zoom', 'zoom>mix.background', 'cells>mix.foreground', 'mix>glow', 'glow>out'],
});

export const TRIES: Try[] = [
  {
    id: 'b90-35-floating-cards',
    version: '0.90.0-beta.35',
    title: 'Floating cards look',
    steps: [
      'Look around the screen.',
      'Drag the bottom-right corner of the Viewer card.',
      'Open Settings > Appearance and switch Look to Classic, then back to Floating cards.',
    ],
    expect: 'Panels are rounded cards on a dotted canvas, violet marks what is on, and the viewer card resizes over the graph. Classic looks as before.',
    ...chain(),
    focus: 'glow',
  },
  {
    id: 'b90-35-wires-glow',
    version: '0.90.0-beta.35',
    title: 'Wires glow while playing',
    steps: ['Press Play.', 'Press Stop.'],
    expect: 'While playing, the wires glow in their own colour and small dots drift along them towards the Output. After Stop nothing moves.',
    ...chain(),
    focus: 'glow',
  },
  {
    id: 'b90-35-wire-bypassed',
    version: '0.90.0-beta.35',
    title: 'Wires next to a switched-off node',
    steps: ['Look at the wires at Bloom, which is switched off.', 'Switch Bloom back on (select it and press B, or tap the switch on its header).'],
    expect: 'Grey dashed wires next to the switched-off node, normal wires again once it is on.',
    ...chain(true),
    focus: 'glow',
  },
  {
    id: 'b90-35-wire-baked',
    version: '0.90.0-beta.35',
    title: 'Wires around a bake',
    steps: ['Press Bake on the Bake node and wait until it is done.'],
    expect: 'Marching dots on the wire while it bakes, then a steady glow on the wires before and after the Bake node, with no movement.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise', params: { evolution: 2 } },
      { id: 'pix', type: 'pixelate', at: [320, 0], label: 'Pixelate' },
      { id: 'bake', type: 'cache', at: [640, 0], label: 'Bake' },
      { id: 'out', type: 'image-out', at: [960, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['noise>pix', 'pix>bake', 'bake>out'],
    focus: 'bake',
  },
  {
    id: 'b90-35-wire-pulse',
    version: '0.90.0-beta.35',
    title: 'One pulse on a still picture',
    steps: ['Do not press Play.', "Change Bloom's Radius once."],
    expect: 'One short pulse runs along the wire, then it is a plain wire again.',
    nodes: [
      { id: 'cells', type: 'voronoi', at: [0, 0], label: 'Voronoi (still)', params: { cycles: 0 } },
      { id: 'glow', type: 'bloom', at: [320, 0], label: 'Bloom' },
      { id: 'out', type: 'image-out', at: [640, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['cells>glow', 'glow>out'],
    focus: 'glow',
  },
  {
    id: 'b90-35-wire-motion-off',
    version: '0.90.0-beta.35',
    title: 'Wire motion off',
    steps: ['Press Play.', 'Open Settings > Appearance and switch Wire motion off.', 'Switch it back on.'],
    expect: 'With Wire motion off the glow stays but nothing moves along the wires.',
    ...chain(),
    focus: 'glow',
  },
  {
    id: 'b90-35-phone-cards',
    version: '0.90.0-beta.35',
    title: 'Floating cards on a phone',
    steps: ['Open this on a phone.', 'Tap View, Graph and Inspector.'],
    expect: 'Top bar, picture, playback bar and tabs are cards; the playback bar is slim; Export is the violet pill.',
    ...chain(),
    focus: 'glow',
  },
];
