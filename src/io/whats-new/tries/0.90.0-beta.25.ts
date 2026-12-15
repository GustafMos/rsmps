import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-25-raytraced-light',
    version: '0.90.0-beta.25',
    title: 'Raytraced light',
    where: 'computer',
    steps: [
      'Look at the picture: a floor, a shiny ball, a red box and a small glowing box, lit by a Sky. It starts as the normal picture and, within a few seconds, changes to a softer, more real one.',
      'Click the 3D Scene and look at Lighting in the inspector. Raytraced is ticked. Untick it, look, then tick it again to compare.',
      'Click the Ball (3D Object) and move Position Y a little. While you move it you see the quick picture; when you let go it sharpens again.',
    ],
    expect:
      'A soft shadow under the ball and the box, red light from the box on the floor next to it, the small glowing box lighting the floor and the ball, and the Sky mirrored in the ball. On a phone you see the normal picture and a line saying raytraced pictures are made on a computer.',
    nodes: [
      { id: 'floor', type: 'object-3d', at: [0, 0], label: 'Floor', params: { shape: 'plane', rotX: 0, rotY: 0, rotZ: 0, objectScale: 10, posY: -0.5, colorMode: 'override', baseColor: [0.5, 0.5, 0.48, 1] } },
      { id: 'ballMat', type: 'material', at: [0, 400], label: 'Shiny', params: { model: 'metal', baseColor: [0.95, 0.9, 0.85, 1], roughness: 0.08 } },
      { id: 'ball', type: 'object-3d', at: [400, 400], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.45, posX: -0.55, posY: -0.05 } },
      { id: 'box', type: 'object-3d', at: [0, 900], label: 'Red box', params: { shape: 'cube', rotX: 0, rotY: 30, rotZ: 0, objectScale: 0.3, posX: 0.7, posY: -0.2, colorMode: 'override', baseColor: [0.85, 0.15, 0.12, 1] } },
      { id: 'glowMat', type: 'material', at: [0, 1400], label: 'Glow', params: { model: 'emissive', baseColor: [1, 0.78, 0.45, 1], emissionStrength: 3 } },
      { id: 'glow', type: 'object-3d', at: [400, 1400], label: 'Glowing box', params: { shape: 'cube', rotX: 0, rotY: 15, rotZ: 0, objectScale: 0.12, posX: 0.05, posY: -0.38, posZ: -0.7 } },
      { id: 'sky', type: 'sky', at: [400, 900], label: 'Sky', params: { sky: 'studio', brightness: 0.45 } },
      { id: 'cam', type: 'camera', at: [800, 900], label: 'Camera', params: { rig: 'orbit', elevation: 24, azimuth: -10, distance: 4.4, fov: 40, targetY: -0.15 } },
      { id: 'scene', type: 'scene-3d', at: [1300, 600], label: '3D Scene', params: { raytraced: true, rtQuality: 'good', skyBehind: true, lightAzimuth: -40, lightElevation: 38, ambient: 0.15 } },
      { id: 'out', type: 'image-out', at: [1700, 600], label: 'Output', params: { enabled: false } },
    ],
    wires: ['ballMat.material>ball.material', 'glowMat.material>glow.material', 'floor.model>scene.models', 'ball.model>scene.models', 'box.model>scene.models', 'glow.model>scene.models', 'sky.sky>scene.sky', 'cam.camera>scene.camera', 'scene>out'],
    focus: 'out',
  },

  // Loop (PR 314, 317)
  {
    id: 'b90-25-loop-speed',
    version: '0.90.0-beta.25',
    title: 'One speed for everything that loops',
    steps: [
      'Look at the Gradient node: Cycles per loop shows x1 and, next to it, "every 4 s". That is how often the turn happens.',
      'Set it to 3. It reads x3 and "every 1.33 s".',
      'Set the Loop in the transport bar to 2 s. The node now says "every 0.67 s": it follows the project.',
      'Right-click Cycles per loop (long-press on a phone) and look at "Give it its own loop".',
    ],
    expect: 'The speed reads x-times with the plain time beside it, and changes when the Loop changes. Nothing in the picture changed.',
    project: { duration: 4, fps: 25, loop: true },
    nodes: [
      { id: 'grad', type: 'gradient', label: 'One turn per loop', at: [0, 0], params: { animate: 'rotate', cycles: 1 } },
      { id: 'out', type: 'image-out', label: 'Output', at: [340, 0], params: { enabled: false } },
    ],
    wires: ['grad>out'],
    focus: 'grad',
  },
  {
    id: 'b90-25-project-menu',
    version: '0.90.0-beta.25',
    title: 'Project menu section and Clock',
    steps: [
      'Open the Add menu. After Input there is a Project section: Clock, Output, Recorder, Cache, Repeat and the other nodes about time and the project.',
      'Look at the Clock node on the graph. Tick More numbers: Loop length, Frame rate and Length appear.',
    ],
    expect: 'Project nodes are together in one place. The Clock gives the loop as numbers you can wire into any setting.',
    nodes: [{ id: 'clock', type: 'time', label: 'Clock', at: [0, 0] }],
    wires: [],
    focus: 'clock',
  },
  {
    id: 'b90-25-loop-sync',
    version: '0.90.0-beta.25',
    title: 'Make a clip fit the project loop',
    steps: [
      'The project loop is 2 s but the spinning picture on the left takes 3 s for one turn, so it jumps when the loop restarts. Switch the Output on and press play to see the jump.',
      'Look at the Loop Sync node after it: Clip length is 3 s and Plays per loop is x1. One whole turn now fits the loop.',
      'Set Plays per loop to 2. It turns twice per loop and still restarts cleanly.',
      'Change How to fit to "There and back" and then to "Change its speed".',
    ],
    expect: 'The picture comes back to exactly where it started when the loop restarts, with no jump, whatever you pick.',
    project: { duration: 2, fps: 25, loop: true },
    nodes: [
      { id: 'spin', type: 'gradient', label: 'A 3 s turn', at: [0, 0], params: { animate: 'rotate', cycles: 1 } },
      { id: 'sync', type: 'loop-sync', label: 'Fit to the loop', at: [340, 0], params: { clip: 3, times: 1, fit: 'stretch' } },
      { id: 'out', type: 'image-out', label: 'Output', at: [680, 0], params: { enabled: false } },
    ],
    wires: ['spin>sync', 'sync>out'],
    focus: 'sync',
  },
  {
    id: 'b90-25-fit-to-the-loop',
    version: '0.90.0-beta.25',
    title: 'Fit a video to the loop in one tap',
    steps: [
      'Add a video in Media and put it into a Media In node (the Media panel, or drag it onto the graph).',
      'Select the Media In, open the Do more tab in the Inspector and press "Fit to the loop" (on the node: right-click, or long-press on a phone).',
    ],
    expect: "A Loop Sync node appears after the video, already wired, with the video's real length in Clip length. The video now plays exactly once per loop.",
    nodes: [{ id: 'media', type: 'media-in', label: 'Your video', at: [0, 0] }],
    wires: [],
    focus: 'media',
  },
];
