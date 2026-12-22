import type { Try } from '../types';

export const TRIES: Try[] = [
  // Orbit view speed (PR 342)
  {
    id: 'b90-32-orbit-lighter',
    version: '0.90.0-beta.32',
    title: 'Orbit view is lighter on 3D scenes',
    steps: [
      'Look at the picture: a floor, a shiny ball and a campfire in one 3D Scene, with one Camera wired to all four.',
      'Switch the viewer to Orbit view and drag on the picture. It follows your hand.',
      'Open the Speed panel. Only 3D Scene, Orbit view and Output are listed: the parts no longer draw a picture of their own.',
    ],
    expect: 'A scene that follows your hand while you orbit. The Speed panel lists only 3D Scene, Orbit view and Output, not the floor, ball or campfire.',
    nodes: [
      { id: 'floor', type: 'object-3d', at: [0, 0], label: 'Floor', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 10, posY: -0.5, colorMode: 'override', baseColor: [0.6, 0.6, 0.58, 1] } },
      { id: 'metal', type: 'material', at: [0, 576], label: 'Shiny', params: { model: 'metal', baseColor: [0.9, 0.85, 0.8, 1], roughness: 0.1 } },
      { id: 'ball', type: 'object-3d', at: [390, 576], label: 'Shiny ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.5, posY: -0.05 } },
      { id: 'fire', type: 'smoke-fire-3d', at: [390, 1152], label: 'Campfire', params: { look: 'campfire' } },
      { id: 'cam', type: 'camera', at: [780, 576], label: 'Camera', params: { rig: 'orbit', elevation: 24, azimuth: -10, distance: 4.4, fov: 40, targetY: -0.15 } },
      { id: 'scene', type: 'scene-3d', at: [1170, 576], label: '3D Scene' },
      { id: 'out', type: 'image-out', at: [1560, 576], label: 'Output', params: { enabled: false } },
    ],
    wires: ['metal.material>ball.material', 'floor.model>scene.models', 'ball.model>scene.models', 'fire.model>scene.models', 'cam.camera>floor.camera', 'cam.camera>ball.camera', 'cam.camera>fire.camera', 'cam.camera>scene.camera', 'scene>out'],
    focus: 'scene',
  },
  // Screen Wall
  {
    id: 'b90-32-screen-wall',
    version: '0.90.0-beta.32',
    title: 'Screen Wall',
    steps: [
      'Click Screen Wall. Look at the outlines on the picture: three numbered screens.',
      'Drag one screen on the picture to move it.',
      'Optional, with real devices: switch Screen Wall on to get the QR code, scan it with two phones and tap each. Then press "Use a joined phone as the camera" on a third phone, or Choose photo, and take one photo of the screens.',
    ],
    expect: 'Three numbered screen outlines over the picture. With real devices, the picture runs across both phones.',
    nodes: [
      { id: 'moving', type: 'noise', at: [0, 0], label: 'Moving picture', params: { scale: 380, octaves: 3, evolution: 2 } },
      {
        id: 'wall',
        type: 'screen-wall',
        at: [390, 0],
        label: 'Screen Wall',
        off: true,
        params: {
          aspect: 1.7778,
          screens: [
            { id: 's1', name: 'Phone', code: 0, w: 390, h: 844, quad: [[0.04, 0.12], [0.2, 0.12], [0.2, 0.88], [0.04, 0.88]] },
            { id: 's2', name: 'Tablet', code: 1, w: 820, h: 1180, quad: [[0.3, 0.1], [0.58, 0.1], [0.58, 0.9], [0.3, 0.9]] },
            { id: 's3', name: 'Monitor', code: 2, w: 1280, h: 720, quad: [[0.66, 0.25], [0.96, 0.25], [0.96, 0.75], [0.66, 0.75]] },
          ],
        },
      },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['moving>wall', 'wall>out'],
    focus: 'wall',
  },
  // Projector Camera
  {
    id: 'b90-32-projector-camera',
    version: '0.90.0-beta.32',
    title: 'Projector Camera',
    steps: [
      'Select the Projector Camera node. In the viewer press Pick, turn the box and tap six corners.',
      'Press Aim and drag each numbered cross a little.',
      'Look at the Points list in the Inspector.',
    ],
    expect: 'The box in the picture jumps so its corners sit under your crosses, and the list says "Solved" with how far off each point is.',
    nodes: [
      { id: 'moving', type: 'noise', at: [0, 0], label: 'What plays on the box', params: { scale: 180, octaves: 3, evolution: 2 } },
      { id: 'look', type: 'material', at: [260, 0], label: 'Lit by itself', params: { model: 'emissive' } },
      { id: 'box', type: 'object-3d', at: [520, 0], label: 'Box', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 1 } },
      { id: 'proj', type: 'projector-camera', at: [520, 380], label: 'Projector Camera', params: { view: 'pick' } },
      { id: 'scene', type: 'scene-3d', at: [820, 0], label: 'Scene seen from the projector' },
      { id: 'guides', type: 'stack', at: [1120, 0], label: 'Guides over the scene' },
      { id: 'out', type: 'image-out', at: [1420, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['moving>look.colorMap', 'look.material>box.material', 'box.model>scene.models', 'box.model>proj.model', 'proj.camera>scene.camera', 'scene>guides.images', 'proj.image>guides.images', 'guides>out'],
    focus: 'proj',
  },
];
