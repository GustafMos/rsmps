import type { Try } from '../types';

export const TRIES: Try[] = [
  // High precision (pro overhaul, phase 6b)
  {
    id: 'b90-28-high-precision',
    version: '0.90.0-beta.28',
    title: 'Smoother gradients (High precision)',
    steps: [
      'Look at the Output: a dark gradient pushed through Exposure down and up. Look closely for steps (bands) in it.',
      'Open Project settings (click empty space on the graph) and find Canvas.',
      'Switch High precision on. The bands fade into a smooth gradient.',
      'Switch it off again to compare. If the switch is greyed, this device cannot do it.',
    ],
    expect: 'With High precision off the dark gradient shows visible steps after Exposure. With it on the same gradient is smooth.',
    nodes: [
      { id: 'grad', type: 'gradient', at: [0, 0], label: 'Dark gradient', params: { kind: 'linear', angle: 90, colors: [[0.02, 0.02, 0.04], [0.1, 0.09, 0.14]] } },
      { id: 'down', type: 'exposure', at: [390, 0], label: 'Darker', params: { stops: -3 } },
      { id: 'up', type: 'exposure', at: [780, 0], label: 'Brighter again', params: { stops: 3 } },
      { id: 'curves', type: 'curves', at: [1170, 0], label: 'Curves' },
      { id: 'out', type: 'image-out', at: [1560, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['grad>down', 'down>up', 'up>curves', 'curves>out'],
    focus: 'out',
  },
  // Raytracing step 4: the speed line
  {
    id: 'b90-28-raytraced-speed',
    version: '0.90.0-beta.28',
    title: 'Raytraced speed line',
    where: 'computer',
    steps: [
      'Look at the picture: a floor and a ball in a 3D Scene with Raytraced ticked. It starts as the normal picture and sharpens in.',
      'Wait until it stops sharpening, then read the line on the 3D Scene node.',
      'It reads like "Raytraced · done · 64 passes · 38 ms each · 256 px tiles". Send that line when asking about speed.',
    ],
    expect: 'A line with the number of passes, the milliseconds each pass took on your card, and the tile size. On a phone you see the normal picture and a line saying raytraced pictures are made on a computer.',
    nodes: [
      { id: 'floor', type: 'object-3d', at: [0, 0], label: 'Floor', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 10, posY: -1, colorMode: 'override', baseColor: [0.75, 0.75, 0.72, 1] } },
      { id: 'ball', type: 'object-3d', at: [390, 0], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.6, posY: -0.4, colorMode: 'override', baseColor: [0.85, 0.4, 0.3, 1] } },
      { id: 'cam', type: 'camera', at: [780, 0], label: 'Camera', params: { rig: 'orbit', elevation: 25, azimuth: 0, distance: 6, fov: 40, targetY: -0.5 } },
      { id: 'scene', type: 'scene-3d', at: [1170, 0], label: '3D Scene', params: { raytraced: true, rtQuality: 'good', groundShadow: true, lightAzimuth: 150, lightElevation: 40, ambient: 0.12 } },
      { id: 'out', type: 'image-out', at: [1560, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['floor.model>scene.models', 'ball.model>scene.models', 'cam.camera>scene.camera', 'scene>out'],
    focus: 'scene',
  },
];
