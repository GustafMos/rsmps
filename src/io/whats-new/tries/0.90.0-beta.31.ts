import type { Try } from '../types';

export const TRIES: Try[] = [
  // Raytraced viewport
  {
    id: 'b90-31-raytraced-orbit',
    version: '0.90.0-beta.31',
    title: 'Raytraced keeps up while you orbit',
    where: 'computer',
    steps: [
      'Look at the picture: a floor and a shiny ball in a 3D Scene with Raytraced ticked. It starts rough and sharpens in a few seconds, then stops.',
      'Switch the viewer to Orbit view and drag on the picture. It stays rough and quick, and follows your hand. The 3D Scene line says "Raytraced · moving".',
      'Let go. The picture sharpens at full size ("Raytraced · 12 of 16") until it says "done".',
      'Click the 3D Scene and look at Lighting: Viewport samples is how clean it gets while you work, Render samples is for a final render or export. Try 64 for Viewport samples.',
    ],
    expect: 'A rough picture that keeps up with your hand while you drag, then sharpens when you stop and does nothing more once it says done. On a phone you see the normal picture and a line saying raytraced pictures are made on a computer.',
    nodes: [
      { id: 'floor', type: 'object-3d', at: [0, 0], label: 'Floor', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 10, posY: -0.5, colorMode: 'override', baseColor: [0.6, 0.6, 0.58, 1] } },
      { id: 'metal', type: 'material', at: [0, 576], label: 'Shiny', params: { model: 'metal', baseColor: [0.9, 0.85, 0.8, 1], roughness: 0.1 } },
      { id: 'ball', type: 'object-3d', at: [390, 576], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.5, posY: -0.05 } },
      { id: 'sky', type: 'sky', at: [390, 1152], label: 'Sky', params: { sky: 'studio', brightness: 0.45 } },
      { id: 'cam', type: 'camera', at: [780, 576], label: 'Camera', params: { rig: 'orbit', elevation: 24, azimuth: -10, distance: 4.4, fov: 40, targetY: -0.15 } },
      { id: 'scene', type: 'scene-3d', at: [1170, 576], label: '3D Scene', params: { raytraced: true, rtViewSamples: 16, rtRenderSamples: 256, lightAzimuth: 150, lightElevation: 40, ambient: 0.15 } },
      { id: 'out', type: 'image-out', at: [1560, 576], label: 'Output', params: { enabled: false } },
    ],
    wires: ['metal.material>ball.material', 'floor.model>scene.models', 'ball.model>scene.models', 'sky.sky>scene.sky', 'cam.camera>scene.camera', 'scene>out'],
    focus: 'out',
  },
  // Projection Map
  {
    id: 'b90-31-projection-map',
    version: '0.90.0-beta.31',
    title: 'Projection Map: three surfaces',
    steps: [
      'Click Projection Map. Three surfaces sit on the picture, each showing a third of the grid.',
      'Tap surface 2 (Middle) on the picture to select it, then drag one of its corners.',
      'In the inspector, drag the Slice rectangle to choose which part of the picture it shows.',
      'Tick Highlight: the selected surface turns white so you can find it on the wall.',
    ],
    expect: 'Three pieces of the grid, each pinned to its own place. With Highlight on, the selected piece turns white.',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test pattern', params: { pattern: 'grid' } },
      {
        id: 'map',
        type: 'projection-map',
        at: [390, 0],
        label: 'Drag the corners',
        params: {
          selected: 's2',
          surfaces: [
            { id: 's1', name: 'Left', slice: [0, 0, 0.3333, 1], corners: [[0.04, 0.12], [0.3, 0.07], [0.3, 0.86], [0.04, 0.92]] },
            { id: 's2', name: 'Middle', slice: [0.3333, 0, 0.3333, 1], corners: [[0.37, 0.2], [0.64, 0.2], [0.64, 0.8], [0.37, 0.8]] },
            { id: 's3', name: 'Right', slice: [0.6667, 0, 0.3333, 1], corners: [[0.7, 0.07], [0.96, 0.13], [0.96, 0.92], [0.7, 0.86]] },
          ],
        },
      },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>map', 'map>out'],
    focus: 'map',
  },
  {
    id: 'b90-31-projectors-side-by-side',
    version: '0.90.0-beta.31',
    title: 'Projectors side by side',
    steps: [
      'Click Output and open Do more in the inspector.',
      'Find Projectors side by side, pick 2 projectors and press Set up projectors.',
      'Look at the graph: two rows of Crop, Edge Blend, Corner Pin and Output, named Projector 1 and 2, each with a Display row. Nothing opens until you press Start.',
      'Press undo. The two rows go away in one step.',
    ],
    expect: 'One wide picture split across two Outputs with soft seams where they overlap, each Output with its own Display row (switched off).',
    nodes: [
      { id: 'chart', type: 'test-pattern', at: [0, 0], label: 'Test pattern', params: { pattern: 'grid' } },
      { id: 'out', type: 'image-out', at: [390, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['chart>out'],
    focus: 'out',
  },
];
