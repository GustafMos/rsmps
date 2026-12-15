import type { Try, TrySpec } from '../types';

/** A made picture of colorful shapes (no media needed): the same look as the "Every thing its own look" template, with three shapes. */
const shapes = (x: number, y: number): TrySpec[] => [
  { id: 'bg', type: 'gradient', label: 'Dark background', at: [x, y], params: { kind: 'linear', colors: [[0.02, 0.02, 0.07], [0.06, 0.04, 0.1]] } },
  { id: 's0', type: 'shape', label: 'Colorful shape 1', at: [x, y + 480], params: { kind: 'ellipse', x: 0.2, y: 0.4, width: 0.26, height: 0.26, fill: [1, 0.2, 0.25, 1], sides: 6 } },
  { id: 's1', type: 'shape', label: 'Colorful shape 2', at: [x, y + 960], params: { kind: 'star', x: 0.5, y: 0.6, width: 0.28, height: 0.28, fill: [1, 0.85, 0.1, 1], sides: 6 } },
  { id: 's2', type: 'shape', label: 'Colorful shape 3', at: [x, y + 1440], params: { kind: 'polygon', x: 0.8, y: 0.4, width: 0.26, height: 0.26, fill: [0.1, 0.9, 0.4, 1], sides: 6 } },
  { id: 'm1', type: 'merge', label: 'Add shape 1', at: [x + 340, y] },
  { id: 'm2', type: 'merge', label: 'Add shape 2', at: [x + 680, y] },
  { id: 'm3', type: 'merge', label: 'Add shape 3', at: [x + 1020, y] },
];
const shapesWires = ['bg>m1.background', 's0>m1.foreground', 'm1>m2.background', 's1>m2.foreground', 'm2>m3.background', 's2>m3.foreground'];

/** The 3D scene of the "Frozen in space" template: a cube glides along a line, filmed by a slowly swaying camera. */
const room = (x: number, y: number): TrySpec[] => [
  { id: 'route', type: 'path-3d', label: 'Route of the cube', at: [x, y], params: { shape: 'line', size: 7, height: 0 } },
  { id: 'glide', type: 'follow-path', label: 'Glides along the route', at: [x + 300, y], params: { mode: 'once', face: false } },
  { id: 'cube', type: 'object-3d', label: 'The cube that moves', at: [x + 600, y], params: { shape: 'cube', objectScale: 0.7, baseColor: [1, 0.45, 0.2, 1], posY: 0 } },
  { id: 'cam', type: 'camera', label: 'Camera, slowly swaying', at: [x + 300, y + 480], params: { rig: 'orbit', distance: 6.5, elevation: 18, motion: 'sway', motionAmount: 0.15, cycles: 1, fov: 45 } },
  { id: 'room', type: 'scene-3d', label: '3D Scene', at: [x + 900, y] },
  { id: 'who', type: 'image-to-mask', label: 'What to freeze: the cube', at: [x + 1200, y + 260], params: { channel: 'alpha' } },
];
const roomWires = ['route.path>glide.path', 'glide.motion>cube.xform@motion', 'cube.model>room.models', 'cam.camera>room.camera', 'room>who'];

export const TRIES: Try[] = [
  {
    id: 'b90-21-freeze-into-points',
    version: '0.90.0-beta.21',
    title: 'Freeze into Points: cube statues',
    steps: [
      'Look at the picture: an orange cube glides across a 3D scene while the camera sways. Nothing is frozen yet.',
      'Press play and stop near the start. Select Freeze into Points and press Freeze now.',
      'Press play again, stop a bit later and press Freeze now. Do it a third time near the end.',
      'Press play: the cube moves on and the camera sways, but cube statues stay standing where you caught it.',
    ],
    expect: 'Three statues made of small cubes are left behind in the room, one for each time you pressed Freeze now, and the camera sways around them.',
    nodes: <TrySpec[]>[
      ...room(0, 0),
      { id: 'fz', type: 'freeze-to-points', label: 'Freeze into Points: the statues', at: [1500, 60], params: { depthIs: 'scene', detail: 5000 } },
      { id: 'bg', type: 'gradient', label: 'Backdrop', at: [1500, 420], params: { angle: 90, colors: [[0.07, 0.06, 0.16], [0.28, 0.2, 0.45]] } },
      { id: 'show', type: 'merge', label: 'Statues over the backdrop', at: [1800, 160] },
      { id: 'out', type: 'image-out', label: 'Output', at: [2100, 160], params: { enabled: false } },
    ],
    wires: [...roomWires, 'room>fz.image', 'who.mask>fz.mask', 'room.depth>fz.depth', 'cam.camera>fz.camera', 'bg>show.background', 'fz>show.foreground', 'show>out'],
    focus: 'fz',
  },
  {
    id: 'b90-21-solid-cubes',
    version: '0.90.0-beta.21',
    title: 'Draw Points: solid cubes',
    steps: [
      'Look at the picture: a star made of round dots.',
      'Select Draw Points and change Look to Solid cubes.',
      'Change Size to 1.5, then to 0.5.',
    ],
    expect: 'Each dot becomes a small solid box. Near boxes hide far ones, so the star looks like a pile of little blocks. A bigger Size makes the blocks bigger.',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'shape', label: 'A picture', at: [0, 0], params: { kind: 'star', width: 0.6, height: 0.6 } },
      { id: 'topts', type: 'to-points', label: 'Make points', at: [340, 0], params: { from: 'picture', step: 12 } },
      { id: 'draw', type: 'draw-points', label: 'Show points', at: [680, 0] },
    ],
    wires: ['pic>topts.picture', 'topts.points>draw.points'],
    focus: 'draw',
  },
  {
    id: 'b90-21-freeze-setup',
    version: '0.90.0-beta.21',
    title: 'Do more: freeze something in this shot',
    steps: [
      'Look at Track Camera: it is wired to a made picture. In a real project you would wire your own shot into it.',
      'Select Track Camera and open the Do more page.',
      'Press "Freeze something in this shot". A Person Mask, an AI Depth and Freeze into Points appear, already wired.',
      'Scrub to a moment and press Freeze now on Freeze into Points. Template "Frozen in space" shows the finished idea with no clip needed.',
    ],
    expect: 'Three new nodes appear next to Track Camera in one step, wired to the shot and its camera, and you can undo them in one step.',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'pattern', label: 'Your shot (swap for a clip)', at: [0, 0], params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
      { id: 'tc', type: 'track-camera', label: 'Track Camera', at: [340, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [680, 0], params: { enabled: false } },
    ],
    wires: ['pic>tc', 'tc>out'],
    focus: 'tc',
  },
  {
    id: 'b90-21-cut-to-object',
    version: '0.90.0-beta.21',
    title: 'Effects On Regions: Cut to object shape',
    steps: [
      'Look at the picture: the shapes are found and each gets its own look, cut to its outline.',
      'Select Effects On Regions and change Cut to to Box: the looks fill a square around each shape.',
      'Change Cut to back to Object shape, then to Automatic.',
    ],
    expect: 'With Object shape (and Automatic) each look follows the real edge of its shape: star points and round edges stay. With Box it fills a square.',
    nodes: <TrySpec[]>[
      ...shapes(0, 0),
      { id: 'find', type: 'detect-blobs', label: 'Finds bright shapes', at: [1360, 0], params: { mode: 'saturated', threshold: 0.5, blur: 3, label: 'blob', maxSize: 30, mergeDistance: 0 } },
      { id: 'fx', type: 'region-fx', label: 'A different look on each', at: [1700, 0], params: { fxA: 'invert', fxB: 'tint', fxC: 'pixelate', fxD: 'hide', give: 'random', cut: 'object' } },
      { id: 'out', type: 'image-out', label: 'Output', at: [2040, 0], params: { enabled: false } },
    ],
    wires: [...shapesWires, 'm3>find', 'm3>fx.image', 'find.regions>fx.regions', 'fx>out'],
    focus: 'fx',
  },
  {
    id: 'b90-21-find-objects',
    version: '0.90.0-beta.21',
    title: 'Find Objects: things with a name',
    steps: [
      'Look at Find Objects: it is wired to a made picture of shapes. Shapes are not everyday things, so it finds nothing here and says so.',
      'Wire a photo or a clip with a person, a cup or a banana in it into Video or camera instead.',
      'Look at the picture: each thing found is tinted, boxed and named, with its real outline.',
      'Type "cup" in Look for to keep only cups.',
    ],
    expect: 'On a photo with everyday things, each one is tinted with its own outline and a name (person, cup...). With "cup" in Look for, only cups stay. If it cannot start on a device it uses boxes and says so.',
    nodes: <TrySpec[]>[
      ...shapes(0, 0),
      { id: 'things', type: 'find-objects', label: 'Find Objects', at: [1360, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1700, 0], params: { enabled: false } },
    ],
    wires: [...shapesWires, 'm3>things.image', 'things.image>out'],
    focus: 'things',
  },
  {
    id: 'b90-21-find-objects-setups',
    version: '0.90.0-beta.21',
    title: 'Find Objects: one-step looks',
    steps: [
      'Select Find Objects and open the Do more page.',
      'Press "Give each thing its own look". Track, Effects On Regions and name tags appear, already wired.',
      'Press Undo, then try "Name tags on things".',
      'Pick a name under "Which thing to freeze" and press "Freeze one object into 3D".',
    ],
    expect: 'Each button adds its nodes already wired, in one undo step, and the picture changes right away. Wire your own photo or clip in to see real things.',
    nodes: <TrySpec[]>[
      ...shapes(0, 0),
      { id: 'things', type: 'find-objects', label: 'Find Objects', at: [1360, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1700, 0], params: { enabled: false } },
    ],
    wires: [...shapesWires, 'm3>things.image', 'things.image>out'],
    focus: 'things',
  },
  {
    id: 'b90-21-recorder-quality',
    version: '0.90.0-beta.21',
    title: 'Recorder: sharp, steady clips',
    steps: [
      'Look at the Recorder: it is fed by a moving gradient and records nothing until you press Record.',
      'Select Recorder, press Record, wait a few seconds and press Stop.',
      'Open Media and play the new clip.',
      'To try it on a real camera, put a Webcam in front of the Recorder and switch it on.',
    ],
    expect: 'A sharp, steady clip with smooth color and no doubled or skipped frames, at the full size of the picture. It appears in Media.',
    nodes: <TrySpec[]>[
      { id: 'grad', type: 'gradient', label: 'Moving gradient', at: [0, 0], params: { kind: 'linear', colors: [[0.95, 0.2, 0.5], [0.1, 0.2, 0.9]] } },
      { id: 'move', type: 'scroll', label: 'Slide it', at: [340, 0], params: { cyclesX: 1, cyclesY: 0 } },
      { id: 'rec', type: 'recorder', label: 'Recorder', at: [680, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1020, 0], params: { enabled: false } },
    ],
    wires: ['grad>move', 'move>rec', 'rec>out'],
    focus: 'rec',
  },
  {
    id: 'b90-21-camera-1080',
    version: '0.90.0-beta.21',
    title: 'Webcam: sharp on Auto',
    where: 'phone',
    steps: [
      'Look at Webcam: it starts switched off, so no camera opens.',
      'Switch it on (the button on its header, or select it and press B) and allow the camera.',
      'Leave Resolution on Auto and look at the picture.',
      'Look at the size the Webcam panel reports.',
    ],
    expect: 'A sharp picture, not soft or noisy. The size shows 1920 x 1080 (or the most your camera gives, up to that).',
    nodes: <TrySpec[]>[
      { id: 'cam', type: 'camera-in', label: 'Webcam', at: [0, 0], off: true, params: { resolution: 'auto' } },
      { id: 'out', type: 'image-out', label: 'Output', at: [340, 0], params: { enabled: false } },
    ],
    wires: ['cam>out'],
    focus: 'cam',
  },
  {
    id: 'b90-21-phone-no-zoom',
    version: '0.90.0-beta.21',
    title: 'Phone: the page never zooms',
    where: 'phone',
    steps: [
      'On your phone, drag a node across the graph.',
      'Pinch the graph with two fingers.',
      'Open the search and type with the keyboard up.',
      'Look at the whole app after each step.',
    ],
    expect: 'The graph moves and zooms, but the page itself never zooms, shifts or shows black space. If it ever slips, it snaps back by itself.',
    nodes: <TrySpec[]>[
      { id: 'grad', type: 'gradient', label: 'Gradient', at: [0, 0] },
      { id: 'pix', type: 'pixelate', label: 'Pixelate', at: [340, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [680, 0], params: { enabled: false } },
    ],
    wires: ['grad>pix', 'pix>out'],
    focus: 'pix',
  },
];
