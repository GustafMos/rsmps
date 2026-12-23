import type { Try, TrySpec } from '../types';
import { Registry } from '../../../engine/define';
import { registerBuiltins } from '../../../engine/nodes';
import { findPreset, presetGroup } from '../../../engine/presets';
import { gogglesGraph } from '../../templates-goggles';

let presetRegistry: Registry | null = null;
/**
 * A material preset exactly as the app places it: one closed group with a few settings on its face. Built when the try is, not when
 * this file loads.
 */
const preset = (id: string, preset: string, at: [number, number], label: string): TrySpec => ({
  id,
  type: 'group',
  at,
  label,
  get params() {
    if (!presetRegistry) {
      presetRegistry = new Registry();
      registerBuiltins(presetRegistry);
    }
    return presetGroup(findPreset('material', preset)!, presetRegistry).params;
  },
});

/** A 3D Scene with a camera that circles the things in it ("Angle around", "Height angle", "Distance"). */
const view = (x: number, azimuth: number, elevation: number, distance: number, targetY: number, fov: number, extra: Record<string, unknown> = {}, targetX = 0): TrySpec[] => [
  { id: 'cam', type: 'camera', at: [x, 800], label: 'Camera', params: { rig: 'orbit', azimuth, elevation, distance, targetX, targetY, fov } },
  { id: 'scene', type: 'scene-3d', at: [x + 300, 0], label: '3D Scene', params: { reflections: 'off', antialiasing: 'auto', sunGlow: true, shadowDetail: 'sharp', ...extra } },
];
/** A plain shape standing where it is put. */
const solid = (id: string, at: [number, number], label: string, shape: string, pos: [number, number, number], objectScale: number, color: number[], extra: Record<string, unknown> = {}): TrySpec => ({
  id,
  type: 'object-3d',
  at,
  label,
  params: { shape, objectScale, rotX: 0, rotY: 0, rotZ: 0, posX: pos[0], posY: pos[1], posZ: pos[2], baseColor: color, ...extra },
});
/** A shape written as a 3D Modeler recipe. */
const recipe = (id: string, at: [number, number], label: string, lines: string): TrySpec => ({
  id,
  type: 'modeler-3d',
  at,
  label,
  params: { startShape: 'recipe', recipe: lines, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 },
});

/** A plain backdrop behind the 3D Scene, so the picture is not see-through. */
const backdrop = (x: number, y: number, top: number[], bottom: number[]): TrySpec[] => [
  { id: 'sky', type: 'gradient', at: [x, y], label: 'Backdrop', params: { angle: 90, colors: [top, bottom] } },
  { id: 'back', type: 'merge', at: [x + 300, y], label: 'Scene on backdrop' },
];
const BACKDROP_WIRES = ['sky>back.background', 'scene>back.foreground'];
const DUSK: [number[], number[]] = [[0.1, 0.12, 0.18, 1], [0.3, 0.34, 0.44, 1]];

/** The "Goggles in the rain" nodes and wires, with its Output off. Read when the try is, not when this file loads. */
const gogglesNodes = (): TrySpec[] => {
  const g = gogglesGraph();
  const top = Math.min(...g.nodes.map((n) => n.y));
  // a try draws its nodes taller than the template lays them: spread the rows
  return g.nodes.map((n) => ({
    id: n.id,
    type: n.type,
    at: [n.x, (n.y - top) * 2.2],
    ...(n.label ? { label: n.label } : {}),
    // the camera comes closer than in the template, so the drops can be seen
    params: n.type === 'image-out' ? { ...n.params, enabled: false } : n.id === 'cam' ? { ...n.params, distance: 2.6 } : n.params,
  }));
};
const gogglesWires = (): string[] => gogglesGraph().edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);

const clip = (id: string, source: number, start: number, name: string) => ({ id, kind: 'video', source, track: 0, start, in: 0, duration: 3, fadeIn: 0, fadeOut: 0, level: 1, name });
/** A gradient and a noise, one after the other on a Media Timeline. */
const timeline = (): TrySpec[] => [
  { id: 'a', type: 'gradient', label: 'Picture one', at: [0, 0] },
  { id: 'b', type: 'noise', label: 'Picture two', at: [0, 800] },
  { id: 'tl', type: 'media-timeline', label: 'Media Timeline', at: [320, 0], params: { edit: { clips: [clip('c0', 0, 0, 'Gradient'), clip('c1', 1, 3, 'Noise')] } } },
  { id: 'out', type: 'image-out', label: 'Output', at: [640, 0], params: { enabled: false } },
];
const TIMELINE_WIRES = ['a>tl.clips', 'b>tl.clips', 'tl>out'];

export const TRIES: Try[] = [
  {
    id: 'b90-56-rain',
    version: '0.90.0-beta.56',
    title: 'Rain on goggles',
    steps: [
      'Press Play and watch the lenses for three seconds.',
      'Drag around the goggles. On a computer hold the middle mouse button (or Alt) and drag. On a phone press Orbit view, then drag with one finger.',
      'Select Rain, switch on Advanced settings and set Fine drops to 0.',
      'Set Rain around to 0.',
    ],
    expect: 'Drops of very different sizes lie flat on the goggles, merge, run down and leave trails. No balls stand off the surface or hang in the air.',
    get nodes() {
      return gogglesNodes();
    },
    get wires() {
      return gogglesWires();
    },
    focus: 'out',
    project: { width: 1280, height: 800, fps: 24, duration: 4, loop: false },
  },
  {
    id: 'b90-56-fit',
    version: '0.90.0-beta.56',
    title: 'Whole bricks on every piece',
    steps: [
      'Select Camera and drag Angle around slowly, to look round a corner.',
      'Select Brick and, in the Inspector, press Place on node graph.',
      'Select Bricks, switch on Advanced settings and set Texture placed by to Wrapped box. Do the same on Mortar.',
      'Set both back to Fit to pieces.',
    ],
    expect: 'Whole bricks and courses on the wall, the pillar, the cap and the sill, turning the corners. With Wrapped box they are cut at the edges.',
    nodes: [
      preset('brick', 'brick', [0, 0], 'Brick'),
      recipe('wall', [300, 0], 'Wall', 'box 2.6 1.7 0.34 | at 0 0.85 0 | add (box 0.46 2.1 0.56 | at -1.4 1.05 0) | add (box 2.66 0.2 0.52 | at 0.16 1.8 0) | add (box 1.1 0.16 0.3 | at 0.25 0.85 -0.26)'),
      ...view(600, 40, 20, 5, 1.15, 32, { shadows: true, lightElevation: 42, lightAzimuth: -30 }, -0.55),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['brick.out1>wall.material', 'wall.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-56-corners',
    version: '0.90.0-beta.56',
    title: 'Worn corners',
    steps: [
      'Look at the near corner of the cube. Select Camera and drag Distance down to come closer.',
      'Select Old plaster and, in the Inspector, press Place on node graph.',
      'On Mortar, Bricks, Base coat, Plaster and Broken edge, switch on Advanced settings and set Worn edges to 0.',
    ],
    expect: 'At first the corners are rounded and chipped. With Worn edges at 0 on all five they are sharp.',
    nodes: [
      preset('plaster', 'old-plaster', [0, 0], 'Old plaster'),
      solid('cube', [300, 0], 'Cube', 'cube', [0, 0, 0], 1, [1, 1, 1, 1]),
      ...view(600, 38, 24, 4.6, 0, 30, { shadows: true, lightElevation: 38, lightAzimuth: -55 }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['plaster.out1>cube.material', 'cube.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-56-damp',
    version: '0.90.0-beta.56',
    title: 'Damp wall',
    steps: ['Select Old plaster and drag Damp down to 0, then slowly up to 1.', 'Switch on Advanced settings and drag Rain streaks.'],
    expect: 'A darker, slightly green stain climbs from the ground with Damp. Rain streaks draws thin dirty runs under the sill.',
    nodes: [
      preset('plaster', 'old-plaster', [0, 0], 'Old plaster'),
      recipe('wall', [300, 0], 'Wall', 'box 3 2 0.3 | at 0 1 0 | add (box 1.5 0.14 0.56 | at 0.1 1.25 -0.1)'),
      ...view(600, 16, 8, 6.2, 1, 32, { shadows: true, lightElevation: 45, lightAzimuth: -35 }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['plaster.out1>wall.material', 'wall.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-56-desk',
    version: '0.90.0-beta.56',
    title: 'Worn tabletop',
    steps: ['Look at the wood where the lamp shines on it.', 'Select Camera and drag Angle around: watch the shine move over the wood.', 'Select Worn tabletop, drag Scratches down to 0, then back up.'],
    expect: 'A dull, uneven sheen with hairline scratches that show only where the light falls on the wood. At 0 the scratches are gone.',
    nodes: [
      preset('desk', 'worn-tabletop', [0, 0], 'Worn tabletop'),
      solid('top', [300, 0], 'Table top', 'plane', [0, 0, 0], 1.2, [1, 1, 1, 1]),
      { id: 'lamp', type: 'light-3d', at: [300, 800], label: 'Light', params: { kind: 'point', posX: 0.2, posY: 0.7, posZ: 1.1, brightness: 3, color: [1, 0.86, 0.66, 1] } },
      ...view(600, 24, 34, 1.5, 0, 34, { sun: 0.08, ambient: 0.35 }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['desk.out1>top.material', 'top.model>scene.models', 'lamp.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-56-own-size',
    version: '0.90.0-beta.56',
    title: 'Save a character at its own size',
    steps: [
      'Select 3D Character and, under Character, press Files and pick a .glb of your own.',
      "In the Inspector, under Save as 3D file, switch on File's own size and press Save as .glb.",
    ],
    expect: "A .glb file downloads with the size the character has in its own file. With no file picked there is no such switch, and a note says the built-in figure was saved.",
    nodes: [{ id: 'man', type: 'character-3d', at: [0, 0], label: '3D Character', params: { rotY: 20, restFit: true } }],
    wires: [],
    focus: 'man',
  },
  {
    id: 'b90-56-trim',
    version: '0.90.0-beta.56',
    title: 'Trim at a cut',
    steps: [
      'Select Media Timeline and press Open editor. Two clips touch, with a round + on the cut.',
      'Drag the + to the left, then press Undo.',
      'Drag the + to the right, then press Undo.',
      'Click the +.',
    ],
    expect: 'Dragging left shortens the first clip, dragging right shortens the second. A click opens a menu with Add transition.',
    nodes: timeline(),
    wires: TIMELINE_WIRES,
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
  {
    id: 'b90-56-loop-sound',
    version: '0.90.0-beta.56',
    title: 'Loop without a click',
    steps: [
      'Select Drum Machine and press the Bypass button on its header to switch it on.',
      'Press Enable audio if it shows, then press Play.',
      'Listen for a minute. The loop starts over every 4 seconds.',
    ],
    expect: 'A steady beat with no click or jump when the loop starts over.',
    nodes: [
      { id: 'drums', type: 'drum-machine', at: [0, 0], label: 'Drum Machine', off: true },
      { id: 'spk', type: 'audio-out', at: [340, 0], label: 'Audio Output', params: { enabled: false } },
    ],
    wires: ['drums.audio>spk.audio'],
    focus: 'drums',
    project: { duration: 4, loop: true },
  },
  {
    id: 'b90-56-two-taps',
    version: '0.90.0-beta.56',
    title: 'Connect with two taps',
    where: 'phone',
    steps: ['Open Graph, hold the phone sideways and tap the Frame button above the graph.', "Tap Noise's Image dot.", "Tap Blur's Image dot."],
    expect: 'Noise and Blur are side by side on the screen. A bar says "Tap an input to connect", then a wire runs to Image, not to Mask.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise' },
      // close together: all three must fit a phone held sideways
      { id: 'blur', type: 'blur', at: [280, 0], label: 'Blur' },
      { id: 'out', type: 'image-out', at: [560, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['blur>out'],
    focus: 'out',
  },
  {
    id: 'b90-56-export-names',
    version: '0.90.0-beta.56',
    title: 'Names in Export',
    where: 'phone',
    steps: ['Tap More, scroll down and tap Export….'],
    expect: 'Both names, Poster and Loop, can be read, each with its own switch and type.',
    nodes: [
      { id: 'pic', type: 'gradient', at: [0, 0], label: 'Picture' },
      { id: 'poster', type: 'image-out', at: [340, 0], label: 'Poster', params: { enabled: false, kind: 'image' } },
      { id: 'loop', type: 'image-out', at: [340, 800], label: 'Loop', params: { enabled: false, kind: 'video' } },
    ],
    wires: ['pic>poster', 'pic>loop'],
    focus: 'poster',
  },
  {
    id: 'b90-56-sideways',
    version: '0.90.0-beta.56',
    title: 'Phone sideways',
    where: 'phone',
    steps: [
      'Tap Media, then turn the phone sideways and scroll down.',
      'Open Graph, tap Media Timeline, open Inspector and press Open editor.',
    ],
    expect: 'In Media the filters come first and Outputs below them. Edit video shows the tracks (scroll for the lowest), with Undo and Redo beside Done.',
    nodes: timeline(),
    wires: TIMELINE_WIRES,
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
  {
    id: 'b90-56-share-phone',
    version: '0.90.0-beta.56',
    title: 'Share this look on a phone',
    where: 'phone',
    steps: ['Tap More, scroll down and tap Share this look….'],
    expect: 'A box with the buttons Save file (.rsmps.json) and Copy link.',
    nodes: [
      { id: 'grad', type: 'gradient', at: [0, 0], label: 'Gradient' },
      { id: 'out', type: 'image-out', at: [340, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['grad>out'],
    focus: 'out',
  },
];
