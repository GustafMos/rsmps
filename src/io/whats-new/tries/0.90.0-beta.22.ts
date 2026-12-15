import type { Try, TrySpec } from '../types';

/** A floor, a camera and a 3D Scene that holds them (models are wired in by each try). */
const stage = (x: number, y: number, scene: Record<string, unknown> = {}): TrySpec[] => [
  { id: 'floor', type: 'object-3d', label: 'Floor', at: [x, y], params: { shape: 'plane', objectScale: 8, posY: -1, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1] } },
  { id: 'cam', type: 'camera', label: 'Camera', at: [x, y + 480], params: { rig: 'orbit', elevation: 35, azimuth: 0, distance: 8, targetY: 0 } },
  { id: 'room', type: 'scene-3d', label: '3D Scene', at: [x + 900, y], params: scene },
  { id: 'out', type: 'image-out', label: 'Output', at: [x + 1240, y], params: { enabled: false } },
];
const stageWires = ['floor.model>room.models', 'cam.camera>room.camera', 'room>out'];

export const TRIES: Try[] = [
  {
    id: 'b90-22-smoke-shadows',
    version: '0.90.0-beta.22',
    title: 'Smoke shadows',
    steps: [
      'Look at the picture: a fire burns on a floor next to a box, in a 3D Scene with Shadows on.',
      'Look at the floor behind and under the smoke.',
      'Select the 3D Scene and switch Shadows off, then on again.',
    ],
    expect: 'With Shadows on, a soft dark patch lies on the floor under the smoke, and the box throws a soft shaft of shadow into it. With Shadows off both are gone.',
    nodes: <TrySpec[]>[
      ...stage(0, 0, { shadows: true, lightElevation: 55, lightAzimuth: 90 }),
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D', at: [340, 0], params: { look: 'campfire' } },
      { id: 'box', type: 'object-3d', label: 'Box', at: [340, 480], params: { shape: 'cube', objectScale: 0.8, posX: 1.4, posY: -0.6, colorMode: 'override', baseColor: [0.9, 0.9, 0.9, 1] } },
    ],
    wires: [...stageWires, 'fire.model>room.models', 'box.model>room.models'],
    focus: 'room',
  },
  {
    id: 'b90-22-things-in-fire',
    version: '0.90.0-beta.22',
    title: 'Things in the fire',
    steps: [
      'Look at the picture: a sphere sits inside a fire, and the flames pass straight through it.',
      'Select the Smoke & Fire 3D. In the list "Things in the fire", switch the Sphere on.',
      'Look at the flames and smoke. Switch it off again to compare.',
    ],
    expect: 'With the sphere ticked, a real wire appears and the flames and smoke part round the sphere instead of passing through it. Untick it and they pass through again.',
    nodes: <TrySpec[]>[
      ...stage(0, 0),
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D', at: [340, 0], params: { look: 'campfire' } },
      { id: 'ball', type: 'object-3d', label: 'Sphere', at: [340, 480], params: { shape: 'sphere', objectScale: 0.6, posY: -0.5, colorMode: 'override', baseColor: [0.25, 0.5, 1, 1] } },
    ],
    wires: [...stageWires, 'fire.model>room.models', 'ball.model>room.models'],
    focus: 'fire',
  },
  {
    id: 'b90-22-blast-pushes',
    version: '0.90.0-beta.22',
    title: 'Blast pushes things',
    steps: [
      'Look at the picture: three boxes lie close to an explosion that has not gone off yet. They are already ticked on the Explosion 3D.',
      'Press play and watch at 0.5 seconds.',
      'Select the Explosion 3D, open Advanced and change Push, then press play again.',
    ],
    expect: 'At 0.5 seconds the explosion goes off and the three boxes fly outward and tumble. A bigger Push throws them farther.',
    nodes: <TrySpec[]>[
      ...stage(0, 0, { shadows: false }),
      { id: 'boom', type: 'explosion-3d', label: 'Explosion 3D', at: [340, 0], params: { goOffAt: 0.5 } },
      { id: 'b1', type: 'object-3d', label: 'Box 1', at: [340, 480], params: { shape: 'cube', objectScale: 0.5, posX: -0.9, posY: -0.7, colorMode: 'override', baseColor: [1, 0.45, 0.2, 1] } },
      { id: 'b2', type: 'object-3d', label: 'Box 2', at: [340, 960], params: { shape: 'cube', objectScale: 0.5, posX: 0.9, posY: -0.7, colorMode: 'override', baseColor: [0.35, 0.65, 0.95, 1] } },
      { id: 'b3', type: 'object-3d', label: 'Box 3', at: [340, 1440], params: { shape: 'cube', objectScale: 0.5, posX: 0, posY: -0.7, posZ: 0.9, colorMode: 'override', baseColor: [0.5, 0.85, 0.5, 1] } },
      {
        id: 'phys',
        type: 'physics',
        label: 'Physics',
        at: [0, 1000],
        params: {
          floor: true,
          floorHeight: -1,
          bodies: [
            { shape: 'box', size: [0.5, 0.5, 0.5], pos: [-0.9, -0.7, 0] },
            { shape: 'box', size: [0.5, 0.5, 0.5], pos: [0.9, -0.7, 0] },
            { shape: 'box', size: [0.5, 0.5, 0.5], pos: [0, -0.7, 0.9] },
          ],
        },
      },
    ],
    wires: [...stageWires, 'boom.model>room.models', 'b1.model>room.models', 'b2.model>room.models', 'b3.model>room.models', 'phys.motion1>b1.xform@motion', 'phys.motion2>b2.xform@motion', 'phys.motion3>b3.xform@motion', 'boom.blast>phys.blast'],
    focus: 'boom',
  },
  {
    id: 'b90-22-fire-shadows',
    version: '0.90.0-beta.22',
    title: 'Fire shadows',
    steps: [
      'Look at the picture: a fire burns beside a pillar, and the sun is low.',
      'Look at the floor behind the pillar, away from the fire.',
      'Select the 3D Scene and switch Fire shadows off, then on again.',
    ],
    expect: 'With Fire shadows on, the pillar throws a long flickering shadow away from the fire. With it off, that shadow is gone.',
    nodes: <TrySpec[]>[
      ...stage(0, 0, { shadows: true, fireShadows: true, lightElevation: 12, lightAzimuth: -60, ambient: 0.2 }),
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D', at: [340, 0], params: { look: 'campfire', sourceX: -1.6 } },
      { id: 'pillar', type: 'object-3d', label: 'Pillar', at: [340, 480], params: { shape: 'cylinder', objectScale: 0.7, posX: 0.4, posY: -0.3, colorMode: 'override', baseColor: [0.9, 0.9, 0.9, 1] } },
    ],
    wires: [...stageWires, 'fire.model>room.models', 'pillar.model>room.models'],
    focus: 'room',
  },
  {
    id: 'b90-22-room-points',
    version: '0.90.0-beta.22',
    title: 'Room points',
    steps: [
      'Look at Track Camera: it is wired to a made picture, and Track Camera is switched off. This one needs your own clip where the camera moves through a room.',
      'Wire your own clip into Track Camera, switch it on and press Track.',
      'Select Track Camera and open the Do more page. Press "Room points": a Draw Points appears, already wired to the room points and the camera.',
      'Scrub through the clip.',
    ],
    expect: 'With your own clip, dots hang in the room and stay stuck to it as the camera moves. With the made picture here nothing is tracked, so Draw Points stays empty.',
    nodes: <TrySpec[]>[
      { id: 'pic', type: 'pattern', label: 'Your clip (swap for a clip)', at: [0, 0], params: { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] } },
      { id: 'tc', type: 'track-camera', label: 'Track Camera', at: [340, 0], off: true },
      { id: 'draw', type: 'draw-points', label: 'Show room points', at: [680, 0] },
      { id: 'out', type: 'image-out', label: 'Output', at: [1020, 0], params: { enabled: false } },
    ],
    wires: ['pic>tc', 'tc.points>draw.points', 'tc.camera>draw.camera', 'draw>out'],
    focus: 'tc',
  },
];
