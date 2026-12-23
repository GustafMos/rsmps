import type { Try, TrySpec } from '../types';
import { Registry } from '../../../engine/define';
import { registerBuiltins } from '../../../engine/nodes';
import { findPreset, presetGroup } from '../../../engine/presets';
import { TEMPLATES } from '../../templates';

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

/** A 3D Scene with a free camera aimed at the things in it. */
const view = (x: number, camY: number, camZ: number, targetY: number, fov: number, extra: Record<string, unknown> = {}): TrySpec[] => [
  { id: 'cam', type: 'camera', at: [x, 800], label: 'Camera', params: { rig: 'free', posX: 0, posY: camY, posZ: camZ, targetY, fov } },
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

/** A plain backdrop behind the 3D Scene, so the picture is not see-through. */
const backdrop = (x: number, y: number, top: number[], bottom: number[]): TrySpec[] => [
  { id: 'sky', type: 'gradient', at: [x, y], label: 'Backdrop', params: { angle: 90, colors: [top, bottom] } },
  { id: 'back', type: 'merge', at: [x + 300, y], label: 'Scene on backdrop' },
];
const BACKDROP_WIRES = ['sky>back.background', 'scene>back.foreground'];
const DUSK: [number[], number[]] = [[0.1, 0.12, 0.18, 1], [0.3, 0.34, 0.44, 1]];

/** The "Ivy on a wall" template's own nodes and wires, with its Output off. Read when the try is, not when this file loads. */
const ivyWall = () => TEMPLATES.find((t) => t.id === 'ivy-on-a-wall')!.graph;
const ivyNodes = (): TrySpec[] => {
  const g = ivyWall();
  const top = Math.min(...g.nodes.map((n) => n.y));
  // a try draws its nodes taller than the template lays them: spread the rows
  return g.nodes.map((n) => ({
    id: n.id,
    type: n.type,
    at: [n.x, (n.y - top) * 2.2],
    ...(n.label ? { label: n.label } : {}),
    params: n.type === 'image-out' ? { enabled: false } : n.id === 'scene' ? { ...n.params, reflections: 'off' } : n.params,
  }));
};
const ivyWires = (): string[] => ivyWall().edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);

const CRATE = [
  'body = box 1.2 1.2 1.2 | at 0 0.66 0',
  'post = box 0.18 1.34 0.18 | bevel sharp 0.015 1',
  'wide = box 1.38 0.18 0.18 | bevel sharp 0.015 1',
  'deep = box 0.18 0.18 1.38 | bevel sharp 0.015 1',
  'brace = box 1.45 0.16 0.08 | bevel sharp 0.012 1 | rot 0 0 45',
  'body | join (post | at -0.6 0.67 -0.6) | join (post | at 0.6 0.67 -0.6) | join (post | at -0.6 0.67 0.6) | join (post | at 0.6 0.67 0.6) | join (wide | at 0 0.1 -0.6) | join (wide | at 0 1.24 -0.6) | join (wide | at 0 0.1 0.6) | join (wide | at 0 1.24 0.6) | join (deep | at -0.6 0.1 0) | join (deep | at -0.6 1.24 0) | join (deep | at 0.6 0.1 0) | join (deep | at 0.6 1.24 0) | join (brace | at 0 0.67 -0.62)',
].join('\n');

export const TRIES: Try[] = [
  {
    id: 'b90-55-save-glb',
    version: '0.90.0-beta.55',
    title: 'Save a 3D shape as a file',
    steps: ['Select 3D Object.', 'In the Inspector, under Save as 3D file, press Save as .glb.'],
    expect: 'A .glb file downloads and its size shows under the button. Opened in Blender or another .glb viewer, it is the cube.',
    nodes: [{ id: 'cube', type: 'object-3d', at: [0, 0], label: '3D Object', params: { shape: 'cube', baseColor: [0.85, 0.45, 0.2, 1] } }],
    wires: [],
    focus: 'cube',
  },
  {
    id: 'b90-55-walking-glb',
    version: '0.90.0-beta.55',
    title: 'Save a walking figure',
    steps: ['Select 3D Character.', 'In the Inspector, under Save as 3D file, leave With movement on and press Save as .glb.'],
    expect: 'It counts up in percent, then a .glb file downloads. Opened in Blender it has a skeleton, and it walks when you press play there.',
    nodes: [
      { id: 'walk', type: 'animation', at: [0, 0], label: 'Animation' },
      { id: 'man', type: 'character-3d', at: [300, 0], label: '3D Character', params: { rotY: 20, restFit: true } },
    ],
    wires: ['walk.body>man.pose'],
    focus: 'man',
    project: { duration: 2 },
  },
  {
    id: 'b90-55-wood-grain',
    version: '0.90.0-beta.55',
    title: 'Wood grain on a frame',
    steps: ['Look at the grain on the posts, the top beam and the slanted brace.', 'Select Oak, turn on Advanced settings and set Texture runs along to X.'],
    expect: 'At first the grain runs along every piece: up the posts, along the beam, along the brace. With X it lies across the posts.',
    nodes: [
      preset('oak', 'oak', [0, 0], 'Oak'),
      { id: 'frame', type: 'modeler-3d', at: [300, 0], label: 'Frame', params: { startShape: 'recipe', recipe: 'box 0.24 2.4 0.24 | at -1.6 1.2 0 | add (box 0.24 2.4 0.24 | at 1.6 1.2 0) | add (box 3.8 0.26 0.26 | at 0 2.5 0) | add (box 1.9 0.16 0.16 | rot 0 0 48 | at -0.8 1.2 0)', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
      ...view(600, 1.7, -5.6, 1.3, 30, { shadows: true }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['oak.out1>frame.material', 'frame.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-planks',
    version: '0.90.0-beta.55',
    title: 'Wood planks',
    steps: ['Select Wood planks and drag Size.', 'Turn on Advanced settings and drag Joint depth.'],
    expect: 'Boards with dark sunk joints, each board its own tone. The boards get bigger with Size, and the joints get deeper with them.',
    nodes: [
      preset('planks', 'wood-planks', [0, 0], 'Wood planks'),
      { id: 'top', type: 'modeler-3d', at: [300, 0], label: 'Table top', params: { startShape: 'recipe', recipe: 'box 2.4 0.2 1.5', objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
      ...view(600, 2.3, -2.4, -0.1, 34, { shadows: true, lightElevation: 55, lightAzimuth: -60 }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['planks.out1>top.material', 'top.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-wear',
    version: '0.90.0-beta.55',
    title: 'Wear on a crate',
    steps: [
      'Select Wear Mask and drag Strength up and down.',
      'Drag Breakup.',
      'Select Mix Material and set Edge height to -0.01.',
      'Select Painted wood, open Do more and press Moss on top.',
    ],
    expect: 'Bare metal along the edges of the crate: more or less of it, more ragged, then sunk below the paint. Last, moss on the top faces.',
    nodes: [
      { id: 'paint', type: 'material', at: [0, 0], label: 'Painted wood', params: { model: 'physical', baseColor: [0.1, 0.32, 0.42, 1], metallic: 0, roughness: 0.6 } },
      { id: 'metal', type: 'material', at: [0, 800], label: 'Bare metal', params: { model: 'physical', baseColor: [0.78, 0.74, 0.68, 1], metallic: 1, roughness: 0.32 } },
      { id: 'wear', type: 'wear-mask', at: [0, 1600], label: 'Wear Mask', params: { where: 'edges', width: 0.07, strength: 0.6, breakup: 0.5 } },
      { id: 'mix', type: 'mix-material', at: [320, 0], label: 'Mix Material' },
      { id: 'crate', type: 'modeler-3d', at: [640, 0], label: 'Crate', params: { startShape: 'recipe', recipe: CRATE, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 } },
      { id: 'cam', type: 'camera', at: [640, 800], label: 'Camera', params: { rig: 'free', posX: 1.9, posY: 2.5, posZ: -3.2, targetY: 0.66, fov: 34 } },
      { id: 'scene', type: 'scene-3d', at: [960, 0], label: '3D Scene', params: { reflections: 'off', antialiasing: 'auto', shadows: true, shadowDetail: 'sharp', lightAzimuth: -30, lightElevation: 50 } },
      ...backdrop(1280, 800, ...DUSK),
    ],
    wires: ['paint.material>mix.a', 'metal.material>mix.b', 'wear.mask>mix.where', 'mix.material>crate.material', 'crate.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-ivy',
    version: '0.90.0-beta.55',
    title: 'Ivy on a wall',
    steps: [
      'Select Ivy, drag Growth down to 0, then slowly up to 1.',
      'Change Seed.',
      'Change Plants.',
      'Select Camera and drag Angle around to about 55, to look at a corner.',
    ],
    expect: 'Ivy creeps up the wall, round the window and over the sill to the cap stones, and each Seed gives another plant. The stone courses run round the corner; the window, sill and lintel sit on the joints.',
    get nodes() {
      return ivyNodes();
    },
    get wires() {
      return ivyWires();
    },
    focus: 'out',
  },
  {
    id: 'b90-55-setts',
    version: '0.90.0-beta.55',
    title: 'Water between the stones',
    steps: ['Select Water over stones.', 'Drag Mix slowly from 0 to 1.'],
    expect: 'Water rises in the joints first, then covers the stones. Where it lies it is smooth and mirrors the sky.',
    nodes: [
      preset('setts', 'stone-setts', [0, 0], 'Stone setts'),
      { id: 'water', type: 'material', at: [0, 800], label: 'Water', params: { model: 'physical', baseColor: [0.05, 0.08, 0.1, 1], metallic: 0, roughness: 0.03 } },
      { id: 'mix', type: 'mix-material', at: [300, 0], label: 'Water over stones', params: { mask: 0, fill: 1, mirrors: true } },
      solid('ground', [600, 0], 'Ground', 'plane', [0, 0, 0], 2.2, [1, 1, 1, 1]),
      solid('post', [600, 800], 'Post', 'cylinder', [0.25, 0.24, 0.7], 0.34, [0.8, 0.3, 0.14, 1]),
      // the sky is a plain picture of its own: a soft evening, so the water mirrors color and not the studio's lamps
      { id: 'evening', type: 'gradient', at: [0, 1600], label: 'Evening sky', params: { angle: 90, colors: [[0.16, 0.3, 0.62, 1], [0.98, 0.72, 0.48, 1], [0.12, 0.1, 0.1, 1]] } },
      { id: 'sky', type: 'sky', at: [300, 1600], label: 'Sky', params: { sky: 'own', brightness: 1.8 } },
      ...view(900, 1.15, -2.3, 0.05, 38, { reflections: 'floor', shadows: true }),
    ],
    wires: ['setts.out1>mix.a', 'water.material>mix.b', 'mix.material>ground.material', 'ground.model>scene.models', 'post.model>scene.models', 'evening>sky.picture', 'sky.sky>scene.sky', 'cam.camera>scene.camera'],
    focus: 'scene',
  },
  {
    id: 'b90-55-plaster',
    version: '0.90.0-beta.55',
    title: 'Old plaster',
    steps: ['Select Old plaster and drag Fallen off from 0 to 1.', 'Set it back to about 0.35 and drag Cracks.', 'Drag Raised edge.'],
    expect: 'First whole plaster, then patches of brick with a brown broken edge. Cracks draws thin lines, Raised edge a pale rim around the holes.',
    nodes: [
      preset('plaster', 'old-plaster', [0, 0], 'Old plaster'),
      solid('wall', [300, 0], 'Wall', 'plane', [0, 0, 0], 1.15, [1, 1, 1, 1], { rotX: -90 }),
      ...view(600, 0, -4.3, 0, 34, { shadows: true, lightElevation: 35, lightAzimuth: -40 }),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['plaster.out1>wall.material', 'wall.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-contact',
    version: '0.90.0-beta.55',
    title: 'Ball on the ground',
    steps: ['Select 3D Scene, turn on Advanced settings and open Lighting.', 'Switch Firm contact off and look under the ball.', 'Switch it on again.'],
    expect: 'With Firm contact on, the shadow under the ball reaches the point where it touches, and the ball stops floating.',
    nodes: [
      solid('ball', [0, 0], 'Ball', 'sphere', [0, 0, 0], 1, [0.85, 0.32, 0.22, 1]),
      solid('floor', [0, 800], 'Floor', 'plane', [0, -0.952, 0], 5.5, [0.78, 0.78, 0.8, 1]),
      ...view(300, 0.3, -4.2, -0.6, 28, { contactShading: 0.6, contactFirm: true, shadows: false, ambient: 0.55, lightElevation: 60 }),
      ...backdrop(600, 800, ...DUSK),
    ],
    wires: ['ball.model>scene.models', 'floor.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-share',
    version: '0.90.0-beta.55',
    title: 'Your color survives sharing',
    steps: [
      'Select Brick and change Brick color.',
      'Open File, pick Share this look…, then press Save file (.rsmps.json).',
      'Press Open a shared file…, pick the file you just saved, press Open in a new tab, then press Close.',
      'Go back to the first Test this beta tab to mark how it went.',
    ],
    expect: 'The copy in the new tab has your brick color, not the one the preset came with.',
    where: 'computer',
    nodes: [
      preset('brick', 'brick', [0, 0], 'Brick'),
      solid('wall', [300, 0], 'Wall', 'plane', [0, 0, 0], 1.15, [1, 1, 1, 1], { rotX: -90 }),
      ...view(600, 0, -4.3, 0, 34),
      ...backdrop(900, 800, ...DUSK),
    ],
    wires: ['brick.out1>wall.material', 'wall.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-skins',
    version: '0.90.0-beta.55',
    title: 'A character with clothes',
    steps: [
      'No rigged .glb with separate clothes or a helmet? Skip this one. Else select 3D Character and, under Character, press Files and pick it.',
      'Press Play.',
    ],
    expect: 'The body, the clothes and the helmet move together, at a normal size. (A file with no animation stands still.)',
    nodes: [
      { id: 'man', type: 'character-3d', at: [0, 0], label: '3D Character', params: { rotY: 20, restFit: true } },
      solid('floor', [0, 800], 'Floor', 'plane', [0, -0.93, 0], 5.5, [0.62, 0.62, 0.65, 1]),
      ...view(300, 0.55, -4.6, -0.05, 32, { shadows: true }),
      ...backdrop(600, 800, ...DUSK),
    ],
    wires: ['man.model>scene.models', 'floor.model>scene.models', 'cam.camera>scene.camera', ...BACKDROP_WIRES],
    focus: 'back',
  },
  {
    id: 'b90-55-assistant',
    version: '0.90.0-beta.55',
    title: 'An assistant saves for you',
    steps: [
      'Open File, pick Settings…, then AI assistant. Switch on Let AI assistants use RSMPS.',
      'At Folder for assistants, press Choose folder and pick a folder.',
      'Connect your assistant with the line shown at Connect Claude Code.',
      'Ask it: "Make a title card that says Hello and save it as a picture."',
    ],
    expect: 'A finished PNG is in that folder. A file of yours with the same name is kept.',
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-55-command',
    version: '0.90.0-beta.55',
    title: 'The rsmps command',
    steps: [
      'Installed with the Windows installer? Go to the next step. Else open File, pick Settings…, then AI assistant, and at Command line press Install.',
      'Open a new terminal, type rsmps --help and press Enter.',
    ],
    expect: 'A list of commands, such as render.',
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-55-help',
    version: '0.90.0-beta.55',
    title: 'Known limitations in Help',
    steps: ['Select Depth from Image.', 'In the Inspector press ?, then Open in the handbook.', 'Scroll down to Known limitations.'],
    expect: 'A short list of what this node cannot do.',
    nodes: [
      { id: 'pic', type: 'gradient', at: [0, 0], label: 'Picture' },
      { id: 'depth', type: 'depth-estimate', at: [300, 0], label: 'Depth from Image' },
      { id: 'out', type: 'image-out', at: [700, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>depth.image', 'depth.depth>out'],
    focus: 'depth',
  },
];
