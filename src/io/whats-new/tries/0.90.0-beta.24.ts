import type { Try, TrySpec } from '../types';
import { madeNodeTemplates } from '../../templates-made';

const out = (x: number, y = 0): TrySpec => ({ id: 'out', type: 'image-out', label: 'Output', at: [x, y], params: { enabled: false } });

/** The parts of a small glitch, wired, ready to be made into a node: Bands tears the rows, Shift moves them, Red moves splits the red. */
const PARTS = {
  nodes: <TrySpec[]>[
    { id: 'bg', type: 'pattern', label: 'Your picture (swap me)', at: [0, 0], params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
    { id: 'txt', type: 'text', label: 'Your words', at: [340, 300], params: { text: 'GLITCH', fontSize: 340, weight: 900 } },
    { id: 'pic', type: 'merge', label: 'Picture and words', at: [680, 0], params: { mode: 'normal' } },
    { id: 'rows', type: 'bands', label: 'Tear rows', at: [1020, 300], params: { count: 40, variety: 0.7, reroll: 3 } },
    { id: 'red', type: 'shift', label: 'Red moves', at: [1020, 0], params: { shiftX: 12, onlyG: false, onlyB: false } },
    { id: 'tear', type: 'shift', label: 'Slide the rows', at: [1360, 0], params: { shiftX: 60 } },
    out(1700),
  ],
  wires: ['bg>txt.size', 'bg>pic.background', 'txt>pic.foreground', 'pic>red', 'red>tear', 'rows>tear.map', 'tear>out'],
};

/** A node that is already made (from the ready-made "Build your own" looks), on a picture with words. */
function madeLook(templateId: string, label: string) {
  const t = madeNodeTemplates().find((x) => x.id === templateId)!;
  const fx = t.graph.nodes.find((n) => n.id === 'fx')!;
  const bg = t.graph.nodes.find((n) => n.id === 'bg')!;
  const txt = t.graph.nodes.find((n) => n.id === 'txt')!;
  return {
    nodes: <TrySpec[]>[
      { id: 'bg', type: 'pattern', label: 'Your picture (swap me)', at: [0, 0], params: bg.params },
      { id: 'txt', type: 'text', label: 'Your words', at: [340, 300], params: txt.params },
      { id: 'pic', type: 'merge', label: 'Picture and words', at: [680, 0], params: { mode: 'normal' } },
      { id: 'fx', type: 'group', label, at: [1020, 0], params: fx.params },
      out(1360),
    ],
    wires: ['bg>txt.size', 'bg>pic.background', 'txt>pic.foreground', 'pic>fx.in1', 'fx.out1>out'],
  };
}

export const TRIES: Try[] = [
  // Make it a node (PR 311)
  {
    id: 'b90-24-make-it-a-node',
    version: '0.90.0-beta.24',
    title: 'Make it a node',
    steps: [
      'Look at the picture: the words are torn sideways in rows and the red is pulled apart.',
      'Select the three nodes Tear rows, Red moves and Slide the rows: drag a box around them, or click one and Shift+click the others.',
      'Tap the blue "Make it a node" button that shows above them (on a phone: at the bottom). You can also right-click and choose "Make it a node…".',
      'Type a name such as Tape glitch and tap "Make node".',
    ],
    expect: 'The three nodes turn into one node called Tape glitch, in the same place, wired the same way. The picture does not change. A message says it is kept in the add menu under My nodes.',
    nodes: PARTS.nodes,
    wires: PARTS.wires,
    focus: 'out',
  },
  {
    id: 'b90-24-choose-settings',
    version: '0.90.0-beta.24',
    title: 'Choose which settings show',
    steps: [
      'Select Tear rows, Red moves and Slide the rows, then tap "Make it a node".',
      'Look at "Settings to show on the node". The settings you changed are already ticked. Untick one, and type a new name for another.',
      'Tap Main on one ticked setting so it says Advanced.',
      'Tap "Make node". Select the new node and look at its settings.',
    ],
    expect: 'The node shows only the ticked settings, under the names you typed. The one you set to Advanced is hidden until you tick "Advanced settings" below the others.',
    nodes: PARTS.nodes,
    wires: PARTS.wires,
    focus: 'out',
  },
  {
    id: 'b90-24-icon-and-how-to',
    version: '0.90.0-beta.24',
    title: 'Give it an icon and a how-to',
    steps: [
      'Select Tear rows, Red moves and Slide the rows, then tap "Make it a node".',
      'Pick a category (the drawer it goes in, and its color) and an icon.',
      'In "How to use, in one line" write what it does. Tap "Add a step" and write one or two short steps.',
      'Tap "Make node", then select the new node and tap the ? beside its description.',
    ],
    expect: 'The node shows your icon in its title bar and your category color. Your line is its description and your steps appear under the ?.',
    nodes: PARTS.nodes,
    wires: PARTS.wires,
    focus: 'out',
  },
  {
    id: 'b90-24-keep-and-share',
    version: '0.90.0-beta.24',
    title: 'Keep it and share it',
    steps: [
      'Select the node VHS tear. In the panel, tap Save as node… and tap Save node (it may already be kept if you made it yourself).',
      'Open the add menu (the Add button) and look under My nodes: your node is there with the same name.',
      'Tap the ⋯ beside it and choose Share….',
      'Open the downloaded .rsmps-node.json file in another project: drag it onto the graph.',
    ],
    expect: 'A small file is saved and dragging it onto a graph adds the same node, with its icon, its color, its how-to and the same settings on its face.',
    ...madeLook('made-vhs-tear', 'VHS tear'),
    focus: 'out',
  },
  {
    id: 'b90-24-look-inside',
    version: '0.90.0-beta.24',
    title: 'Look inside a ready-made node',
    steps: [
      'Look at the picture: blocks of the picture turn into big pixels, now and then. Select the node Block glitch and change Block size and Share of blocks.',
      'Tap Open in the panel (or double-click the node) to see how it is built.',
      'Look at the parts: Cells picks the blocks, Pixelate works only on them, and Random Bursts switches it on and off.',
      'Tap Graph in the bar at the top (or press Esc) to come back. More ready-made looks are on the start page under Build your own: RGB split, VHS tear and Scan jitter.',
    ],
    expect: 'You change the node from outside with two settings, and inside you see small ordinary nodes, wired the way you would wire them yourself.',
    ...madeLook('made-block-glitch', 'Block glitch'),
    focus: 'out',
  },

  // Sound and notes to points (PR 278)
  {
    id: 'b90-24-sound-to-points-ring',
    version: '0.90.0-beta.24',
    title: 'Sound to Points: a ring that dances',
    steps: [
      'Switch the Tone on: select it and press B, or tap the bypass button on its header.',
      'Press play.',
      'Change Shape to Wave line, then to Spectrum.',
      'Raise Points for a smoother line.',
    ],
    expect: 'Dots in a ring (spiral arms for a saw wave) that move with the sound; a line of dots for Wave line; dots standing on a pitch line for Spectrum.',
    nodes: [
      { id: 'tone', type: 'oscillator', label: 'Tone', at: [0, 0], off: true, params: { wave: 'saw', frequency: 110 } },
      { id: 'sp', type: 'sound-to-points', label: 'Sound to Points', at: [340, 0], params: { shape: 'circle', count: 96 } },
      { id: 'dp', type: 'draw-points', label: 'Draw Points', at: [680, 0] },
      out(1020),
    ],
    wires: ['tone>sp', 'sp.points>dp.points', 'dp>out'],
    focus: 'sp',
  },
  {
    id: 'b90-24-sound-to-points-copies',
    version: '0.90.0-beta.24',
    title: 'Sound to Points feeding Copies',
    steps: [
      'Switch the Tone on (select it and press B), then press play.',
      'Change the Tone\'s Pitch.',
      'Change Points on Sound to Points.',
    ],
    expect: 'A row of small shapes: the one at the pitch you play grows, the others stay small.',
    nodes: [
      { id: 'tone', type: 'oscillator', label: 'Tone', at: [0, 0], off: true },
      { id: 'sp', type: 'sound-to-points', label: 'Sound to Points', at: [340, 0], params: { shape: 'spectrum', count: 32 } },
      { id: 'cp', type: 'copies-on-points', label: 'Copies on Points', at: [680, 0] },
      out(1020),
    ],
    wires: ['tone>sp', 'sp.points>cp.points', 'cp.image>out'],
    focus: 'cp',
  },
  {
    id: 'b90-24-notes-to-points',
    version: '0.90.0-beta.24',
    title: 'Notes to Points',
    steps: [
      'Press play.',
      'Select the Keyboard. Hold A, D and G (or tap the on-screen piano).',
      'Let go.',
    ],
    expect: 'A dot for each held key, further right for higher keys and higher up for harder presses. The dots vanish when you let go.',
    nodes: [
      { id: 'kb', type: 'midi-keyboard', label: 'Keyboard', at: [0, 0] },
      { id: 'np', type: 'notes-to-points', label: 'Notes to Points', at: [340, 0] },
      { id: 'dp', type: 'draw-points', label: 'Draw Points', at: [680, 0] },
      out(1020),
    ],
    wires: ['kb>np', 'np.points>dp.points', 'dp>out'],
    focus: 'kb',
  },
  {
    id: 'b90-24-points-to-sound',
    version: '0.90.0-beta.24',
    title: 'Points to Sound: the way back',
    steps: [
      'Look at the Oscilloscope: the ball of points is scribbled on it.',
      'Switch the Audio Out on to hear it (tick its Enabled setting).',
      'Change Pitch on Points to Sound.',
    ],
    expect: 'A glowing scribble in the shape of the points. A higher Pitch is a higher sound.',
    nodes: [
      { id: 'ball', type: 'to-points', label: 'Ball of points', at: [0, 0], params: { from: 'shape' } },
      { id: 'ps', type: 'points-to-sound', label: 'Points to Sound', at: [340, 0] },
      { id: 'scope', type: 'oscilloscope', label: 'Oscilloscope', at: [680, 0], params: { style: 'xy' } },
      { id: 'spk', type: 'audio-out', label: 'Audio Out', at: [680, 300], params: { enabled: false } },
      out(1020),
    ],
    wires: ['ball.points>ps.points', 'ps>scope', 'ps>spk', 'scope>out'],
    focus: 'scope',
  },

  // Cache this shot and wire drag help (PR 309)
  {
    id: 'b90-24-cache-this-shot',
    version: '0.90.0-beta.24',
    title: 'Cache this shot',
    steps: [
      'Look at the graph: a fire in a 3D Scene is layered over a noisy picture in Stack Layers. Nothing is stored yet.',
      'Select Stack Layers, open Do more and press Cache this shot.',
      'Watch the bar at the bottom: it says which step it is on and has a Cancel button.',
    ],
    expect: 'A Cache / Bake node appears right after Stack Layers and takes over its wires. When the bar is done the node says "cached · plays from memory" and the shot plays smoothly. Delete the Cache / Bake node to undo.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noisy picture', at: [0, 0] },
      { id: 'fire', type: 'smoke-fire-3d', label: 'Fire', at: [0, 300] },
      { id: 'scene', type: 'scene-3d', label: '3D Scene', at: [340, 300] },
      { id: 'stack', type: 'stack', label: 'The finished shot', at: [680, 120] },
      out(1020, 120),
    ],
    wires: ['fire.model>scene.models', 'noise>stack.images', 'scene>stack.images', 'stack>out'],
    focus: 'stack',
  },
  {
    id: 'b90-24-wire-fit',
    version: '0.90.0-beta.24',
    title: 'Wires show what fits',
    steps: [
      'Press and hold the dot on the right of Tone Generator, and drag it slowly across the graph without letting go.',
      'Look at the dots: only the sound input of Mixer is lit, the picture inputs are dimmed.',
      'Let go on the Image input of Blur.',
      'Read the line at the bottom and press "Add Oscilloscope between".',
      'Press Undo once.',
    ],
    expect: 'A sound cannot go into a picture input says the line. The button adds an Oscilloscope with both wires, and one Undo removes it again.',
    nodes: [
      { id: 'tone', type: 'oscillator', label: 'Tone Generator', at: [0, 0] },
      { id: 'mix', type: 'mixer', label: 'Mixer', at: [400, 0] },
      { id: 'noise', type: 'noise', label: 'A picture', at: [0, 300] },
      { id: 'blur', type: 'blur', label: 'Blur', at: [400, 300] },
    ],
    wires: ['noise>blur'],
    focus: 'tone',
  },

  // Loop and Length (PR 313)
  {
    id: 'b90-24-loop-and-length',
    version: '0.90.0-beta.24',
    title: 'Loop and Length are separate',
    steps: [
      'Look at the transport bar under the picture: it says Loop 4 s, FPS 25, Length 1 loop. The colours turn once and close.',
      'Set Length to 3 loops. Press play: the same turn simply repeats three times.',
      'Set Loop to 2 s. The turn now runs twice as fast and still closes. Length keeps 3 loops (it is now 6 s).',
      'Change FPS to 12, then back to 25. Nothing gets faster or slower.',
    ],
    expect: 'One turn of colours per loop, however many loops the Length asks for. Changing FPS never changes the speed.',
    project: { duration: 4, fps: 25, loop: true },
    nodes: [
      { id: 'grad', type: 'gradient', label: 'One turn per loop', at: [0, 0], params: { animate: 'rotate', cycles: 1 } },
      out(340),
    ],
    wires: ['grad>out'],
    focus: 'out',
  },

  // Speed round 1 (PR 312)
  {
    id: 'b90-24-speed-look-back',
    version: '0.90.0-beta.24',
    title: 'Live trails draw Blur once',
    steps: [
      'Switch the Camera on: select it and press B, or tap the bypass button on its header.',
      'Wave your hand in front of the camera.',
      'Open the Speed panel and look at Blur.',
    ],
    expect: 'Trailing copies of your hand, smooth. The Speed panel shows Blur drawn once per frame, not once per echo.',
    nodes: [
      { id: 'cam', type: 'camera-in', label: 'Camera', at: [0, 0], off: true },
      { id: 'blur', type: 'blur', label: 'Blur', at: [340, 0] },
      { id: 'echo', type: 'echo', label: 'Echo', at: [680, 0] },
      out(1020),
    ],
    wires: ['cam>blur', 'blur>echo', 'echo>out'],
    focus: 'echo',
  },
  {
    id: 'b90-24-speed-finders',
    version: '0.90.0-beta.24',
    title: 'Finders keep up with a camera',
    steps: [
      'Switch the Camera on: select it and press B, or tap the bypass button on its header.',
      'Hold something bright in front of the camera and move it around.',
    ],
    expect: 'Boxes follow the bright things smoothly, a frame or two behind. The picture does not stop and wait.',
    nodes: [
      { id: 'cam', type: 'camera-in', label: 'Camera', at: [0, 0], off: true },
      { id: 'blobs', type: 'detect-blobs', label: 'Detect Blobs', at: [340, 300] },
      { id: 'ov', type: 'region-overlay', label: 'Region Overlay', at: [680, 0] },
      out(1020),
    ],
    wires: ['cam>blobs', 'cam>ov.image', 'blobs.regions>ov.regions', 'ov>out'],
    focus: 'ov',
  },
  {
    id: 'b90-24-speed-flag',
    version: '0.90.0-beta.24',
    title: 'Flag waves smoother',
    steps: [
      'Press play.',
      'Watch the flag wave for a few seconds.',
    ],
    expect: 'The same flag as before, with the same waving, but smoother.',
    project: { duration: 8, loop: false },
    nodes: [
      { id: 'sky', type: 'gradient', label: 'Your picture here', at: [0, 0], params: { angle: 0 } },
      { id: 'txt', type: 'text', label: 'Your words', at: [0, 700], params: { text: 'HELLO', fontSize: 260, weight: 900, color: [1, 1, 1, 1] } },
      { id: 'art', type: 'merge', label: 'Picture on the flag', at: [340, 0] },
      { id: 'flag', type: 'flag', label: 'Flag', at: [680, 0], params: { wind: 4, width: 2.2 } },
      out(1020),
    ],
    wires: ['sky>art.background', 'txt>art.foreground', 'art>flag.color', 'flag>out'],
    focus: 'flag',
  },
];
