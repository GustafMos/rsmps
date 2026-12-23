import type { Try, TrySpec } from '../types';

/** A 3D Scene with a free camera aimed at the things in it. */
const view = (x: number, camY: number, camZ: number, targetY: number, fov: number, extra: Record<string, unknown> = {}): TrySpec[] => [
  { id: 'cam', type: 'camera', at: [x, 800], label: 'Camera', params: { rig: 'free', posX: 0, posY: camY, posZ: camZ, targetY, fov } },
  { id: 'scene', type: 'scene-3d', at: [x + 300, 0], label: '3D Scene', params: { reflections: 'off', antialiasing: 'auto', sunGlow: true, ...extra } },
];
const floor = (x: number, y: number, posY: number, color: number[] = [0.62, 0.62, 0.65, 1], objectScale = 5.5): TrySpec => ({ id: 'floor', type: 'object-3d', at: [x, y], label: 'Floor', params: { shape: 'plane', objectScale, rotX: 0, rotY: 0, rotZ: 0, posY, baseColor: color } });
/** A plain shape standing where it is put. */
const solid = (id: string, at: [number, number], label: string, shape: string, pos: [number, number, number], objectScale: number, color: number[], extra: Record<string, unknown> = {}): TrySpec => ({
  id,
  type: 'object-3d',
  at,
  label,
  params: { shape, objectScale, rotX: 0, rotY: 0, rotZ: 0, posX: pos[0], posY: pos[1], posZ: pos[2], baseColor: color, ...extra },
});

/** A plain backdrop behind the 3D Scene, so the picture is not see-through. */
const backdrop = (x: number, y: number, top: number[], bottom: number[]): TrySpec[] => [
  { id: 'sky', type: 'gradient', at: [x, y], label: 'Backdrop', params: { angle: 90, colors: [top, bottom] } },
  { id: 'back', type: 'merge', at: [x + 300, y], label: 'Scene on backdrop' },
];
const BACKDROP_WIRES = ['sky>back.background', 'scene>back.foreground'];

/** A live camera, a blur set to Draft and a Recorder: the chain both recording tries use. */
const RECORD: TrySpec[] = [
  { id: 'cam', type: 'camera-in', at: [0, 0], label: 'Your camera', off: true },
  { id: 'blur', type: 'lens-blur', at: [300, 0], label: 'Defocus', params: { radius: 24, quality: 'draft', highlightGain: 8 } },
  { id: 'rec', type: 'recorder', at: [600, 0], label: 'Recorder' },
];
const RECORD_WIRES = ['cam>blur.image', 'blur>rec.image'];

export const TRIES: Try[] = [
  {
    id: 'b90-54-best-clip',
    version: '0.90.0-beta.54',
    title: 'Smooth preview, best clip',
    steps: [
      'Select Your camera, press Bypass to switch it on, then press Play and allow the camera.',
      'Select Recorder and scroll down: Defocus is listed there as raised for the clip.',
      'Press Record, wait a few seconds, then press Stop.',
      'When it says Saved, play Recorder take from your Downloads. It is in Media too.',
    ],
    expect: 'The preview stays quick on Draft. The clip is made on High: a slightly smoother blur, seen best around bright lights. Switch Defocus off in that list to keep the draft look.',
    nodes: RECORD,
    wires: RECORD_WIRES,
    focus: 'rec',
    project: { workMode: 'live' },
  },
  {
    id: 'b90-54-take-project',
    version: '0.90.0-beta.54',
    title: 'Swap the camera for the clip',
    steps: [
      'Select Your camera, press Bypass to switch it on, then press Play and allow the camera.',
      'Select Recorder. Press Record, wait a few seconds, then press Stop.',
      'When the clip is made, press Open as new project.',
      'In the copy, press Play, then select Defocus and change Max blur.',
      'Go back to the Test this beta project to mark how it went.',
    ],
    expect: 'A copy opens with your recorded clip where the camera was, as long as the recording. (When you stop set to Open new project goes there without making the clip first.)',
    nodes: RECORD,
    wires: RECORD_WIRES,
    focus: 'rec',
    project: { workMode: 'live' },
  },
  {
    id: 'b90-54-walk',
    version: '0.90.0-beta.54',
    title: 'A person who acts',
    steps: ['Press Play.', 'Select Action Sequence and raise Hurt to 0.8.', 'Set Hand on to Belly.'],
    expect: 'The walk turns into a bent-over limp with a hand on the belly. Later the person drops to the knees and falls on one side.',
    nodes: [
      { id: 'act', type: 'action-sequence', at: [0, 0], label: 'Action Sequence', params: { actions: '0 walk\n8 kneel-down\n9.2 kneel blend=0.3\n11 fall-side\n12.7 lie-side' } },
      { id: 'man', type: 'character-3d', at: [300, 0], label: 'Person', params: { rotY: 40 } },
      floor(300, 800, -0.93),
      ...view(600, 0.55, -4.6, -0.2, 32, { shadows: true }),
      ...backdrop(900, 800, [0.1, 0.12, 0.18, 1], [0.3, 0.34, 0.44, 1]),
    ],
    wires: ['act.body>man.pose', 'man.model>scene.models', 'floor.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
    project: { duration: 14 },
  },
  {
    id: 'b90-54-spirit',
    version: '0.90.0-beta.54',
    title: 'Stars leave the body',
    steps: ['Press Play.', 'Select Spirit and raise Ghosts.', 'Change Color.'],
    expect: 'A figure made of stars lifts out of the lying person, turns upright and floats up, with fainter copies below it.',
    nodes: [
      { id: 'lie', type: 'action-sequence', at: [0, 0], label: 'Lie still', params: { actions: '0 lie-side' } },
      { id: 'fallen', type: 'character-3d', at: [300, 0], label: 'Fallen person', params: { rotY: 40, baseColor: [0.45, 0.3, 0.28, 1], colorMode: 'override' } },
      { id: 'float', type: 'action-sequence', at: [0, 800], label: 'Float', params: { actions: '0 float' } },
      { id: 'soul', type: 'character-3d', at: [300, 800], label: 'Spirit shape', params: { rotY: 0 } },
      floor(300, 1600, -0.93, [0.16, 0.18, 0.24, 1]),
      ...view(600, 1.3, -5, 0.05, 34, { sun: 0.45, ambient: 0.3 }),
      ...backdrop(900, 800, [0.01, 0.012, 0.03, 1], [0.07, 0.09, 0.16, 1]),
      { id: 'spirit', type: 'spirit', at: [1500, 0], label: 'Spirit', params: { start: 0.3, rise: 1.05, seconds: 3, ghosts: 2, stars: 900, size: 0.045, through: 0.35 } },
    ],
    wires: ['lie.body>fallen.pose', 'float.body>soul.pose', 'fallen.model>scene.models', 'floor.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES, 'back>spirit.picture', 'scene.depth>spirit.depth', 'cam.camera>spirit.camera', 'soul.model>spirit.shape', 'fallen.model>spirit.from'],
    focus: 'spirit',
    project: { duration: 6 },
  },
  {
    id: 'b90-54-snow',
    version: '0.90.0-beta.54',
    title: 'Snowfall',
    steps: ['Press Play.', 'Select Snowfall and change Wind.', 'Change Amount.'],
    expect: 'Snow falls in depth: near flakes are big and quick, far ones small, and they disappear behind the trees and the house. Wind blows them sideways.',
    nodes: [
      floor(0, 0, -1, [0.6, 0.66, 0.78, 1], 7),
      solid('house', [0, 800], 'House', 'cube', [0.2, -0.45, 0.6], 0.75, [0.55, 0.28, 0.2, 1], { rotY: 25 }),
      solid('roof', [0, 1600], 'Roof', 'pyramid', [0.2, 0.3, 0.6], 0.95, [0.22, 0.16, 0.2, 1], { rotY: 25 }),
      solid('tree1', [300, 0], 'Tree left', 'cone', [-1.7, -0.2, 0], 1.1, [0.12, 0.34, 0.22, 1]),
      solid('tree2', [300, 800], 'Tree right', 'cone', [1.8, -0.35, -0.5], 0.85, [0.14, 0.38, 0.25, 1]),
      solid('tree3', [300, 1600], 'Tree behind', 'cone', [-0.9, -0.15, 2.2], 1.15, [0.1, 0.28, 0.2, 1]),
      { id: 'sky', type: 'gradient', at: [600, 1600], label: 'Evening sky', params: { angle: 90, colors: [[0.05, 0.07, 0.16, 1], [0.24, 0.3, 0.46, 1]] } },
      ...view(600, 0.8, -6, -0.1, 34, { shadows: true }),
      { id: 'back', type: 'merge', at: [1200, 800], label: 'Sky behind' },
      { id: 'snow', type: 'snow-3d', at: [1500, 0], label: 'Snowfall', params: { amount: 5000, size: 0.035, wind: 0.15, box: 12 } },
    ],
    wires: ['floor.model>scene.models', 'house.model>scene.models', 'roof.model>scene.models', 'tree1.model>scene.models', 'tree2.model>scene.models', 'tree3.model>scene.models', 'cam.camera>scene.camera', 'sky>back.background', 'scene>back.foreground', 'back>snow.picture', 'scene.depth>snow.depth', 'cam.camera>snow.camera'],
    focus: 'snow',
  },
  {
    id: 'b90-54-retro',
    version: '0.90.0-beta.54',
    title: 'Old console look',
    steps: ['Select 3D Scene and open the Do more page of its settings.', 'Press Retro 3D look.', 'Press Play.', 'Press Undo once.'],
    expect: 'Small chunky pixels, corners that wobble and few colors. One Undo takes it all back.',
    nodes: [
      { id: 'tiles', type: 'texture-tiles', at: [0, 0], label: 'Checks', params: { layout: 'brick', columns: 4, rows: 4, offset: 0, gap: 0.04, bevel: 0.05, chips: 0, uneven: 0.6 } },
      { id: 'warm', type: 'gradient-map', at: [300, 0], label: 'Warm colors', params: { palette: [[0.75, 0.15, 0.1], [0.95, 0.6, 0.1], [0.98, 0.88, 0.35]] } },
      { id: 'cool', type: 'gradient-map', at: [300, 800], label: 'Cool colors', params: { palette: [[0.08, 0.2, 0.55], [0.1, 0.6, 0.6], [0.75, 0.95, 0.6]] } },
      { id: 'red', type: 'material', at: [600, 0], label: 'Warm paint', params: { model: 'plastic', baseColor: [1, 1, 1, 1] } },
      { id: 'blue', type: 'material', at: [600, 800], label: 'Cool paint', params: { model: 'plastic', baseColor: [1, 1, 1, 1] } },
      solid('cube', [900, 0], 'Block', 'cube', [-1.5, -0.1, 0], 0.9, [1, 1, 1, 1], { rotX: 0, rotY: 30, spinY: 1 }),
      solid('pyr', [900, 800], 'Pyramid', 'pyramid', [0.1, 0, 0.5], 1.15, [1, 1, 1, 1], { spinY: -1 }),
      solid('ring', [900, 1600], 'Ring', 'torus', [1.65, -0.05, -0.1], 0.85, [1, 1, 1, 1], { rotX: 55, spinY: 1 }),
      floor(900, 2400, -0.75, [0.3, 0.34, 0.45, 1]),
      { id: 'sky', type: 'sky', at: [900, 3200], label: 'Sky', params: { sky: 'night', brightness: 1.6 } },
      ...view(1200, 1.3, -6, -0.1, 32, { shadows: true }),
    ],
    wires: ['tiles.random>warm', 'tiles.random>cool', 'warm>red.colorMap', 'cool>blue.colorMap', 'red.material>cube.material', 'blue.material>pyr.material', 'red.material>ring.material', 'cube.model>scene.models', 'pyr.model>scene.models', 'ring.model>scene.models', 'floor.model>scene.models', 'sky.sky>scene.sky', 'cam.camera>scene.camera'],
    focus: 'scene',
  },
  {
    id: 'b90-54-cut',
    version: '0.90.0-beta.54',
    title: 'Camera cuts',
    steps: ['Press Play.', 'Select Camera Cut and set Blend to 0.5.', 'In Shot list change one of the times.'],
    expect: 'The picture jumps between three views about once a second. With Blend the camera glides from one view to the next, and your new time moves that change.',
    nodes: [
      solid('cube', [0, 0], 'Block', 'cube', [-1.2, -0.3, 0], 0.9, [0.85, 0.35, 0.25, 1], { rotY: 30 }),
      solid('ball', [0, 800], 'Ball', 'sphere', [0.2, -0.35, 0.4], 0.7, [0.95, 0.75, 0.3, 1]),
      solid('cone', [0, 1600], 'Cone', 'cone', [1.4, -0.25, -0.2], 0.85, [0.25, 0.6, 0.65, 1]),
      floor(300, 800, -0.78),
      { id: 'wide', type: 'camera', at: [300, 1600], label: 'Wide', params: { rig: 'free', posX: 0, posY: 1.2, posZ: -6.5, targetY: -0.3, fov: 34 } },
      { id: 'close', type: 'camera', at: [300, 2400], label: 'Close', params: { rig: 'free', posX: 2.6, posY: 0.2, posZ: -2.6, targetX: 0.6, targetY: -0.35, fov: 34 } },
      { id: 'above', type: 'camera', at: [300, 3200], label: 'From above', params: { rig: 'free', posX: -2.5, posY: 4, posZ: -3.2, targetY: -0.5, fov: 36 } },
      { id: 'cuts', type: 'camera-cut', at: [600, 1600], label: 'Camera Cut', params: { cuts: '0 1\n1 2\n2 3\n3 1' } },
      { id: 'scene', type: 'scene-3d', at: [900, 0], label: '3D Scene', params: { reflections: 'off', antialiasing: 'auto', shadows: true } },
      ...backdrop(900, 1600, [0.1, 0.12, 0.18, 1], [0.3, 0.34, 0.44, 1]),
    ],
    wires: ['cube.model>scene.models', 'ball.model>scene.models', 'cone.model>scene.models', 'floor.model>scene.models', 'wide.camera>cuts.cameras', 'close.camera>cuts.cameras', 'above.camera>cuts.cameras', 'cuts.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-54-timeline',
    version: '0.90.0-beta.54',
    title: 'Timeline line stays inside',
    steps: ['Press Play.', 'Wait 5 seconds.'],
    expect: 'The white line stops at the end of its bar, the Loop and … buttons stay clear, and the clock keeps counting.',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
    project: { duration: 2, keepGoing: true },
  },
  {
    id: 'b90-54-heavy',
    version: '0.90.0-beta.54',
    title: 'Heavy for a phone',
    steps: ['Select Your camera, press Bypass to switch it on, then press Play and allow the camera.', 'If the viewer shows Get the model, press it.', 'Under the picture, find Heavy for a phone.', 'Tap Use Automatic.'],
    expect: 'The notice goes away and the smoke moves more smoothly.',
    where: 'phone',
    nodes: [
      { id: 'cam', type: 'camera-in', at: [0, 0], label: 'Your camera', off: true },
      { id: 'depth', type: 'depth-live', at: [300, 0], label: 'Live Depth', params: { size: 'auto' } },
      { id: 'smoke', type: 'smoke-from-depth', at: [600, 0], label: 'Depth Smoke', params: { detail: 'normal' } },
    ],
    wires: ['cam>depth.image', 'cam>smoke.image', 'depth.depth>smoke.depth'],
    focus: 'smoke',
    project: { workMode: 'live' },
  },
];
