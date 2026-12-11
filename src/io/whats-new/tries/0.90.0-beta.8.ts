import type { Try } from '../types';

/** Part 3 of the 0.90.0-beta.8 tries: Simulate Materials, Things in the way (3D objects that sand and liquid meet). */
export const TRIES: Try[] = [
  {
    id: 'b90-8-ball-through-sand',
    version: '0.90.0-beta.8',
    title: 'A ball through sand',
    steps: [
      'Look at the picture: a pile of tan sand made of dots, with a red ball on its left. Press play.',
      'The ball rolls sideways into the pile and pushes the sand aside as it goes. The sand slumps back behind it.',
      'Click Simulate Materials and look at Things in the way in the inspector. The Ball is ticked: that tick is the wire from the Ball into Simulate Materials.',
      'Untick the Ball and press play again. The sand just sits there, because nothing is wired in the way any more.',
    ],
    expect: 'A ball that visibly shoves a pile of sand as it moves through it. With the Ball unticked the sand ignores it.',
    nodes: [
      { id: 'pile', type: 'object-3d', label: 'Pile of sand', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.9, posY: -0.505 } },
      { id: 'pts', type: 'to-points', label: 'Fill the pile', params: { from: 'model', where: 'inside', count: 12000 } },
      { id: 'sand', type: 'set-material', label: 'Sand', params: { material: 'sand' } },
      { id: 'move', type: 'animate', label: 'Ball moves sideways', params: { wave: 'saw-up', from: -1.3, to: 1.3, cycles: 1 } },
      { id: 'ball', type: 'object-3d', label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.3, posX: -1.3, posY: -0.7, baseColor: [0.9, 0.3, 0.25, 1] } },
      { id: 'sim', type: 'simulate-materials', label: 'Simulate Materials', params: { detail: 'draft' } },
      { id: 'cam', type: 'camera', label: 'Camera', params: { rig: 'orbit', elevation: 22, azimuth: -18, distance: 6, fov: 40, targetY: -0.5 } },
      { id: 'draw', type: 'draw-points', label: 'Draw the sand', params: { look: 'round', size: 0.5 } },
      { id: 'comp', type: 'merge', label: 'Add the ball', params: { mode: 'normal' } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['pile.model>pts.model', 'pts.points>sand.points', 'sand.points>sim.points', 'ball.model>sim.things', 'move.value>ball.posX', 'sim.points>draw.points', 'cam.camera>draw.camera', 'cam.camera>ball.camera', 'draw>comp.background', 'ball>comp.foreground', 'comp>out'],
    focus: 'out',
  },
  {
    id: 'b90-8-sand-on-a-box',
    version: '0.90.0-beta.8',
    title: 'Sand piles on a box',
    steps: [
      'Look at the picture: a block of sand made of dots, floating above a grey box. Press play.',
      'The sand falls onto the box and piles on top of it instead of falling through. What spills over the edge runs down the sides.',
      'Click Simulate Materials and move Grip to 1. The sand sticks to the box where it lands.',
      'Move Grip to 0. The sand slides off the box much more easily.',
    ],
    expect: 'Sand that lands on a solid box and stays on it. A high Grip makes it cling, a low Grip makes it slide off.',
    nodes: [
      { id: 'box', type: 'object-3d', label: 'Box in the way', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.6, posY: -0.67, baseColor: [0.55, 0.58, 0.64, 1] } },
      { id: 'block', type: 'object-3d', label: 'Block of sand', params: { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.35, posY: 0.35 } },
      { id: 'pts', type: 'to-points', label: 'Fill the block', params: { from: 'model', where: 'inside', count: 8000 } },
      { id: 'sand', type: 'set-material', label: 'Sand', params: { material: 'sand' } },
      { id: 'sim', type: 'simulate-materials', label: 'Simulate Materials', params: { detail: 'draft' } },
      { id: 'cam', type: 'camera', label: 'Camera', params: { rig: 'orbit', elevation: 18, azimuth: -18, distance: 6, fov: 40, targetY: -0.3 } },
      { id: 'draw', type: 'draw-points', label: 'Draw the sand', params: { look: 'round', size: 0.5 } },
      { id: 'comp', type: 'merge', label: 'Add the box', params: { mode: 'normal' } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['block.model>pts.model', 'pts.points>sand.points', 'sand.points>sim.points', 'box.model>sim.things', 'sim.points>draw.points', 'cam.camera>draw.camera', 'cam.camera>box.camera', 'box>comp.background', 'draw>comp.foreground', 'comp>out'],
    focus: 'out',
  },
];
